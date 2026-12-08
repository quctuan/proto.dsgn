import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Express, NextFunction, Request, Response } from 'express';
import { sendApiError } from '../http/api-errors.js';
import {
  isValidBridgeChannel,
  WorkbenchCloudBridge,
  type BridgeLoginResult,
  type BridgeProviderId,
  type BridgeProviderStatus,
} from './workbench-cloud-bridge.js';
import {
  isLoopbackHostname,
  isLoopbackPeerAddress,
  localOriginFromHeader,
  normalizeLocalAuthority,
  requireLocalDaemonRequest,
} from '../http/local-daemon-request.js';

const DEFAULT_TRUSTED_CLOUD_ORIGINS = ['https://proto-dsgn-cloud.vercel.app'];

function allowedBridgeOrigin(originHeader: string | undefined): string | null {
  if (originHeader === undefined) return null;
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

async function readState(file: string) {
  try {
    const source = await readFile(file, 'utf8');
    return { version: createHash('sha256').update(source).digest('hex'), data: JSON.parse(source) as unknown };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: null, data: null };
    throw error;
  }
}

function sameOrigin(req: Request) {
  const origin = req.get('origin');
  if (origin === undefined || origin === `http://${req.get('host')}`) return true;
  const configured = (process.env.OD_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return configured.includes(origin);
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

export function registerWorkbenchLocalRoutes(app: Express, dataDir: string) {
  const directory = path.join(dataDir, 'workbench');
  const writes = new Map<string, Promise<unknown>>();
  let login: ReturnType<typeof beginCodexLogin> | undefined;

  const checkCodexStatus = (): Promise<BridgeProviderStatus> =>
    new Promise((resolve) => {
      execFile('codex', ['login', 'status'], { cwd: dataDir, timeout: 5_000 }, (error, stdout, stderr) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        const installed = code !== 'ENOENT';
        const connected = !error && /logged in using chatgpt/i.test(stdout + '\n' + stderr);
        resolve({ installed, connected });
      });
    });

  const checkClaudeStatus = (): Promise<BridgeProviderStatus> =>
    new Promise((resolve) => {
      execFile('claude', ['auth', 'status'], { cwd: dataDir, timeout: 5_000 }, (error, stdout, stderr) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        const installed = code !== 'ENOENT';
        const output = stdout + '\n' + stderr;
        const connected = !error && /loggedIn["']?\s*:\s*true|logged in|authenticated/i.test(output);
        resolve({ installed, connected });
      });
    });

  const checkAntigravityStatus = (): Promise<BridgeProviderStatus> =>
    new Promise((resolve) => {
      execFile('agy', ['--version'], { cwd: dataDir, timeout: 4_000 }, (error) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        const installed = code !== 'ENOENT';
        resolve({ installed, connected: false });
      });
    });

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
              message: 'Run `claude auth login` in Terminal to sign in with your Claude subscription, then click Check sign-in.',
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
              command: 'agy login',
              error: 'Antigravity CLI (`agy`) was not found on this machine. Install Antigravity CLI, run `agy login` in Terminal, then click Check sign-in.',
            },
          });
          return;
        }
        resolve({
          ok: true,
          status: 200,
          data: {
            installed: true,
            command: 'agy login',
            message: 'Run `agy login` in Terminal to sign in with your Antigravity account, then click Check sign-in.',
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
    startLogin: startProviderLogin,
  });
  void cloudBridge.start();

  app.options('/api/workbench/bridge-health', requireWorkbenchBridgeRequest);
  app.get('/api/workbench/bridge-health', requireWorkbenchBridgeRequest, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, bridge: 'proto-local', version: '0.25.1' });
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

  app.post('/api/workbench/claude-login', requireWorkbenchBridgeRequest, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const result = await startProviderLogin('claude');
    return res.status(result.status).json(result.data);
  });

  app.options('/api/workbench/antigravity-login', requireWorkbenchBridgeRequest);
  app.get('/api/workbench/antigravity-login', requireWorkbenchBridgeRequest, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await checkAntigravityStatus());
  });

  app.post('/api/workbench/antigravity-login', requireWorkbenchBridgeRequest, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const result = await startProviderLogin('antigravity');
    return res.status(result.status).json(result.data);
  });

  app.post('/api/workbench/codex-login', requireWorkbenchBridgeRequest, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const result = await startProviderLogin('codex');
    return res.status(result.status).json(result.data);
  });

  function fileFor(req: Request, res: Response) {
    const key = String(req.params.key);
    if (!collections.has(key)) {
      res.status(404).json({ error: 'Unknown Workbench data.' });
      return;
    }
    const project = req.query.project;
    if (project !== undefined && (typeof project !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(project))) {
      res.status(400).json({ error: 'Invalid Workbench project.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    return path.join(project ? path.join(directory, 'projects', project) : directory, key + '.json');
  }

  app.get('/api/workbench/local-state/:key', requireLocalDaemonRequest, async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Open the local Workbench to read files.' });
    const file = fileFor(req, res);
    if (!file) return;
    try {
      return res.json(await readState(file));
    } catch {
      return res.status(500).json({ error: 'Could not read the local Workbench file.' });
    }
  });

  app.put('/api/workbench/local-state/:key', requireLocalDaemonRequest, async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Open the local Workbench to save files.' });
    const file = fileFor(req, res);
    if (!file) return;
    const { version, data } = req.body ?? {};
    const key = String(req.params.key);
    const arrayExpected = collections.get(key) === 'array';
    const validShape = data && typeof data === 'object'
      && (Array.isArray(data) === arrayExpected || (key === 'annotations' && Array.isArray(data.items)));
    if ((version !== null && (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version))) || !validShape) {
      return res.status(400).json({ error: 'Invalid Workbench data.' });
    }

    const operation = Promise.resolve(writes.get(file)).catch(() => {}).then(async () => {
      const current = await readState(file);
      if (current.version !== version) return { conflict: true, version: current.version };
      const source = JSON.stringify(data, null, 2) + '\n';
      const nextVersion = createHash('sha256').update(source).digest('hex');
      if (current.version === nextVersion) return { conflict: false, version: nextVersion };
      const parent = path.dirname(file);
      await mkdir(parent, { recursive: true, mode: 0o700 });
      const temporary = path.join(parent, randomUUID() + '.tmp');
      await writeFile(temporary, source, { mode: 0o600, flag: 'wx' });
      try {
        await rename(temporary, file);
      } finally {
        await rm(temporary, { force: true });
      }
      return { conflict: false, version: nextVersion };
    });
    writes.set(file, operation);
    try {
      const result = await operation;
      if (result.conflict) return res.status(409).json({ error: 'Another window saved changes. Reopen the Workbench to load them.' });
      return res.json({ version: result.version });
    } catch {
      return res.status(500).json({ error: 'Could not save the local Workbench file.' });
    } finally {
      if (writes.get(file) === operation) writes.delete(file);
    }
  });
}
