// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORKBENCH_LOCAL_PROTOCOL } from '@open-design/contracts';
import { runLocalBridgeWorkbenchAgent, runWorkbenchAgent } from '../../app/_workbench/agent-run';
import type { WorkbenchAgentId } from '../../app/_workbench/agent-options';
import { connectLocalCompanion, disconnectLocalCompanion } from '../../src/runtime/local-ai-companion';
import { streamViaDaemon } from '../../src/providers/daemon';
import { uploadProjectFiles } from '../../src/providers/registry';

vi.mock('../../src/providers/daemon', () => ({ streamViaDaemon: vi.fn() }));
vi.mock('../../src/providers/registry', () => ({ uploadProjectFiles: vi.fn() }));

afterEach(() => {
  disconnectLocalCompanion();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('Workbench agent transport', () => {
  it('sends the selected provider and model directly to the local bridge', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      [
        { type: 'delta', stage: 'Running Codex…' },
        { type: 'delta', text: 'Updating…' },
        { type: 'done', ok: true, status: 'succeeded', files: {}, text: 'Updated.' },
      ].map(frame => JSON.stringify(frame) + '\n').join(''),
    ));
    const onDelta = vi.fn();
    const onStage = vi.fn();
    try {
      const result = await runLocalBridgeWorkbenchAgent(
        { transport: 'direct', baseUrl: 'http://127.0.0.1:29576' },
        {
          id: 'turn', message: 'Update the card.', mentions: [], context: [],
          options: { agentId: 'codex', mode: 'Build', model: { id: 'model-a', label: 'Model A', detail: '' }, skill: null, files: [] },
        },
        [], { 'src/App.tsx': '<main />' }, new AbortController().signal, onDelta, onStage,
      );
      expect(fetchSpy).toHaveBeenCalledWith('http://127.0.0.1:29576/api/workbench/bridge-run',
        expect.objectContaining({ method: 'POST', targetAddressSpace: 'loopback' }));
      expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toMatchObject({ agentId: 'codex', model: 'model-a' });
      expect(result).toMatchObject({ status: 'succeeded', text: 'Updated.' });
      expect(onStage.mock.calls).toEqual([['Connecting to local agent…'], ['Running Codex…']]);
      expect(onDelta.mock.calls).toEqual([['Updating…'], ['Updated.']]);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('streams local bridge prompt results through the companion tab transport', async () => {
    let closed = false;
    const requests: Array<{ path: string; body: string | undefined }> = [];
    const companion = {
      get closed() { return closed; },
      close: vi.fn(() => { closed = true; }),
      postMessage: vi.fn((data: { protocol?: string; type?: string; path?: string; body?: string }, _origin: string, transfer?: Transferable[]) => {
        if (data?.protocol !== WORKBENCH_LOCAL_PROTOCOL) return;
        if (data.type === 'hello') {
          queueMicrotask(() => {
            window.dispatchEvent(new MessageEvent('message', {
              origin: 'http://127.0.0.1:29576',
              source: companion as unknown as MessageEventSource,
              data: { protocol: WORKBENCH_LOCAL_PROTOCOL, type: 'connected' },
            }));
          });
          return;
        }
        if (data.type === 'request' && transfer?.[0]) {
          requests.push({ path: String(data.path), body: data.body });
          const port = transfer[0] as MessagePort;
          const chunk1 = new TextEncoder().encode(JSON.stringify({ type: 'delta', stage: 'Running Codex…' }) + '\n');
          const chunk2 = new TextEncoder().encode(JSON.stringify({
            type: 'done',
            ok: true,
            status: 'succeeded',
            files: { 'src/App.tsx': 'export default function App() { return <h1>Harbor Workshop</h1>; }' },
            text: 'Built Harbor Workshop.',
          }) + '\n');
          port.postMessage({ type: 'response', status: 200 });
          port.postMessage({ type: 'chunk', bytes: chunk1 }, [chunk1.buffer]);
          port.postMessage({ type: 'chunk', bytes: chunk2 }, [chunk2.buffer]);
          port.postMessage({ type: 'end' });
        }
      }),
    };
    vi.spyOn(window, 'open').mockImplementation(() => {
      queueMicrotask(() => {
        window.dispatchEvent(new MessageEvent('message', {
          origin: 'http://127.0.0.1:29576',
          source: companion as unknown as MessageEventSource,
          data: { protocol: WORKBENCH_LOCAL_PROTOCOL, type: 'ready' },
        }));
      });
      return companion as unknown as Window;
    });

    const failure = await connectLocalCompanion('http://127.0.0.1:29576', vi.fn());
    expect(failure).toBeNull();

    const deltas: string[] = [];
    const result = await runLocalBridgeWorkbenchAgent(
      { transport: 'companion', baseUrl: 'http://127.0.0.1:29576' },
      {
        id: 'turn', message: 'Build Harbor Workshop.', mentions: [], context: [],
        options: { agentId: 'codex', mode: 'Build', model: { id: 'model-a', label: 'Model A', detail: '' }, skill: null, files: [] },
      },
      [], { 'src/App.tsx': '<main />' }, new AbortController().signal, text => deltas.push(text),
    );

    expect(requests).toHaveLength(1);
    expect(requests[0]?.path).toBe('/api/workbench/bridge-run');
    expect(JSON.parse(String(requests[0]?.body))).toMatchObject({ agentId: 'codex', model: 'model-a' });
    expect(result).toMatchObject({
      status: 'succeeded',
      text: 'Built Harbor Workshop.',
      files: { 'src/App.tsx': 'export default function App() { return <h1>Harbor Workshop</h1>; }' },
    });
    expect(deltas).toContain('Built Harbor Workshop.');
  });

  it.each(['codex', 'claude', 'antigravity'] as const)('routes the turn to %s', async (agentId: WorkbenchAgentId) => {
    vi.mocked(uploadProjectFiles).mockResolvedValue({ uploaded: [], failed: [] });
    vi.mocked(streamViaDaemon).mockImplementation(async options => {
      options.onRunStatus?.('succeeded');
      options.handlers.onDone('Updated the design.');
    });
    const controller = new AbortController();
    const model = agentId === 'codex' ? { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', detail: 'Codex' } : { id: '', label: 'Auto', detail: '' };
    const reasoning = agentId === 'codex' ? 'high' : undefined;
    const serviceTier = agentId === 'codex' ? 'priority' : undefined;

    const result = await runWorkbenchAgent(
      { id: 'project', conversationId: 'conversation', synced: { 'src/App.tsx': '<main />' } },
      {
        id: 'turn', message: 'Update the card.', mentions: [], context: [],
        options: { agentId, mode: 'Build', model, reasoning, serviceTier, skill: null, files: [] },
      },
      [], controller.signal, controller.signal, vi.fn(),
    );

    expect(streamViaDaemon).toHaveBeenCalledWith(expect.objectContaining({
      agentId, conversationId: 'conversation', model: model.id || null, reasoning: reasoning ?? null, serviceTier: serviceTier ?? null, sessionMode: 'design',
    }));
    expect(result).toMatchObject({ status: 'succeeded', text: 'Updated the design.' });
  });
});
