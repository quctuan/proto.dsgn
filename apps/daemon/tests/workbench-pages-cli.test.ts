import { execFile } from 'node:child_process';
import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { WorkbenchPageIndex, WorkbenchPageSnapshot } from '@open-design/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const projectId = '10000000-0000-4000-8000-000000000001';
const pageId = '20000000-0000-4000-8000-000000000001';
const otherId = '20000000-0000-4000-8000-000000000002';
const indexVersion = '30000000-0000-4000-8000-000000000001';
const pageVersion = '40000000-0000-4000-8000-000000000001';
const nextVersion = '40000000-0000-4000-8000-000000000002';
const pagesPath = `/api/workbench/pages?project=${projectId}`;
const contentPath = `${pagesPath}&page=${pageId}`;
const runPath = '/api/workbench/page-run';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

const pageIndex: WorkbenchPageIndex = {
  version: indexVersion,
  defaultPageId: otherId,
  legacyPageId: otherId,
  pages: [
    { pageId: otherId, name: 'Onboarding', position: 0, archivedAt: null },
    { pageId, name: 'Thanh toán', position: 1, archivedAt: null },
  ],
};
const snapshot: WorkbenchPageSnapshot = {
  entryFile: 'index.html',
  files: { 'index.html': '<h1>Thanh toán</h1>' },
  screens: [{ id: 'index.html', file: 'index.html' }],
  board: null,
  flow: { version: 1 },
};

interface CapturedRequest {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: {
    operation?: string;
    target?: { projectId: string; pageId: string; baseRevisionId: number | null; turnId: string };
  } | null;
}

function json(response: ServerResponse, body: unknown, status = 200) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function ndjson(response: ServerResponse, ...events: unknown[]) {
  response.writeHead(200, { 'content-type': 'application/x-ndjson' });
  const payload = Buffer.from(events.map(event => JSON.stringify(event)).join('\n'));
  const split = Math.floor(payload.length / 2);
  response.write(payload.subarray(0, split));
  response.end(payload.subarray(split));
}

const execFileAsync = promisify(execFile);

describe('od page over daemon HTTP', () => {
  let baseUrl: string;
  let temporary: string;
  const requests: CapturedRequest[] = [];
  let responder: (request: CapturedRequest, response: ServerResponse) => void;
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const entry: CapturedRequest = {
      method: request.method ?? '',
      path: request.url ?? '',
      headers: request.headers,
      body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null,
    };
    requests.push(entry);
    responder(entry, response);
  });

  beforeAll(async () => {
    temporary = await mkdtemp(join(tmpdir(), 'od-page-cli-'));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP server address');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await rm(temporary, { recursive: true, force: true });
  });
  beforeEach(() => {
    requests.length = 0;
    responder = (request, response) => {
      if (request.method === 'GET' && request.path === pagesPath) return json(response, { pageIndex });
      if (request.path === contentPath) return json(response, { pageId, version: pageVersion, headRevisionId: null, revisions: [] });
      if (request.path === runPath) {
        return ndjson(response, { type: 'delta', text: 'Đang xây dựng' }, {
          type: 'done', ok: true, status: 'succeeded', target: request.body?.target,
          pageResult: { target: request.body?.target, snapshot },
        });
      }
      if (request.body?.operation === 'commit') {
        return json(response, { pageId, pageVersion: nextVersion, headRevisionId: 1 });
      }
      return json(response, { indexVersion, pageId: request.body?.operation === 'reorder' ? null : pageId });
    };
  });

  function startCli(args: string[], input?: string, discoverViaEnv = false) {
    const cli = process.env.OD_DAEMON_CLI_PATH;
    if (!cli) throw new Error('Daemon test setup did not build the CLI');
    const child = execFileAsync(process.execPath,
      [cli, 'page', ...args, '--json', ...(discoverViaEnv ? [] : ['--daemon-url', baseUrl])],
      { env: { ...process.env, OD_DAEMON_URL: discoverViaEnv ? baseUrl : 'http://127.0.0.1:1' }, timeout: 15_000 });
    child.child.stdin?.end(input);
    const result = child.then(({ stdout, stderr }) => ({ stdout, stderr, code: 0 }), error => ({
      stdout: String(error.stdout ?? ''), stderr: String(error.stderr ?? ''), code: error.code,
    }));
    return { child: child.child, result };
  }

  const runCli = (args: string[], input?: string) => startCli(args, input).result;
  const buildArgs = ['build', projectId, pageId];

  it.each(['writer', 'viewer'])('lists an uninitialized project without writing as a %s', async (member) => {
    responder = (request, response) => {
      if (request.method === 'GET') return json(response, { pageIndex: null });
      return json(response, { error: 'Unexpected migration' }, member === 'viewer' ? 403 : 500);
    };
    const result = await startCli(['list', projectId, '--workspace', 'workspace-1', '--workspace-member', member],
      undefined, true).result;
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ pageIndex: null });
    expect(requests.map(request => [request.method, request.path])).toEqual([['GET', pagesPath]]);
    expect(requests[0]?.headers.origin).toBeUndefined();
    expect(requests[0]?.headers['x-od-workspace-id']).toBe('workspace-1');
    expect(requests[0]?.headers['x-od-workspace-member-id']).toBe(member);
  });

  it('migrates a project through an explicit command', async () => {
    const result = await runCli(['migrate', projectId]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ indexVersion, pageId });
    expect(requests.map(request => [request.method, request.path])).toEqual([['POST', pagesPath]]);
    expect(requests[0]?.body).toEqual({ operation: 'migrate', requestId: expect.stringMatching(uuid) });
  });

  it('requires explicit migration before creating a Page', async () => {
    responder = (_request, response) => json(response, { pageIndex: null });
    const result = await runCli(['create', projectId, '--name', 'New Page']);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr)).toMatchObject({ error: { code: 'PAGE_MIGRATION_REQUIRED' } });
    expect(requests.map(request => [request.method, request.path])).toEqual([['GET', pagesPath]]);
  });

  it.each([
    { args: ['create', projectId, '--name', ' New Page '], command: { operation: 'create', name: 'New Page' } },
    { args: ['rename', projectId, pageId, '--name', 'Payment'], command: { operation: 'rename', pageId, name: 'Payment' } },
    { args: ['reorder', projectId, pageId, otherId], command: { operation: 'reorder', pageIds: [pageId, otherId] } },
    { args: ['archive', projectId, pageId], command: { operation: 'archive', pageId } },
    { args: ['restore', projectId, pageId], command: { operation: 'restore', pageId } },
    { args: ['restore', projectId, pageId, '--name=Retry'], command: { operation: 'restore', pageId, name: 'Retry' } },
  ])('posts a fenced $command.operation command', async ({ args, command }) => {
    const result = await runCli(args);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ indexVersion, pageId: command.operation === 'reorder' ? null : pageId });
    expect(requests.map(request => [request.method, request.path])).toEqual([['GET', pagesPath], ['POST', pagesPath]]);
    expect(requests[1]?.body).toEqual({ ...command, indexVersion, requestId: expect.stringMatching(uuid) });
  });

  it('reports a typed management conflict without loading a fresh fence or retrying', async () => {
    responder = (request, response) => request.method === 'GET' ? json(response, { pageIndex })
      : json(response, { error: 'The Page list changed.', code: 'PAGE_VERSION_CONFLICT' }, 409);
    const result = await runCli(['rename', projectId, pageId, '--name', 'Payment']);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr)).toEqual({ error: { code: 'PAGE_VERSION_CONFLICT', message: 'The Page list changed.', status: 409 } });
    expect(requests).toHaveLength(2);
  });

  it('streams Build and commits its validated candidate with the send-time fence', async () => {
    const result = await runCli([...buildArgs, '--prompt=Build checkout', '--agent', 'claude',
      '--model', 'model-1', '--reasoning', 'high', '--service-tier', 'fast']);
    expect(result.code).toBe(0);
    expect(requests.map(request => [request.method, request.path])).toEqual([
      ['GET', pagesPath], ['GET', contentPath], ['POST', runPath], ['POST', pagesPath],
    ]);
    expect(requests[2]?.headers.origin).toBeUndefined();
    expect(requests[2]?.headers['content-type']).toBe('application/json');
    expect(requests[2]?.body).toEqual({
      target: { projectId, pageId, baseRevisionId: null, turnId: expect.stringMatching(uuid) },
      mode: 'Build', prompt: 'Build checkout', agentId: 'claude', model: 'model-1', reasoning: 'high', serviceTier: 'fast',
    });
    const target = requests[2]?.body?.target;
    expect(requests[3]?.body).toEqual({
      operation: 'commit', pageId, pageVersion, baseRevisionId: null, requestId: target?.turnId, label: 'Build', snapshot,
    });
    expect(JSON.parse(result.stdout)).toEqual({
      status: 'succeeded', target, revision: { pageId, pageVersion: nextVersion, headRevisionId: 1 },
    });
  });

  it.each(['file', 'stdin'])('passes the complete prompt from %s', async source => {
    const prompt = 'Build the payment page.\nUse the Thanh toán copy.\n';
    const path = join(temporary, 'prompt.txt');
    if (source === 'file') await writeFile(path, prompt, 'utf8');
    const result = await runCli([...buildArgs, '--prompt-file', source === 'file' ? path : '-'], source === 'stdin' ? prompt : undefined);
    expect(result.code).toBe(0);
    expect(requests.find(request => request.path === runPath)?.body).toMatchObject({ prompt, agentId: 'codex' });
  });

  it('rejects ambiguous prompt flags before making requests', async () => {
    const result = await runCli([...buildArgs, '--prompt', 'Build', '--prompt-file', '-']);
    expect(result.code).toBe(2);
    expect(JSON.parse(result.stderr).error.code).toBe('INVALID_PAGE_ARGS');
    expect(requests).toHaveLength(0);
  });

  it.each([
    ['failed', 'PAGE_RUN_FAILED'],
    ['canceled', 'PAGE_RUN_CANCELED'],
    ['missing terminal frame', 'INVALID_PAGE_RUN_RESPONSE'],
    ['duplicate terminal frame', 'INVALID_PAGE_RUN_RESPONSE'],
    ['wrong terminal target', 'INVALID_PAGE_RUN_RESPONSE'],
    ['wrong candidate base revision', 'INVALID_PAGE_RUN_RESPONSE'],
    ['missing first candidate', 'INVALID_PAGE_RUN_RESPONSE'],
    ['invalid snapshot', 'INVALID_PAGE_DATA'],
  ])('publishes no revision for %s', async (scenario, code) => {
    const next = responder;
    responder = (request, response) => {
      if (request.path !== runPath) return next(request, response);
      const target = request.body?.target;
      if (scenario === 'failed' || scenario === 'canceled') {
        return ndjson(response, { type: 'done', ok: false, status: scenario, error: 'Provider stopped.' });
      }
      const done = {
        type: 'done', ok: true, status: 'succeeded',
        target: scenario === 'wrong terminal target' ? { ...target, pageId: otherId } : target,
        pageResult: scenario === 'missing first candidate' ? undefined : {
          target: scenario === 'wrong candidate base revision' ? { ...target, baseRevisionId: 1 } : target,
          snapshot: scenario === 'invalid snapshot' ? { ...snapshot, entryFile: '../index.html' } : snapshot,
        },
      };
      if (scenario === 'missing terminal frame') return ndjson(response, { type: 'delta', stage: 'Running' });
      return ndjson(response, done, ...(scenario === 'duplicate terminal frame' ? [done] : []));
    };
    const result = await runCli([...buildArgs, '--prompt', 'Build checkout']);
    expect(result.code).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr).error.code).toBe(code);
    expect(requests.map(request => request.path)).toEqual([pagesPath, contentPath, runPath]);
  });

  it('returns a successful no-change result for a Page with a revision', async () => {
    const next = responder;
    responder = (request, response) => {
      if (request.path === contentPath) return json(response, { pageId, version: pageVersion, headRevisionId: 4, revisions: [] });
      if (request.path === runPath) return ndjson(response, { type: 'done', ok: true, status: 'succeeded', target: request.body?.target });
      return next(request, response);
    };
    const result = await runCli([...buildArgs, '--prompt', 'Check checkout']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ status: 'succeeded', target: { baseRevisionId: 4 }, revision: null });
    expect(requests.map(request => request.path)).toEqual([pagesPath, contentPath, runPath]);
  });

  it('does not retry or rebase a stale Build commit', async () => {
    const next = responder;
    responder = (request, response) => {
      if (request.path === contentPath) return json(response, { pageId, version: pageVersion, headRevisionId: 4, revisions: [] });
      if (request.body?.operation === 'commit') return json(response, { error: 'Page changed.', code: 'PAGE_VERSION_CONFLICT' }, 409);
      return next(request, response);
    };
    const result = await runCli([...buildArgs, '--prompt', 'Build checkout']);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error).toMatchObject({ code: 'PAGE_VERSION_CONFLICT', status: 409 });
    expect(requests.map(request => request.path)).toEqual([pagesPath, contentPath, runPath, pagesPath]);
    expect(requests[3]?.body).toMatchObject({ operation: 'commit', baseRevisionId: 4, pageVersion });
  });

  it.skipIf(process.platform === 'win32')('closes an interrupted Build stream without committing', async () => {
    const next = responder;
    let opened!: () => void;
    let closed!: () => void;
    const streamOpened = new Promise<void>(resolve => { opened = resolve; });
    const streamClosed = new Promise<void>(resolve => { closed = resolve; });
    responder = (request, response) => {
      if (request.path !== runPath) return next(request, response);
      response.once('close', closed);
      response.writeHead(200, { 'content-type': 'application/x-ndjson' });
      response.write('{"type":"delta","stage":"Running"}\n');
      opened();
    };
    const cli = startCli([...buildArgs, '--prompt', 'Build checkout']);
    await streamOpened;
    cli.child.kill('SIGINT');
    const result = await cli.result;
    await streamClosed;
    expect(result.code).toBe(130);
    expect(JSON.parse(result.stderr).error.code).toBe('PAGE_RUN_CANCELED');
    expect(requests.map(request => request.path)).toEqual([pagesPath, contentPath, runPath]);
  });
});
