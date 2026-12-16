// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORKBENCH_LOCAL_PROTOCOL } from '@open-design/contracts';
import { runLocalBridgeWorkbenchAgent, runWorkbenchAgent, runWorkbenchPageAgent, type WorkbenchTurnRequest } from '../../app/_workbench/agent-run';
import type { WorkbenchAgentId } from '../../app/_workbench/agent-options';
import { publishWorkbenchPagePreview, readWorkbenchPagePreviewLink, revokeWorkbenchPagePreview } from '../../app/_workbench/page-share';
import { connectLocalCompanion, disconnectLocalCompanion } from '../../src/runtime/local-ai-companion';
import { streamViaDaemon } from '../../src/providers/daemon';
import { uploadProjectFiles } from '../../src/providers/registry';
import { cloudRequest } from '../../src/runtime/workbench-cloud';

vi.mock('../../src/providers/daemon', () => ({ streamViaDaemon: vi.fn() }));
vi.mock('../../src/providers/registry', () => ({ uploadProjectFiles: vi.fn() }));
vi.mock('../../src/runtime/workbench-cloud', async load => ({
  ...await load<typeof import('../../src/runtime/workbench-cloud')>(), cloudRequest: vi.fn(),
}));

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

describe('Workbench Page transport', () => {
  const target = {
    projectId: '00000000-0000-0000-0000-000000000001', pageId: '00000000-0000-0000-0000-000000000002',
    baseRevisionId: 7, turnId: '00000000-0000-0000-0000-000000000003',
  };
  const snapshot = {
    entryFile: 'index.html', files: { 'index.html': '<h1>Checkout</h1>' },
    screens: [{ id: 'index.html', file: 'index.html' }], board: null, flow: null,
  };
  const pageResult = { target, snapshot };
  const turn: WorkbenchTurnRequest = {
    id: target.turnId, message: 'Update Checkout.', mentions: [], context: [],
    options: { agentId: 'codex', mode: 'Build', model: { id: 'model-a', label: 'Model A', detail: '' }, skill: null, files: [] },
  };
  function local(input: unknown) {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
      JSON.stringify({ type: 'delta', text: 'Working' }) + '\n' + JSON.stringify(input) + '\n',
    ));
  }

  it('runs explicit local Git commands without generating a Page or writing from Plan mode', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ text: 'Synced' }));
    const opts = { runtime: { kind: 'local' } as const, target, history: [], signal: new AbortController().signal, onDelta: vi.fn() };
    const request = { ...turn, message: 'Push tất cả project lên main' };
    expect(await runWorkbenchPageAgent({ ...opts, turn: request })).toEqual({ status: 'succeeded', text: 'Synced', gitCommand: true });
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/api/projects/' + target.projectId + '/git');
    expect((await runWorkbenchPageAgent({ ...opts, turn: { ...request, options: { ...turn.options, mode: 'Plan' } } })).status).toBe('failed');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('posts the captured target to the local Page store and discards a candidate after cancel', async () => {
    const fetchSpy = local({ type: 'done', ok: true, status: 'succeeded', text: 'Updated', target, pageResult });
    const controller = new AbortController();
    const opts = { runtime: { kind: 'local' } as const, target, turn, history: [], signal: controller.signal, onStage: vi.fn() };
    await expect(runWorkbenchPageAgent({ ...opts, onDelta: vi.fn() })).resolves.toMatchObject({ status: 'succeeded', pageResult });
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/api/workbench/page-run');
    const input = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(input).toMatchObject({ target, runId: target.turnId });
    expect(input).not.toHaveProperty('files');
    await expect(runWorkbenchPageAgent({ ...opts, onDelta: () => controller.abort() })).resolves.toEqual({ status: 'canceled', text: 'Working' });
  });

  it('stages the authenticated cloud snapshot on Desktop and releases the Project lease', async () => {
    const leaseId = '00000000-0000-0000-0000-000000000004';
    vi.mocked(cloudRequest).mockResolvedValueOnce({ target, baseSnapshot: snapshot, leaseId }).mockResolvedValueOnce({ released: true });
    const fetchSpy = local({ type: 'done', ok: true, status: 'succeeded', target, pageResult });
    const runtime = { kind: 'bridge', transport: { transport: 'direct', baseUrl: '' } } as const;
    const result = await runWorkbenchPageAgent({ target, runtime, turn, history: [], signal: new AbortController().signal, onDelta: vi.fn() });
    expect(result.error).toBeUndefined();
    expect(result).toMatchObject({ status: 'succeeded', pageResult });
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/api/workbench/bridge-run');
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toMatchObject({ target, baseSnapshot: snapshot });
    expect(cloudRequest).toHaveBeenLastCalledWith('page-run-lease', { project: target.projectId },
      expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ leaseId }) }));
  });

  it('rejects a Cloud candidate for a sibling Page and discards writes in Plan', async () => {
    const opts = { target, runtime: { kind: 'cloud' } as const, history: [], signal: new AbortController().signal, onDelta: vi.fn() };
    vi.mocked(cloudRequest).mockResolvedValue({ target, summary: 'Done', pageResult: { ...pageResult, target: { ...target, pageId: target.turnId } } });
    const apiTurn = { ...turn, options: { ...turn.options, agentId: 'api' as const } };
    await expect(runWorkbenchPageAgent({ ...opts, turn: apiTurn })).resolves.toMatchObject({ status: 'failed' });
    await expect(runWorkbenchPageAgent({ ...opts, turn: { ...apiTurn, options: { ...apiTurn.options, mode: 'Plan' } } }))
      .resolves.toEqual({ status: 'succeeded', text: 'Done' });
  });

  it('shares, looks up and revokes a scoped preview without submitting renderer files', async () => {
    vi.mocked(cloudRequest).mockResolvedValue({ token: 'preview-token' });
    const { projectId, pageId } = target;
    const scope = { project: projectId, page: pageId };
    await expect(publishWorkbenchPagePreview(projectId, { pageId, revisionId: 2 }, 'checkout.html'))
      .resolves.toEqual({ token: 'preview-token', revision_id: 2 });
    expect(cloudRequest).toHaveBeenLastCalledWith('share', scope,
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ revision: 2, entry: 'checkout.html' }) }));
    await readWorkbenchPagePreviewLink(projectId, pageId);
    expect(cloudRequest).toHaveBeenLastCalledWith('share', scope, expect.any(Object));
    await revokeWorkbenchPagePreview(projectId, pageId);
    expect(cloudRequest).toHaveBeenLastCalledWith('share', scope, expect.objectContaining({ method: 'DELETE' }));
  });
});
