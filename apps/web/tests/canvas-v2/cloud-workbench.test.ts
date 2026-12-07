import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentStreamEvent } from '@open-design/contracts';
import { CloudAPIDriver } from '../../src/runtime/cloud-api-driver';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { cloudRequest } from '../../src/runtime/workbench-cloud';

vi.mock('../../src/runtime/workbench-cloud', () => ({
  cloudRequest: vi.fn(),
  cloudJson: (method: string, body: object) => ({ method, body: JSON.stringify(body) }),
}));

beforeEach(() => vi.resetAllMocks());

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
});
