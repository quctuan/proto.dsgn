import {
  WORKBENCH_SHARE_EVENTS,
  WORKBENCH_SHARE_INLINE_BROADCAST_BYTES,
  WORKBENCH_SHARE_MAX_HTML_BYTES,
  isWorkbenchShareSecret,
  isWorkbenchShareToken,
  workbenchShareRealtimeTopic,
  type WorkbenchShareBroadcastSnapshot,
  type WorkbenchShareCloudSyncState,
  type WorkbenchSharePreviewPayload,
  type WorkbenchSharePublishRequest,
  type WorkbenchShareRelayState,
  type WorkbenchShareSession,
} from '@open-design/contracts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { WebSocket } from 'undici';

const DEFAULT_CLOUD_ORIGIN = 'https://proto-dsgn-cloud.vercel.app';
const HEARTBEAT_INTERVAL_MS = 25_000;
const RECONNECT_BASE_MS = 2_000;
const RECONNECT_MAX_MS = 30_000;
const CLOUD_TIMEOUT_MS = 12_000;

interface PersistedShareRecord {
  projectId: string;
  pageId: string | null;
  token: string;
  secret: string;
  title: string;
  entry: string;
  revisionId: number;
  react: boolean;
  liveEnabled: boolean;
  cloudOrigin: string;
  hash: string;
  cloudSnapshotUpdatedAt: string | null;
  cloudSnapshotHash: string | null;
  updatedAt: string;
}

interface RealtimeConfig {
  url: string;
  key: string;
}

interface ShareRuntimeState {
  relayState: WorkbenchShareRelayState;
  viewers: Set<string>;
  cloudSyncState: WorkbenchShareCloudSyncState;
  cloudSyncError: string | null;
  htmlCache?: string;
}

export interface ShareRelaySocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open' | 'close' | 'error' | 'message', listener: (event: { data?: unknown }) => void): void;
}

export interface WorkbenchShareRelayOptions {
  defaultCloudOrigin?: string;
  fetchImpl?: typeof fetch;
  createWebSocket?: (url: string) => ShareRelaySocketLike;
  realtimeConfigOverride?: RealtimeConfig | null;
}

function isAllowedOrigin(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return true;
    return parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  } catch {
    return false;
  }
}

function shareScopeKey(projectId: string, pageId?: string | null): string {
  return `${projectId}::${pageId ?? ''}`;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function generateHostSecret(): string {
  return randomBytes(32).toString('base64url');
}

function countNonHostPresence(payload: Record<string, unknown>, current: Set<string>, isDiff: boolean): Set<string> {
  const next = isDiff ? new Set(current) : new Set<string>();
  if (isDiff) {
    const joins = payload.joins;
    if (joins && typeof joins === 'object') {
      for (const key of Object.keys(joins as Record<string, unknown>)) {
        if (key !== 'host') next.add(key);
      }
    }
    const leaves = payload.leaves;
    if (leaves && typeof leaves === 'object') {
      for (const key of Object.keys(leaves as Record<string, unknown>)) {
        next.delete(key);
      }
    }
    return next;
  }
  for (const key of Object.keys(payload)) {
    if (key !== 'host') next.add(key);
  }
  return next;
}

class SupabaseShareSocket {
  private ws: ShareRelaySocketLike | null = null;
  private refCounter = 1;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = RECONNECT_BASE_MS;
  private closed = false;
  private readonly tokens = new Set<string>();
  private readonly joinedTopics = new Set<string>();

  constructor(
    private readonly config: RealtimeConfig,
    private readonly createWebSocket: (url: string) => ShareRelaySocketLike,
    private readonly hooks: {
      onStateChange: (token: string, state: WorkbenchShareRelayState) => void;
      onPresenceChange: (token: string, payload: Record<string, unknown>, isDiff: boolean) => void;
      onSnapshotRequested: (token: string) => Promise<void>;
      getPresenceMeta: (token: string) => Record<string, unknown> | null;
      getBroadcastPayload: (token: string) => Promise<WorkbenchShareBroadcastSnapshot | null>;
    },
  ) {}

  watchToken(token: string): void {
    this.tokens.add(token);
    const topic = workbenchShareRealtimeTopic(token);
    if (this.ws && this.ws.readyState === 1) {
      if (!this.joinedTopics.has(topic)) {
        this.hooks.onStateChange(token, 'connecting');
        this.joinTopic(topic);
      }
      return;
    }
    this.hooks.onStateChange(token, 'connecting');
    this.ensureConnected();
  }

  unwatchToken(token: string, event: 'offline' | 'revoked'): void {
    const topic = workbenchShareRealtimeTopic(token);
    if (this.ws && this.ws.readyState === 1 && this.joinedTopics.has(topic)) {
      this.sendBroadcast(
        topic,
        event === 'revoked' ? WORKBENCH_SHARE_EVENTS.revoked : WORKBENCH_SHARE_EVENTS.hostOffline,
        { token, updatedAt: new Date().toISOString() },
      );
      this.sendRaw({ topic, event: 'phx_leave', payload: {}, ref: this.nextRef() });
    }
    this.tokens.delete(token);
    this.joinedTopics.delete(topic);
    this.hooks.onStateChange(token, 'offline');
    if (this.tokens.size === 0) {
      this.disconnectSocketOnly();
    }
  }

  broadcastSnapshot(token: string, payload: WorkbenchShareBroadcastSnapshot): void {
    const topic = workbenchShareRealtimeTopic(token);
    if (!this.ws || this.ws.readyState !== 1 || !this.joinedTopics.has(topic)) return;
    this.sendBroadcast(topic, WORKBENCH_SHARE_EVENTS.snapshot, payload as unknown as Record<string, unknown>);
    const meta = this.hooks.getPresenceMeta(token);
    if (meta) {
      this.sendRaw({
        topic,
        event: 'presence',
        payload: { type: 'presence', event: 'track', payload: meta },
        ref: this.nextRef(),
      });
    }
  }

  close(): void {
    this.closed = true;
    for (const token of Array.from(this.tokens)) {
      const topic = workbenchShareRealtimeTopic(token);
      if (this.ws && this.ws.readyState === 1 && this.joinedTopics.has(topic)) {
        this.sendBroadcast(topic, WORKBENCH_SHARE_EVENTS.hostOffline, {
          token,
          updatedAt: new Date().toISOString(),
        });
      }
    }
    this.tokens.clear();
    this.disconnectSocketOnly();
  }

  private disconnectSocketOnly(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.joinedTopics.clear();
    try {
      this.ws?.close();
    } catch {
      // ignore close errors
    }
    this.ws = null;
  }

  private nextRef(): string {
    const ref = String(this.refCounter);
    this.refCounter += 1;
    return ref;
  }

  private ensureConnected(): void {
    if (this.closed || this.tokens.size === 0) return;
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;

    const wsBase = this.config.url.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
    const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(this.config.key)}&vsn=1.0.0`;

    let socket: ShareRelaySocketLike;
    try {
      socket = this.createWebSocket(wsUrl);
    } catch {
      for (const token of this.tokens) this.hooks.onStateChange(token, 'error');
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;

    socket.addEventListener('open', () => {
      if (this.ws !== socket || this.closed) return;
      this.reconnectDelay = RECONNECT_BASE_MS;
      this.joinedTopics.clear();
      this.startHeartbeat();
      for (const token of this.tokens) {
        this.joinTopic(workbenchShareRealtimeTopic(token));
      }
    });

    socket.addEventListener('message', (event) => {
      if (this.ws !== socket || this.closed) return;
      try {
        const raw = typeof event.data === 'string' ? event.data : String(event.data ?? '');
        const msg = JSON.parse(raw) as {
          topic?: string;
          event?: string;
          payload?: Record<string, unknown>;
        };
        const topic = typeof msg.topic === 'string' ? msg.topic : '';
        const token = topic.startsWith('realtime:proto:share:') ? topic.slice('realtime:proto:share:'.length) : '';
        if (!token) return;

        if (msg.event === 'phx_reply' && msg.payload?.status === 'ok') {
          const alreadyJoined = this.joinedTopics.has(topic);
          this.joinedTopics.add(topic);
          this.hooks.onStateChange(token, 'live');
          if (!alreadyJoined) {
            const meta = this.hooks.getPresenceMeta(token);
            if (meta) {
              this.sendRaw({
                topic,
                event: 'presence',
                payload: { type: 'presence', event: 'track', payload: meta },
                ref: this.nextRef(),
              });
            }
            void this.hooks.getBroadcastPayload(token).then((snapshot) => {
              if (snapshot) this.broadcastSnapshot(token, snapshot);
            });
          }
          return;
        }

        if (msg.event === 'presence_state' && msg.payload) {
          this.hooks.onPresenceChange(token, msg.payload, false);
          return;
        }

        if (msg.event === 'presence_diff' && msg.payload) {
          this.hooks.onPresenceChange(token, msg.payload, true);
          return;
        }

        if (msg.event === 'broadcast' && msg.payload) {
          const innerEvent = typeof msg.payload.event === 'string' ? msg.payload.event : '';
          if (innerEvent === WORKBENCH_SHARE_EVENTS.requestSnapshot) {
            void this.hooks.onSnapshotRequested(token);
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    const handleDisconnect = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.joinedTopics.clear();
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      if (!this.closed && this.tokens.size > 0) {
        for (const token of this.tokens) this.hooks.onStateChange(token, 'connecting');
        this.scheduleReconnect();
      }
    };

    socket.addEventListener('close', handleDisconnect);
    socket.addEventListener('error', handleDisconnect);
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (!this.ws || this.ws.readyState !== 1) return;
      this.sendRaw({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: this.nextRef() });
    }, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();
  }

  private scheduleReconnect(): void {
    if (this.closed || this.tokens.size === 0 || this.reconnectTimer) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, RECONNECT_MAX_MS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.ensureConnected();
    }, delay);
    this.reconnectTimer.unref?.();
  }

  private joinTopic(topic: string): void {
    this.sendRaw({
      topic,
      event: 'phx_join',
      payload: {
        config: {
          broadcast: { self: false, ack: false },
          presence: { key: 'host' },
        },
      },
      ref: this.nextRef(),
    });
  }

  private sendRaw(frame: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== 1) return;
    try {
      this.ws.send(JSON.stringify(frame));
    } catch {
      // ignore closing socket errors
    }
  }

  private sendBroadcast(topic: string, event: string, payload: Record<string, unknown>): void {
    this.sendRaw({
      topic,
      event: 'broadcast',
      payload: { type: 'broadcast', event, payload },
      ref: this.nextRef(),
    });
  }
}

export class WorkbenchShareRelay {
  private readonly rootDir: string;
  private readonly storePath: string;
  private readonly snapshotsDir: string;
  private readonly defaultCloudOrigin: string;
  private readonly fetchImpl: typeof fetch;
  private readonly createWebSocket: (url: string) => ShareRelaySocketLike;
  private readonly realtimeConfigOverride: RealtimeConfig | null | undefined;

  private readonly records = new Map<string, PersistedShareRecord>();
  private readonly tokenToScope = new Map<string, string>();
  private readonly runtime = new Map<string, ShareRuntimeState>();
  private readonly sockets = new Map<string, SupabaseShareSocket>();
  private readonly realtimeConfigs = new Map<string, Promise<RealtimeConfig | null>>();
  private writeQueue: Promise<void> = Promise.resolve();
  private loaded = false;

  constructor(dataDir: string, options: WorkbenchShareRelayOptions = {}) {
    this.rootDir = path.join(dataDir, 'workbench', 'shares');
    this.storePath = path.join(this.rootDir, 'shares.json');
    this.snapshotsDir = path.join(this.rootDir, 'snapshots');
    const configured = options.defaultCloudOrigin ?? process.env.OD_WORKBENCH_CLOUD_ORIGIN ?? DEFAULT_CLOUD_ORIGIN;
    this.defaultCloudOrigin = isAllowedOrigin(configured) ? configured.replace(/\/+$/, '') : DEFAULT_CLOUD_ORIGIN;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.createWebSocket = options.createWebSocket ?? ((url) => new WebSocket(url) as unknown as ShareRelaySocketLike);
    this.realtimeConfigOverride = options.realtimeConfigOverride;
  }

  async start(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await readFile(this.storePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const record = item as Partial<PersistedShareRecord>;
        if (
          typeof record.projectId !== 'string' ||
          !isWorkbenchShareToken(record.token) ||
          !isWorkbenchShareSecret(record.secret) ||
          typeof record.title !== 'string' ||
          typeof record.entry !== 'string' ||
          typeof record.revisionId !== 'number' ||
          typeof record.react !== 'boolean'
        ) {
          continue;
        }
        const normalized: PersistedShareRecord = {
          projectId: record.projectId,
          pageId: typeof record.pageId === 'string' ? record.pageId : null,
          token: record.token,
          secret: record.secret,
          title: record.title,
          entry: record.entry,
          revisionId: record.revisionId,
          react: record.react,
          liveEnabled: Boolean(record.liveEnabled),
          cloudOrigin: typeof record.cloudOrigin === 'string' && isAllowedOrigin(record.cloudOrigin)
            ? record.cloudOrigin.replace(/\/+$/, '')
            : this.defaultCloudOrigin,
          hash: typeof record.hash === 'string' ? record.hash : '',
          cloudSnapshotUpdatedAt: typeof record.cloudSnapshotUpdatedAt === 'string' ? record.cloudSnapshotUpdatedAt : null,
          cloudSnapshotHash: typeof record.cloudSnapshotHash === 'string' ? record.cloudSnapshotHash : null,
          updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date().toISOString(),
        };
        const scope = shareScopeKey(normalized.projectId, normalized.pageId);
        this.records.set(scope, normalized);
        this.tokenToScope.set(normalized.token, scope);
        this.runtime.set(scope, {
          relayState: normalized.liveEnabled ? 'connecting' : 'offline',
          viewers: new Set(),
          cloudSyncState: normalized.cloudSnapshotUpdatedAt ? 'synced' : 'idle',
          cloudSyncError: null,
        });
        if (normalized.liveEnabled) {
          void this.attachRelay(normalized);
        }
      }
    } catch {
      // Fresh data directory: no persisted shares yet.
    }
  }

  async getSession(projectId: string, pageId?: string | null): Promise<WorkbenchShareSession | null> {
    await this.start();
    const scope = shareScopeKey(projectId, pageId);
    const record = this.records.get(scope);
    if (!record) return null;
    return this.toSession(record);
  }

  async listSessions(): Promise<WorkbenchShareSession[]> {
    await this.start();
    return Array.from(this.records.values()).map((record) => this.toSession(record));
  }

  async publish(input: WorkbenchSharePublishRequest): Promise<WorkbenchShareSession> {
    await this.start();
    if (!input.html || Buffer.byteLength(input.html) > WORKBENCH_SHARE_MAX_HTML_BYTES) {
      throw new Error('Published preview exceeds the 1.7 MB limit.');
    }

    const scope = shareScopeKey(input.projectId, input.pageId);
    const existing = this.records.get(scope);
    const now = new Date().toISOString();
    const hash = sha256Hex(input.html);
    const cloudOrigin = input.cloudOrigin && isAllowedOrigin(input.cloudOrigin)
      ? input.cloudOrigin.replace(/\/+$/, '')
      : existing?.cloudOrigin ?? this.defaultCloudOrigin;

    const record: PersistedShareRecord = {
      projectId: input.projectId,
      pageId: input.pageId ?? null,
      token: existing?.token ?? randomUUID(),
      secret: existing?.secret ?? generateHostSecret(),
      title: input.title.trim() || 'Untitled prototype',
      entry: input.entry,
      revisionId: input.revisionId,
      react: input.react,
      liveEnabled: input.liveEnabled ?? existing?.liveEnabled ?? true,
      cloudOrigin,
      hash,
      cloudSnapshotUpdatedAt: existing?.cloudSnapshotUpdatedAt ?? null,
      cloudSnapshotHash: existing?.cloudSnapshotHash ?? null,
      updatedAt: now,
    };

    const state = this.ensureRuntime(scope);
    state.htmlCache = input.html;
    this.records.set(scope, record);
    this.tokenToScope.set(record.token, scope);

    await this.enqueueWrite(async () => {
      await this.writeSnapshotFile(record.token, input.html);
      await this.persistRecords();
    });

    if (record.liveEnabled) {
      await this.attachRelay(record);
      const socket = await this.getSocketForOrigin(record.cloudOrigin);
      if (socket) {
        socket.broadcastSnapshot(record.token, this.buildBroadcastPayload(record, input.html));
      }
    }

    if (record.cloudSnapshotHash !== hash) {
      await this.syncCloudSnapshot(record, input.html);
    }

    return this.toSession(record);
  }

  async toggleLive(projectId: string, pageId: string | null | undefined, liveEnabled: boolean): Promise<WorkbenchShareSession | null> {
    await this.start();
    const scope = shareScopeKey(projectId, pageId);
    const record = this.records.get(scope);
    if (!record) return null;

    record.liveEnabled = liveEnabled;
    record.updatedAt = new Date().toISOString();
    await this.enqueueWrite(() => this.persistRecords());

    const socket = await this.getSocketForOrigin(record.cloudOrigin);
    if (liveEnabled) {
      await this.attachRelay(record);
      const html = await this.readSnapshotHtml(record.token);
      if (socket && html) {
        socket.broadcastSnapshot(record.token, this.buildBroadcastPayload(record, html));
      }
    } else {
      socket?.unwatchToken(record.token, 'offline');
      const state = this.ensureRuntime(scope);
      state.relayState = 'offline';
      state.viewers.clear();
    }

    return this.toSession(record);
  }

  async revoke(projectId: string, pageId?: string | null): Promise<{ revoked: boolean }> {
    await this.start();
    const scope = shareScopeKey(projectId, pageId);
    const record = this.records.get(scope);
    if (!record) return { revoked: false };

    const socket = await this.getSocketForOrigin(record.cloudOrigin);
    socket?.unwatchToken(record.token, 'revoked');

    this.records.delete(scope);
    this.tokenToScope.delete(record.token);
    this.runtime.delete(scope);

    await this.enqueueWrite(async () => {
      await rm(this.snapshotPath(record.token), { force: true });
      await this.persistRecords();
    });

    await this.revokeCloudSnapshot(record).catch(() => {
      // Cloud cleanup is best-effort when offline.
    });

    return { revoked: true };
  }

  async readLocalPreview(token: string): Promise<WorkbenchSharePreviewPayload | null> {
    await this.start();
    if (!isWorkbenchShareToken(token)) return null;
    const scope = this.tokenToScope.get(token);
    if (!scope) return null;
    const record = this.records.get(scope);
    if (!record) return null;
    const html = await this.readSnapshotHtml(token);
    if (!html) return null;
    const state = this.ensureRuntime(scope);
    return {
      title: record.title,
      html,
      react: record.react,
      revisionId: record.revisionId,
      entry: record.entry,
      hash: record.hash,
      updatedAt: record.updatedAt,
      mode: 'live-share',
      hostOnline: record.liveEnabled && state.relayState !== 'offline',
    };
  }

  close(): void {
    for (const socket of this.sockets.values()) {
      socket.close();
    }
    this.sockets.clear();
  }

  private ensureRuntime(scope: string): ShareRuntimeState {
    let state = this.runtime.get(scope);
    if (!state) {
      state = {
        relayState: 'offline',
        viewers: new Set(),
        cloudSyncState: 'idle',
        cloudSyncError: null,
      };
      this.runtime.set(scope, state);
    }
    return state;
  }

  private toSession(record: PersistedShareRecord): WorkbenchShareSession {
    const scope = shareScopeKey(record.projectId, record.pageId);
    const state = this.ensureRuntime(scope);
    const encoded = encodeURIComponent(record.token);
    return {
      projectId: record.projectId,
      pageId: record.pageId,
      token: record.token,
      title: record.title,
      entry: record.entry,
      revisionId: record.revisionId,
      react: record.react,
      liveEnabled: record.liveEnabled,
      relayState: record.liveEnabled ? state.relayState : 'offline',
      viewerCount: record.liveEnabled ? state.viewers.size : 0,
      shareUrl: `${record.cloudOrigin}/#share=${encoded}`,
      localUrl: `/#share=${encoded}`,
      cloudSyncState: state.cloudSyncState,
      cloudSnapshotUpdatedAt: record.cloudSnapshotUpdatedAt,
      cloudSnapshotHash: record.cloudSnapshotHash,
      cloudSyncError: state.cloudSyncError,
      updatedAt: record.updatedAt,
    };
  }

  private buildBroadcastPayload(record: PersistedShareRecord, html: string): WorkbenchShareBroadcastSnapshot {
    const inline = Buffer.byteLength(html) <= WORKBENCH_SHARE_INLINE_BROADCAST_BYTES;
    return {
      token: record.token,
      title: record.title,
      entry: record.entry,
      revisionId: record.revisionId,
      react: record.react,
      hash: record.hash,
      updatedAt: record.updatedAt,
      ...(inline ? { html } : { fetchRequired: true }),
    };
  }

  private async attachRelay(record: PersistedShareRecord): Promise<void> {
    const scope = shareScopeKey(record.projectId, record.pageId);
    const state = this.ensureRuntime(scope);
    const socket = await this.getSocketForOrigin(record.cloudOrigin);
    if (!socket) {
      state.relayState = 'error';
      return;
    }
    socket.watchToken(record.token);
  }

  private async getSocketForOrigin(origin: string): Promise<SupabaseShareSocket | null> {
    const config = await this.resolveRealtimeConfig(origin);
    if (!config) return null;
    const key = `${config.url}::${config.key}`;
    const existing = this.sockets.get(key);
    if (existing) return existing;

    const created = new SupabaseShareSocket(config, this.createWebSocket, {
      onStateChange: (token, nextState) => {
        const scope = this.tokenToScope.get(token);
        if (!scope) return;
        const state = this.ensureRuntime(scope);
        state.relayState = nextState;
        if (nextState === 'offline') state.viewers.clear();
      },
      onPresenceChange: (token, payload, isDiff) => {
        const scope = this.tokenToScope.get(token);
        if (!scope) return;
        const state = this.ensureRuntime(scope);
        state.viewers = countNonHostPresence(payload, state.viewers, isDiff);
      },
      onSnapshotRequested: async (token) => {
        const scope = this.tokenToScope.get(token);
        if (!scope) return;
        const record = this.records.get(scope);
        if (!record || !record.liveEnabled) return;
        const html = await this.readSnapshotHtml(token);
        if (!html) return;
        created.broadcastSnapshot(token, this.buildBroadcastPayload(record, html));
      },
      getPresenceMeta: (token) => {
        const scope = this.tokenToScope.get(token);
        const record = scope ? this.records.get(scope) : undefined;
        if (!record) return null;
        return {
          role: 'host',
          revisionId: record.revisionId,
          updatedAt: record.updatedAt,
        };
      },
      getBroadcastPayload: async (token) => {
        const scope = this.tokenToScope.get(token);
        const record = scope ? this.records.get(scope) : undefined;
        if (!record || !record.liveEnabled) return null;
        const html = await this.readSnapshotHtml(token);
        if (!html) return null;
        return this.buildBroadcastPayload(record, html);
      },
    });
    this.sockets.set(key, created);
    return created;
  }

  private resolveRealtimeConfig(origin: string): Promise<RealtimeConfig | null> {
    if (this.realtimeConfigOverride !== undefined) {
      return Promise.resolve(this.realtimeConfigOverride);
    }
    const envUrl = process.env.SUPABASE_URL;
    const envKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY;
    if (envUrl && envKey && isAllowedOrigin(envUrl)) {
      return Promise.resolve({ url: envUrl.replace(/\/+$/, ''), key: envKey.trim() });
    }
    const existing = this.realtimeConfigs.get(origin);
    if (existing) return existing;

    const pending = (async (): Promise<RealtimeConfig | null> => {
      try {
        const response = await this.fetchImpl(`${origin}/api/workbench-cloud?action=config`, {
          headers: { 'Cache-Control': 'no-store' },
          signal: AbortSignal.timeout(8_000),
        });
        if (!response.ok) return null;
        const payload = (await response.json()) as { url?: unknown; key?: unknown };
        if (typeof payload.url !== 'string' || typeof payload.key !== 'string' || !payload.key.trim() || !isAllowedOrigin(payload.url)) {
          return null;
        }
        return { url: payload.url.replace(/\/+$/, ''), key: payload.key.trim() };
      } catch {
        this.realtimeConfigs.delete(origin);
        return null;
      }
    })();
    this.realtimeConfigs.set(origin, pending);
    return pending;
  }

  private async syncCloudSnapshot(record: PersistedShareRecord, html: string): Promise<void> {
    const scope = shareScopeKey(record.projectId, record.pageId);
    const state = this.ensureRuntime(scope);
    state.cloudSyncState = 'syncing';
    state.cloudSyncError = null;

    try {
      const response = await this.fetchImpl(`${record.cloudOrigin}/api/workbench-cloud?action=live-share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        body: JSON.stringify({
          token: record.token,
          secret: record.secret,
          title: record.title,
          entry: record.entry,
          revisionId: record.revisionId,
          html,
          react: record.react,
          hash: record.hash,
          updatedAt: record.updatedAt,
        }),
        signal: AbortSignal.timeout(CLOUD_TIMEOUT_MS),
      });
      if (!response.ok) {
        const detail = (await response.json().catch(() => null)) as { error?: string } | null;
        state.cloudSyncState = response.status === 404 || response.status === 503 ? 'unavailable' : 'error';
        state.cloudSyncError = detail?.error ?? `Cloud snapshot returned HTTP ${response.status}.`;
        return;
      }
      const result = (await response.json().catch(() => null)) as { updatedAt?: string } | null;
      record.cloudSnapshotUpdatedAt = typeof result?.updatedAt === 'string' ? result.updatedAt : new Date().toISOString();
      record.cloudSnapshotHash = record.hash;
      state.cloudSyncState = 'synced';
      state.cloudSyncError = null;
      await this.enqueueWrite(() => this.persistRecords());
    } catch (error) {
      state.cloudSyncState = 'unavailable';
      state.cloudSyncError = error instanceof Error ? error.message : 'Cloud snapshot is offline.';
    }
  }

  private async revokeCloudSnapshot(record: PersistedShareRecord): Promise<void> {
    await this.fetchImpl(`${record.cloudOrigin}/api/workbench-cloud?action=live-share`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify({ token: record.token, secret: record.secret }),
      signal: AbortSignal.timeout(CLOUD_TIMEOUT_MS),
    });
  }

  private snapshotPath(token: string): string {
    return path.join(this.snapshotsDir, `${token}.html`);
  }

  private async readSnapshotHtml(token: string): Promise<string | null> {
    const scope = this.tokenToScope.get(token);
    const cached = scope ? this.runtime.get(scope)?.htmlCache : undefined;
    if (cached !== undefined) return cached;
    try {
      const html = await readFile(this.snapshotPath(token), 'utf8');
      if (scope) this.ensureRuntime(scope).htmlCache = html;
      return html;
    } catch {
      return null;
    }
  }

  private enqueueWrite<T>(work: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.catch(() => {}).then(work);
    this.writeQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async writeSnapshotFile(token: string, html: string): Promise<void> {
    await mkdir(this.snapshotsDir, { recursive: true, mode: 0o700 });
    const target = this.snapshotPath(token);
    const tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, html, { mode: 0o600, flag: 'wx' });
    try {
      await rename(tmp, target);
    } finally {
      await rm(tmp, { force: true });
    }
  }

  private async persistRecords(): Promise<void> {
    await mkdir(this.rootDir, { recursive: true, mode: 0o700 });
    const tmp = path.join(this.rootDir, `${randomUUID()}.tmp`);
    const payload = JSON.stringify(Array.from(this.records.values()), null, 2) + '\n';
    await writeFile(tmp, payload, { mode: 0o600, flag: 'wx' });
    try {
      await rename(tmp, this.storePath);
    } finally {
      await rm(tmp, { force: true });
    }
  }
}
