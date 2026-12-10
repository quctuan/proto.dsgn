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
