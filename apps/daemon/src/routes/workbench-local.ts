import {
  WORKBENCH_LOCAL_CONNECT_PATH,
  WORKBENCH_PAGE_LEGACY_COLLECTIONS,
  WORKBENCH_PAGE_REQUEST_BYTES,
  WORKBENCH_PROJECT_ARCHIVE_COLLECTIONS,
  WORKBENCH_SHARE_MAX_HTML_BYTES,
  WorkbenchPageError,
  buildWorkbenchPageRunResult,
  isWorkbenchPageDocument,
  isWorkbenchPageId,
  isWorkbenchPageRunFile,
  isWorkbenchShareToken,
  parseWorkbenchPageCommand,
  parseWorkbenchPageRunBase,
  parseWorkbenchPageRunTarget,
  resolveWorkbenchPageRunBase,
  stageWorkbenchPageRunFiles,
  workbenchPageRunGuidance,
  type WorkbenchPageIndexResponse,
  type WorkbenchPageRunResult,
  type WorkbenchPageRunTarget,
  type WorkbenchPageSnapshot,
  type WorkbenchSharePublishRequest,
  type WorkbenchShareToggleRequest,
  type WorkbenchSubscriptionAction,
} from '@open-design/contracts';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants, cpSync, existsSync, mkdirSync } from 'node:fs';
import { cp, lstat, mkdir, mkdtemp, open, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Express, NextFunction, Request, Response } from 'express';
import { isAntigravityAuthFailureText } from '../runtimes/auth.js';
import { readAppConfig } from '../app-config.js';
import {
  launchNative,
  nativeMarker,
  nativeOverlay,
  nativeUrl,
  snapshotFilesSignature,
  trustedApp,
} from '../design-systems/native-preview.js';
import { stageRuntime, seedApplication, pruneRuntime } from '../design-systems/import-runtime.js';
import { listSkills } from '../skills.js';
import { buildClaudeMcpJson, effectiveMcpAuthMode, readMcpConfig, type McpServerConfig } from '../mcp-config.js';
import { isTokenExpired, readAllTokens } from '../mcp-tokens.js';
import { createRunWatchdog } from '../runtimes/chat-run-lifecycle.js';
import { parseAntigravityModels } from '../runtimes/defs/antigravity.js';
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
import {
  auditInteractionFiles,
  formatInteractionFindings,
} from '../artifacts/interaction-audit.js';
import { sendWorkbenchLocalConnection } from './workbench-local-connection.js';
import { createWorkbenchSubscriptions, workbenchSubscriptionEnv } from './workbench-subscriptions.js';
import { WorkbenchShareRelay } from '../workbench/share-relay.js';
import { getLocalProtoUpdateStatus, startLocalProtoUpdate } from '../workbench/local-update.js';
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
// Watchdog for local bridge runs. A run is only killed when the agent goes
// silent for the full inactivity window (any stdout/stderr resets it), or
// when it exceeds an absolute ceiling. The historical fixed 180s cap killed
// long generations mid-explore even while the agent was actively working.
const DEFAULT_RUN_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_RUN_MAX_TIMEOUT_MS = 30 * 60 * 1000;

function envTimeoutMs(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function runWatchdogTimeouts(): { inactivityMs: number; maxMs: number } {
  return {
    inactivityMs: envTimeoutMs('OD_WORKBENCH_RUN_INACTIVITY_TIMEOUT_MS', DEFAULT_RUN_INACTIVITY_TIMEOUT_MS),
    maxMs: envTimeoutMs('OD_WORKBENCH_RUN_MAX_TIMEOUT_MS', DEFAULT_RUN_MAX_TIMEOUT_MS),
  };
}

/**
 * Design-system seeding for staged Build runs. Prompt-only instructions
 * ("mirror these tokens") lose against the starter template's own theme:
 * the agent edits around the existing shadcn variables and the brand never
 * lands. Seeding is deterministic instead — the linked DS tokens are
 * physically appended to the staged stylesheet (so they win the cascade),
 * common template variable names are aliased onto DS schema variables,
 * and the starter's hard-coded `--font-sans` is pointed at the DS font.
 * The seeded file flows back through the normal changed-files commit, so
 * the project permanently carries the DS theme.
 */
export const DS_SEED_MARKER = '/* proto:design-system-seed */';

/** Template (shadcn-style) variable → DS schema variable. */
export const DS_TEMPLATE_ALIASES: Readonly<Record<string, string>> = {
  '--primary': '--accent',
  '--primary-foreground': '--accent-on',
  '--background': '--bg',
  '--foreground': '--fg',
  '--card': '--surface',
  '--card-foreground': '--fg',
  '--popover': '--surface',
  '--popover-foreground': '--fg',
  '--secondary': '--surface-warm',
  '--secondary-foreground': '--fg',
  '--muted-foreground': '--muted',
  '--accent-foreground': '--accent-on',
  '--input': '--border',
  '--ring': '--accent',
  '--destructive': '--danger',
  '--destructive-foreground': '--accent-on',
};

export function buildDesignSystemSeedBlock(schemaCss: string, sourceCss: string): string {
  const combined = [schemaCss, sourceCss].map((css) => css.trim()).filter(Boolean).join('\n\n');
  if (!combined) return '';
  const declared = new Set(
    [...combined.matchAll(/(--[a-z0-9-]+)\s*:/gi)].flatMap((m) => (m[1] ? [m[1].toLowerCase()] : [])),
  );
  const aliases = Object.entries(DS_TEMPLATE_ALIASES)
    .filter(([alias, target]) => declared.has(target) && !declared.has(alias))
    .map(([alias, target]) => `  ${alias}: var(${target});`);
  const aliasBlock = aliases.length > 0 ? `\n:root {\n${aliases.join('\n')}\n}` : '';
  return `${DS_SEED_MARKER}\n${combined}${aliasBlock}\n`;
}

export function injectDesignSystemSeed(existingCss: string, seedBlock: string): string {
  if (!seedBlock.trim() || existingCss.includes(DS_SEED_MARKER)) return existingCss;
  const hasFontBody = /--font-body\s*:/i.test(seedBlock);
  const fontFixed = hasFontBody
    ? existingCss.replace(/--font-sans:\s*[^;]+;/i, '--font-sans: var(--font-body);')
    : existingCss;
  return `${fontFixed.replace(/\s*$/, '')}\n\n${seedBlock}`;
}

type BridgeRunState = { child?: ChildProcess; canceled: boolean };
type PageBridgeRunRequest = BridgeRunRequest & { localPage?: boolean; page?: { target: WorkbenchPageRunTarget; base: WorkbenchPageSnapshot | null } };
type PageBridgeRunResult = BridgeRunResult & { pageResult?: WorkbenchPageRunResult };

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
  skillRoots?: readonly string[];
  pageProjects?: {
    authorize: AuthorizeProjectRequest;
    legacySource: (projectId: string) => LocalWorkbenchLegacySource | null;
    syncFiles?: (projectId: string, files: Record<string, string>) => Promise<void>;
    projectDir?: (projectId: string) => string | null;
    designSystemDir?: (projectId: string) => { id: string; dir: string } | null;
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
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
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

function beginCodexLogin(cwd: string, bin = 'codex') {
  const child = spawn(bin, ['app-server'], { cwd, env: workbenchSubscriptionEnv('codex'), stdio: ['pipe', 'pipe', 'ignore'] });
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
async function probeCleanCodexModels(bin = 'codex'): Promise<BridgeModelOption[] | null> {
  const codexDir = process.env.CODEX_HOME || path.join(homedir(), '.codex');
  const authPath = path.join(codexDir, 'auth.json');
  if (!existsSync(authPath)) return null;

  let tmpHome = '';
  try {
    tmpHome = await mkdtemp(path.join(tmpdir(), 'proto-codex-models-'));
    await symlink(authPath, path.join(tmpHome, 'auth.json'));

    return await new Promise<BridgeModelOption[] | null>((resolve) => {
      const child = spawn(bin, ['app-server'], {
        env: { ...workbenchSubscriptionEnv('codex'), CODEX_HOME: tmpHome },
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

async function readStagedPageFiles(root: string): Promise<Record<string, string>> {
  const files: Record<string, string> = Object.create(null) as Record<string, string>;
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let bytes = 0;
  async function walk(directory: string) {
    const entries = await readdir(path.join(root, directory), { withFileTypes: true });
    for (const entry of entries) {
      const relative = directory ? `${directory}/${entry.name}` : entry.name;
      if (!isWorkbenchPageRunFile(relative)) continue;
      if (entry.isDirectory()) {
        await walk(relative);
      } else if (entry.isFile()) {
        const file = await open(path.join(root, relative), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          const info = await file.stat();
          if (!info.isFile() || info.nlink !== 1) continue;
          bytes += info.size;
          if (bytes > WORKBENCH_PAGE_REQUEST_BYTES) throw new WorkbenchPageError('PWB09');
          const content = await file.readFile();
          if (content.length !== info.size) throw new WorkbenchPageError('PWB08');
          // Page storage is a text map. Skip generated binary assets.
          if (content.includes(0)) continue;
          try { files[relative] = utf8.decode(content); } catch { /* Binary output. */ }
        } finally {
          await file.close();
        }
      }
    }
  }
  await walk('');
  return files;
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
  const activePageRuns = new Set<string>();
  let login: ReturnType<typeof beginCodexLogin> | undefined;
  let cleanCodexModelsCache: { models: BridgeModelOption[]; fetchedAt: number } | null = null;
  let antigravityModelsCache: { models: BridgeModelOption[]; fetchedAt: number } | null = null;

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
      execFile(subscriptions.binary('antigravity'), ['usage', '--json'], { cwd: dataDir, env: workbenchSubscriptionEnv('antigravity'), timeout: 8_000 }, (error, stdout, stderr) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        let connected = false;
        if (!error && !isAntigravityAuthFailureText(`${stdout}\n${stderr}`)) {
          try { connected = Boolean(JSON.parse(stdout)); } catch { /* Keep authentication unconfirmed. */ }
        }
        resolve({ installed: code !== 'ENOENT', connected });
      });
    });

  const probeAntigravityModels = (): Promise<BridgeModelOption[] | null> =>
    new Promise((resolve) => {
      execFile(subscriptions.binary('antigravity'), ['models'], { cwd: dataDir, env: workbenchSubscriptionEnv('antigravity'), timeout: 8_000, maxBuffer: 512 * 1024 }, (error, stdout) => {
        if (error) return resolve(null);
        const parsed = parseAntigravityModels(stdout);
        if (!parsed || parsed.length === 0) return resolve(null);
        resolve(parsed.map((item) => ({ id: item.id, label: item.label || item.id, enabled: true })));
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
        const probed = await probeCleanCodexModels(subscriptions.binary('codex'));
        if (probed && probed.length > 0) {
          cleanCodexModelsCache = { models: probed, fetchedAt: now };
          cleanCodexModels = probed;
        }
      }
    }

    let liveAntigravityModels: BridgeModelOption[] | null = null;
    if (agyStatus.installed && agyStatus.connected) {
      const now = Date.now();
      if (antigravityModelsCache && now - antigravityModelsCache.fetchedAt < 5 * 60_000) {
        liveAntigravityModels = antigravityModelsCache.models;
      } else {
        const probed = await probeAntigravityModels();
        if (probed && probed.length > 0) {
          antigravityModelsCache = { models: probed, fetchedAt: now };
          liveAntigravityModels = probed;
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
      const models = id === 'codex' && cleanCodexModels
        ? cleanCodexModels
        : id === 'antigravity' && liveAntigravityModels
          ? liveAntigravityModels
          : detectedModels;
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

  type BridgeTraceEvent = {
    id: string;
    kind: 'thought' | 'explore' | 'edit' | 'write' | 'tool';
    label: string;
    detail?: string;
    file?: string;
    status: 'running' | 'done';
  };
  type BridgeDeltaPatch = { text?: string; stage?: string; trace?: BridgeTraceEvent };

  const buildCodexMcpConfigArgs = (
    servers: McpServerConfig[],
    oauthTokens: Record<string, string>,
  ): string[] => {
    const out: string[] = [];
    for (const s of servers) {
      if (!s.enabled) continue;
      const key = s.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      if (!key) continue;
      if (s.transport === 'stdio' && s.command) {
        out.push('-c', `mcp_servers.${key}.command=${JSON.stringify(s.command)}`);
        if (s.args && s.args.length > 0) {
          out.push('-c', `mcp_servers.${key}.args=${JSON.stringify(s.args)}`);
        }
      } else if ((s.transport === 'http' || s.transport === 'sse') && s.url) {
        out.push('-c', `mcp_servers.${key}.url=${JSON.stringify(s.url)}`);
        const headers: Record<string, string> = {};
        for (const [hk, hv] of Object.entries(s.headers ?? {})) {
          if (typeof hv === 'string' && hv.trim() !== '') headers[hk] = hv;
        }
        const bearer = effectiveMcpAuthMode(s) === 'oauth' ? oauthTokens[s.id] : undefined;
        if (bearer && !Object.keys(headers).some((k) => k.toLowerCase() === 'authorization')) {
          headers['Authorization'] = `Bearer ${bearer}`;
        }
        const headerEntries = Object.entries(headers);
        if (headerEntries.length > 0) {
          const tomlTable = `{ ${headerEntries.map(([hk, hv]) => `${JSON.stringify(hk)} = ${JSON.stringify(hv)}`).join(', ')} }`;
          out.push('-c', `mcp_servers.${key}.http_headers=${tomlTable}`);
        }
      }
    }
    return out;
  };

  const runCodexExec = async (
    tmpDir: string,
    req: BridgeRunRequest,
    imagePaths: string[],
    overrideModel: string | null,
    state: BridgeRunState,
    onDelta: (patch: BridgeDeltaPatch) => void,
    mcpArgs: string[] = [],
  ): Promise<{ ok: boolean; text: string; error?: string; modelNotFound?: boolean }> => {
    const args = [
      'exec',
      '--json',
      '--ephemeral',
      '--skip-git-repo-check',
      '--ignore-user-config',
      '--ignore-rules',
      '--disable',
      'plugins',
      '-c',
      'approval_policy="never"',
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
    if (mcpArgs.length > 0) {
      args.push(...mcpArgs);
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
        watchdog.stop();
        rl.close();
        resolve(result);
      };

      const watchdog = createRunWatchdog({
        label: 'Codex',
        ...runWatchdogTimeouts(),
        onTimeout: (error) => {
          try { child.kill('SIGTERM'); } catch { /* ignore */ }
          finish({ ok: false, text: finalText, error });
        },
      });

      child.stderr.on('data', (chunk: Buffer) => {
        watchdog.touch();
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
      });

      rl.on('line', (line) => {
        watchdog.touch();
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const ev = JSON.parse(trimmed) as {
            type?: string;
            message?: string;
            error?: { message?: string };
            item?: {
              id?: string;
              type?: string;
              text?: string;
              command?: string;
              changes?: Array<{ path?: string; kind?: string }>;
            };
          };
          if (ev.type === 'turn.started') {
            onDelta({
              stage: 'Thinking…',
              trace: { id: 'codex-thought-0', kind: 'thought', label: 'Thinking', status: 'running' },
            });
          } else if (ev.type === 'item.started' || ev.type === 'item.completed' || ev.type === 'item.updated') {
            const item = ev.item;
            const done = ev.type === 'item.completed';
            if (item?.type === 'agent_message' && typeof item.text === 'string' && item.text.trim()) {
              finalText = item.text.trim();
              onDelta({ text: finalText });
            } else if (item?.type === 'reasoning') {
              const summary = typeof item.text === 'string' ? item.text.trim().slice(0, 600) : undefined;
              onDelta({
                stage: done ? 'Thought' : 'Thinking…',
                trace: {
                  id: item.id || 'codex-thought',
                  kind: 'thought',
                  label: done ? 'Thought' : 'Thinking',
                  ...(summary ? { detail: summary } : {}),
                  status: done ? 'done' : 'running',
                },
              });
            } else if (item?.type === 'file_change' && Array.isArray(item.changes)) {
              const files = item.changes
                .map((c) => (typeof c.path === 'string' ? c.path.replace(tmpDir, '').replace(/^\/+/, '') : ''))
                .filter(Boolean);
              const first = files[0];
              onDelta({
                stage: first ? `${done ? 'Updated' : 'Writing'} ${path.basename(first)}` : done ? 'Made changes' : 'Making changes…',
                trace: {
                  id: item.id || `file-${first || 'change'}`,
                  kind: 'write',
                  label: done
                    ? `Made changes · ${files.length || 1} ${files.length === 1 ? 'file' : 'files'}`
                    : 'Making changes',
                  ...(first ? { file: first } : {}),
                  ...(files.length > 0 ? { detail: files.join(', ') } : {}),
                  status: done ? 'done' : 'running',
                },
              });
            } else if (item?.type === 'command_execution') {
              const cmd = typeof item.command === 'string' ? item.command.trim().slice(0, 120) : undefined;
              onDelta({
                stage: done ? 'Explored project files' : 'Exploring project files…',
                trace: {
                  id: item.id || 'codex-explore',
                  kind: 'explore',
                  label: done ? 'Explored files' : 'Exploring files',
                  ...(cmd ? { detail: cmd } : {}),
                  status: done ? 'done' : 'running',
                },
              });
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
    onDelta: (patch: BridgeDeltaPatch) => void,
    mcpConfigPath?: string | null,
  ): Promise<{ ok: boolean; text: string; error?: string }> => {
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--setting-sources', ''];
    if (req.mode === 'Build') {
      args.push('--permission-mode', 'acceptEdits');
    }
    if (req.model && req.model !== 'default') {
      args.push('--model', req.model);
    }
    if (mcpConfigPath) {
      args.push('--mcp-config', mcpConfigPath);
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
        watchdog.stop();
        rl.close();
        resolve(result);
      };

      const watchdog = createRunWatchdog({
        label: 'Claude Code',
        ...runWatchdogTimeouts(),
        onTimeout: (error) => {
          try { child.kill('SIGTERM'); } catch { /* ignore */ }
          finish({ ok: false, text: finalText, error });
        },
      });

      child.stderr.on('data', (chunk: Buffer) => {
        watchdog.touch();
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
      });

      rl.on('line', (line) => {
        watchdog.touch();
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const ev = JSON.parse(trimmed) as {
            type?: string;
            result?: string;
            is_error?: boolean;
            message?: {
              content?: Array<{
                id?: string;
                type?: string;
                text?: string;
                thinking?: string;
                name?: string;
                input?: Record<string, unknown>;
              }>;
            };
          };
          if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
            for (const block of ev.message.content) {
              if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking.trim()) {
                onDelta({
                  stage: 'Thought',
                  trace: {
                    id: block.id || `claude-thought-${block.thinking.length}`,
                    kind: 'thought',
                    label: 'Thought',
                    detail: block.thinking.trim().slice(0, 600),
                    status: 'done',
                  },
                });
              } else if (block.type === 'tool_use') {
                const name = block.name || 'tool';
                const rawFile = typeof block.input?.file_path === 'string'
                  ? block.input.file_path
                  : typeof block.input?.path === 'string'
                    ? block.input.path
                    : undefined;
                const file = rawFile ? rawFile.replace(tmpDir, '').replace(/^\/+/, '') : undefined;
                const isWrite = /^(write|edit|multiedit|notebookedit)/i.test(name);
                const isExplore = /^(read|glob|grep|ls|find|bash)/i.test(name);
                onDelta({
                  stage: isWrite && file ? `Writing ${path.basename(file)}…` : isExplore ? 'Exploring files…' : `Running ${name}…`,
                  trace: {
                    id: block.id || `claude-tool-${name}-${file || ''}`,
                    kind: isWrite ? 'write' : isExplore ? 'explore' : 'tool',
                    label: isWrite ? 'Making changes' : isExplore ? 'Explored files' : name,
                    ...(file ? { file } : {}),
                    status: 'done',
                  },
                });
              }
            }
            const parts = ev.message.content
              .filter((c) => c.type === 'text' && typeof c.text === 'string')
              .map((c) => c.text!)
              .join('');
            if (parts.trim()) {
              finalText = parts.trim();
              onDelta({ text: finalText });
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
    onDelta: (patch: BridgeDeltaPatch) => void,
  ): Promise<{ ok: boolean; text: string; error?: string }> => {
    const args = [
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--disable-slash-commands',
    ];
    if (req.mode === 'Build') {
      args.push('--dangerously-skip-permissions');
    } else {
      args.push('--mode', 'plan');
    }
    if (req.model && req.model !== 'default') {
      args.push('--model', req.model);
    }

    return new Promise((resolve) => {
      const child = spawn(subscriptions.binary('antigravity'), args, {
        cwd: tmpDir,
        env: workbenchSubscriptionEnv('antigravity'),
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      state.child = child;
      const rl = createInterface({ input: child.stdout });
      let finalText = '';
      let lastError = '';
      let stderrTail = '';
      let settled = false;

      const finish = (result: { ok: boolean; text: string; error?: string }) => {
        if (settled) return;
        settled = true;
        watchdog.stop();
        rl.close();
        resolve(result);
      };

      const watchdog = createRunWatchdog({
        label: 'Antigravity',
        ...runWatchdogTimeouts(),
        onTimeout: (error) => {
          try { child.kill('SIGTERM'); } catch { /* ignore */ }
          finish({ ok: false, text: finalText, error });
        },
      });

      child.stderr.on('data', (chunk: Buffer) => {
        watchdog.touch();
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
      });

      rl.on('line', (line) => {
        watchdog.touch();
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const ev = JSON.parse(trimmed) as {
            event?: string;
            type?: string;
            text?: string;
            delta?: string;
            message?: { content?: string };
            step_update?: {
              step_index?: number;
              state?: string;
              step_type?: string;
              text_delta?: string;
              tool_name?: string;
              tool_info?: {
                name?: string;
                parameters?: Record<string, unknown>;
              };
            };
            result?: {
              status?: string;
              response?: string;
              error?: string;
            };
          };

          if (ev.event === 'init') {
            onDelta({
              stage: 'Thinking…',
              trace: { id: 'agy-thought-0', kind: 'thought', label: 'Thinking', status: 'running' },
            });
            return;
          }

          if (ev.event === 'step_update' && ev.step_update) {
            const step = ev.step_update;
            if (step.step_type === 'agent_response') {
              if (typeof step.text_delta === 'string' && step.text_delta.length > 0) {
                finalText += step.text_delta;
                onDelta({ text: finalText.trim() });
              }
              return;
            }
            if (step.step_type === 'tool') {
              const name = typeof step.tool_info?.name === 'string'
                ? step.tool_info.name
                : typeof step.tool_name === 'string'
                  ? step.tool_name
                  : 'tool';
              const params = step.tool_info?.parameters;
              const rawPath =
                (typeof params?.TargetFile === 'string' && params.TargetFile) ||
                (typeof params?.AbsolutePath === 'string' && params.AbsolutePath) ||
                (typeof params?.Path === 'string' && params.Path) ||
                (typeof params?.file_path === 'string' && params.file_path) ||
                (typeof params?.path === 'string' && params.path) ||
                undefined;
              const file = rawPath ? rawPath.replace(tmpDir, '').replace(/^\/+/, '') : undefined;
              const done = step.state === 'DONE' || step.state === 'ERROR';
              const isWrite = /^(write_to_file|replace_file_content|multi_replace_file_content|sed_file|write|edit)/i.test(name);
              const isExplore = /^(view_file|list_dir|find_by_name|grep_search|run_command|read|glob|grep|ls|find|bash)/i.test(name);
              onDelta({
                stage: isWrite && file
                  ? `${done ? 'Updated' : 'Writing'} ${path.basename(file)}`
                  : isExplore
                    ? done ? 'Explored project files' : 'Exploring project files…'
                    : done ? `Ran ${name}` : `Running ${name}…`,
                trace: {
                  id: `agy-step-${step.step_index ?? name}`,
                  kind: isWrite ? 'write' : isExplore ? 'explore' : 'tool',
                  label: isWrite
                    ? done ? 'Made changes' : 'Making changes'
                    : isExplore
                      ? done ? 'Explored files' : 'Exploring files'
                      : name,
                  ...(file ? { file } : {}),
                  status: done ? 'done' : 'running',
                },
              });
            }
            return;
          }

          if (ev.event === 'result' && ev.result) {
            if (ev.result.status && ev.result.status !== 'SUCCESS') {
              lastError = typeof ev.result.error === 'string' && ev.result.error.trim()
                ? ev.result.error.trim()
                : `Antigravity ended with status ${ev.result.status}.`;
              return;
            }
            if (!finalText.trim() && typeof ev.result.response === 'string' && ev.result.response.trim()) {
              finalText = ev.result.response.trim();
              onDelta({ text: finalText });
            }
            return;
          }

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
        if (code === 0 && !lastError) return finish({ ok: true, text: finalText.trim() });
        finish({ ok: false, text: finalText.trim(), error: lastError || stderrTail.trim() || `Antigravity exited with code ${code ?? 'unknown'}.` });
      });

      child.stdin.on('error', () => {});
      child.stdin.end(`${JSON.stringify({ event: 'user', message: { content: req.prompt } })}\n`);
    });
  };

  const runCloudPrompt = async (
    req: PageBridgeRunRequest,
    runState: BridgeRunState,
    onDelta: (patch: BridgeDeltaPatch) => void,
  ): Promise<PageBridgeRunResult> => {
    const entries = Object.entries(req.files ?? {});
    if (!req.page && (entries.length === 0 || entries.length > MAX_BRIDGE_FILES)) {
      return { ok: false, status: 'failed', text: '', files: {}, error: 'Invalid project files.' };
    }
    let totalBytes = 0;
    for (const [filePath, content] of entries) {
      if (!(req.page ? isWorkbenchPageRunFile(filePath) : SAFE_PROJECT_FILE_RE.test(filePath)) || typeof content !== 'string') {
        return { ok: false, status: 'failed', text: '', files: {}, error: `Unsupported file path: ${filePath}` };
      }
      totalBytes += Buffer.byteLength(content, 'utf8');
      if (totalBytes > (req.page ? WORKBENCH_PAGE_REQUEST_BYTES : MAX_BRIDGE_PROJECT_BYTES)) {
        return { ok: false, status: 'failed', text: '', files: {}, error: 'Project files exceed the local bridge size limit.' };
      }
    }

    const runsRoot = path.join(directory, 'cloud-runs');
    await mkdir(runsRoot, { recursive: true, mode: 0o700 });
    const tmpDir = await mkdtemp(path.join(runsRoot, 'run-'));

    try {
      const runStartedAt = Date.now();
      let firstDeltaLogged = false;
      const timedDelta: typeof onDelta = (patch) => {
        if (!firstDeltaLogged) {
          firstDeltaLogged = true;
          console.log(`[workbench-run] first-agent-event after ${Date.now() - runStartedAt}ms agent=${req.agentId} page=${Boolean(req.page)}`);
        }
        onDelta(patch);
      };
      onDelta({ stage: 'Preparing local workspace…' });
      for (const [filePath, content] of entries) {
        const dest = path.join(tmpDir, filePath);
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, content, 'utf8');
      }
      // Seed the linked design system's tokens into the staged stylesheet
      // before the agent starts, so its theme wins over the starter
      // template's defaults regardless of prompt compliance.
      if (req.page && req.mode === 'Build') {
        const linkedDs = options?.pageProjects?.designSystemDir?.(req.page.target.projectId) ?? null;
        if (linkedDs) {
          try {
            const [schemaCss, sourceCss] = await Promise.all([
              readFile(path.join(linkedDs.dir, 'tokens.css'), 'utf8').catch(() => ''),
              readFile(path.join(linkedDs.dir, 'tokens.source.css'), 'utf8').catch(() => ''),
            ]);
            const seedBlock = buildDesignSystemSeedBlock(schemaCss, sourceCss);
            if (seedBlock) {
              const globalsEntry = entries.find(([filePath]) => /(^|\/)globals\.css$/i.test(filePath));
              const fallbackCssEntry = entries.find(([filePath]) => /\.css$/i.test(filePath));
              const targetEntry = globalsEntry ?? fallbackCssEntry;
              if (targetEntry) {
                const dest = path.join(tmpDir, targetEntry[0]);
                const seeded = injectDesignSystemSeed(targetEntry[1], seedBlock);
                if (seeded !== targetEntry[1]) await writeFile(dest, seeded, 'utf8');
              } else if (entries.some(([filePath]) => /\.[jt]sx$/i.test(filePath))) {
                const dest = path.join(tmpDir, 'src', 'globals.css');
                await mkdir(path.dirname(dest), { recursive: true });
                await writeFile(dest, `@import "tailwindcss";\n\n${seedBlock}`, 'utf8');
              }
            }
            // Stage the linked design system's brief, component catalog, tokens,
            // and per-component TSX specs inside `tmpDir/.design-system/` so
            // sandboxed local agents (e.g. Codex workspace-write) can read them
            // directly without needing filesystem access outside cwd. Dot-prefixed
            // directories are ignored by SAFE_PROJECT_FILE_RE on commit.
            const stagedDsDir = path.join(tmpDir, '.design-system');
            await mkdir(stagedDsDir, { recursive: true });
            for (const fileName of ['DS-CONTEXT.md', 'COMPONENTS.md', 'assets.manifest.json', 'tokens.css', 'tokens.source.css', 'DESIGN.md']) {
              const srcFile = path.join(linkedDs.dir, fileName);
              if (existsSync(srcFile)) {
                cpSync(srcFile, path.join(stagedDsDir, fileName));
              }
            }
            const assetDir = path.join(linkedDs.dir, 'assets');
            if (existsSync(assetDir)) {
              await cp(assetDir, path.join(stagedDsDir, 'assets'), {
                recursive: true,
                filter: async (source) => {
                  const info = await lstat(source);
                  return source === assetDir ? info.isDirectory()
                    : info.isFile() && info.size <= 2 * 1024 * 1024 && /\.(png|jpe?g|webp|svg|ico)$/i.test(source);
                },
              });
            }
            const srcComponentsDir = path.join(linkedDs.dir, 'source', 'components');
            if (existsSync(srcComponentsDir)) {
              cpSync(srcComponentsDir, path.join(stagedDsDir, 'source', 'components'), { recursive: true });
            }
            const srcSnippetsDir = path.join(linkedDs.dir, 'source', 'snippets');
            if (existsSync(srcSnippetsDir)) {
              cpSync(srcSnippetsDir, path.join(stagedDsDir, 'source', 'snippets'), { recursive: true });
            }
          } catch {
            // Seeding is best-effort; prompt context still applies.
          }
        }
      }
      console.log(`[workbench-run] staged ${entries.length} files in ${Date.now() - runStartedAt}ms agent=${req.agentId}`);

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

      const stagedPaths = entries.map(([filePath]) => filePath);
      const runtimeDir = req.localPage && req.page && req.mode === 'Build'
        ? options?.pageProjects?.designSystemDir?.(req.page.target.projectId)?.dir : undefined;
      const runtime = runtimeDir ? await stageRuntime(runtimeDir, req.files).catch(() => undefined) : undefined;
      const seed = runtime && !req.page?.base && !entries.length ? seedApplication(runtime) : {};
      if (runtime) {
        for (const [rel, source] of Object.entries({ ...runtime.additions, ...seed })) {
          const file = path.join(tmpDir, rel);
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(file, source, {flag:'wx'});
        }
        stagedPaths.push(...Object.keys(seed), runtime.base);
      }
      const localProjectDir = req.page ? options?.pageProjects?.projectDir?.(req.page.target.projectId) : null;
      const localDirHint = localProjectDir
        ? ` Local project folder on disk (auto-synced on commit): ${localProjectDir}. If the user explicitly asks for git operations (status/commit/push), run git inside that local folder's repository.`
        : '';
      const linkedDs = req.page ? options?.pageProjects?.designSystemDir?.(req.page.target.projectId) : null;
      const dsDirHint = linkedDs
        ? ` MANDATORY DESIGN SYSTEM COMPLIANCE — Linked Design System "${linkedDs.id}" is staged directly in your workspace at .design-system/ (and on disk at ${linkedDs.dir}). Its tokens (tokens.css + tokens.source.css) are already seeded into the staged stylesheet. Before writing ANY UI component (buttons, inputs, top navigation, tabs, cards, cell/list items, badges, toggles, bottom sheets, modals, alerts, menus), you MUST read .design-system/DS-CONTEXT.md and .design-system/COMPONENTS.md, and inspect the matching component spec files in .design-system/source/components/ (and .design-system/source/snippets/). Replicate the Design System’s exact component anatomy, variants, heights, paddings, border-radius, borders, typography, and var(--…) tokens — NEVER invent generic Tailwind/shadcn defaults or arbitrary colors/dimensions.`
        : '';
      const workspaceHint = stagedPaths.length > 0
        ? `Workspace files already staged in current directory (${stagedPaths.length}): ${stagedPaths.join(', ')}. Read only the files you need and apply changes directly without running redundant directory scans or shell checks.${localDirHint}${dsDirHint}`
        : `Current workspace directory is empty. Create the requested files directly without running redundant shell scans.${localDirHint}${dsDirHint}`;
      const disabledSkillIds = new Set(
        (await readAppConfig(dataDir).catch(() => ({} as { disabledSkills?: string[] }))).disabledSkills ?? [],
      );
      const userSkills = (await listSkills(
        options?.skillRoots && options.skillRoots.length > 0
          ? options.skillRoots
          : [path.join(dataDir, 'skills')],
      ).catch(() => [])).filter((skill) => {
        if (disabledSkillIds.size === 0) return true;
        const variants = [skill.id, skill.id.split(':')[0] ?? skill.id, skill.id.replace(/^user:/, '')];
        return !variants.some((variant) => disabledSkillIds.has(variant));
      });
      const skillsCatalogHint = userSkills.length > 0
        ? [
            'Available skills (auto-discover — read a skill’s SKILL.md ONLY when the user’s request clearly matches it; skip unrelated skills):',
            ...userSkills.map((skill) => {
              const desc = (skill.description || '').replace(/\s+/g, ' ').trim().slice(0, 160);
              const skillFile = path.join(skill.dir, 'SKILL.md');
              return `- ${skill.name} (${skillFile})${desc ? `: ${desc}` : ''}`;
            }),
          ].join('\n')
        : '';
      const mcpConfig = await readMcpConfig(dataDir).catch(() => ({ servers: [] as McpServerConfig[] }));
      const enabledMcpServers = mcpConfig.servers.filter((s) => s.enabled);
      const allMcpTokens = enabledMcpServers.length > 0
        ? await readAllTokens(dataDir).catch(() => ({} as Record<string, { accessToken: string; expiresAt?: number }>))
        : {};
      const oauthTokens: Record<string, string> = {};
      for (const [id, tok] of Object.entries(allMcpTokens)) {
        if (tok?.accessToken && !isTokenExpired(tok as Parameters<typeof isTokenExpired>[0])) {
          oauthTokens[id] = tok.accessToken;
        }
      }
      const connectedMcpServers = enabledMcpServers.filter((s) =>
        s.transport === 'stdio'
          || Boolean(oauthTokens[s.id])
          || Boolean(s.headers && Object.keys(s.headers).some((k) => k.toLowerCase() === 'authorization' && s.headers?.[k]?.trim())),
      );
      const mcpCatalogHint = connectedMcpServers.length > 0
        ? `Connected MCP connectors available via your MCP tools: ${connectedMcpServers.map((s) => `${s.label || s.id} (${s.id})`).join(', ')}. Use their MCP tools directly when the user asks to search, reference, or pull UI patterns, screens, notes, or issues from them.`
        : '';

      const interactiveHint = req.mode === 'Build'
        ? 'INTERACTIVE PROTOTYPE REQUIREMENT: the result must behave like a real app in the Preview tab, not a static mockup. Every visible control must work when clicked/tapped/typed into: buttons navigate or change state, search filters the list, tabs/chips/segmented controls switch content, toggles flip, forms validate with feedback, lists render from data and respond to selection. Never ship inert buttons, dead inputs, placeholder href="#" links, or screens that only look finished. Keep navigation inside the staged project files (React state/screens or data-route links); do not create loose HTML files outside the staged workspace and do not pass state between screens via URL query parameters — carry the selection in app state. Navigation is part of the deliverable: every primary action (choose/buy/open/submit/save) must lead to a real destination screen or state inside the app with a way back — no dead-end screens and no controls that only look finished. Before finishing, click through every control you added and verify each one visibly works.'
        : '';
      const effectivePrompt = [
        req.page && workbenchPageRunGuidance(req.page.base, req.mode),
        interactiveHint,
        workspaceHint,
        runtime?.hint,
        skillsCatalogHint,
        mcpCatalogHint,
        req.prompt,
        attachmentRefs.length > 0 && `Attached files saved in workspace: ${attachmentRefs.join(', ')}. Inspect them as reference material.`,
      ].filter(Boolean).join('\n\n');
      const effectiveReq: BridgeRunRequest = { ...req, prompt: effectivePrompt };

      onDelta({ stage: `Running ${req.agentId === 'codex' ? 'Codex' : req.agentId === 'claude' ? 'Claude Code' : 'Antigravity'}…` });

      type AgentOutcome = { ok: boolean; text: string; error?: string; modelNotFound?: boolean };
      const runAgentTurn = async (prompt: string): Promise<AgentOutcome> => {
        const turnReq: BridgeRunRequest = { ...req, prompt };
        if (req.agentId === 'codex') {
          const codexMcpArgs = buildCodexMcpConfigArgs(connectedMcpServers, oauthTokens);
          let turnOutcome = await runCodexExec(tmpDir, turnReq, imagePaths, req.model ?? null, runState, timedDelta, codexMcpArgs);
          if (!req.page && !turnOutcome.ok && turnOutcome.modelNotFound && req.model && !runState.canceled) {
            onDelta({ stage: 'Retrying with default ChatGPT Codex model…' });
            turnOutcome = await runCodexExec(tmpDir, turnReq, imagePaths, null, runState, timedDelta, codexMcpArgs);
          }
          return turnOutcome;
        }
        if (req.agentId === 'claude') {
          let claudeMcpPath: string | null = null;
          try {
            const claudeMcpJson = buildClaudeMcpJson(connectedMcpServers, oauthTokens);
            if (claudeMcpJson) {
              claudeMcpPath = path.join(tmpdir(), `proto-mcp-${randomUUID()}.json`);
              await writeFile(claudeMcpPath, JSON.stringify(claudeMcpJson, null, 2), 'utf8');
            }
            return await runClaudeExec(tmpDir, turnReq, runState, timedDelta, claudeMcpPath);
          } finally {
            if (claudeMcpPath) await rm(claudeMcpPath, { force: true }).catch(() => {});
          }
        }
        return runAntigravityExec(tmpDir, turnReq, runState, timedDelta);
      };
      let outcome: AgentOutcome = await runAgentTurn(effectivePrompt);

      if (runState.canceled) {
        return { ok: false, status: 'canceled', text: outcome.text || 'Stopped.', files: {} };
      }
      if (!outcome.ok) {
        if (outcome.error && (isAntigravityAuthFailureText(outcome.error) || /not logged in|unauthorized|signed out|authentication required/i.test(outcome.error))) {
          subscriptions.invalidate?.(req.agentId);
        }
        console.log(`[workbench-run] agent finished in ${Date.now() - runStartedAt}ms agent=${req.agentId} ok=false`);
        return { ok: false, status: 'failed', text: outcome.text, files: {}, error: outcome.error };
      }

      console.log(`[workbench-run] agent finished in ${Date.now() - runStartedAt}ms agent=${req.agentId} ok=true`);
      const changedFiles: Record<string, string> = Object.create(null) as Record<string, string>;
      let pageResult: WorkbenchPageRunResult | undefined;
      let interactionNote = '';
      if (req.mode === 'Build') {
        const readAfterFiles = async () => {
          const files = req.page ? await readStagedPageFiles(tmpDir) : await readPreviewFilesRecursive(tmpDir);
          if (runtime) pruneRuntime(files, runtime.additions);
          return files;
        };
        let afterFiles = await readAfterFiles();
        const originalEntry = seed['src/App.tsx'] || req.files[nativeMarker];
        if (originalEntry && afterFiles['src/App.tsx'] && !afterFiles['index.html']) {
          afterFiles[nativeMarker] = '{}';
        }
        if (runState.canceled) return { ok: false, status: 'canceled', text: outcome.text || 'Stopped.', files: {} };
        const collectChanged = () => {
          for (const key of Object.keys(changedFiles)) delete changedFiles[key];
          for (const [filePath, content] of Object.entries(afterFiles)) {
            if (!Object.hasOwn(req.files, filePath) || req.files[filePath] !== content) {
              changedFiles[filePath] = content;
            }
          }
        };
        collectChanged();
        // Host interaction audit: every preview design must ship with working
        // interactions and navigation. A prompt rule alone proved not enough
        // (agents still ship inert tabs/buttons), so dead controls in this
        // turn's changed files trigger one bounded repair turn in the same
        // staged workspace before anything is committed.
        const interactionAuditEnabled = !['0', 'false', 'no', 'off'].includes(
          (process.env.OD_INTERACTION_AUDIT ?? '').trim().toLowerCase(),
        );
        if (interactionAuditEnabled && !runState.canceled) {
          const before = auditInteractionFiles(changedFiles, { knownFiles: Object.keys(afterFiles) });
          if (!before.ok) {
            onDelta({ stage: `Wiring ${before.deadControlCount} dead control${before.deadControlCount === 1 ? '' : 's'}…` });
            const repairPrompt = [
              'INTERACTION REPAIR REQUIRED: the host audit found visible controls in the preview that do nothing when clicked, tapped, or typed into. Wire every listed control in place, keeping the visual design, layout, and copy unchanged:',
              '- Buttons must navigate to a real in-app screen/state or trigger a visible action with feedback (selected state, dialog, toast, added item).',
              '- Tabs, chips, and segmented controls must switch or filter real content — never a visual-only active state.',
              '- Links must point to real destinations; placeholder href="#" is forbidden.',
              '- Inputs must update state and visibly affect the screen (filter/search results, validation feedback, computed totals).',
              'Navigation stays inside the staged project files (React state/screens, data-route attributes, relative file links, form actions, or location.assign to a real project file — the host preview routes all of these between screens); every navigation target must be a real file/screen in this project, and do not create loose HTML files outside the staged workspace or pass state between screens via URL query parameters.',
              '',
              'Dead controls found by the host audit:',
              formatInteractionFindings(before),
              '',
              'Fix these in place now and verify each control has a real handler and destination in code.',
            ].join('\n');
            const repairOutcome = await runAgentTurn(repairPrompt).catch(() => undefined);
            if (repairOutcome?.ok && !runState.canceled) {
              afterFiles = await readAfterFiles();
              if (originalEntry && afterFiles['src/App.tsx'] && !afterFiles['index.html']) {
                afterFiles[nativeMarker] = '{}';
              }
              collectChanged();
              const after = auditInteractionFiles(changedFiles, { knownFiles: Object.keys(afterFiles) });
              interactionNote = after.ok
                ? `Interaction check: wired ${before.deadControlCount} dead control${before.deadControlCount === 1 ? '' : 's'} found by the host audit.`
                : `Interaction check: ${after.deadControlCount} dead control(s) remain after one repair pass (was ${before.deadControlCount}).`;
            } else {
              interactionNote = `Interaction check: ${before.deadControlCount} dead control(s) found by the host audit; repair pass did not complete.`;
            }
          }
        }
        if (runState.canceled) return { ok: false, status: 'canceled', text: outcome.text || 'Stopped.', files: {} };
        if (req.page) {
          pageResult = buildWorkbenchPageRunResult(req.page.target, req.page.base, changedFiles);
          if (pageResult && runtime && runtimeDir && originalEntry && pageResult.snapshot.entryFile === 'src/App.tsx') {
            const snapshotFiles = pageResult.snapshot.files;
            const app = await trustedApp(runtimeDir).catch(() => undefined);
            const overlay = app && nativeOverlay(runtime, snapshotFiles);
            if (app && overlay && !runState.canceled) {
              onDelta({ stage: 'Preparing application preview…' });
              try {
                const sessionKey = `${req.page.target.projectId}/${req.page.target.pageId}`;
                const token = await launchNative(dataDir, sessionKey, app, overlay);
                const signature = snapshotFilesSignature(snapshotFiles);
                snapshotFiles[nativeMarker] = JSON.stringify({ token, signature });
              } catch {
                onDelta({ stage: 'Using the React preview because the application server could not start.' });
              }
            }
          }
          if (pageResult && Buffer.byteLength(JSON.stringify(pageResult.snapshot)) >= WORKBENCH_PAGE_REQUEST_BYTES) {
            throw new WorkbenchPageError('PWB09');
          }
        }
      }

      const changedCount = Object.keys(changedFiles).length;
      const baseSummary = outcome.text || (changedCount > 0 ? `Updated ${changedCount} ${changedCount === 1 ? 'file' : 'files'}.` : 'Done.');
      const summary = [baseSummary, interactionNote].filter(Boolean).join('\n\n');
      return { ok: true, status: 'succeeded', text: summary, files: req.page ? {} : changedFiles,
        ...(pageResult ? { pageResult } : {}) };
    } finally {
      void rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  };

  const startProviderLogin = async (provider: BridgeProviderId): Promise<BridgeLoginResult> => {
    if (provider === 'codex') {
      try {
        login?.stop();
        login = beginCodexLogin(dataDir, subscriptions.binary('codex'));
        return { ok: true, status: 200, data: { url: await login.url } };
      } catch (error) {
        return { ok: false, status: 503, data: { error: (error as Error).message } };
      }
    }
    if (provider === 'claude') {
      return new Promise((resolve) => {
        execFile(subscriptions.binary('claude'), ['--version'], { cwd: dataDir, env: workbenchSubscriptionEnv('claude'), timeout: 4_000 }, (error) => {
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
      execFile(subscriptions.binary('antigravity'), ['--version'], { cwd: dataDir, env: workbenchSubscriptionEnv('antigravity'), timeout: 4_000 }, (error) => {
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
  app.get('/api/workbench/preview-session/:token', requireWorkbenchStateRequest, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!sameOrigin(req)) return res.sendStatus(403);
    const url = nativeUrl(String(req.params.token));
    return res.json({ url: url ?? null });
  });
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

  async function handleWorkbenchRun(req: Request, res: Response, useLocalPageStore: boolean) {
    const body = (req.body ?? {}) as Partial<BridgeRunRequest> & { target?: unknown; baseSnapshot?: unknown };
    const runId = typeof body.runId === 'string' && body.runId.trim() ? body.runId.trim() : randomUUID();
    const agentId = body.agentId;
    const mode = body.mode;
    const prompt = typeof body.prompt === 'string' ? body.prompt : '';
    const legacyFiles = body.files && typeof body.files === 'object' && !Array.isArray(body.files)
      ? body.files as Record<string, string>
      : {};
    if (
      (agentId !== 'codex' && agentId !== 'claude' && agentId !== 'antigravity') ||
      (mode !== 'Build' && mode !== 'Ask' && mode !== 'Plan') ||
      !prompt.trim()
    ) {
      return res.status(400).json({ ok: false, error: 'Invalid prompt request.' });
    }
    const runState: BridgeRunState = { canceled: false };
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    const abort = () => {
      if (!res.writableEnded) {
        console.warn(`[workbench-run] client closed connection early agent=${agentId} runId=${runId}`);
        cancelCloudPrompt(runState);
      }
    };
    const writeLine = (frame: Record<string, unknown>) => {
      if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(frame)}\n`);
    };
    req.setTimeout?.(0);
    res.setTimeout?.(0);
    res.on('close', abort);
    let lock: string | undefined;
    try {
      const target = useLocalPageStore || body.target !== undefined ? parseWorkbenchPageRunTarget(body.target) : undefined;
      let page: PageBridgeRunRequest['page'];
      if (target) {
        if (body.runId !== undefined && body.runId !== target.turnId) throw new WorkbenchPageError('PWB08');
        const { projectId, pageId } = target;
        let base: WorkbenchPageSnapshot | null;
        if (useLocalPageStore) {
          if (body.baseSnapshot !== undefined || body.files !== undefined) throw new WorkbenchPageError('PWB08');
          if (projectId !== 'atlas') {
            const scope = options?.pageProjects;
            if (!scope?.legacySource(projectId)) throw new WorkbenchPageError('PWB01');
            if (!await scope.authorize(req, res, projectId, mode === 'Build' ? { mode: 'write', capability: 'writeFiles' } : { mode: 'read' })) return;
          }
          const parent = projectWorkbenchDir(projectId);
          const store = await readLocalWorkbenchPages(parent);
          const metadata = store?.pageIndex.pages.find(item => item.pageId === pageId);
          const content = store?.contents[pageId];
          if (!metadata || !content) throw new WorkbenchPageError('PWB01');
          if (metadata.archivedAt !== null) throw new WorkbenchPageError('PWB04');
          base = resolveWorkbenchPageRunBase(content, target);
        } else {
          // A paired browser stages a cloud snapshot; this endpoint never reads the local Page store.
          if (body.files !== undefined) throw new WorkbenchPageError('PWB08');
          base = parseWorkbenchPageRunBase(body.baseSnapshot, target);
        }
        if (activePageRuns.has(projectId)) throw new WorkbenchPageError('PWB11');
        activePageRuns.add(projectId);
        lock = projectId;
        page = { target, base };
      }
      if (runState.canceled || res.destroyed) return;
      const provider = await subscriptions.status(agentId);
      if (runState.canceled || res.destroyed) return;
      if (provider.state !== 'connected') {
        return res.status(409).json({ ok: false, error: 'Your local AI account is signed out. Open AI accounts to sign in again.' });
      }

      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.flushHeaders?.();
      // Keep the NDJSON stream alive through dev/reverse proxies (e.g. Next.js
      // rewrite proxy's idle timeout) while the agent thinks or edits files.
      heartbeat = setInterval(() => {
        writeLine({ type: 'ping' });
      }, 10_000);
      heartbeat.unref?.();
      const result = await runCloudPrompt({
        runId: target?.turnId ?? runId,
        agentId, mode, prompt, localPage: useLocalPageStore, ...(page ? { page } : {}),
        model: typeof body.model === 'string' ? body.model : null,
        reasoning: typeof body.reasoning === 'string' ? body.reasoning : null,
        serviceTier: typeof body.serviceTier === 'string' ? body.serviceTier : null,
        files: page ? stageWorkbenchPageRunFiles(page.base) : legacyFiles,
        attachments: Array.isArray(body.attachments) ? body.attachments : undefined,
      }, runState, patch => writeLine({ type: 'delta', ...patch }));
      if (!runState.canceled) writeLine({ type: 'done', ...result, target });
      res.end();
    } catch (error) {
      if (res.destroyed) return;
      if (res.headersSent) {
        const message = error instanceof WorkbenchPageError && error.code === 'INVALID_PAGE_DATA'
          ? 'The agent returned an invalid Page. Check the entry and User Flow and try again.'
          : error instanceof WorkbenchPageError ? error.message : 'Could not complete the local agent run.';
        writeLine({ type: 'done', ok: false, status: 'failed', text: '', files: {}, error: message });
        res.end();
      } else if (error instanceof WorkbenchPageError) {
        res.status(error.status).json({ error: error.message, code: error.code });
      } else {
        res.status(500).json({ error: 'Could not prepare the local agent run.' });
      }
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      if (lock !== undefined) activePageRuns.delete(lock);
      res.off('close', abort);
    }
  }

  app.options('/api/workbench/bridge-run', requireWorkbenchBridgeRequest);
  app.post('/api/workbench/bridge-run', requireWorkbenchBridgeRequest, async (req, res) => {
    if (!allowedBridgeOrigin(req.get('origin')) || !req.is('application/json')) {
      return sendApiError(res, 403, 'FORBIDDEN', 'A trusted Workbench origin is required to run the local agent.');
    }
    return handleWorkbenchRun(req, res, false);
  });
  app.post('/api/workbench/page-run', requireWorkbenchStateRequest, async (req, res) => {
    if (!sameOrigin(req) || !req.is('application/json')) {
      return sendApiError(res, 403, 'FORBIDDEN', 'Open the local Workbench to run an Agent on a Page.');
    }
    return handleWorkbenchRun(req, res, true);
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

  function projectWorkbenchDir(projectId: string): string {
    if (projectId === 'atlas') return directory;
    const projectDir = options?.pageProjects?.projectDir?.(projectId);
    if (projectDir && existsSync(projectDir)) {
      const portableDir = path.join(projectDir, '.open-design', 'workbench');
      const legacyDir = path.join(directory, 'projects', projectId);
      if (!existsSync(portableDir) && existsSync(legacyDir)) {
        try {
          mkdirSync(path.dirname(portableDir), { recursive: true });
          cpSync(legacyDir, portableDir, { recursive: true });
        } catch {
          // Proceed with portableDir even if legacy copy fails.
        }
      }
      return portableDir;
    }
    return path.join(directory, 'projects', projectId);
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
    return path.join(project ? projectWorkbenchDir(project) : directory, key + '.json');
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
      const parent = projectWorkbenchDir(project);
      if (write) {
        const command = parseWorkbenchPageCommand(req.body);
        if (Buffer.byteLength(JSON.stringify(command)) > WORKBENCH_PAGE_REQUEST_BYTES) throw new WorkbenchPageError('PWB09');
        const receipt = await enqueueStateWrite(parent, () => changeLocalWorkbenchPages(parent, project, command, source));
        if (project !== 'atlas' && scope?.syncFiles && (command.operation === 'commit' || command.operation === 'restore-revision')) {
          const updatedStore = await readLocalWorkbenchPages(parent).catch(() => null);
          const defaultId = updatedStore?.pageIndex.defaultPageId;
          const headFiles = defaultId
            ? updatedStore?.contents[defaultId]?.revisions.at(-1)?.snapshot.files
            : undefined;
          if (headFiles && Object.keys(headFiles).length > 0) {
            await scope.syncFiles(project, headFiles).catch(() => {});
          }
        }
        return res.json(receipt);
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

  const shareRelay = new WorkbenchShareRelay(dataDir);
  void shareRelay.start();
  const closeShareRelay = () => shareRelay.close();
  process.once('exit', closeShareRelay);

  app.get('/api/workbench/share', requireWorkbenchStateRequest, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Open the local Workbench to manage shares.' });
    const projectId = typeof req.query.project === 'string' ? req.query.project.trim() : '';
    const pageId = typeof req.query.page === 'string' && req.query.page.trim() ? req.query.page.trim() : null;
    if (!projectId) {
      return res.json({ sessions: await shareRelay.listSessions() });
    }
    if (!/^[a-z0-9_-]{1,128}$/i.test(projectId) || (pageId !== null && !isWorkbenchPageId(pageId))) {
      return res.status(400).json({ error: 'Invalid share target.' });
    }
    const session = await shareRelay.getSession(projectId, pageId);
    return res.json({ session });
  });

  app.post('/api/workbench/share', requireWorkbenchStateRequest, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Open the local Workbench to share previews.' });
    const body = (req.body ?? {}) as Partial<WorkbenchSharePublishRequest>;
    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
    const pageId = typeof body.pageId === 'string' && body.pageId.trim() ? body.pageId.trim() : null;
    if (!/^[a-z0-9_-]{1,128}$/i.test(projectId) || (pageId !== null && !isWorkbenchPageId(pageId))) {
      return res.status(400).json({ error: 'Invalid share target.' });
    }
    if (
      typeof body.title !== 'string' ||
      !body.title.trim() ||
      typeof body.entry !== 'string' ||
      !body.entry.trim() ||
      typeof body.revisionId !== 'number' ||
      !Number.isInteger(body.revisionId) ||
      body.revisionId < 0 ||
      typeof body.react !== 'boolean' ||
      typeof body.html !== 'string' ||
      !body.html.length
    ) {
      return res.status(400).json({ error: 'Invalid share snapshot payload.' });
    }
    if (Buffer.byteLength(body.html) > WORKBENCH_SHARE_MAX_HTML_BYTES) {
      return res.status(413).json({ error: 'Published preview exceeds the 1.7 MB limit.' });
    }
    try {
      const session = await shareRelay.publish({
        projectId,
        pageId,
        title: body.title.trim(),
        entry: body.entry.trim(),
        revisionId: body.revisionId,
        html: body.html,
        react: body.react,
        ...(typeof body.liveEnabled === 'boolean' ? { liveEnabled: body.liveEnabled } : {}),
        ...(typeof body.cloudOrigin === 'string' ? { cloudOrigin: body.cloudOrigin } : {}),
      });
      return res.json({ session });
    } catch (error) {
      return res.status(500).json({ error: error instanceof Error ? error.message : 'Could not publish share preview.' });
    }
  });

  app.patch('/api/workbench/share', requireWorkbenchStateRequest, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Open the local Workbench to update share status.' });
    const body = (req.body ?? {}) as Partial<WorkbenchShareToggleRequest>;
    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
    const pageId = typeof body.pageId === 'string' && body.pageId.trim() ? body.pageId.trim() : null;
    if (!/^[a-z0-9_-]{1,128}$/i.test(projectId) || (pageId !== null && !isWorkbenchPageId(pageId)) || typeof body.liveEnabled !== 'boolean') {
      return res.status(400).json({ error: 'Invalid live share toggle request.' });
    }
    const session = await shareRelay.toggleLive(projectId, pageId, body.liveEnabled);
    if (!session) return res.status(404).json({ error: 'No active share link found for this project.' });
    return res.json({ session });
  });

  app.delete('/api/workbench/share', requireWorkbenchStateRequest, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Open the local Workbench to revoke share links.' });
    const projectId = typeof req.query.project === 'string' ? req.query.project.trim() : '';
    const pageId = typeof req.query.page === 'string' && req.query.page.trim() ? req.query.page.trim() : null;
    if (!/^[a-z0-9_-]{1,128}$/i.test(projectId) || (pageId !== null && !isWorkbenchPageId(pageId))) {
      return res.status(400).json({ error: 'Invalid share target.' });
    }
    const result = await shareRelay.revoke(projectId, pageId);
    return res.json(result);
  });

  app.get('/api/workbench/share-preview/:token', requireWorkbenchStateRequest, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = String(req.params.token ?? '').trim();
    if (!isWorkbenchShareToken(token)) return res.status(404).json({ error: 'Preview not found.' });
    const preview = await shareRelay.readLocalPreview(token);
    if (!preview) return res.status(404).json({ error: 'Preview not found.' });
    return res.json(preview);
  });

  app.get('/api/workbench/pages', requireWorkbenchStateRequest, handlePages);
  app.post('/api/workbench/pages', requireWorkbenchStateRequest, handlePages);

  app.get('/api/workbench/local-update/status', requireWorkbenchStateRequest, async (req, res) => {
    try {
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const status = await getLocalProtoUpdateStatus(dataDir, { refresh });
      res.json(status);
    } catch (error) {
      res.status(500).json({
        supported: false,
        state: 'error',
        currentCommit: null,
        remoteCommit: null,
        updateAvailable: false,
        message: error instanceof Error ? error.message : 'Could not check for updates.',
      });
    }
  });

  app.post('/api/workbench/local-update/start', requireWorkbenchStateRequest, async (_req, res) => {
    try {
      const result = await startLocalProtoUpdate(dataDir);
      if (!result.ok) {
        return res.status(400).json({ ok: false, error: result.error });
      }
      res.json(result);
    } catch (error) {
      res.status(500).json({ ok: false, error: error instanceof Error ? error.message : 'Could not start update.' });
    }
  });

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
