export const LOCAL_BRIDGE_ORIGIN = 'http://127.0.0.1:29576';

export const LOCAL_BRIDGE_INSTALL_COMMAND =
  'git clone https://github.com/quctuan/proto.dsgn.git && cd proto.dsgn && pnpm install && pnpm --filter @open-design/web build && pnpm exec tsx scripts/install-local-workbench.ts';

export interface LocalBridgeStatus {
  reachable: boolean;
  baseUrl: string;
  version?: string;
  reason?: 'permission-denied' | 'offline';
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
  const timeoutMs = options?.timeoutMs ?? 20_000;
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
