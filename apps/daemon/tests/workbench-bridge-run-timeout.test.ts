import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import express from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerWorkbenchLocalRoutes } from '../src/routes/workbench-local.js';
import { parseAntigravityModels } from '../src/runtimes/defs/antigravity.js';

vi.mock('node:child_process', async (load) => ({ ...await load<typeof import('node:child_process')>(), spawn: vi.fn() }));
vi.mock('../src/routes/workbench-subscriptions.js', async (load) => ({
  ...await load<typeof import('../src/routes/workbench-subscriptions.js')>(),
  createWorkbenchSubscriptions: () => ({ status: async () => ({ state: 'connected' }), binary: () => 'fixture' }),
}));

type FakeChild = EventEmitter & {
  stdin: PassThrough;
  stdout: PassThrough;
  stderr: PassThrough;
  killed: boolean;
  kill: ReturnType<typeof vi.fn>;
};

function fakeChild(): FakeChild {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    killed: false,
    kill: vi.fn(() => { child.killed = true; }),
  });
  return child as FakeChild;
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

async function waitFor(predicate: () => boolean, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition.');
    await sleep(10);
  }
}

describe('workbench bridge run watchdog', () => {
  let baseUrl: string;
  let dataDir: string;
  let server: http.Server;
  const children: FakeChild[] = [];

  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'proto-bridge-timeout-'));
    const app = express();
    app.use(express.json());
    registerWorkbenchLocalRoutes(app, dataDir);
    server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await rm(dataDir, { recursive: true, force: true });
  });

  afterEach(() => {
    vi.mocked(spawn).mockReset();
    children.length = 0;
    delete process.env.OD_WORKBENCH_RUN_INACTIVITY_TIMEOUT_MS;
    delete process.env.OD_WORKBENCH_RUN_MAX_TIMEOUT_MS;
  });

  function startRun(overrides?: {
    agentId?: 'codex' | 'claude' | 'antigravity';
    mode?: 'Build' | 'Ask' | 'Plan';
    model?: string;
  }) {
    vi.mocked(spawn).mockImplementation(() => {
      const child = fakeChild();
      children.push(child);
      return child as unknown as ChildProcess;
    });
    return fetch(`${baseUrl}/api/workbench/bridge-run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://proto-dsgn-cloud.vercel.app',
      },
      body: JSON.stringify({
        agentId: overrides?.agentId ?? 'codex',
        mode: overrides?.mode ?? 'Ask',
        model: overrides?.model,
        prompt: 'Build a checkout flow',
        files: { 'index.html': '<h1>Home</h1>' },
      }),
    });
  }

  it('keeps a run alive past the old 3-minute hard cap while the agent still emits events', async () => {
    // Old hard cap was 180s absolute. With inactivity 250ms and events every
    // 100ms for ~1.2s cumulative, the run lasts far beyond 250ms of wall
    // time without ever being silent for a full window.
    process.env.OD_WORKBENCH_RUN_INACTIVITY_TIMEOUT_MS = '250';
    process.env.OD_WORKBENCH_RUN_MAX_TIMEOUT_MS = '60000';
    const responsePromise = startRun();
    await waitFor(() => children.length === 1);
    const child = children[0]!;

    for (let step = 0; step < 12; step += 1) {
      await sleep(100);
      child.stdout.write(`${JSON.stringify({ type: 'item.completed', item: { type: 'reasoning', text: `step ${step}` } })}\n`);
      expect(child.killed).toBe(false);
    }

    child.stdout.write(`${JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Done.' } })}\n`);
    child.emit('close', 0);
    const response = await responsePromise;
    expect(response.ok).toBe(true);
    const frames = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
    expect(frames.at(-1)).toMatchObject({ type: 'done', ok: true, status: 'succeeded', text: 'Done.' });
  });

  it('kills a run that goes silent for the full inactivity window', async () => {
    process.env.OD_WORKBENCH_RUN_INACTIVITY_TIMEOUT_MS = '300';
    process.env.OD_WORKBENCH_RUN_MAX_TIMEOUT_MS = '60000';
    const responsePromise = startRun();
    await waitFor(() => children.length === 1);
    const child = children[0]!;

    await sleep(150);
    expect(child.killed).toBe(false);
    await waitFor(() => child.killed, 5_000);
    child.emit('close', 0);

    const response = await responsePromise;
    expect(response.ok).toBe(true);
    const frames = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
    expect(frames.at(-1)).toMatchObject({ ok: false, status: 'failed', error: expect.stringMatching(/no output for/) });
  });

  it('spawns Codex with non-interactive approval_policy=never and staged workspace hint', async () => {
    const responsePromise = startRun({ agentId: 'codex', mode: 'Build', model: 'gpt-6.2-sol' });
    await waitFor(() => children.length === 1);
    const child = children[0]!;
    const [, args] = vi.mocked(spawn).mock.calls[0]!;
    expect(args).toContain('-c');
    expect(args).toContain('approval_policy="never"');
    expect(args).toContain('--ignore-rules');
    expect(args).toContain('--disable');
    expect(args).toContain('plugins');

    const stdinChunks: string[] = [];
    child.stdin.on('data', chunk => stdinChunks.push(chunk.toString('utf8')));
    child.stdout.write(`${JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Updated.' } })}\n`);
    child.emit('close', 0);

    const response = await responsePromise;
    expect(response.ok).toBe(true);
    const frames = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
    expect(frames.at(-1)).toMatchObject({ type: 'done', ok: true, status: 'succeeded', text: 'Updated.' });
  });

  it('spawns Antigravity with skip-permissions + model and parses stream-json events', async () => {
    const responsePromise = startRun({ agentId: 'antigravity', mode: 'Build', model: 'gemini-4-hydrogen-low' });
    await waitFor(() => children.length === 1);
    const child = children[0]!;
    const [, args] = vi.mocked(spawn).mock.calls[0]!;
    expect(args).toContain('--dangerously-skip-permissions');
    expect(args).toContain('--disable-slash-commands');
    expect(args).toContain('--model');
    expect(args).toContain('gemini-4-hydrogen-low');

    child.stdout.write(`${JSON.stringify({ event: 'init', conversation_id: 'c1' })}\n`);
    child.stdout.write(`${JSON.stringify({
      event: 'step_update',
      step_update: { step_index: 1, state: 'DONE', step_type: 'tool', tool_info: { name: 'write_to_file', parameters: { TargetFile: 'index.html' } } },
    })}\n`);
    child.stdout.write(`${JSON.stringify({
      event: 'step_update',
      step_update: { step_index: 2, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'Built ' },
    })}\n`);
    child.stdout.write(`${JSON.stringify({
      event: 'step_update',
      step_update: { step_index: 2, state: 'DONE', step_type: 'agent_response', text_delta: 'checkout.' },
    })}\n`);
    child.stdout.write(`${JSON.stringify({
      event: 'result',
      result: { status: 'SUCCESS', response: 'Built checkout.' },
    })}\n`);
    child.emit('close', 0);

    const response = await responsePromise;
    expect(response.ok).toBe(true);
    const frames = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
    expect(frames.some(f => f.type === 'delta' && f.trace?.kind === 'write' && f.trace?.file === 'index.html')).toBe(true);
    expect(frames.at(-1)).toMatchObject({ type: 'done', ok: true, status: 'succeeded', text: 'Built checkout.' });
  });

  it('surfaces Antigravity JSON result errors even when exit code is 0', async () => {
    const responsePromise = startRun({ agentId: 'antigravity', mode: 'Ask', model: 'bad-model' });
    await waitFor(() => children.length === 1);
    const child = children[0]!;
    child.stdout.write(`${JSON.stringify({
      event: 'result',
      result: { status: 'ERROR', error: 'invalid model selection' },
    })}\n`);
    child.emit('close', 0);

    const response = await responsePromise;
    expect(response.ok).toBe(true);
    const frames = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
    expect(frames.at(-1)).toMatchObject({ type: 'done', ok: false, status: 'failed', error: 'invalid model selection' });
  });
});

describe('parseAntigravityModels', () => {
  it('parses tab-separated agy models output and skips banners', () => {
    const parsed = parseAntigravityModels([
      'Fetching available models...',
      'gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)',
      'gemini-4-neon-high\tGemini 4 Neon (High)',
      'gemini-4-hydrogen-low\tDuplicate',
    ].join('\n'));
    expect(parsed).toEqual([
      { id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low)' },
      { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
    ]);
  });
});
