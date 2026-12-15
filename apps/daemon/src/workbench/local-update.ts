import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type LocalUpdateState = 'idle' | 'updating' | 'done' | 'error';

export interface LocalUpdateStatus {
  supported: boolean;
  state: LocalUpdateState;
  currentCommit: string | null;
  remoteCommit: string | null;
  updateAvailable: boolean;
  message?: string;
  updatedAt?: string;
}

interface PersistedUpdateRecord {
  state: LocalUpdateState;
  message?: string;
  beforeCommit?: string | null;
  currentCommit?: string | null;
  startedAt?: string;
  updatedAt?: string;
}

const REMOTE_CACHE_TTL_MS = 60_000;
const STALE_UPDATING_MS = 10 * 60_000;

let remoteCache: { repoRoot: string; commit: string | null; fetchedAt: number } | null = null;

function isProtoRepoRoot(dir: string): boolean {
  if (!existsSync(path.join(dir, '.git')) || !existsSync(path.join(dir, 'package.json'))) return false;
  try {
    const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      scripts?: Record<string, unknown>;
    };
    return typeof pkg.scripts?.['proto:update'] === 'string';
  } catch {
    return false;
  }
}

export function resolveLocalProtoRepoRoot(): string | null {
  const candidates = [
    process.cwd(),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
  ];
  for (const candidate of candidates) {
    if (isProtoRepoRoot(candidate)) return candidate;
  }
  return null;
}

async function runGit(repoRoot: string, args: string[], timeoutMs = 15_000): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', repoRoot, ...args], {
      timeout: timeoutMs,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function fetchRemoteMainCommit(repoRoot: string, refresh: boolean): Promise<string | null> {
  const now = Date.now();
  if (!refresh && remoteCache && remoteCache.repoRoot === repoRoot && now - remoteCache.fetchedAt < REMOTE_CACHE_TTL_MS) {
    return remoteCache.commit;
  }
  const output = await runGit(repoRoot, ['ls-remote', 'origin', 'refs/heads/main'], 12_000);
  const sha = output?.split(/\s+/)[0]?.trim() || null;
  const normalized = sha && /^[0-9a-f]{7,40}$/i.test(sha) ? sha : null;
  remoteCache = { repoRoot, commit: normalized, fetchedAt: now };
  return normalized;
}

function statusFilePath(dataDir: string): string {
  return path.join(dataDir, 'local-update-status.json');
}

async function readPersistedStatus(dataDir: string): Promise<PersistedUpdateRecord | null> {
  try {
    const raw = await readFile(statusFilePath(dataDir), 'utf8');
    const parsed = JSON.parse(raw) as PersistedUpdateRecord;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.state === 'updating' && parsed.startedAt) {
      const age = Date.now() - Date.parse(parsed.startedAt);
      if (Number.isFinite(age) && age > STALE_UPDATING_MS) {
        return { state: 'error', message: 'Previous update timed out. Try again.', updatedAt: new Date().toISOString() };
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getLocalProtoUpdateStatus(
  dataDir: string,
  options: { refresh?: boolean } = {},
): Promise<LocalUpdateStatus> {
  const repoRoot = resolveLocalProtoRepoRoot();
  if (!repoRoot) {
    return {
      supported: false,
      state: 'idle',
      currentCommit: null,
      remoteCommit: null,
      updateAvailable: false,
    };
  }

  const [currentCommit, remoteCommit, persisted] = await Promise.all([
    runGit(repoRoot, ['rev-parse', 'HEAD']),
    fetchRemoteMainCommit(repoRoot, Boolean(options.refresh)),
    readPersistedStatus(dataDir),
  ]);

  const updateAvailable = Boolean(currentCommit && remoteCommit && currentCommit !== remoteCommit);
  let state: LocalUpdateState = persisted?.state ?? 'idle';
  let message = persisted?.message;

  // If the daemon restarted onto a newer commit while status was 'updating', mark done.
  if (state === 'updating' && persisted?.beforeCommit && currentCommit && currentCommit !== persisted.beforeCommit) {
    state = 'done';
    message = `Updated to ${currentCommit.slice(0, 7)}.`;
  }

  return {
    supported: true,
    state,
    currentCommit: currentCommit ? currentCommit.slice(0, 7) : null,
    remoteCommit: remoteCommit ? remoteCommit.slice(0, 7) : null,
    updateAvailable,
    ...(message ? { message } : {}),
    ...(persisted?.updatedAt ? { updatedAt: persisted.updatedAt } : {}),
  };
}

export async function startLocalProtoUpdate(dataDir: string): Promise<{ ok: true; status: LocalUpdateStatus } | { ok: false; error: string }> {
  if (process.platform !== 'darwin') {
    return { ok: false, error: 'In-app local update is currently supported on macOS.' };
  }
  const repoRoot = resolveLocalProtoRepoRoot();
  if (!repoRoot) {
    return { ok: false, error: 'Local Proto repository not found for self-update.' };
  }
  const existing = await readPersistedStatus(dataDir);
  if (existing?.state === 'updating') {
    return { ok: true, status: await getLocalProtoUpdateStatus(dataDir) };
  }

  const beforeCommit = await runGit(repoRoot, ['rev-parse', 'HEAD']);
  const now = new Date().toISOString();
  await mkdir(dataDir, { recursive: true });
  const statusPath = statusFilePath(dataDir);
  await writeFile(
    statusPath,
    JSON.stringify({
      state: 'updating',
      message: 'Pulling latest changes from GitHub…',
      beforeCommit,
      startedAt: now,
      updatedAt: now,
    } satisfies PersistedUpdateRecord, null, 2),
    'utf8',
  );

  // Detached updater script so restarting the LaunchAgent daemon does not kill
  // the update process mid-flight.
  const nodeBin = process.execPath;
  const envPath = [
    path.dirname(nodeBin),
    ...(process.env.PATH ?? '').split(path.delimiter).filter((entry) => path.isAbsolute(entry)),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ].join(path.delimiter);

  const script = `
set -euo pipefail
write_status() {
  "$NODE_BIN" -e '
    const fs = require("node:fs");
    const [file, state, message, beforeCommit, currentCommit] = process.argv.slice(1);
    const now = new Date().toISOString();
    fs.writeFileSync(file, JSON.stringify({
      state,
      message,
      beforeCommit: beforeCommit || null,
      currentCommit: currentCommit || null,
      startedAt: process.env.STARTED_AT,
      updatedAt: now,
    }, null, 2));
  ' "$STATUS_FILE" "$1" "$2" "$BEFORE_COMMIT" "\${3:-}"
}
trap 'code=$?; if [ "$code" -ne 0 ]; then write_status "error" "Update failed (exit $code). Check local-update.log or run pnpm proto:update in Terminal." ""; fi' EXIT

cd "$REPO_ROOT"
write_status "updating" "Pulling latest changes from GitHub…" ""
git fetch origin main
git pull --ff-only origin main

NEW_COMMIT=$(git rev-parse HEAD)
PNPM_VERSION=$("$NODE_BIN" -p 'require("./package.json").packageManager.split("@")[1]')
run_pnpm() { npm exec --yes --package="pnpm@$PNPM_VERSION" -- pnpm "$@"; }

write_status "updating" "Installing dependencies…" "$NEW_COMMIT"
ONNXRUNTIME_NODE_INSTALL_CUDA=skip ELECTRON_SKIP_BINARY_DOWNLOAD=1 run_pnpm install --frozen-lockfile

write_status "updating" "Building & restarting Proto…" "$NEW_COMMIT"
run_pnpm run proto:update

write_status "done" "Updated to \${NEW_COMMIT:0:7}." "$NEW_COMMIT"
trap - EXIT
`;

  const child = spawn('/bin/bash', ['-lc', script], {
    cwd: repoRoot,
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      PATH: envPath,
      NODE_BIN: nodeBin,
      REPO_ROOT: repoRoot,
      STATUS_FILE: statusPath,
      BEFORE_COMMIT: beforeCommit ?? '',
      STARTED_AT: now,
      GIT_TERMINAL_PROMPT: '0',
    },
  });
  child.unref();
  remoteCache = null;

  return {
    ok: true,
    status: {
      supported: true,
      state: 'updating',
      currentCommit: beforeCommit ? beforeCommit.slice(0, 7) : null,
      remoteCommit: null,
      updateAvailable: true,
      message: 'Pulling latest changes from GitHub…',
      updatedAt: now,
    },
  };
}
