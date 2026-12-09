import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { WorkbenchSubscriptionAction, WorkbenchSubscriptionProvider, WorkbenchSubscriptionReply } from '@open-design/contracts';
import { isAntigravityAuthFailureText } from '../runtimes/auth.js';

const exec = promisify(execFile);
const providers = {
  codex: { command: 'codex', package: '@openai/codex@0.175.0' },
  claude: { command: 'claude', package: '@anthropic-ai/claude-code@2.1.337' },
  antigravity: { command: 'agy', package: null },
} as const;

export function workbenchSubscriptionEnv(provider: WorkbenchSubscriptionProvider): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (provider === 'codex') {
    delete env.OPENAI_API_KEY;
    delete env.CODEX_API_KEY;
    delete env.OPENAI_BASE_URL;
  } else if (provider === 'claude') {
    for (const name of [
      'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN',
      'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
    ]) delete env[name];
  }
  return env;
}

export function createWorkbenchSubscriptions(dataDir: string) {
  const root = path.join(dataDir, 'workbench', 'subscription-agents');
  const installs = new Map<WorkbenchSubscriptionProvider, Promise<void>>();
  const logins = new Map<WorkbenchSubscriptionProvider, { reply: Promise<WorkbenchSubscriptionReply>; stop: () => void }>();
  let pendingCodexAccount: Promise<WorkbenchSubscriptionReply> | undefined;

  const managedBin = (folder: string, provider: WorkbenchSubscriptionProvider) =>
    path.join(folder, 'node_modules', '.bin', providers[provider].command);

  function binary(provider: WorkbenchSubscriptionProvider): string {
    const managed = managedBin(path.join(root, provider), provider);
    return existsSync(managed) ? managed : providers[provider].command;
  }

  async function status(provider: WorkbenchSubscriptionProvider): Promise<WorkbenchSubscriptionReply> {
    const env = workbenchSubscriptionEnv(provider);
    const bin = binary(provider);
    if (provider === 'codex') {
      try {
        const { stdout, stderr } = await exec(bin, ['login', 'status'], { cwd: dataDir, env, timeout: 7_000 });
        return { state: /logged in using chatgpt/i.test(stdout + stderr) ? 'connected' : 'signed-out' };
      } catch (error) {
        return { state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'signed-out' };
      }
    }
    if (provider === 'claude') {
      try {
        const { stdout } = await exec(bin, ['auth', 'status', '--json'], { cwd: dataDir, env, timeout: 7_000 });
        const reply = JSON.parse(stdout);
        if (reply.loggedIn !== true || reply.authMethod !== 'claude.ai') return { state: 'signed-out' };
        return {
          state: 'connected',
          ...(typeof reply.email === 'string' ? { email: reply.email } : {}),
          ...(typeof reply.subscriptionType === 'string' ? { plan: reply.subscriptionType } : {}),
        };
      } catch (error) {
        return { state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'signed-out' };
      }
    }
    try {
      const { stdout, stderr } = await exec(bin, ['usage', '--json'], { cwd: dataDir, env, timeout: 8_000 });
      return { state: !isAntigravityAuthFailureText(stdout + stderr) && JSON.parse(stdout) ? 'connected' : 'signed-out' };
    } catch (error) {
      return { state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'signed-out' };
    }
  }

  function install(provider: WorkbenchSubscriptionProvider, signal: AbortSignal): Promise<void> {
    const pending = installs.get(provider);
    if (pending) return pending;
    const spec = providers[provider].package;
    if (!spec) return Promise.reject(new Error('Install Antigravity CLI from Google to continue.'));
    const work = (async () => {
      if ((await status(provider)).state !== 'missing') return;
      signal.throwIfAborted();
      await mkdir(root, { mode: 0o700, recursive: true });
      const staging = await mkdtemp(path.join(root, provider + '-'));
      const target = path.join(root, provider);
      const stagedAgent = path.join(staging, 'agent');
      const backup = path.join(staging, 'previous');
      try {
        await mkdir(stagedAgent);
        // The vendor packages are pinned. npm verifies their registry integrity and resolves the platform binary.
        await exec('npm', ['install', '--prefix', stagedAgent, '--registry=https://registry.npmjs.org',
          '--no-audit', '--no-fund', '--no-save', '--cache', path.join(root, 'npm-cache'), spec],
        { cwd: stagedAgent, signal, timeout: 240_000, maxBuffer: 512 * 1024 });
        // A fresh native binary can spend time in macOS's first-launch verification.
        await exec(managedBin(stagedAgent, provider), ['--version'], { cwd: dataDir, signal, timeout: 45_000 });
        signal.throwIfAborted();
        try { await rename(target, backup); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
        try { await rename(stagedAgent, target); }
        catch (error) {
          if (existsSync(backup)) await rename(backup, target);
          throw error;
        }
      } finally {
        await rm(staging, { recursive: true, force: true });
      }
    })().finally(() => { installs.delete(provider); });
    installs.set(provider, work);
    return work;
  }

  async function start(provider: WorkbenchSubscriptionProvider): Promise<WorkbenchSubscriptionReply> {
    const account = await status(provider);
    if (account.state === 'connected') return provider === 'codex' ? codexAccount() : account;
    if (account.state === 'missing') return account;
    if (provider === 'antigravity') return { state: 'signing-in', command: 'agy' };
    const pending = logins.get(provider);
    if (pending) return pending.reply;

    let settle!: (reply: WorkbenchSubscriptionReply) => void;
    const reply = new Promise<WorkbenchSubscriptionReply>(resolve => { settle = resolve; });
    const codex = provider === 'codex';
    const child = spawn(binary(provider), codex ? ['app-server'] : ['auth', 'login', '--claudeai'],
      { cwd: dataDir, env: workbenchSubscriptionEnv(provider), stdio: ['pipe', 'pipe', 'pipe'] });
    const streams = [createInterface({ input: child.stdout }), createInterface({ input: child.stderr })];
    let stopped = false;
    let ready = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      clearTimeout(expiry);
      clearTimeout(startup);
      logins.delete(provider);
      for (const lines of streams) lines.close();
      child.stdin.end();
      child.kill();
      settle({ error: 'Sign-in ended. Select Sign in to try again.' });
    };
    const expiry = setTimeout(stop, 300_000);
    const startup = setTimeout(() => { if (!ready) stop(); }, 25_000);
    expiry.unref();
    startup.unref();
    logins.set(provider, { reply, stop });
    const send = (message: object) => { child.stdin.write(JSON.stringify(message) + '\n'); };
    const setUrl = (raw: unknown) => {
      if (typeof raw !== 'string') return;
      try {
        const url = new URL(raw);
        const hosts = codex ? ['auth.openai.com'] : ['claude.ai', 'claude.com', 'console.anthropic.com', 'platform.claude.com'];
        if (url.protocol === 'https:' && !url.username && !url.password && hosts.includes(url.hostname)) {
          ready = true;
          settle({ state: 'signing-in', url: url.href });
        }
      } catch { /* Ignore output that is not an OAuth URL. */ }
    };
    child.once('error', stop);
    child.once('close', async code => {
      if (stopped) return;
      if (code === 0 && !codex) settle(await status(provider));
      stop();
    });
    child.stdin.on('error', stop);
    if (codex) {
      streams[0]!.on('line', line => {
        try {
          const frame = JSON.parse(line);
          if (frame.id === 1 && !frame.error) {
            send({ method: 'initialized' });
            send({ id: 2, method: 'account/login/start', params: { type: 'chatgpt' } });
          } else if (frame.id === 2) {
            if (frame.error) stop();
            else setUrl(frame.result?.authUrl);
          } else if (frame.method === 'account/login/completed') stop();
        } catch { /* Ignore CLI diagnostics. */ }
      });
      send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'proto-dsgn', version: '0.25.1' } } });
    } else {
      for (const lines of streams) lines.on('line', line => {
        for (const candidate of line.match(/https:\/\/[^\s"<>]+/g) ?? []) setUrl(candidate);
      });
      child.stdin.end();
    }
    return reply;
  }

  function codexAccount(): Promise<WorkbenchSubscriptionReply> {
    pendingCodexAccount ??= readCodexAccount().finally(() => { pendingCodexAccount = undefined; });
    return pendingCodexAccount;
  }

  async function readCodexAccount(): Promise<WorkbenchSubscriptionReply> {
    const outcome = await new Promise<WorkbenchSubscriptionReply>(resolve => {
      const child = spawn(binary('codex'), ['app-server'],
        { cwd: dataDir, env: workbenchSubscriptionEnv('codex'), stdio: ['pipe', 'pipe', 'ignore'] });
      const lines = createInterface({ input: child.stdout });
      function finish(reply: WorkbenchSubscriptionReply) {
        clearTimeout(timeout);
        lines.close();
        child.kill();
        resolve(reply);
      }
      const timeout = setTimeout(() => finish({}), 15_000);
      child.once('error', () => finish({}));
      child.once('close', () => finish({}));
      child.stdin.on('error', () => finish({}));
      lines.on('line', line => {
        try {
          const frame = JSON.parse(line);
          if (frame.id === 1 && !frame.error) {
            child.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
            child.stdin.write(JSON.stringify({ id: 2, method: 'account/read', params: { refreshToken: false } }) + '\n');
          } else if (frame.id === 2) {
            const account = frame.result?.account;
            finish(account?.type === 'chatgpt' ? {
              state: 'connected',
              ...(typeof account.email === 'string' ? { email: account.email } : {}),
              ...(typeof account.planType === 'string' ? { plan: account.planType } : {}),
            } : { state: 'signed-out' });
          }
        } catch { /* Ignore CLI diagnostics. */ }
      });
      child.stdin.write(JSON.stringify({
        id: 1, method: 'initialize', params: { clientInfo: { name: 'proto-dsgn', version: '0.25.1' } },
      }) + '\n');
    });
    return outcome.state ? outcome : status('codex');
  }

  async function act(
    provider: WorkbenchSubscriptionProvider, action: WorkbenchSubscriptionAction, signal: AbortSignal,
  ): Promise<WorkbenchSubscriptionReply> {
    if (action === 'cancel') {
      logins.get(provider)?.stop();
      return {};
    }
    if (action === 'install') {
      try { await install(provider, signal); }
      catch (error) {
        if (!signal.aborted) {
          const failure = error as NodeJS.ErrnoException & { signal?: string };
          console.warn('[workbench-subscriptions] install failed', provider, failure.syscall, failure.code, failure.signal);
        }
        return { error: 'The agent could not be installed. Check your connection and try again.' };
      }
    }
    if (action === 'start') return start(provider);
    const result = await status(provider);
    return provider === 'codex' && result.state === 'connected' ? codexAccount() : result;
  }

  return { act, status, binary };
}
