import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentStreamEvent } from '@open-design/contracts';
import { CloudAPIDriver } from '../../src/runtime/cloud-api-driver';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { collaboratorColor, collaboratorInitials } from '../../src/runtime/cloud-realtime';
import { fetchLocalBridge, LOCAL_BRIDGE_ORIGIN, probeLocalBridge } from '../../src/runtime/local-ai-bridge';
import { cloudRequest } from '../../src/runtime/workbench-cloud';
import { buildCloudAgentList, probeCloudLocalBridge } from '../../app/_workbench/agent-connection';
import { applyRemoteSnapshot, getSnapshotVersion, resetWorkbenchSnapshots } from '../../app/_workbench/local-state';

vi.mock('../../src/runtime/workbench-cloud', () => ({
  cloudWorkbenchEnabled: true,
  protoCloudOrigin: 'https://proto-dsgn-cloud.vercel.app',
  isDesktopWorkbench: () => false,
  cloudEndpoint: (action: string, params: Record<string, string> = {}) =>
    '/api/workbench-cloud?' + new URLSearchParams({ action, ...params }),
  cloudFetch: vi.fn(),
  cloudConnection: vi.fn(),
  cloudRequest: vi.fn(),
  cloudJson: (method: string, body: object) => ({ method, body: JSON.stringify(body) }),
}));

beforeEach(() => {
  vi.resetAllMocks();
  resetWorkbenchSnapshots();
});

describe('Cloud Workbench', () => {
  it('sends the project and base revision to the authenticated API and emits returned files', async () => {
    vi.mocked(cloudRequest).mockResolvedValue({ summary: 'Updated the heading.', files: { 'src/App.tsx': '<h1>Trails</h1>' } });
    const driver = new CloudAPIDriver(4, 'Build');
    const events: AgentStreamEvent[] = [];
    for await (const event of driver.runEditTask({ projectId: 'project-a', taskId: 'task', prompt: 'Update heading' })) {
      events.push(event);
    }
    expect(cloudRequest).toHaveBeenCalledWith('run', { project: 'project-a' }, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ revision: 4, mode: 'Build', prompt: 'Update heading' }),
    }));
    expect(events).toEqual([
      { type: 'started', taskId: 'task', mode: 'cloud-sandbox', provider: 'api' },
      { type: 'file-updated', taskId: 'task', filePath: 'src/App.tsx', content: '<h1>Trails</h1>' },
      { type: 'completed', taskId: 'task', summary: 'Updated the heading.' },
    ]);
  });

  it('suppresses file updates after cancellation', async () => {
    const driver = new CloudAPIDriver(4, 'Build');
    const run = driver.runEditTask({ projectId: 'project-a', taskId: 'task', prompt: 'Update heading' });
    expect((await run.next()).value).toMatchObject({ type: 'started' });
    await driver.cancel('task');
    expect((await run.next()).done).toBe(true);
    expect(cloudRequest).not.toHaveBeenCalled();
  });

  it('adds the frame policy before project content, with scripts disabled for HTML', () => {
    const html = '<html><head><title>Preview</title></head><body></body></html>';
    expect(cloudPreviewDocument(html, false)).toContain('script-src \'none\'');
    expect(cloudPreviewDocument(html, true)).toContain("script-src 'unsafe-inline' https://esm.sh");
    expect(cloudPreviewDocument(html, true)).toContain("connect-src 'none'");
    expect(cloudPreviewDocument(html, true)).toMatch(/<head><meta http-equiv="Content-Security-Policy"[^>]+><title>/);
  });

  it('tracks collaborator initials/colors and deduplicates remote Realtime snapshot versions', () => {
    expect(collaboratorInitials('tuan.vuong@proto.dsgn')).toBe('TV');
    expect(collaboratorInitials('alex@proto.dsgn')).toBe('AL');
    expect(collaboratorColor('user-1')).toBe(collaboratorColor('user-1'));

    const first = applyRemoteSnapshot('revisions', 'ver-1', [{ id: 1, files: {} }], 'proj-1');
    expect(first).toBe(true);
    expect(getSnapshotVersion('revisions', 'proj-1')).toBe('ver-1');

    // Same version from our own save echo is ignored
    const duplicate = applyRemoteSnapshot('revisions', 'ver-1', [{ id: 1, files: {} }], 'proj-1');
    expect(duplicate).toBe(false);

    // Newer version from a teammate advances the cached version
    const newer = applyRemoteSnapshot('revisions', 'ver-2', [{ id: 1, files: {} }, { id: 2, files: {} }], 'proj-1');
    expect(newer).toBe(true);
    expect(getSnapshotVersion('revisions', 'proj-1')).toBe('ver-2');
  });

  it('resolves Local AI Bridge URLs and probes bridge health in cloud mode', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());
    try {
      await fetchLocalBridge('/api/workbench/codex-login', '', { method: 'POST' });
      await fetchLocalBridge('/api/workbench/codex-login', LOCAL_BRIDGE_ORIGIN, { method: 'POST' });
      expect(fetchSpy).toHaveBeenNthCalledWith(1, '/api/workbench/codex-login', { method: 'POST' });
      expect(fetchSpy).toHaveBeenNthCalledWith(2, `${LOCAL_BRIDGE_ORIGIN}/api/workbench/codex-login`,
        expect.objectContaining({ method: 'POST', targetAddressSpace: 'loopback', credentials: 'omit' }));
    } finally { fetchSpy.mockRestore(); }
  });

  it('distinguishes a running Proto daemon from an offline one', async () => {
    const local = await probeLocalBridge({ cloudMode: false });
    expect(local).toEqual({ reachable: true, baseUrl: '' });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, bridge: 'proto-local', version: '0.25.1' }), { status: 200 }),
    );
    const cloudReachable = await probeLocalBridge({ cloudMode: true, userInitiated: true });
    expect(cloudReachable).toEqual({ reachable: true, baseUrl: LOCAL_BRIDGE_ORIGIN, transport: 'direct', version: '0.25.1' });

    fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const cloudOffline = await probeLocalBridge({ cloudMode: true, userInitiated: true });
    expect(cloudOffline).toEqual({ reachable: false, baseUrl: LOCAL_BRIDGE_ORIGIN, reason: 'offline' });
    fetchSpy.mockRestore();
  });

  it('waits for a click before the first loopback request and only queries the granular permission', async () => {
    const query = vi.fn();
    vi.stubGlobal('navigator', { permissions: { query } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    try {
      query.mockResolvedValueOnce({ state: 'denied' });
      expect(await probeLocalBridge({ cloudMode: true })).toMatchObject({ reason: 'permission-denied' });
      expect(query).toHaveBeenCalledExactlyOnceWith({ name: 'loopback-network' });
      expect(fetchSpy).not.toHaveBeenCalled();

      query.mockResolvedValueOnce({ state: 'prompt' });
      expect(await probeLocalBridge({ cloudMode: true })).toMatchObject({ reason: 'permission-required' });
      query.mockRejectedValueOnce(new TypeError('Unsupported permission'));
      expect(await probeLocalBridge({ cloudMode: true })).toMatchObject({ reason: 'permission-required' });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(query.mock.calls).toEqual(Array.from({ length: 3 }, () => [{ name: 'loopback-network' }]));

      await probeLocalBridge({ cloudMode: true, userInitiated: true });
      expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(`${LOCAL_BRIDGE_ORIGIN}/api/workbench/bridge-health`,
        expect.objectContaining({ targetAddressSpace: 'loopback' }));
    } finally {
      vi.unstubAllGlobals();
      fetchSpy.mockRestore();
    }
  });

  it('omits Cloud API and probes same-origin local agents in desktop mode', async () => {
    const cloudList = buildCloudAgentList([], true, false);
    expect(cloudList.some(agent => agent.id === 'api')).toBe(true);

    const desktopList = buildCloudAgentList([], true, true);
    expect(desktopList.some(agent => agent.id === 'api')).toBe(false);
    expect(desktopList.map(agent => agent.id)).toEqual(['codex', 'claude', 'antigravity']);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, agents: [{ id: 'codex', name: 'Codex CLI', bin: 'codex', available: true, authStatus: 'ok', models: [] }] }), { status: 200 }),
    );
    try {
      const result = await probeCloudLocalBridge(true);
      expect(fetchSpy).toHaveBeenCalledWith('/api/workbench/bridge-agents', expect.objectContaining({ method: 'GET' }));
      expect(result).toEqual({
        agents: [{ id: 'codex', name: 'Codex CLI', bin: 'codex', available: true, authStatus: 'ok', models: [] }],
        transport: { transport: 'direct', baseUrl: '' },
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

});
