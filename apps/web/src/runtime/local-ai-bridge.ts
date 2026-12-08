import type { AgentInfo } from '@open-design/contracts';

export const LOCAL_BRIDGE_ORIGIN = 'http://127.0.0.1:29576';

export const LOCAL_BRIDGE_INSTALL_COMMAND = String.raw`bash -c 'set -e
if [ "$(uname -s)" != Darwin ]; then echo "This installer requires macOS."; exit 1; fi
if ! command -v node >/dev/null || [ "$(node -p "process.versions.node.split(\".\")[0]")" != 24 ]; then echo "Install Node.js 24, then run this command again."; exit 1; fi
if ! command -v corepack >/dev/null; then echo "Install Corepack with npm install -g corepack, then run this command again."; exit 1; fi
repo=https://github.com/quctuan/proto.dsgn.git
checkout="$HOME/.proto-local-agent/source"
if [ ! -e "$checkout" ]; then
  mkdir -p "$(dirname "$checkout")"
  git clone --branch main "$repo" "$checkout"
else
  git -C "$checkout" pull --ff-only "$repo" main
fi
cd "$checkout"
ONNXRUNTIME_NODE_INSTALL_CUDA=skip ELECTRON_SKIP_BINARY_DOWNLOAD=1 corepack pnpm install --frozen-lockfile
NEXT_PUBLIC_WORKBENCH_CLOUD=0 OD_WEB_OUTPUT_MODE= corepack pnpm --filter @open-design/web build
corepack pnpm exec tsx scripts/install-local-workbench.ts'`;

export interface LocalBridgeStatus {
  reachable: boolean;
  baseUrl: string;
  version?: string;
  reason?: 'permission-denied' | 'offline' | 'update-required' | 'unresponsive';
  transport?: 'direct';
  agents?: AgentInfo[];
}

export interface BridgeAttachmentInput {
  name: string;
  mimeType?: string;
  text?: string;
  base64?: string;
}

export interface BridgePromptRunInput {
  runId: string;
  agentId: 'codex' | 'claude' | 'antigravity';
  mode: 'Build' | 'Ask' | 'Plan';
  prompt: string;
  model?: string | null;
  reasoning?: string | null;
  serviceTier?: string | null;
  files: Record<string, string>;
  attachments?: BridgeAttachmentInput[];
}

export interface BridgePromptRunResult {
  ok: boolean;
  status: 'succeeded' | 'failed' | 'canceled';
  text: string;
  files: Record<string, string>;
  error?: string;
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

function parseAgents(raw: unknown): AgentInfo[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid = raw.filter(
    (entry): entry is AgentInfo =>
      Boolean(entry) && typeof entry === 'object' && typeof (entry as AgentInfo).id === 'string',
  );
  return valid;
}

/**
 * Probes the teammate's local Proto daemon (`http://127.0.0.1:29576`) when
 * running in Cloud mode so "Use your own AI" can connect to personal Claude,
 * ChatGPT (Codex), or Antigravity accounts without API keys.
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
  const timeoutMs = options?.timeoutMs ?? 12_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(bridgeUrl('/api/workbench/bridge-health', origin), {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      return { reachable: false, baseUrl: origin, reason: response.status === 404 ? 'update-required' : 'unresponsive' };
    }
    const payload = (await response.json().catch(() => null)) as { ok?: boolean; version?: string } | null;
    if (payload?.ok === true) {
      return { reachable: true, baseUrl: origin, transport: 'direct', version: payload.version };
    }
    return { reachable: false, baseUrl: origin, reason: 'update-required' };
  } catch {
    const denied = await isLocalNetworkPermissionDenied();
    return denied
      ? { reachable: false, baseUrl: origin, reason: 'permission-denied' }
      : { reachable: false, baseUrl: origin };
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverLocalBridge(): Promise<LocalBridgeStatus> {
  const health = await probeLocalBridge({ cloudMode: true });
  if (!health.reachable) return health;

  try {
    const response = await fetch(bridgeUrl('/api/workbench/bridge-agents', health.baseUrl), {
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 404) return { ...health, reachable: false, reason: 'update-required' };
    if (response.ok) {
      const payload = (await response.json().catch(() => null)) as { ok?: boolean; agents?: unknown } | null;
      const agents = parseAgents(payload?.agents);
      if (payload?.ok === true && agents) return { ...health, agents };
      return { ...health, reachable: false, reason: 'update-required' };
    }
  } catch {
    if (await isLocalNetworkPermissionDenied()) return { ...health, reachable: false, reason: 'permission-denied' };
  }
  return { ...health, reachable: false, reason: 'unresponsive' };
}

export async function runDirectBridgePrompt(options: {
  input: BridgePromptRunInput;
  origin?: string;
  signal: AbortSignal;
  onDelta: (patch: { text?: string; stage?: string }) => void;
}): Promise<BridgePromptRunResult> {
  const { input, origin = LOCAL_BRIDGE_ORIGIN, signal, onDelta } = options;
  const body = JSON.stringify(input);
  if (new Blob([body]).size > 4 * 1024 * 1024) {
    return { ok: false, status: 'failed', text: '', files: {}, error: 'This request exceeds 4 MB. Remove some attachments and try again.' };
  }
  const response = await fetch(bridgeUrl('/api/workbench/bridge-run', origin), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal,
  });

  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    return {
      ok: false,
      status: 'failed',
      text: '',
      files: {},
      error: payload?.error || `Local agent returned HTTP ${response.status}.`,
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: BridgePromptRunResult | null = null;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (line) {
          try {
            const frame = JSON.parse(line) as Record<string, unknown>;
            if (frame.type === 'delta') {
              onDelta({
                text: typeof frame.text === 'string' ? frame.text : undefined,
                stage: typeof frame.stage === 'string' ? frame.stage : undefined,
              });
            } else if (frame.type === 'done') {
              finalResult = {
                ok: frame.ok === true,
                status:
                  frame.status === 'succeeded' || frame.status === 'canceled' || frame.status === 'failed'
                    ? frame.status
                    : frame.ok === true
                      ? 'succeeded'
                      : 'failed',
                text: typeof frame.text === 'string' ? frame.text : '',
                files:
                  frame.files && typeof frame.files === 'object' && !Array.isArray(frame.files)
                    ? (frame.files as Record<string, string>)
                    : {},
                error: typeof frame.error === 'string' ? frame.error : undefined,
              };
            }
          } catch {
            // ignore malformed lines
          }
        }
        newlineIdx = buffer.indexOf('\n');
      }
    }
  } catch (error) {
    if (signal.aborted) {
      return { ok: false, status: 'canceled', text: 'Stopped.', files: {} };
    }
    return {
      ok: false,
      status: 'failed',
      text: '',
      files: {},
      error: error instanceof Error ? error.message : 'Connection to Local Agent dropped.',
    };
  }

  return finalResult ?? {
    ok: false,
    status: signal.aborted ? 'canceled' : 'failed',
    text: '',
    files: {},
    error: signal.aborted ? undefined : 'Local agent ended without a final response.',
  };
}
