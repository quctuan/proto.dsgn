// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SharePreview } from '../../app/_workbench/share-preview';
import { cloudRequest } from '../../src/runtime/workbench-cloud';

vi.mock('../../src/runtime/workbench-cloud', async (original) => ({
  ...await original<typeof import('../../src/runtime/workbench-cloud')>(),
  cloudRequest: vi.fn(),
  isDesktopWorkbench: () => true,
}));

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    } },
  });
});
afterEach(cleanup);

const props = {
  project: 'project', pageId: 'payment', revision: 7, entry: 'src/App.tsx',
  disabled: false, files: { 'src/App.tsx': 'export default function App() { return null; }' },
};

it('publishes and revokes the Page opened in Share when Workbench selection changes', async () => {
  const request = vi.mocked(cloudRequest);
  request.mockResolvedValueOnce(null).mockResolvedValueOnce({ token: 'published' }).mockResolvedValueOnce({ revoked: true });
  const { rerender } = render(<SharePreview {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  await screen.findByRole('button', { name: 'Publish v7' });
  rerender(<SharePreview {...props} pageId="onboarding" revision={9} entry="onboarding.tsx" />);
  fireEvent.click(screen.getByRole('button', { name: 'Publish v7' }));
  await screen.findByText('Preview link is ready.');
  fireEvent.click(screen.getByRole('button', { name: 'Revoke link' }));
  await screen.findByText('Preview link revoked.');

  expect(request).toHaveBeenNthCalledWith(1, 'share', { project: 'project', page: 'payment' }, expect.any(Object));
  expect(request).toHaveBeenNthCalledWith(2, 'share', { project: 'project', page: 'payment' }, expect.objectContaining({
    method: 'POST', body: JSON.stringify({ revision: 7, entry: 'src/App.tsx' }),
  }));
  expect(request).toHaveBeenNthCalledWith(3, 'share', { project: 'project', page: 'payment' }, expect.objectContaining({ method: 'DELETE' }));

  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  await screen.findByRole('button', { name: 'Publish v9' });
  expect(request).toHaveBeenNthCalledWith(4, 'share', { project: 'project', page: 'onboarding' }, expect.any(Object));
});

it('stays open on backdrop click and only closes when clicking Close', async () => {
  const request = vi.mocked(cloudRequest);
  request.mockResolvedValueOnce(null);
  render(<SharePreview {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  const dialog = screen.getByRole('dialog', { name: 'Share preview' }) as HTMLDialogElement;
  await screen.findByRole('button', { name: 'Publish v7' });

  fireEvent.click(dialog);
  expect(dialog.open).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(dialog.open).toBe(false);
});

it('preserves legacy project preview publishing for the Files dashboard', async () => {
  const request = vi.mocked(cloudRequest);
  request.mockResolvedValueOnce(null).mockResolvedValueOnce({ token: 'legacy' });
  render(<SharePreview {...props} pageId={undefined} entry="index.html" onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Publish v7' }));
  await waitFor(() => expect(request).toHaveBeenNthCalledWith(2, 'share', { project: 'project' }, expect.objectContaining({
    method: 'POST', body: JSON.stringify({ revision: 7, entry: 'index.html' }),
  })));
  await screen.findByText('Preview link is ready.');
});

it('publishes, toggles live session, and revokes in local-first mode', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    if (url.startsWith('/api/workbench/share') && method === 'GET') {
      return new Response(JSON.stringify({ session: null }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url === '/api/workbench/share' && method === 'POST') {
      return new Response(JSON.stringify({
        session: {
          projectId: 'atlas',
          pageId: null,
          token: '11111111-1111-4111-8111-111111111111',
          title: 'Atlas Field Guide',
          entry: 'index.html',
          revisionId: 4,
          react: false,
          liveEnabled: true,
          relayState: 'live',
          viewerCount: 2,
          shareUrl: 'https://proto-dsgn-cloud.vercel.app/#share=11111111-1111-4111-8111-111111111111',
          localUrl: '/#share=11111111-1111-4111-8111-111111111111',
          cloudSyncState: 'synced',
          cloudSnapshotUpdatedAt: '2026-12-13T10:20:00.000Z',
          cloudSnapshotHash: 'abc',
          cloudSyncError: null,
          updatedAt: '2026-12-13T10:20:00.000Z',
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url === '/api/workbench/share' && method === 'PATCH') {
      return new Response(JSON.stringify({
        session: {
          projectId: 'atlas',
          pageId: null,
          token: '11111111-1111-4111-8111-111111111111',
          title: 'Atlas Field Guide',
          entry: 'index.html',
          revisionId: 4,
          react: false,
          liveEnabled: false,
          relayState: 'offline',
          viewerCount: 0,
          shareUrl: 'https://proto-dsgn-cloud.vercel.app/#share=11111111-1111-4111-8111-111111111111',
          localUrl: '/#share=11111111-1111-4111-8111-111111111111',
          cloudSyncState: 'synced',
          cloudSnapshotUpdatedAt: '2026-12-13T10:20:00.000Z',
          cloudSnapshotHash: 'abc',
          cloudSyncError: null,
          updatedAt: '2026-12-13T10:20:00.000Z',
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.startsWith('/api/workbench/share') && method === 'DELETE') {
      return new Response(JSON.stringify({ revoked: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ error: 'unexpected' }), { status: 404 });
  });

  try {
    render(
      <SharePreview
        mode="local"
        project="atlas"
        projectTitle="Atlas Field Guide"
        revision={4}
        entry="index.html"
        disabled={false}
        files={{ 'index.html': '<html><body>Local v4</body></html>' }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publish v4' }));
    await screen.findByText('Live link and cloud snapshot updated.');
    expect(screen.getByText('Live · 2')).toBeInTheDocument();

    const liveSwitch = screen.getByRole('switch', { name: 'Live session' });
    expect(liveSwitch).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(liveSwitch);
    await screen.findByText('Live session paused. Cloud snapshot stays available.');
    expect(screen.getByRole('switch', { name: 'Live session' })).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Revoke link' }));
    await screen.findByText('Preview link revoked.');
  } finally {
    fetchSpy.mockRestore();
  }
});
