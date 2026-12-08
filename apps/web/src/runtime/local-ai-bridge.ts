import type { AgentInfo } from '@open-design/contracts';
import { fetchThroughCompanion, getLocalCompanion, resumeLocalCompanion } from './local-ai-companion';

export const LOCAL_BRIDGE_ORIGIN = 'http://127.0.0.1:29576';
const CONNECTED_SESSION_KEY = 'proto.dsgn:local-bridge-connected';

export const LOCAL_BRIDGE_INSTALL_COMMAND = String.raw`bash -c 'set -e
if [ "$(uname -s)" != Darwin ]; then echo "This installer requires macOS."; exit 1; fi
if ! command -v node >/dev/null || [ "$(node -p "process.versions.node.split(\".\")[0]")" != 24 ]; then echo "Install Node.js 24, then run this command again."; exit 1; fi
if ! git --version >/dev/null 2>&1; then echo "Install the macOS Command Line Tools with xcode-select --install, then run setup again."; exit 1; fi
repo=https://github.com/quctuan/proto.dsgn.git
checkout="$HOME/.proto-local-agent/source"
if [ ! -e "$checkout" ]; then
  mkdir -p "$(dirname "$checkout")"
  git clone --branch main "$repo" "$checkout"
else
  git -C "$checkout" pull --ff-only "$repo" main
fi
cd "$checkout"
pnpm_version=$(node -p "require(\"./package.json\").packageManager.split(\"@\")[1]")
run_pnpm() { npm exec --yes --package="pnpm@$pnpm_version" -- pnpm "$@"; }
ONNXRUNTIME_NODE_INSTALL_CUDA=skip ELECTRON_SKIP_BINARY_DOWNLOAD=1 run_pnpm install --frozen-lockfile
NEXT_PUBLIC_WORKBENCH_CLOUD=0 OD_WEB_OUTPUT_MODE= run_pnpm --filter @open-design/web build
run_pnpm exec tsx scripts/install-local-workbench.ts'`;

export interface LocalBridgeStatus {
  reachable: boolean;
  baseUrl: string;
  preferCompanion?: boolean;
  version?: string;
  reason?: 'permission-required' | 'permission-denied' | 'offline' | 'timeout' | 'update-required' | 'unresponsive';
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

async function loopbackPermission(): Promise<PermissionState | 'unsupported'> {
  const permissions = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
  if (permissions?.query) {
    for (const name of ['loopback-network', 'local-network-access']) {
      try {
        return (await permissions.query({ name: name as PermissionName })).state;
      } catch { /* Older browsers may only support the broader permission. */ }
    }
  }
  return 'unsupported';
}

export function fetchLocalBridge(path: string, baseUrl: string, init: RequestInit = {}): Promise<Response> {
  if (!baseUrl) return fetch(path, init);
  const companion = baseUrl === LOCAL_BRIDGE_ORIGIN && getLocalCompanion();
  if (companion) return fetchThroughCompanion(companion, baseUrl, path, init);
  // Browsers recognize the numeric loopback URL directly. The experimental
  // targetAddressSpace enum differs across Chromium releases.
  return fetch(new URL(path, baseUrl).href, {
    ...init,
    mode: 'cors',
    credentials: 'omit',
    redirect: 'error',
  });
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
  userInitiated?: boolean;
  timeoutMs?: number;
  origin?: string;
  signal?: AbortSignal;
}): Promise<LocalBridgeStatus> {
  const cloudMode = options?.cloudMode ?? false;
  if (!cloudMode) {
    return { reachable: true, baseUrl: '' };
  }

  const origin = options?.origin ?? LOCAL_BRIDGE_ORIGIN;
  options?.signal?.throwIfAborted();
  const pendingCompanion = origin === LOCAL_BRIDGE_ORIGIN && resumeLocalCompanion(origin, options?.signal);
  const companion = pendingCompanion && await pendingCompanion;
  options?.signal?.throwIfAborted();
  if (!options?.userInitiated && !companion) {
    const permission = await loopbackPermission();
    let connectedBefore = false;
    try { connectedBefore = sessionStorage.getItem(CONNECTED_SESSION_KEY) === '1'; } catch { /* Optional. */ }
    if (permission === 'denied') return { reachable: false, baseUrl: origin, reason: 'permission-denied' };
    if (!connectedBefore && permission !== 'granted') {
      return {
        reachable: false,
        baseUrl: origin,
        reason: 'permission-required',
        preferCompanion: permission === 'unsupported',
      };
    }
  }
  const timeout = AbortSignal.timeout(options?.timeoutMs ?? (options?.userInitiated ? 45_000 : 5_000));
  const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  try {
    const response = await fetchLocalBridge('/api/workbench/bridge-health', origin, {
      cache: 'no-store',
      signal,
    });
    if (!response.ok) {
      return { reachable: false, baseUrl: origin, reason: response.status === 404 ? 'update-required' : 'unresponsive' };
    }
    const payload = (await response.json().catch(() => null)) as { ok?: boolean; bridge?: string; version?: string } | null;
    options?.signal?.throwIfAborted();
    if (payload?.ok === true && payload.bridge === 'proto-local') {
      return { reachable: true, baseUrl: origin, transport: 'direct', version: payload.version };
    }
    return { reachable: false, baseUrl: origin, reason: 'update-required' };
  } catch {
    options?.signal?.throwIfAborted();
    const permission = await loopbackPermission();
    return {
      reachable: false,
      baseUrl: origin,
      reason: permission === 'denied' ? 'permission-denied'
        : signal.aborted ? 'timeout'
        : permission === 'prompt' ? 'permission-required'
        : 'offline',
    };
  }
}

export async function discoverLocalBridge(options?: { userInitiated?: boolean; signal?: AbortSignal }): Promise<LocalBridgeStatus> {
  const health = await probeLocalBridge({ cloudMode: true, ...options });
  options?.signal?.throwIfAborted();
  if (!health.reachable) return health;

  try {
    const timeout = AbortSignal.timeout(15_000);
    const response = await fetchLocalBridge('/api/workbench/bridge-agents', health.baseUrl, {
      cache: 'no-store',
      signal: options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
    });
    if (response.status === 404) return { ...health, reachable: false, reason: 'update-required' };
    if (response.ok) {
      const payload = (await response.json().catch(() => null)) as { ok?: boolean; agents?: unknown } | null;
      options?.signal?.throwIfAborted();
      const agents = parseAgents(payload?.agents);
      if (payload?.ok === true && agents) {
        try { sessionStorage.setItem(CONNECTED_SESSION_KEY, '1'); } catch { /* Optional. */ }
        return { ...health, agents };
      }
      return { ...health, reachable: false, reason: 'update-required' };
    }
  } catch {
    options?.signal?.throwIfAborted();
    if (await loopbackPermission() === 'denied') return { ...health, reachable: false, reason: 'permission-denied' };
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
  const response = await fetchLocalBridge('/api/workbench/bridge-run', origin, {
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
