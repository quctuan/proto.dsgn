import {
  WORKBENCH_LOCAL_CONNECT_PATH,
  WORKBENCH_PAGE_LEGACY_COLLECTIONS,
  WORKBENCH_PAGE_REQUEST_BYTES,
  WORKBENCH_PROJECT_ARCHIVE_COLLECTIONS,
  WorkbenchPageError,
  isWorkbenchPageDocument,
  isWorkbenchPageId,
  parseWorkbenchPageCommand,
  type WorkbenchPageIndexResponse,
  type WorkbenchSubscriptionAction,
} from '@open-design/contracts';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Express, NextFunction, Request, Response } from 'express';
import { isAntigravityAuthFailureText } from '../runtimes/auth.js';
import { sendApiError } from '../http/api-errors.js';
import type { AuthorizeProjectRequest } from '../collab/project-request-authority.js';
import {
  changeLocalWorkbenchPages,
  createWorkbenchStateQueue,
  readLocalWorkbenchPages,
  readWorkbenchState,
  writeWorkbenchState,
  type LocalWorkbenchLegacySource,
} from '../storage/workbench-pages.js';
import { sendWorkbenchLocalConnection } from './workbench-local-connection.js';
import { createWorkbenchSubscriptions, workbenchSubscriptionEnv } from './workbench-subscriptions.js';
import {
  isValidBridgeChannel,
  WorkbenchCloudBridge,
  type BridgeAgentInfo,
  type BridgeAttachmentPayload,
  type BridgeLoginResult,
  type BridgeModelOption,
  type BridgeProviderId,
  type BridgeProviderStatus,
  type BridgeRunRequest,
  type BridgeRunResult,
} from './workbench-cloud-bridge.js';
import {
  isLoopbackHostname,
  isLoopbackPeerAddress,
  localOriginFromHeader,
  normalizeLocalAuthority,
  requireLocalDaemonRequest,
} from '../http/local-daemon-request.js';

const DEFAULT_TRUSTED_CLOUD_ORIGINS = ['https://proto-dsgn-cloud.vercel.app'];
const BRIDGE_AGENT_IDS: readonly BridgeProviderId[] = ['codex', 'claude', 'antigravity'];
const SAFE_PROJECT_FILE_RE = /^(?:[a-z0-9_-]+\/)*[a-z0-9_-][a-z0-9_.-]*\.(?:[jt]sx?|html?|css)$/i;
const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif)$/i;
const MAX_BRIDGE_FILES = 80;
const MAX_BRIDGE_PROJECT_BYTES = 550_000;
const MAX_ATTACHMENT_BYTES = 2_000_000;
const RUN_TIMEOUT_MS = 180_000;

type BridgeRunState = { child?: ChildProcess; canceled: boolean };

interface DetectAgentsEntry {
  id: string;
  name?: string;
  bin?: string;
  available?: boolean;
  authStatus?: string;
  models?: Array<{
    id?: string;
    label?: string;
    enabled?: boolean;
    default?: boolean;
    reasoningOptions?: Array<{ id?: string; label?: string; enabled?: boolean }>;
    serviceTierOptions?: Array<{ id?: string; label?: string; enabled?: boolean }>;
  }>;
  reasoningOptions?: Array<{ id?: string; label?: string; enabled?: boolean }>;
}

export interface WorkbenchLocalRouteOptions {
  detectAgents?: () => Promise<DetectAgentsEntry[]>;
  pageProjects?: {
    authorize: AuthorizeProjectRequest;
    legacySource: (projectId: string) => LocalWorkbenchLegacySource | null;
  };
}

function allowedBridgeOrigin(originHeader: string | undefined): string | null {
  if (originHeader === undefined) return null;
  if (originHeader === 'od://app') return originHeader;
  const local = localOriginFromHeader(originHeader);
  if (local) return local;
  const trimmed = originHeader.trim();
  if (!trimmed || trimmed === 'null' || trimmed.includes(',')) return null;
  const configured = (process.env.OD_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const allowed = new Set([...DEFAULT_TRUSTED_CLOUD_ORIGINS, ...configured]);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password) return null;
    return allowed.has(parsed.origin) ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function requireWorkbenchBridgeRequest(req: Request, res: Response, next: NextFunction): void | Response {
  if (!isLoopbackPeerAddress(req.socket?.remoteAddress)) {
    return sendApiError(res, 403, 'FORBIDDEN', 'request peer must be a loopback address', {
      details: { peer: 'remoteAddress' },
    });
  }

  const host = normalizeLocalAuthority(req.get('host'));
  if (!host || !isLoopbackHostname(host.hostname)) {
    return sendApiError(res, 403, 'FORBIDDEN', 'request host must be a loopback daemon address', {
      details: { header: 'host' },
    });
  }

  const originHeader = req.get('origin');
  const trustedOrigin = allowedBridgeOrigin(originHeader);
  if (originHeader !== undefined && !trustedOrigin) {
    return sendApiError(res, 403, 'FORBIDDEN', 'request origin is not an allowed local or cloud workbench origin', {
      details: { header: 'origin' },
    });
  }

  res.setHeader('Vary', 'Origin');
  if (trustedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', trustedOrigin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Max-Age', '600');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
}

const collections = new Map([
  ['revisions', 'array'], ['comments', 'array'], ['annotations', 'array'],
  ['board', 'object'], ['flow', 'object'], ['agent', 'object'],
]);
const projectArchiveCollections = new Set<string>(['project', ...WORKBENCH_PROJECT_ARCHIVE_COLLECTIONS]);
const scopedProjectId = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})_([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;

export function isWorkbenchPageArchiveKey(key: string) {
  return key === 'page-index' || (key.startsWith('page:') && isWorkbenchPageId(key.slice(5)));
}

function isWorkbenchPageArchiveData(key: string, data: unknown) {
  if (!isWorkbenchPageDocument(data) || !isWorkbenchPageId(data.version)) return false;
  if (key === 'page-index') {
    return isWorkbenchPageId(data.defaultPageId) && isWorkbenchPageId(data.legacyPageId) && Array.isArray(data.pages)
      && data.pages.some(page => isWorkbenchPageDocument(page) && page.pageId === data.defaultPageId && page.archivedAt === null);
  }
  if (data.pageId !== key.slice(5) || !Array.isArray(data.revisions)) return false;
  if (data.revisions.length === 0) return data.headRevisionId === null;
  const head = data.revisions.at(-1);
  return isWorkbenchPageDocument(head) && head.id === data.headRevisionId;
}

function sameOrigin(req: Request) {
  const origin = req.get('origin');
  if (origin === undefined || origin === 'od://app' || origin === `http://${req.get('host')}`) return true;
  const configured = (process.env.OD_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return configured.includes(origin);
}

function requireWorkbenchStateRequest(req: Request, res: Response, next: NextFunction) {
  // The installed renderer uses a dedicated Electron origin. Other callers
  // retain the existing local-daemon validation.
  return req.get('origin') === 'od://app'
    ? requireWorkbenchBridgeRequest(req, res, next)
    : requireLocalDaemonRequest(req, res, next);
}

function beginCodexLogin(cwd: string) {
  const child = spawn('codex', ['app-server'], { cwd, stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: child.stdout });
  let timer: ReturnType<typeof setTimeout>;
  function stop() {
    clearTimeout(timer);
    lines.close();
    child.stdin.end();
    child.kill();
  }
  const url = new Promise<string>((resolve, reject) => {
    function fail() {
      reject(new Error('Could not start ChatGPT sign-in. Check that Codex CLI is installed.'));
      stop();
    }
    child.once('error', fail);
    child.once('exit', fail);
    child.stdin.on('error', fail);
    timer = setTimeout(fail, 5 * 60_000);
    timer.unref();
    function send(message: Record<string, unknown>) {
      child.stdin.write(JSON.stringify(message) + '\n');
    }
    lines.on('line', line => {
      try {
        const event = JSON.parse(line);
        if (event.id === 1) {
          if (event.error) return fail();
          send({ method: 'initialized' });
          send({ id: 2, method: 'account/login/start', params: { type: 'chatgpt' } });
        }
        if (event.id === 2) {
          const loginUrl = new URL(event.result?.authUrl);
          if (event.result?.type !== 'chatgpt' || loginUrl.protocol !== 'https:' || loginUrl.hostname !== 'auth.openai.com') return fail();
          resolve(loginUrl.href);
        }
        if (event.method === 'account/login/completed') stop();
      } catch {
        fail();
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'proto-dsgn', title: 'proto.dsgn', version: '0.1.0' } } });
  });
  return { url, stop };
}

function renderPairHtml(title: string, body: string, autoClose: boolean): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0a0a0a; color: #fafafa; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
    .card { max-width: 360px; padding: 22px 24px; border-radius: 12px; border: 1px solid #262626; background: #141414; text-align: center; }
    h1 { margin: 0 0 8px; font-size: 16px; font-weight: 600; }
    p { margin: 0; font-size: 13px; color: #a3a3a3; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card"><h1>${title}</h1><p>${body}</p></div>
  ${autoClose ? '<script>setTimeout(function(){ window.close(); }, 350);</script>' : ''}
</body>
</html>`;
}

function sanitizeAttachmentName(raw: string, index: number): string {
  const base = path.basename(raw || `attachment-${index + 1}`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const trimmed = base.replace(/^\.+/, '').slice(0, 80);
  return trimmed || `attachment-${index + 1}`;
}

function formatEffortLabel(id: string): string {
  if (id === 'xhigh') return 'XHigh';
  return id.charAt(0).toUpperCase() + id.slice(1);
}

/**
 * Queries clean Codex account-accessible models (ignoring third-party proxy
 * catalog overrides like Magpie's `model_catalog_json` in `~/.codex/config.toml`)
 * so every model surfaced to Cloud Workbench is directly executable via `codex exec`.
 */
async function probeCleanCodexModels(): Promise<BridgeModelOption[] | null> {
  const codexDir = process.env.CODEX_HOME || path.join(homedir(), '.codex');
  const authPath = path.join(codexDir, 'auth.json');
  if (!existsSync(authPath)) return null;

  let tmpHome = '';
  try {
    tmpHome = await mkdtemp(path.join(tmpdir(), 'proto-codex-models-'));
    await symlink(authPath, path.join(tmpHome, 'auth.json'));

    return await new Promise<BridgeModelOption[] | null>((resolve) => {
      const child = spawn('codex', ['app-server'], {
        env: { ...process.env, CODEX_HOME: tmpHome },
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const rl = createInterface({ input: child.stdout });
      let done = false;
      const finish = (result: BridgeModelOption[] | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        rl.close();
        try { child.kill(); } catch { /* ignore */ }
        resolve(result);
      };
      const timer = setTimeout(() => finish(null), 6_000);
      timer.unref?.();

      const send = (msg: Record<string, unknown>) => {
        try { child.stdin.write(JSON.stringify(msg) + '\n'); } catch { finish(null); }
      };

      child.once('error', () => finish(null));
      child.once('exit', () => finish(null));
      rl.on('line', (line) => {
        try {
          const ev = JSON.parse(line) as {
            id?: number;
            error?: unknown;
            result?: {
              data?: Array<{
                id?: string;
                displayName?: string;
                hidden?: boolean;
                isDefault?: boolean;
                supportedReasoningEfforts?: Array<{ reasoningEffort?: string }>;
                serviceTiers?: Array<{ id?: string; name?: string }>;
              }>;
            };
          };
          if (ev.id === 1) {
            if (ev.error) return finish(null);
            send({ method: 'initialized' });
            send({ id: 2, method: 'model/list', params: {} });
            return;
          }
          if (ev.id === 2) {
            const list = (ev.result?.data ?? [])
              .filter((item) => typeof item.id === 'string' && item.id.trim() && item.hidden !== true)
              .map<BridgeModelOption>((item) => ({
                id: item.id!,
                label: item.displayName || item.id!,
                enabled: true,
                ...(item.isDefault ? { default: true } : {}),
                ...(Array.isArray(item.supportedReasoningEfforts) && item.supportedReasoningEfforts.length > 0
                  ? {
                      reasoningOptions: item.supportedReasoningEfforts
                        .filter((e) => typeof e.reasoningEffort === 'string' && e.reasoningEffort)
                        .map((e) => ({ id: e.reasoningEffort!, label: formatEffortLabel(e.reasoningEffort!) })),
                    }
                  : {}),
                ...(Array.isArray(item.serviceTiers) && item.serviceTiers.length > 0
                  ? {
                      serviceTierOptions: item.serviceTiers
                        .filter((t) => typeof t.id === 'string' && t.id)
                        .map((t) => ({ id: t.id!, label: t.name || t.id! })),
                    }
                  : {}),
              }));
            finish(list.length > 0 ? list : null);
          }
        } catch {
          // ignore non-json lines
        }
      });

      send({
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'proto-dsgn', title: 'proto.dsgn', version: '0.25.1' } },
      });
    });
  } catch {
    return null;
  } finally {
    if (tmpHome) {
      void rm(tmpHome, { recursive: true, force: true }).catch(() => {});
    }
  }
}

async function hasCustomCodexCatalogOverride(): Promise<boolean> {
  const codexDir = process.env.CODEX_HOME || path.join(homedir(), '.codex');
  try {
    const raw = await readFile(path.join(codexDir, 'config.toml'), 'utf8');
    return /^\s*(?:model_catalog_json|openai_base_url)\s*=/m.test(raw);
  } catch {
    return false;
  }
}

async function readPreviewFilesRecursive(rootDir: string, relDir = ''): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const entries = await readdir(path.join(rootDir, relDir), { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'attachments') continue;
    const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      Object.assign(result, await readPreviewFilesRecursive(rootDir, relPath));
    } else if (entry.isFile() && SAFE_PROJECT_FILE_RE.test(relPath)) {
      result[relPath] = await readFile(path.join(rootDir, relPath), 'utf8');
    }
  }
  return result;
}

function compactModelOptions(raw: DetectAgentsEntry['models']): BridgeModelOption[] {
  if (!Array.isArray(raw)) return [];
  const out: BridgeModelOption[] = [];
  for (const item of raw) {
    if (!item || typeof item.id !== 'string' || !item.id.trim() || item.id === 'default' || item.enabled === false) {
      continue;
    }
    const reasoningOptions = Array.isArray(item.reasoningOptions)
      ? item.reasoningOptions
          .filter((r): r is { id: string; label: string; enabled?: boolean } =>
            Boolean(r && typeof r.id === 'string' && r.id !== 'default' && r.enabled !== false),
          )
          .map((r) => ({ id: r.id, label: r.label || r.id }))
      : undefined;
    const serviceTierOptions = Array.isArray(item.serviceTierOptions)
      ? item.serviceTierOptions
          .filter((t): t is { id: string; label: string; enabled?: boolean } =>
            Boolean(t && typeof t.id === 'string' && t.id !== 'default' && t.enabled !== false),
          )
          .map((t) => ({ id: t.id, label: t.label || t.id }))
      : undefined;
    out.push({
      id: item.id,
      label: item.label || item.id,
      enabled: true,
      ...(item.default ? { default: true } : {}),
      ...(reasoningOptions?.length ? { reasoningOptions } : {}),
      ...(serviceTierOptions?.length ? { serviceTierOptions } : {}),
    });
  }
  return out;
}

export function registerWorkbenchLocalRoutes(
  app: Express,
  dataDir: string,
  options?: WorkbenchLocalRouteOptions,
) {
  const directory = path.join(dataDir, 'workbench');
  const subscriptions = createWorkbenchSubscriptions(dataDir);
  const enqueueStateWrite = createWorkbenchStateQueue();
  let login: ReturnType<typeof beginCodexLogin> | undefined;
  let cleanCodexModelsCache: { models: BridgeModelOption[]; fetchedAt: number } | null = null;

  const checkCodexStatus = (): Promise<BridgeProviderStatus> =>
    new Promise((resolve) => {
      execFile(subscriptions.binary('codex'), ['login', 'status'], { cwd: dataDir, env: workbenchSubscriptionEnv('codex'), timeout: 5_000 }, (error, stdout, stderr) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        const installed = code !== 'ENOENT';
        const connected = !error && /logged in using chatgpt/i.test(stdout + '\n' + stderr);
        resolve({ installed, connected });
      });
    });

  const checkClaudeStatus = async (): Promise<BridgeProviderStatus> => {
    const { state } = await subscriptions.status('claude');
    return { installed: state !== 'missing', connected: state === 'connected' };
  };

  const checkAntigravityStatus = (): Promise<BridgeProviderStatus> =>
    new Promise((resolve) => {
      execFile('agy', ['usage', '--json'], { cwd: dataDir, timeout: 8_000 }, (error, stdout, stderr) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        let connected = false;
        if (!error && !isAntigravityAuthFailureText(`${stdout}\n${stderr}`)) {
          try { connected = Boolean(JSON.parse(stdout)); } catch { /* Keep authentication unconfirmed. */ }
        }
        resolve({ installed: code !== 'ENOENT', connected });
      });
    });

  const getBridgeAgents = async (): Promise<BridgeAgentInfo[]> => {
    const [detected, codexStatus, claudeStatus, agyStatus] = await Promise.all([
      options?.detectAgents ? options.detectAgents().catch(() => []) : Promise.resolve([]),
      checkCodexStatus(),
      checkClaudeStatus(),
      checkAntigravityStatus(),
    ]);

    const statusById: Record<BridgeProviderId, BridgeProviderStatus> = {
      codex: codexStatus,
      claude: claudeStatus,
      antigravity: agyStatus,
    };
    const defaultMeta: Record<BridgeProviderId, { name: string; bin: string }> = {
      codex: { name: 'Codex', bin: 'codex' },
      claude: { name: 'Claude Code', bin: 'claude' },
      antigravity: { name: 'Antigravity', bin: 'agy' },
    };

    let cleanCodexModels: BridgeModelOption[] | null = null;
    if (codexStatus.installed && codexStatus.connected) {
      const now = Date.now();
      if (cleanCodexModelsCache && now - cleanCodexModelsCache.fetchedAt < 5 * 60_000) {
        cleanCodexModels = cleanCodexModelsCache.models;
      } else if (await hasCustomCodexCatalogOverride()) {
        const probed = await probeCleanCodexModels();
        if (probed && probed.length > 0) {
          cleanCodexModelsCache = { models: probed, fetchedAt: now };
          cleanCodexModels = probed;
        }
      }
    }

    return BRIDGE_AGENT_IDS.map<BridgeAgentInfo>((id) => {
      const entry = detected.find((a) => a.id === id);
      const status = statusById[id];
      const available = status.installed;
      const authStatus: 'ok' | 'missing' | 'unknown' =
        status.connected
          ? 'ok'
          : available ? 'missing' : 'unknown';
      const detectedModels = compactModelOptions(entry?.models);
      const models = id === 'codex' && cleanCodexModels ? cleanCodexModels : detectedModels;
      const reasoningOptions = Array.isArray(entry?.reasoningOptions)
        ? entry.reasoningOptions
            .filter((r): r is { id: string; label: string; enabled?: boolean } =>
              Boolean(r && typeof r.id === 'string' && r.id !== 'default' && r.enabled !== false),
            )
            .map((r) => ({ id: r.id, label: r.label || r.id }))
        : undefined;

      return {
        id,
        name: entry?.name || defaultMeta[id].name,
        bin: entry?.bin || defaultMeta[id].bin,
        available,
        authStatus,
        models,
        ...(reasoningOptions?.length ? { reasoningOptions } : {}),
      };
    });
  };

  const cancelCloudPrompt = (state: BridgeRunState) => {
    state.canceled = true;
    const child = state.child;
    if (child && !child.killed) {
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
      const killer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }, 2_000);
      killer.unref?.();
    }
  };

  const runCodexExec = async (
    tmpDir: string,
    req: BridgeRunRequest,
    imagePaths: string[],
    overrideModel: string | null,
    state: BridgeRunState,
    onDelta: (patch: { text?: string; stage?: string }) => void,
  ): Promise<{ ok: boolean; text: string; error?: string; modelNotFound?: boolean }> => {
    const args = [
      'exec',
      '--json',
      '--ephemeral',
      '--skip-git-repo-check',
      '--ignore-user-config',
      '--sandbox',
      req.mode === 'Build' ? 'workspace-write' : 'read-only',
      '-C',
      tmpDir,
    ];
    if (overrideModel && overrideModel !== 'default') {
      args.push('-m', overrideModel);
    }
    if (req.reasoning && req.reasoning !== 'default') {
      args.push('-c', `model_reasoning_effort="${req.reasoning.replace(/"/g, '')}"`);
    }
    if (req.serviceTier && req.serviceTier !== 'default') {
      args.push('-c', `service_tier="${req.serviceTier.replace(/"/g, '')}"`);
    }
    for (const img of imagePaths) {
      args.push('-i', img);
    }

    return new Promise((resolve) => {
      const child = spawn(subscriptions.binary('codex'), args, { cwd: tmpDir, env: workbenchSubscriptionEnv('codex'), stdio: ['pipe', 'pipe', 'pipe'] });
      state.child = child;
      const rl = createInterface({ input: child.stdout });
      let finalText = '';
      let lastError = '';
      let stderrTail = '';
      let settled = false;

      const finish = (result: { ok: boolean; text: string; error?: string; modelNotFound?: boolean }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        rl.close();
        resolve(result);
      };

      const timer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch { /* ignore */ }
        finish({ ok: false, text: finalText, error: 'Codex timed out after 3 minutes.' });
      }, RUN_TIMEOUT_MS);
      timer.unref?.();

      child.stderr.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
      });

      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const ev = JSON.parse(trimmed) as {
            type?: string;
            message?: string;
            error?: { message?: string };
            item?: {
              type?: string;
              text?: string;
              command?: string;
              changes?: Array<{ path?: string }>;
            };
          };
          if (ev.type === 'turn.started') {
            onDelta({ stage: 'Thinking…' });
          } else if (ev.type === 'item.completed' || ev.type === 'item.updated') {
            const item = ev.item;
            if (item?.type === 'agent_message' && typeof item.text === 'string' && item.text.trim()) {
              finalText = item.text.trim();
              onDelta({ text: finalText });
            } else if (item?.type === 'file_change' && Array.isArray(item.changes)) {
              const first = item.changes[0]?.path;
              onDelta({ stage: first ? `Editing ${path.basename(first)}…` : 'Editing files…' });
            } else if (item?.type === 'command_execution') {
              onDelta({ stage: 'Inspecting project files…' });
            }
          } else if (ev.type === 'error' && typeof ev.message === 'string') {
            lastError = ev.message;
          } else if (ev.type === 'turn.failed' && typeof ev.error?.message === 'string') {
            lastError = ev.error.message;
          }
        } catch {
          // ignore malformed JSONL
        }
      });

      child.once('error', (err) => {
        finish({ ok: false, text: finalText, error: `Could not launch Codex CLI: ${err.message}` });
      });

      child.once('close', (code) => {
        if (state.canceled) {
          finish({ ok: false, text: finalText, error: 'Stopped.' });
          return;
        }
        const modelNotFound = /model_not_found|model_not_in_accessible_catalog/i.test(lastError);
        if (code === 0 && !lastError) {
          finish({ ok: true, text: finalText });
          return;
        }
        let cleanError = lastError || stderrTail.trim() || `Codex exited with code ${code ?? 'unknown'}.`;
        try {
          const nested = JSON.parse(lastError) as { error?: { message?: string } };
          if (nested.error?.message) cleanError = nested.error.message;
        } catch {
          // keep raw error
        }
        finish({ ok: false, text: finalText, error: cleanError, modelNotFound });
      });

      child.stdin.on('error', () => {});
      child.stdin.end(req.prompt);
    });
  };

  const runClaudeExec = async (
    tmpDir: string,
    req: BridgeRunRequest,
    state: BridgeRunState,
    onDelta: (patch: { text?: string; stage?: string }) => void,
  ): Promise<{ ok: boolean; text: string; error?: string }> => {
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--setting-sources', ''];
    if (req.mode === 'Build') {
      args.push('--permission-mode', 'acceptEdits');
    }
    if (req.model && req.model !== 'default') {
      args.push('--model', req.model);
    }

    return new Promise((resolve) => {
      const child = spawn(subscriptions.binary('claude'), args, { cwd: tmpDir, env: workbenchSubscriptionEnv('claude'), stdio: ['pipe', 'pipe', 'pipe'] });
      state.child = child;
      const rl = createInterface({ input: child.stdout });
      let finalText = '';
      let stderrTail = '';
      let settled = false;

      const finish = (result: { ok: boolean; text: string; error?: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        rl.close();
        resolve(result);
      };

      const timer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch { /* ignore */ }
        finish({ ok: false, text: finalText, error: 'Claude Code timed out after 3 minutes.' });
      }, RUN_TIMEOUT_MS);
      timer.unref?.();

      child.stderr.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
      });

      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const ev = JSON.parse(trimmed) as {
            type?: string;
            result?: string;
            is_error?: boolean;
            message?: { content?: Array<{ type?: string; text?: string; name?: string }> };
          };
          if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
            const parts = ev.message.content
              .filter((c) => c.type === 'text' && typeof c.text === 'string')
              .map((c) => c.text!)
              .join('');
            if (parts.trim()) {
              finalText = parts.trim();
              onDelta({ text: finalText });
            } else if (ev.message.content.some((c) => c.type === 'tool_use')) {
              onDelta({ stage: 'Editing files…' });
            }
          } else if (ev.type === 'result' && typeof ev.result === 'string' && ev.result.trim()) {
            finalText = ev.result.trim();
            onDelta({ text: finalText });
          }
        } catch {
          // ignore malformed lines
        }
      });

      child.once('error', (err) => {
        finish({ ok: false, text: finalText, error: `Could not launch Claude Code CLI: ${err.message}` });
      });

      child.once('close', (code) => {
        if (state.canceled) return finish({ ok: false, text: finalText, error: 'Stopped.' });
        if (code === 0) return finish({ ok: true, text: finalText });
        finish({ ok: false, text: finalText, error: stderrTail.trim() || `Claude Code exited with code ${code ?? 'unknown'}.` });
      });

      child.stdin.on('error', () => {});
      child.stdin.end(req.prompt);
    });
  };

  const runAntigravityExec = async (
    tmpDir: string,
    req: BridgeRunRequest,
    state: BridgeRunState,
    onDelta: (patch: { text?: string; stage?: string }) => void,
  ): Promise<{ ok: boolean; text: string; error?: string }> => {
    const args = ['--input-format', 'stream-json', '--output-format', 'stream-json'];

    return new Promise((resolve) => {
      const child = spawn('agy', args, { cwd: tmpDir, stdio: ['pipe', 'pipe', 'pipe'] });
      state.child = child;
      const rl = createInterface({ input: child.stdout });
      let finalText = '';
      let stderrTail = '';
      let settled = false;

      const finish = (result: { ok: boolean; text: string; error?: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        rl.close();
        resolve(result);
      };

      const timer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch { /* ignore */ }
        finish({ ok: false, text: finalText, error: 'Antigravity timed out after 3 minutes.' });
      }, RUN_TIMEOUT_MS);
      timer.unref?.();

      child.stderr.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
      });

      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const ev = JSON.parse(trimmed) as {
            event?: string;
            type?: string;
            text?: string;
            delta?: string;
            message?: { content?: string };
          };
          const chunk =
            typeof ev.delta === 'string'
              ? ev.delta
              : typeof ev.text === 'string'
                ? ev.text
                : typeof ev.message?.content === 'string'
                  ? ev.message.content
                  : '';
          if (chunk) {
            finalText = ev.delta ? finalText + chunk : chunk;
            onDelta({ text: finalText.trim() });
          }
        } catch {
          // ignore malformed lines
        }
      });

      child.once('error', (err) => {
        finish({ ok: false, text: finalText, error: `Could not launch Antigravity CLI: ${err.message}` });
      });

      child.once('close', (code) => {
        if (state.canceled) return finish({ ok: false, text: finalText, error: 'Stopped.' });
        if (code === 0) return finish({ ok: true, text: finalText.trim() });
        finish({ ok: false, text: finalText.trim(), error: stderrTail.trim() || `Antigravity exited with code ${code ?? 'unknown'}.` });
      });

      child.stdin.on('error', () => {});
      child.stdin.end(`${JSON.stringify({ event: 'user', message: { content: req.prompt } })}\n`);
    });
  };

  const runCloudPrompt = async (
    req: BridgeRunRequest,
    runState: BridgeRunState,
    onDelta: (patch: { text?: string; stage?: string }) => void,
  ): Promise<BridgeRunResult> => {
    const entries = Object.entries(req.files ?? {});
    if (entries.length === 0 || entries.length > MAX_BRIDGE_FILES) {
      return { ok: false, status: 'failed', text: '', files: {}, error: 'Invalid project files.' };
    }
    let totalBytes = 0;
    for (const [filePath, content] of entries) {
      if (!SAFE_PROJECT_FILE_RE.test(filePath) || typeof content !== 'string') {
        return { ok: false, status: 'failed', text: '', files: {}, error: `Unsupported file path: ${filePath}` };
      }
      totalBytes += Buffer.byteLength(content, 'utf8');
      if (totalBytes > MAX_BRIDGE_PROJECT_BYTES) {
        return { ok: false, status: 'failed', text: '', files: {}, error: 'Project files exceed the local bridge size limit.' };
      }
    }

    const runsRoot = path.join(directory, 'cloud-runs');
    await mkdir(runsRoot, { recursive: true, mode: 0o700 });
    const tmpDir = await mkdtemp(path.join(runsRoot, 'run-'));

    try {
      onDelta({ stage: 'Preparing local workspace…' });
      for (const [filePath, content] of entries) {
        const dest = path.join(tmpDir, filePath);
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, content, 'utf8');
      }

      const imagePaths: string[] = [];
      const attachmentRefs: string[] = [];
      if (Array.isArray(req.attachments) && req.attachments.length > 0) {
        const attachDir = path.join(tmpDir, 'attachments');
        await mkdir(attachDir, { recursive: true });
        for (let i = 0; i < Math.min(req.attachments.length, 10); i += 1) {
          const item = req.attachments[i] as BridgeAttachmentPayload;
          const safeName = `${i + 1}-${sanitizeAttachmentName(typeof item?.name === 'string' ? item.name : '', i)}`;
          const dest = path.join(attachDir, safeName);
          if (typeof item?.base64 === 'string' && item.base64) {
            const buf = Buffer.from(item.base64, 'base64');
            if (buf.length <= MAX_ATTACHMENT_BYTES) {
              await writeFile(dest, buf);
              attachmentRefs.push(`attachments/${safeName}`);
              if (IMAGE_EXT_RE.test(safeName) || (typeof item.mimeType === 'string' && item.mimeType.startsWith('image/'))) {
                imagePaths.push(dest);
              }
            }
          } else if (typeof item?.text === 'string') {
            if (Buffer.byteLength(item.text, 'utf8') <= MAX_ATTACHMENT_BYTES) {
              await writeFile(dest, item.text, 'utf8');
              attachmentRefs.push(`attachments/${safeName}`);
            }
          }
        }
      }

      if (runState.canceled) {
        return { ok: false, status: 'canceled', text: 'Stopped.', files: {} };
      }

      const effectivePrompt = attachmentRefs.length > 0
        ? `${req.prompt}\n\nAttached files saved in workspace: ${attachmentRefs.join(', ')}. Inspect them as reference material.`
        : req.prompt;
      const effectiveReq: BridgeRunRequest = { ...req, prompt: effectivePrompt };

      onDelta({ stage: `Running ${req.agentId === 'codex' ? 'Codex' : req.agentId === 'claude' ? 'Claude Code' : 'Antigravity'}…` });

      let outcome: { ok: boolean; text: string; error?: string; modelNotFound?: boolean };
      if (req.agentId === 'codex') {
        outcome = await runCodexExec(tmpDir, effectiveReq, imagePaths, req.model ?? null, runState, onDelta);
        if (!outcome.ok && outcome.modelNotFound && req.model && !runState.canceled) {
          onDelta({ stage: 'Retrying with default ChatGPT Codex model…' });
          outcome = await runCodexExec(tmpDir, effectiveReq, imagePaths, null, runState, onDelta);
        }
      } else if (req.agentId === 'claude') {
        outcome = await runClaudeExec(tmpDir, effectiveReq, runState, onDelta);
      } else {
        outcome = await runAntigravityExec(tmpDir, effectiveReq, runState, onDelta);
      }

      if (runState.canceled) {
        return { ok: false, status: 'canceled', text: outcome.text || 'Stopped.', files: {} };
      }
      if (!outcome.ok) {
        return { ok: false, status: 'failed', text: outcome.text, files: {}, error: outcome.error };
      }

      const changedFiles: Record<string, string> = {};
      if (req.mode === 'Build') {
        const afterFiles = await readPreviewFilesRecursive(tmpDir);
        for (const [filePath, content] of Object.entries(afterFiles)) {
          if (req.files[filePath] !== content) {
            changedFiles[filePath] = content;
          }
        }
      }

      const changedCount = Object.keys(changedFiles).length;
      const summary = outcome.text || (changedCount > 0 ? `Updated ${changedCount} ${changedCount === 1 ? 'file' : 'files'}.` : 'Done.');
      return { ok: true, status: 'succeeded', text: summary, files: changedFiles };
    } finally {
      void rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  };

  const startProviderLogin = async (provider: BridgeProviderId): Promise<BridgeLoginResult> => {
    if (provider === 'codex') {
      try {
        login?.stop();
        login = beginCodexLogin(dataDir);
        return { ok: true, status: 200, data: { url: await login.url } };
      } catch (error) {
        return { ok: false, status: 503, data: { error: (error as Error).message } };
      }
    }
    if (provider === 'claude') {
      return new Promise((resolve) => {
        execFile('claude', ['--version'], { cwd: dataDir, timeout: 4_000 }, (error) => {
          const code = (error as NodeJS.ErrnoException | null)?.code;
          if (code === 'ENOENT') {
            resolve({
              ok: false,
              status: 503,
              data: {
                installed: false,
                command: 'npm install -g @anthropic-ai/claude-code && claude',
                error: 'Claude Code CLI is not installed yet. Run the command below in Terminal, sign in with your Claude account, then click Check sign-in.',
              },
            });
            return;
          }
          resolve({
            ok: true,
            status: 200,
            data: {
              installed: true,
              command: 'claude auth login',
              message: 'Run `claude auth login` in Terminal to sign in with your Claude account, then click Check sign-in.',
            },
          });
        });
      });
    }
    return new Promise((resolve) => {
      execFile('agy', ['--version'], { cwd: dataDir, timeout: 4_000 }, (error) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === 'ENOENT') {
          resolve({
            ok: false,
            status: 503,
            data: {
              installed: false,
              command: 'agy',
              error: 'Antigravity CLI (`agy`) was not found on this machine. Install Antigravity CLI, run `agy` in Terminal, then click Check sign-in.',
            },
          });
          return;
        }
        resolve({
          ok: true,
          status: 200,
          data: {
            installed: true,
            command: 'agy',
            message: 'Run `agy` in Terminal to sign in with your Antigravity account, then click Check sign-in.',
          },
        });
      });
    });
  };

  const cloudBridge = new WorkbenchCloudBridge(dataDir, {
    getProviders: async () => {
      const [codex, claude, antigravity] = await Promise.all([
        checkCodexStatus(),
        checkClaudeStatus(),
        checkAntigravityStatus(),
      ]);
      return { codex, claude, antigravity };
    },
    getAgents: getBridgeAgents,
    startLogin: startProviderLogin,
  });
  void cloudBridge.start();

  app.get(WORKBENCH_LOCAL_CONNECT_PATH, requireWorkbenchBridgeRequest, (req, res) => {
    const origin = typeof req.query.origin === 'string' ? allowedBridgeOrigin(req.query.origin) : null;
    if (!origin || origin === 'od://app') return res.status(403).type('text').send('Open Proto Cloud to connect the local agent.');
    sendWorkbenchLocalConnection(res, origin);
  });

  app.options('/api/workbench/bridge-health', requireWorkbenchBridgeRequest);
  app.get('/api/workbench/bridge-health', requireWorkbenchBridgeRequest, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, bridge: 'proto-local', version: '0.25.1', companion: true, subscriptionSetup: true });
  });

  app.options('/api/workbench/bridge-agents', requireWorkbenchBridgeRequest);
  app.get('/api/workbench/bridge-agents', requireWorkbenchBridgeRequest, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const agents = await getBridgeAgents();
    res.json({ ok: true, agents, subscriptionSetup: true });
  });

  app.options('/api/workbench/bridge-run', requireWorkbenchBridgeRequest);
  app.post('/api/workbench/bridge-run', requireWorkbenchBridgeRequest, async (req, res) => {
    if (!allowedBridgeOrigin(req.get('origin')) || !req.is('application/json')) {
      return sendApiError(res, 403, 'FORBIDDEN', 'A trusted Workbench origin is required to run the local agent.');
    }
    const body = (req.body ?? {}) as Partial<BridgeRunRequest>;
    const runId = typeof body.runId === 'string' && body.runId.trim() ? body.runId.trim() : randomUUID();
    const agentId = body.agentId;
    const mode = body.mode;
    const prompt = typeof body.prompt === 'string' ? body.prompt : '';
    const files = body.files && typeof body.files === 'object' && !Array.isArray(body.files)
      ? body.files as Record<string, string>
      : {};
    if (
      (agentId !== 'codex' && agentId !== 'claude' && agentId !== 'antigravity') ||
      (mode !== 'Build' && mode !== 'Ask' && mode !== 'Plan') ||
      !prompt.trim()
    ) {
      return res.status(400).json({ ok: false, error: 'Invalid prompt request.' });
    }

    const provider = await subscriptions.status(agentId);
    if (provider.state !== 'connected') {
      return res.status(409).json({ ok: false, error: 'Your local AI account is signed out. Open AI accounts to sign in again.' });
    }
    if (res.destroyed) return;

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.flushHeaders?.();

    const writeLine = (frame: Record<string, unknown>) => {
      if (res.writableEnded) return;
      try { res.write(`${JSON.stringify(frame)}\n`); } catch { /* ignore */ }
    };

    const runState: BridgeRunState = { canceled: false };
    res.on('close', () => {
      if (!res.writableEnded) cancelCloudPrompt(runState);
    });

    const result = await runCloudPrompt(
      {
        runId,
        agentId,
        mode,
        prompt,
        model: typeof body.model === 'string' ? body.model : null,
        reasoning: typeof body.reasoning === 'string' ? body.reasoning : null,
        serviceTier: typeof body.serviceTier === 'string' ? body.serviceTier : null,
        files,
        attachments: Array.isArray(body.attachments) ? body.attachments : undefined,
      },
      runState,
      (patch) => writeLine({ type: 'delta', ...patch }),
    ).catch((): BridgeRunResult => ({
      ok: false, status: 'failed', text: '', files: {}, error: 'Could not complete the local agent run.',
    }));
    writeLine({ type: 'done', ...result });
    res.end();
  });

  app.get('/api/workbench/bridge-pair', requireWorkbenchBridgeRequest, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const channel = typeof req.query.channel === 'string' ? req.query.channel.trim() : '';
    const requestedOrigin = typeof req.query.origin === 'string' ? req.query.origin.trim() : DEFAULT_TRUSTED_CLOUD_ORIGINS[0]!;
    const trustedOrigin = allowedBridgeOrigin(requestedOrigin);
    if (!isValidBridgeChannel(channel) || !trustedOrigin) {
      return res.status(400).send(renderPairHtml('Invalid pairing request', 'Return to proto.dsgn and try connecting again.', false));
    }
    try {
      await cloudBridge.pair({ channel, origin: trustedOrigin });
      return res.status(200).send(renderPairHtml('Local Agent connected', 'Returning to proto.dsgn…', true));
    } catch {
      return res.status(502).send(renderPairHtml('Could not complete pairing', 'Return to proto.dsgn and try again.', false));
    }
  });

  app.options('/api/workbench/codex-login', requireWorkbenchBridgeRequest);
  app.get('/api/workbench/codex-login', requireWorkbenchBridgeRequest, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await checkCodexStatus());
  });

  app.options('/api/workbench/claude-login', requireWorkbenchBridgeRequest);
  app.get('/api/workbench/claude-login', requireWorkbenchBridgeRequest, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await checkClaudeStatus());
  });

  app.options('/api/workbench/antigravity-login', requireWorkbenchBridgeRequest);
  app.get('/api/workbench/antigravity-login', requireWorkbenchBridgeRequest, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await checkAntigravityStatus());
  });

  for (const provider of BRIDGE_AGENT_IDS) {
    app.post(`/api/workbench/${provider}-login`, requireWorkbenchBridgeRequest, async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const action: unknown = req.body?.action;
      if (action === undefined) {
        const result = await startProviderLogin(provider);
        return res.status(result.status).json(result.data);
      }
      if (!allowedBridgeOrigin(req.get('origin')) || !req.is('application/json')) {
        return sendApiError(res, 403, 'FORBIDDEN', 'A trusted Workbench origin is required to manage subscriptions.');
      }
      if (action !== 'status' && action !== 'install' && action !== 'start' && action !== 'cancel') {
        return sendApiError(res, 400, 'BAD_REQUEST', 'Unknown subscription action.');
      }
      const controller = new AbortController();
      const abort = () => controller.abort();
      res.once('close', abort);
      try {
        return res.json(await subscriptions.act(provider, action satisfies WorkbenchSubscriptionAction, controller.signal));
      } finally {
        res.off('close', abort);
      }
    });
  }

  function fileFor(req: Request, res: Response) {
    const key = String(req.params.key);
    const project = req.query.project;
    res.setHeader('Cache-Control', 'no-store');
    if (req.query.archive === '1') {
      const ids = typeof project === 'string' ? scopedProjectId.exec(project) : null;
      if (!ids || (!projectArchiveCollections.has(key) && !isWorkbenchPageArchiveKey(key))) {
        res.status(400).json({ error: 'Invalid Workbench project archive.' });
        return;
      }
      const fileName = key.replace(':', '-') + '.json';
      return path.join(dataDir, 'Project', ids[1]!.toLowerCase(), ids[2]!.toLowerCase(), fileName);
    }
    if (!collections.has(key)) {
      res.status(404).json({ error: 'Unknown Workbench data.' });
      return;
    }
    if (project !== undefined && (typeof project !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(project))) {
      res.status(400).json({ error: 'Invalid Workbench project.' });
      return;
    }
    return path.join(project ? path.join(directory, 'projects', project) : directory, key + '.json');
  }

  async function handlePages(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Open the local Workbench to access Pages.' });
    const { project, page } = req.query;
    const write = req.method === 'POST';
    try {
      if ((project !== 'atlas' && !isWorkbenchPageId(project)) || (page !== undefined && !isWorkbenchPageId(page))
        || (write && page !== undefined)) {
        throw new WorkbenchPageError('PWB08');
      }
      const scope = options?.pageProjects;
      const source = project === 'atlas' ? {
        readStarter: async () => { throw new WorkbenchPageError('PWB08'); },
        readFlow: async () => null,
      } : scope?.legacySource(project);
      if (!source) throw new WorkbenchPageError('PWB01');
      if (project !== 'atlas' && scope && !await scope.authorize(req, res, project,
        write ? { mode: 'write', capability: 'writeFiles' } : { mode: 'read' })) return;
      const parent = project === 'atlas' ? directory : path.join(directory, 'projects', project);
      if (write) {
        const command = parseWorkbenchPageCommand(req.body);
        if (Buffer.byteLength(JSON.stringify(command)) > WORKBENCH_PAGE_REQUEST_BYTES) throw new WorkbenchPageError('PWB09');
        return res.json(await enqueueStateWrite(parent, () => changeLocalWorkbenchPages(parent, project, command, source)));
      }
      const store = await readLocalWorkbenchPages(parent);
      if (page !== undefined) {
        const content = store?.contents[page];
        if (!content) throw new WorkbenchPageError('PWB01');
        return res.json(content);
      }
      return res.json({ pageIndex: store?.pageIndex ?? null } satisfies WorkbenchPageIndexResponse);
    } catch (error) {
      if (error instanceof WorkbenchPageError) return res.status(error.status).json({ error: error.message, code: error.code });
      return res.status(500).json({ error: 'Could not access local Workbench Pages.' });
    }
  }

  app.get('/api/workbench/pages', requireWorkbenchStateRequest, handlePages);
  app.post('/api/workbench/pages', requireWorkbenchStateRequest, handlePages);

  app.get('/api/workbench/local-state/:key', requireWorkbenchStateRequest, async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Open the local Workbench to read files.' });
    const file = fileFor(req, res);
    if (!file) return;
    try {
      return res.json(await readWorkbenchState(file));
    } catch {
      return res.status(500).json({ error: 'Could not read the local Workbench file.' });
    }
  });

  app.put('/api/workbench/local-state/:key', requireWorkbenchStateRequest, async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Open the local Workbench to save files.' });
    const file = fileFor(req, res);
    if (!file) return;
    const { version, data } = req.body ?? {};
    const key = String(req.params.key);
    const arrayExpected = collections.get(key) === 'array';
    const validShape = isWorkbenchPageArchiveKey(key)
      ? isWorkbenchPageArchiveData(key, data)
      : data && typeof data === 'object'
        && (Array.isArray(data) === arrayExpected || (key === 'annotations' && Array.isArray(data.items)));
    if ((version !== null && (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version))) || !validShape) {
      return res.status(400).json({ error: 'Invalid Workbench data.' });
    }

    try {
      const parent = path.dirname(file);
      const result = await enqueueStateWrite(parent, async () => {
        if (req.query.archive !== '1' && WORKBENCH_PAGE_LEGACY_COLLECTIONS.some(collection => collection === key)
          && existsSync(path.join(parent, 'pages.json'))) throw new WorkbenchPageError('PWB10');
        const current = await readWorkbenchState(file);
        if (current.version !== version) return { conflict: true, version: current.version };
        const source = JSON.stringify(data, null, 2) + '\n';
        const nextVersion = createHash('sha256').update(source).digest('hex');
        if (current.version !== nextVersion) await writeWorkbenchState(file, source);
        return { conflict: false, version: nextVersion };
      });
      if (result.conflict) return res.status(409).json({ error: 'Another window saved changes. Reopen the Workbench to load them.' });
      return res.json({ version: result.version });
    } catch (error) {
      if (error instanceof WorkbenchPageError) return res.status(error.status).json({ error: error.message, code: error.code });
      return res.status(500).json({ error: 'Could not save the local Workbench file.' });
    }
  });
}
