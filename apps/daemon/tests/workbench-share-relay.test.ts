import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORKBENCH_SHARE_EVENTS, workbenchShareRealtimeTopic } from '@open-design/contracts';
import { WorkbenchShareRelay, type ShareRelaySocketLike } from '../src/workbench/share-relay.js';

class FakeRelaySocket implements ShareRelaySocketLike {
  readyState = 0;
  readonly sent: Array<Record<string, unknown>> = [];
  private readonly listeners = new Map<string, Array<(event: { data?: unknown }) => void>>();

  addEventListener(type: 'open' | 'close' | 'error' | 'message', listener: (event: { data?: unknown }) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close', {});
  }

  open(): void {
    this.readyState = 1;
    this.emit('open', {});
  }

  receive(frame: Record<string, unknown>): void {
    this.emit('message', { data: JSON.stringify(frame) });
  }

  private emit(type: string, event: { data?: unknown }): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

describe('WorkbenchShareRelay', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  async function makeDataDir() {
    const dir = await mkdtemp(path.join(tmpdir(), 'proto-share-relay-'));
    dirs.push(dir);
    return dir;
  }

  it('opens an outbound WebSocket relay, tracks viewers, broadcasts snapshots, and syncs cloud fallback', async () => {
    const dataDir = await makeDataDir();
    const sockets: FakeRelaySocket[] = [];
    const cloudCalls: Array<{ url: string; method: string; body?: Record<string, unknown> | undefined }> = [];

    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      cloudCalls.push({ url, method, body });
      if (url.includes('action=live-share') && method === 'POST') {
        return new Response(JSON.stringify({ ok: true, token: body?.token, updatedAt: '2026-12-13T10:15:00.000Z' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('action=live-share') && method === 'DELETE') {
        return new Response(JSON.stringify({ revoked: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'unexpected' }), { status: 404 });
    });

    const relay = new WorkbenchShareRelay(dataDir, {
      defaultCloudOrigin: 'https://proto-dsgn-cloud.vercel.app',
      fetchImpl: fetchMock as unknown as typeof fetch,
      realtimeConfigOverride: { url: 'https://demo.supabase.co', key: 'sb_publishable_test' },
      createWebSocket: () => {
        const sock = new FakeRelaySocket();
        sockets.push(sock);
        return sock;
      },
    });

    const session = await relay.publish({
      projectId: 'atlas',
      title: 'Checkout Flow',
      entry: 'index.html',
      revisionId: 3,
      html: '<html><body><h1>v3</h1></body></html>',
      react: false,
    });

    expect(session.projectId).toBe('atlas');
    expect(session.liveEnabled).toBe(true);
    expect(session.cloudSyncState).toBe('synced');
    expect(session.cloudSnapshotUpdatedAt).toBe('2026-12-13T10:15:00.000Z');
    expect(session.shareUrl).toBe(`https://proto-dsgn-cloud.vercel.app/#share=${encodeURIComponent(session.token)}`);
    expect(sockets).toHaveLength(1);

    const sock = sockets[0]!;
    sock.open();
    const topic = workbenchShareRealtimeTopic(session.token);
    expect(sock.sent.some((frame) => frame.event === 'phx_join' && frame.topic === topic)).toBe(true);

    sock.receive({ topic, event: 'phx_reply', payload: { status: 'ok', response: {} } });
    sock.receive({
      topic,
      event: 'presence_state',
      payload: { host: { metas: [{ role: 'host' }] }, 'viewer-1': { metas: [{ role: 'viewer' }] } },
    });

    const liveSession = await relay.getSession('atlas');
    expect(liveSession?.relayState).toBe('live');
    expect(liveSession?.viewerCount).toBe(1);

    // Guest joins and leaves via presence_diff
    sock.receive({
      topic,
      event: 'presence_diff',
      payload: { joins: { 'viewer-2': { metas: [{ role: 'viewer' }] } }, leaves: {} },
    });
    expect((await relay.getSession('atlas'))?.viewerCount).toBe(2);

    // Guest asks for latest snapshot over broadcast
    const beforeCount = sock.sent.length;
    sock.receive({
      topic,
      event: 'broadcast',
      payload: { event: WORKBENCH_SHARE_EVENTS.requestSnapshot, payload: { token: session.token } },
    });
    await vi.waitFor(() => {
      const broadcasts = sock.sent.slice(beforeCount).filter((frame) => frame.event === 'broadcast');
      expect(broadcasts.some((frame) => (frame.payload as { event?: string })?.event === WORKBENCH_SHARE_EVENTS.snapshot)).toBe(true);
    });

    // Re-publishing identical HTML skips redundant cloud upload
    const postCallsBefore = cloudCalls.filter((c) => c.method === 'POST').length;
    await relay.publish({
      projectId: 'atlas',
      title: 'Checkout Flow',
      entry: 'index.html',
      revisionId: 3,
      html: '<html><body><h1>v3</h1></body></html>',
      react: false,
    });
    expect(cloudCalls.filter((c) => c.method === 'POST')).toHaveLength(postCallsBefore);

    // Pausing live session broadcasts host-offline but keeps the token & local preview readable
    const paused = await relay.toggleLive('atlas', null, false);
    expect(paused?.liveEnabled).toBe(false);
    expect(paused?.relayState).toBe('offline');
    expect(paused?.token).toBe(session.token);
    expect(
      sock.sent.some(
        (frame) => frame.event === 'broadcast' && (frame.payload as { event?: string })?.event === WORKBENCH_SHARE_EVENTS.hostOffline,
      ),
    ).toBe(true);

    const localPreview = await relay.readLocalPreview(session.token);
    expect(localPreview?.title).toBe('Checkout Flow');
    expect(localPreview?.hostOnline).toBe(false);

    // Revoking deletes local snapshot and sends DELETE to cloud
    const revoked = await relay.revoke('atlas');
    expect(revoked).toEqual({ revoked: true });
    expect(await relay.getSession('atlas')).toBeNull();
    expect(await relay.readLocalPreview(session.token)).toBeNull();
    expect(cloudCalls.some((c) => c.method === 'DELETE' && c.url.includes('action=live-share'))).toBe(true);

    relay.close();
  });

  it('stays usable locally when cloud snapshot endpoint is unreachable and persists across restarts', async () => {
    const dataDir = await makeDataDir();
    const failingFetch = vi.fn(async () => {
      throw new Error('network down');
    });

    const relay = new WorkbenchShareRelay(dataDir, {
      fetchImpl: failingFetch as unknown as typeof fetch,
      realtimeConfigOverride: null,
    });

    const session = await relay.publish({
      projectId: 'local-proj',
      title: 'Offline Prototype',
      entry: 'index.html',
      revisionId: 1,
      html: '<html><body>Local only</body></html>',
      react: false,
    });

    expect(session.cloudSyncState).toBe('unavailable');
    expect(session.relayState).toBe('error');
    expect(session.localUrl).toBe(`/#share=${encodeURIComponent(session.token)}`);

    // New relay instance loads persisted record and snapshot from disk
    const restarted = new WorkbenchShareRelay(dataDir, {
      fetchImpl: failingFetch as unknown as typeof fetch,
      realtimeConfigOverride: null,
    });
    const restored = await restarted.getSession('local-proj');
    expect(restored?.token).toBe(session.token);
    const preview = await restarted.readLocalPreview(session.token);
    expect(preview?.html).toBe('<html><body>Local only</body></html>');

    relay.close();
    restarted.close();
  });
});
