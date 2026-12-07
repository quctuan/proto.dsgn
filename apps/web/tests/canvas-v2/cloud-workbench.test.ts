import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentStreamEvent } from '@open-design/contracts';
import { CloudAPIDriver } from '../../src/runtime/cloud-api-driver';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { collaboratorColor, collaboratorInitials } from '../../src/runtime/cloud-realtime';
import { cloudRequest } from '../../src/runtime/workbench-cloud';
import { applyRemoteSnapshot, getSnapshotVersion, resetWorkbenchSnapshots } from '../../app/_workbench/local-state';

vi.mock('../../src/runtime/workbench-cloud', () => ({
  cloudWorkbenchEnabled: true,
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
});
