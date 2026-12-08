import type { SupabaseClient } from '@supabase/supabase-js';

export const LOCAL_BRIDGE_ORIGIN = 'http://127.0.0.1:29576';

export const LOCAL_BRIDGE_CHANNEL_KEY = 'proto.dsgn:bridge-channel:v1';

export const LOCAL_BRIDGE_INSTALL_COMMAND =
  'git clone https://github.com/quctuan/proto.dsgn.git && cd proto.dsgn && pnpm install && pnpm --filter @open-design/web build && pnpm exec tsx scripts/install-local-workbench.ts';

export interface BridgeProviderStatePayload {
  installed: boolean;
  connected: boolean;
}

export interface BridgeProvidersPayload {
  codex: BridgeProviderStatePayload;
  claude: BridgeProviderStatePayload;
  antigravity: BridgeProviderStatePayload;
}

export interface LocalBridgeStatus {
  reachable: boolean;
  baseUrl: string;
  version?: string;
  reason?: 'permission-denied' | 'offline';
  transport?: 'direct' | 'relay';
  channelId?: string;
  providers?: BridgeProvidersPayload;
  popupBlocked?: boolean;
}

export interface BridgeLoginRpcResponse {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
}

async function isLocalNetworkPermissionDenied(): Promise<boolean> {
  const permissions = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
  if (!permissions || typeof permissions.query !== 'function') return false;

  // Chromium can grant loopback independently of its older local-network permission.
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      const { state } = await permissions.query({ name: name as PermissionName });
      return state === 'denied';
    } catch { /* Try the older descriptor when loopback is unsupported. */ }
  }
  return false;
}

export function bridgeUrl(path: string, baseUrl: string): string {
  if (!baseUrl) return path;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
}

function generateChannelId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`.slice(0, 36);
}

export function getOrCreateBridgeChannelId(): string {
  try {
    const existing = window.localStorage.getItem(LOCAL_BRIDGE_CHANNEL_KEY);
    if (existing && /^[a-zA-Z0-9_-]{24,128}$/.test(existing)) {
      return existing;
    }
    const created = generateChannelId();
    window.localStorage.setItem(LOCAL_BRIDGE_CHANNEL_KEY, created);
    return created;
  } catch {
    return generateChannelId();
  }
}

export function buildBridgePairUrl(channelId: string, cloudOrigin?: string, bridgeOrigin = LOCAL_BRIDGE_ORIGIN): string {
  const origin = cloudOrigin || (typeof window !== 'undefined' ? window.location.origin : 'https://proto-dsgn-cloud.vercel.app');
  const params = new URLSearchParams({ channel: channelId, origin });
  return `${bridgeUrl('/api/workbench/bridge-pair', bridgeOrigin)}?${params.toString()}`;
}

function parseProviders(raw: unknown): BridgeProvidersPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const read = (key: string): BridgeProviderStatePayload => {
    const entry = obj[key];
    if (!entry || typeof entry !== 'object') return { installed: false, connected: false };
    const rec = entry as Record<string, unknown>;
    return { installed: rec.installed === true, connected: rec.connected === true };
  };
  return {
    codex: read('codex'),
    claude: read('claude'),
    antigravity: read('antigravity'),
  };
}

/**
 * Probes the teammate's local Proto daemon (`http://127.0.0.1:29576`) when
 * running in Cloud mode so "Use your own AI" can connect to personal Claude,
 * ChatGPT (Codex), or Antigravity subscriptions without API keys.
 *
 * When `cloudMode` is false, resolves immediately with same-origin `baseUrl: ''`.
 */
export async function probeLocalBridge(options?: {
  cloudMode?: boolean;
  timeoutMs?: number;
  origin?: string;
}): Promise<LocalBridgeStatus> {
  const cloudMode = options?.cloudMode ?? false;
  if (!cloudMode) {
    return { reachable: true, baseUrl: '' };
  }

  const origin = options?.origin ?? LOCAL_BRIDGE_ORIGIN;
  const timeoutMs = options?.timeoutMs ?? 2_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(bridgeUrl('/api/workbench/bridge-health', origin), {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      return { reachable: false, baseUrl: origin };
    }
    const payload = (await response.json().catch(() => null)) as { ok?: boolean; version?: string } | null;
    if (payload?.ok === true) {
      return { reachable: true, baseUrl: origin, version: payload.version };
    }
    return { reachable: false, baseUrl: origin };
  } catch {
    const denied = await isLocalNetworkPermissionDenied();
    return denied
      ? { reachable: false, baseUrl: origin, reason: 'permission-denied' }
      : { reachable: false, baseUrl: origin };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Probes an already-paired Local Agent over Supabase Realtime Broadcast.
 * Works in every browser (Chrome with loopback denied, Safari, Arc, Brave)
 * because all traffic runs over standard HTTPS/WSS to Supabase.
 */
export async function probeRelayBridge(options: {
  supabase: SupabaseClient;
  channelId: string;
  timeoutMs?: number;
}): Promise<LocalBridgeStatus> {
  const { supabase, channelId, timeoutMs = 2_800 } = options;
  const requestId = `ping_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  return new Promise<LocalBridgeStatus>((resolve) => {
    let settled = false;
    const topic = `proto:bridge:${channelId}`;
    const channel = supabase.channel(topic, {
      config: { broadcast: { self: false, ack: false } },
    });

    const finish = (result: LocalBridgeStatus) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      finish({ reachable: false, baseUrl: LOCAL_BRIDGE_ORIGIN });
    }, timeoutMs);

    channel
      .on('broadcast', { event: 'bridge:status' }, ({ payload }) => {
        const data = (payload ?? {}) as Record<string, unknown>;
        if (data.ok !== true) return;
        if (data.requestId && data.requestId !== requestId) return;
        finish({
          reachable: true,
          baseUrl: '',
          transport: 'relay',
          channelId,
          version: typeof data.version === 'string' ? data.version : undefined,
          providers: parseProviders(data.providers),
        });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void channel.send({
            type: 'broadcast',
            event: 'bridge:ping',
            payload: { requestId },
          });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          finish({ reachable: false, baseUrl: LOCAL_BRIDGE_ORIGIN });
        }
      });
  });
}

/**
 * Pairs the Cloud browser tab with the user's Local Agent via a top-level
 * localhost popup (never blocked by browser loopback-network or mixed-content
 * fetch restrictions) and waits for the daemon's Supabase Realtime handshake.
 */
export async function pairRelayBridge(options: {
  supabase: SupabaseClient;
  channelId: string;
  cloudOrigin?: string;
  bridgeOrigin?: string;
  timeoutMs?: number;
}): Promise<LocalBridgeStatus> {
  const {
    supabase,
    channelId,
    cloudOrigin,
    bridgeOrigin = LOCAL_BRIDGE_ORIGIN,
    timeoutMs = 9_000,
  } = options;

  const pairUrl = buildBridgePairUrl(channelId, cloudOrigin, bridgeOrigin);

  // Open the popup synchronously inside the user gesture so popup blockers allow it.
  let popup: Window | null = null;
  try {
    popup = window.open(pairUrl, 'proto-local-bridge-pair', 'width=420,height=280,noopener=no');
  } catch {
    popup = null;
  }

  if (!popup) {
    return { reachable: false, baseUrl: bridgeOrigin, popupBlocked: true };
  }

  return new Promise<LocalBridgeStatus>((resolve) => {
    let settled = false;
    const topic = `proto:bridge:${channelId}`;
    const channel = supabase.channel(topic, {
      config: { broadcast: { self: false, ack: false } },
    });

    const finish = (result: LocalBridgeStatus) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.clearInterval(pingInterval);
      void supabase.removeChannel(channel);
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      finish({ reachable: false, baseUrl: bridgeOrigin });
    }, timeoutMs);

    let pingInterval = 0;

    channel
      .on('broadcast', { event: 'bridge:status' }, ({ payload }) => {
        const data = (payload ?? {}) as Record<string, unknown>;
        if (data.ok !== true) return;
        finish({
          reachable: true,
          baseUrl: '',
          transport: 'relay',
          channelId,
          version: typeof data.version === 'string' ? data.version : undefined,
          providers: parseProviders(data.providers),
        });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          const sendPing = () => {
            void channel.send({
              type: 'broadcast',
              event: 'bridge:ping',
              payload: { requestId: `pair_${Date.now()}` },
            });
          };
          sendPing();
          pingInterval = window.setInterval(sendPing, 1_200);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          finish({ reachable: false, baseUrl: bridgeOrigin });
        }
      });
  });
}

/**
 * Triggers provider login (`codex` | `claude` | `antigravity`) through the
 * paired Supabase Realtime relay when direct localhost fetches are unavailable.
 */
export async function requestRelayLogin(options: {
  supabase: SupabaseClient;
  channelId: string;
  provider: 'codex' | 'claude' | 'antigravity';
  timeoutMs?: number;
}): Promise<BridgeLoginRpcResponse> {
  const { supabase, channelId, provider, timeoutMs = 12_000 } = options;
  const requestId = `login_${provider}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  return new Promise<BridgeLoginRpcResponse>((resolve) => {
    let settled = false;
    const topic = `proto:bridge:${channelId}`;
    const channel = supabase.channel(topic, {
      config: { broadcast: { self: false, ack: false } },
    });

    const finish = (result: BridgeLoginRpcResponse) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      finish({ ok: false, status: 504, data: { error: 'Timed out waiting for Proto Local Agent.' } });
    }, timeoutMs);

    channel
      .on('broadcast', { event: 'bridge:login-result' }, ({ payload }) => {
        const data = (payload ?? {}) as Record<string, unknown>;
        if (data.requestId !== requestId) return;
        finish({
          ok: data.ok === true,
          status: typeof data.status === 'number' ? data.status : data.ok === true ? 200 : 500,
          data: (data.data && typeof data.data === 'object' ? data.data : {}) as Record<string, unknown>,
        });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void channel.send({
            type: 'broadcast',
            event: 'bridge:login',
            payload: { requestId, provider },
          });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          finish({ ok: false, status: 502, data: { error: 'Could not reach Proto Local Agent relay.' } });
        }
      });
  });
}
