// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WORKBENCH_SHARE_EVENTS } from '@open-design/contracts';
import { ShareViewerLanding, SharedPreviewViewer } from '../../app/_workbench/shared-preview-viewer';

type BroadcastHandler = (msg: { payload: unknown }) => void;
type PresenceHandler = () => void;

const broadcastHandlers = new Map<string, BroadcastHandler>();
const presenceHandlers: PresenceHandler[] = [];
let presenceState: Record<string, unknown[]> = {};
let subscribeCallback: ((status: string) => void) | null = null;
const mockTrack = vi.fn(async () => 'ok');
const mockSend = vi.fn(async () => 'ok');
const mockUnsubscribe = vi.fn(async () => 'ok');

vi.mock('../../src/runtime/workbench-cloud', async (original) => ({
  ...await original<typeof import('../../src/runtime/workbench-cloud')>(),
  cloudWorkbenchEnabled: true,
  cloudConnection: vi.fn(async () => ({
    config: { url: 'https://demo.supabase.co', key: 'sb_publishable_test', aiAvailable: false },
    auth: {
      channel: () => ({
        presenceState: () => presenceState,
        on: (type: string, filter: { event?: string }, cb: BroadcastHandler | PresenceHandler) => {
          if (type === 'broadcast' && filter.event) broadcastHandlers.set(filter.event, cb as BroadcastHandler);
          if (type === 'presence') presenceHandlers.push(cb as PresenceHandler);
        },
        subscribe: (cb: (status: string) => void) => {
          subscribeCallback = cb;
        },
        track: mockTrack,
        send: mockSend,
        unsubscribe: mockUnsubscribe,
      }),
    },
  })),
}));

beforeEach(() => {
  broadcastHandlers.clear();
  presenceHandlers.length = 0;
  presenceState = {};
  subscribeCallback = null;
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('streams live updates while host is online and falls back to last updated snapshot when host goes offline', async () => {
  const token = '22222222-2222-4222-8222-222222222222';
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(
      JSON.stringify({
        title: 'Checkout Flow',
        html: '<html><body><h1>v1 snapshot</h1></body></html>',
        react: false,
        revisionId: 1,
        updatedAt: '2026-12-13T10:30:00.000Z',
        mode: 'live-share',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  );

  render(<SharedPreviewViewer token={token} />);

  const iframe = await screen.findByTitle('Checkout Flow') as HTMLIFrameElement;
  expect(iframe.getAttribute('srcdoc')).toContain('v1 snapshot');
  expect(screen.getByText('v1')).toBeInTheDocument();

  await waitFor(() => expect(subscribeCallback).not.toBeNull());
  act(() => {
    presenceState = { host: [{ role: 'host' }] };
    subscribeCallback?.('SUBSCRIBED');
  });

  await screen.findByText('Live');
  expect(mockTrack).toHaveBeenCalledWith(expect.objectContaining({ role: 'viewer' }));
  expect(mockSend).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'broadcast',
      event: WORKBENCH_SHARE_EVENTS.requestSnapshot,
    }),
  );

  // Host pushes live v2 update
  act(() => {
    broadcastHandlers.get(WORKBENCH_SHARE_EVENTS.snapshot)?.({
      payload: {
        token,
        title: 'Checkout Flow',
        entry: 'index.html',
        revisionId: 2,
        react: false,
        hash: 'hash-v2',
        updatedAt: '2026-12-13T10:35:00.000Z',
        html: '<html><body><h1>v2 live</h1></body></html>',
      },
    });
  });

  expect((screen.getByTitle('Checkout Flow') as HTMLIFrameElement).getAttribute('srcdoc')).toContain('v2 live');
  expect(screen.getByText('v2')).toBeInTheDocument();

  // Host machine turns off -> viewer keeps v2 snapshot and switches badge to Offline · Last updated
  act(() => {
    presenceState = {};
    broadcastHandlers.get(WORKBENCH_SHARE_EVENTS.hostOffline)?.({ payload: { token } });
  });

  await screen.findByText(/Offline · Last updated/);
  expect((screen.getByTitle('Checkout Flow') as HTMLIFrameElement).getAttribute('srcdoc')).toContain('v2 live');

  // Host revokes link -> viewer locks out immediately
  act(() => {
    broadcastHandlers.get(WORKBENCH_SHARE_EVENTS.revoked)?.({ payload: { token } });
  });

  await screen.findByText('This preview link was revoked.');
  expect(screen.queryByTitle('Checkout Flow')).not.toBeInTheDocument();
});

it('renders a viewer-only local launch notice without cloud login when opened without a share token', () => {
  render(<ShareViewerLanding />);
  expect(screen.getByRole('heading', { name: 'Run Proto locally' })).toBeInTheDocument();
  expect(screen.getByText('od open')).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: /email/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /sign in/i })).not.toBeInTheDocument();
});
