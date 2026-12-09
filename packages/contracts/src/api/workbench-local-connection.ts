export const WORKBENCH_LOCAL_CONNECT_PATH = '/api/workbench/bridge-connect';
export const WORKBENCH_LOCAL_PROTOCOL = 'proto-local-v1';

export const WORKBENCH_MACOS_INSTALL_SCRIPT = String.raw`set -e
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
NEXT_PUBLIC_WORKBENCH_CLOUD=0 NEXT_PUBLIC_WORKBENCH_DESKTOP=1 OD_WEB_OUTPUT_MODE= run_pnpm --filter @open-design/web build
run_pnpm exec tsx scripts/install-local-workbench.ts`;

export const WORKBENCH_PROJECT_ARCHIVE_COLLECTIONS = ['revisions', 'annotations', 'board', 'flow'] as const;

export const WORKBENCH_SUBSCRIPTION_PROVIDERS = ['codex', 'claude', 'antigravity'] as const;
export type WorkbenchSubscriptionProvider = typeof WORKBENCH_SUBSCRIPTION_PROVIDERS[number];
export type WorkbenchSubscriptionAction = 'status' | 'install' | 'start' | 'cancel';

export interface WorkbenchSubscriptionReply {
  state?: 'missing' | 'signed-out' | 'connected' | 'signing-in';
  email?: string;
  plan?: string;
  url?: string;
  command?: string;
  error?: string;
}

export const WORKBENCH_LOCAL_CONNECTION_REQUESTS = {
  '/api/workbench/bridge-agents': 'GET',
  '/api/workbench/codex-login': 'POST',
  '/api/workbench/claude-login': 'POST',
  '/api/workbench/antigravity-login': 'POST',
  '/api/workbench/bridge-run': 'POST',
} as const;

export type WorkbenchLocalConnectionPath = keyof typeof WORKBENCH_LOCAL_CONNECTION_REQUESTS;

export type WorkbenchLocalResponseFrame =
  | { type: 'response'; status: number }
  | { type: 'chunk'; bytes: Uint8Array }
  | { type: 'end' }
  | { type: 'error' };
