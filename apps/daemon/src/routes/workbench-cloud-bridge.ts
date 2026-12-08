import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { WebSocket } from 'undici';

export type BridgeProviderId = 'codex' | 'claude' | 'antigravity';

export interface BridgeProviderStatus {
  installed: boolean;
  connected: boolean;
}

export interface BridgeProvidersSnapshot {
  codex: BridgeProviderStatus;
  claude: BridgeProviderStatus;
  antigravity: BridgeProviderStatus;
}

export interface BridgeModelOption {
  id: string;
  label: string;
  enabled?: boolean;
  default?: boolean;
  reasoningOptions?: Array<{ id: string; label: string; enabled?: boolean }>;
  serviceTierOptions?: Array<{ id: string; label: string; enabled?: boolean }>;
}

export interface BridgeAgentInfo {
  id: BridgeProviderId;
  name: string;
  bin: string;
  available: boolean;
  authStatus?: 'ok' | 'missing' | 'unknown';
  models: BridgeModelOption[];
  reasoningOptions?: Array<{ id: string; label: string; enabled?: boolean }>;
}

export interface BridgeLoginResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
}

export interface BridgeAttachmentPayload {
  name: string;
  mimeType?: string;
  text?: string;
  base64?: string;
}

export interface BridgeRunRequest {
  runId: string;
  agentId: BridgeProviderId;
  mode: 'Build' | 'Ask' | 'Plan';
  prompt: string;
  model?: string | null;
  reasoning?: string | null;
  serviceTier?: string | null;
  files: Record<string, string>;
  attachments?: BridgeAttachmentPayload[] | undefined;
}

export interface BridgeRunResult {
  ok: boolean;
  status: 'succeeded' | 'failed' | 'canceled';
  text: string;
  files: Record<string, string>;
  error?: string | undefined;
}

export interface BridgeHandlers {
  getProviders: () => Promise<BridgeProvidersSnapshot>;
  getAgents?: () => Promise<BridgeAgentInfo[]>;
  startLogin: (provider: BridgeProviderId) => Promise<BridgeLoginResult>;
}

interface PairedChannelRecord {
  channel: string;
  origin: string;
  supabaseUrl: string;
  supabaseKey: string;
  pairedAt: string;
}

interface RealtimeConfig {
  url: string;
  key: string;
}

const CHANNEL_RE = /^[a-zA-Z0-9_-]{24,128}$/;
const MAX_PAIRED_CHANNELS = 8;
const HEARTBEAT_INTERVAL_MS = 25_000;
const RECONNECT_BASE_MS = 2_000;
const RECONNECT_MAX_MS = 30_000;

export function isValidBridgeChannel(value: unknown): value is string {
  return typeof value === 'string' && CHANNEL_RE.test(value);
}

function isAllowedSupabaseUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function fetchCloudRealtimeConfig(origin: string): Promise<RealtimeConfig> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(`${origin.replace(/\/+$/, '')}/api/workbench-cloud?action=config`, {
      headers: { 'Cache-Control': 'no-store' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Cloud config returned HTTP ${response.status}`);
    }
    const payload = (await response.json()) as { url?: unknown; key?: unknown };
    if (
      typeof payload.url !== 'string' ||
      typeof payload.key !== 'string' ||
      !payload.key.trim() ||
      !isAllowedSupabaseUrl(payload.url)
    ) {
      throw new Error('Cloud config is missing a valid Supabase Realtime endpoint.');
    }
    return { url: payload.url.replace(/\/+$/, ''), key: payload.key.trim() };
  } finally {
    clearTimeout(timer);
  }
}

class SupabaseRelayConnection {
  private ws: WebSocket | null = null;
  private refCounter = 1;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = RECONNECT_BASE_MS;
  private closed = false;
  private readonly channels = new Set<string>();
  private readonly joinedTopics = new Set<string>();
  private readonly joinWaiters = new Map<string, Array<() => void>>();

  constructor(
    private readonly supabaseUrl: string,
    private readonly supabaseKey: string,
    private readonly handlers: BridgeHandlers,
  ) {}

  addChannel(channel: string): Promise<void> {
    this.channels.add(channel);
    const topic = `realtime:proto:bridge:${channel}`;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (this.joinedTopics.has(topic)) return Promise.resolve();
      return this.joinTopic(topic);
    }
    this.ensureConnected();
    return this.waitForJoin(topic, 6_000);
  }

  broadcastStatus(
    channel: string,
    providers: BridgeProvidersSnapshot,
    agents?: BridgeAgentInfo[],
    requestId?: string,
  ): void {
    const topic = `realtime:proto:bridge:${channel}`;
    this.sendBroadcast(topic, 'bridge:status', {
      ...(requestId ? { requestId } : {}),
      ok: true,
      bridge: 'proto-local',
      version: '0.25.1',
      providers,
      ...(agents ? { agents } : {}),
    });
  }

  close(): void {
    this.closed = true;
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.heartbeatTimer = null;
    this.reconnectTimer = null;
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
    if (this.closed || this.channels.size === 0) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const wsBase = this.supabaseUrl.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
    const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(this.supabaseKey)}&vsn=1.0.0`;

    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;

    socket.addEventListener('open', () => {
      if (this.ws !== socket || this.closed) return;
      this.reconnectDelay = RECONNECT_BASE_MS;
      this.joinedTopics.clear();
      this.startHeartbeat();
      for (const channel of this.channels) {
        void this.joinTopic(`realtime:proto:bridge:${channel}`);
      }
    });

    socket.addEventListener('message', (event) => {
      if (this.ws !== socket || this.closed) return;
      try {
        const raw = typeof event.data === 'string' ? event.data : String(event.data);
        const msg = JSON.parse(raw) as {
          topic?: string;
          event?: string;
          payload?: Record<string, unknown>;
        };
        if (msg.event === 'phx_reply' && msg.topic && msg.payload?.status === 'ok') {
          this.joinedTopics.add(msg.topic);
          const waiters = this.joinWaiters.get(msg.topic);
          if (waiters) {
            this.joinWaiters.delete(msg.topic);
            for (const resolve of waiters) resolve();
          }
          return;
        }
        if (msg.event === 'broadcast' && msg.topic && msg.payload) {
          void this.handleBroadcast(msg.topic, msg.payload);
        }
      } catch {
        // ignore malformed frames
      }
    });

    const handleDisconnect = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.joinedTopics.clear();
      this.stopHeartbeat();
      this.scheduleReconnect();
    };

    socket.addEventListener('close', handleDisconnect);
    socket.addEventListener('error', handleDisconnect);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      this.sendRaw({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: this.nextRef() });
    }, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.channels.size === 0 || this.reconnectTimer) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, RECONNECT_MAX_MS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.ensureConnected();
    }, delay);
    this.reconnectTimer.unref?.();
  }

  private waitForJoin(topic: string, timeoutMs: number): Promise<void> {
    if (this.joinedTopics.has(topic)) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const list = this.joinWaiters.get(topic);
        if (list) {
          const next = list.filter((fn) => fn !== done);
          if (next.length > 0) this.joinWaiters.set(topic, next);
          else this.joinWaiters.delete(topic);
        }
        resolve();
      }, timeoutMs);
      timer.unref?.();
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      const existing = this.joinWaiters.get(topic) ?? [];
      existing.push(done);
      this.joinWaiters.set(topic, existing);
    });
  }

  private joinTopic(topic: string): Promise<void> {
    this.sendRaw({
      topic,
      event: 'phx_join',
      payload: { config: { broadcast: { self: false, ack: false } } },
      ref: this.nextRef(),
    });
    return this.waitForJoin(topic, 5_000);
  }

  private sendRaw(frame: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(frame));
    } catch {
      // ignore send errors on closing socket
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

  private async handleBroadcast(topic: string, outer: Record<string, unknown>): Promise<void> {
    const event = typeof outer.event === 'string' ? outer.event : '';
    const inner = (outer.payload && typeof outer.payload === 'object' ? outer.payload : {}) as Record<string, unknown>;
    const requestId = typeof inner.requestId === 'string' ? inner.requestId : undefined;

    if (event === 'bridge:ping') {
      const [providers, agents] = await Promise.all([
        this.handlers.getProviders(),
        this.handlers.getAgents ? this.handlers.getAgents().catch(() => undefined) : Promise.resolve(undefined),
      ]);
      this.sendBroadcast(topic, 'bridge:status', {
        ...(requestId ? { requestId } : {}),
        ok: true,
        bridge: 'proto-local',
        version: '0.25.1',
        providers,
        ...(agents ? { agents } : {}),
      });
      return;
    }

    if (event === 'bridge:agents') {
      const agents = this.handlers.getAgents ? await this.handlers.getAgents().catch(() => []) : [];
      this.sendBroadcast(topic, 'bridge:agents-result', {
        ...(requestId ? { requestId } : {}),
        ok: true,
        agents,
      });
      return;
    }

    if (event === 'bridge:login') {
      const provider = inner.provider;
      if (provider !== 'codex' && provider !== 'claude' && provider !== 'antigravity') return;
      const result = await this.handlers.startLogin(provider);
      this.sendBroadcast(topic, 'bridge:login-result', {
        ...(requestId ? { requestId } : {}),
        provider,
        ok: result.ok,
        status: result.status,
        data: result.data,
      });
    }
  }
}

export class WorkbenchCloudBridge {
  private readonly storePath: string;
  private readonly connections = new Map<string, SupabaseRelayConnection>();
  private records: PairedChannelRecord[] = [];
  private loaded = false;

  constructor(
    dataDir: string,
    private readonly handlers: BridgeHandlers,
  ) {
    this.storePath = path.join(dataDir, 'workbench', 'cloud-bridge.json');
  }

  async start(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await readFile(this.storePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;
      this.records = parsed.filter(
        (entry): entry is PairedChannelRecord =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          isValidBridgeChannel((entry as PairedChannelRecord).channel) &&
          typeof (entry as PairedChannelRecord).origin === 'string' &&
          typeof (entry as PairedChannelRecord).supabaseUrl === 'string' &&
          typeof (entry as PairedChannelRecord).supabaseKey === 'string',
      );
      for (const record of this.records) {
        const conn = this.getOrCreateConnection(record.supabaseUrl, record.supabaseKey);
        void conn.addChannel(record.channel);
      }
    } catch {
      // No saved pairings yet — start cleanly.
    }
  }

  async pair(options: { channel: string; origin: string }): Promise<BridgeProvidersSnapshot> {
    await this.start();
    const config = await fetchCloudRealtimeConfig(options.origin);
    const nextRecord: PairedChannelRecord = {
      channel: options.channel,
      origin: options.origin,
      supabaseUrl: config.url,
      supabaseKey: config.key,
      pairedAt: new Date().toISOString(),
    };

    this.records = [
      nextRecord,
      ...this.records.filter((entry) => entry.channel !== options.channel),
    ].slice(0, MAX_PAIRED_CHANNELS);
    await this.persist();

    const conn = this.getOrCreateConnection(config.url, config.key);
    await conn.addChannel(options.channel);
    const [providers, agents] = await Promise.all([
      this.handlers.getProviders(),
      this.handlers.getAgents ? this.handlers.getAgents().catch(() => undefined) : Promise.resolve(undefined),
    ]);
    conn.broadcastStatus(options.channel, providers, agents);
    // Broadcast once more briefly afterward in case the browser subscribed slightly after popup opened.
    const followUp = setTimeout(() => {
      conn.broadcastStatus(options.channel, providers, agents);
    }, 600);
    followUp.unref?.();
    return providers;
  }

  private getOrCreateConnection(supabaseUrl: string, supabaseKey: string): SupabaseRelayConnection {
    const key = `${supabaseUrl}::${supabaseKey}`;
    const existing = this.connections.get(key);
    if (existing) return existing;
    const created = new SupabaseRelayConnection(supabaseUrl, supabaseKey, this.handlers);
    this.connections.set(key, created);
    return created;
  }

  private async persist(): Promise<void> {
    const dir = path.dirname(this.storePath);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const tmp = path.join(dir, `${randomUUID()}.tmp`);
    await writeFile(tmp, JSON.stringify(this.records, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    try {
      await rename(tmp, this.storePath);
    } finally {
      await rm(tmp, { force: true });
    }
  }
}
