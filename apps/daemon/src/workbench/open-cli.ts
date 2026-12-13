import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const usage = `Usage:
  od open [--project <id>] [--port <port>] [--no-open] [--json]

Start (or reuse) the local Proto daemon and web server on 127.0.0.1 and open
the local Workbench in your browser.

  --project <id>   Open a specific local project directly.
  --port <port>    Preferred local web port when starting a new session.
  --no-open        Print the local URL without launching a browser.
  --json           Print structured JSON output.
`;

interface ToolsDevStatus {
  apps?: {
    daemon?: { state?: string; url?: string | null };
    web?: { state?: string; url?: string | null };
  };
}

export interface OpenWorkbenchResult {
  ok: true;
  url: string;
  daemonUrl: string;
  started: boolean;
  openedBrowser: boolean;
}

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

export function parseToolsDevStatus(stdout: string): { daemonUrl: string | null; webUrl: string | null } {
  for (let i = stdout.indexOf('{'); i !== -1; i = stdout.indexOf('{', i + 1)) {
    try {
      const parsed = JSON.parse(stdout.slice(i)) as ToolsDevStatus;
      const daemon = parsed.apps?.daemon;
      const web = parsed.apps?.web;
      const daemonUrl = daemon?.state === 'running' && typeof daemon.url === 'string' && daemon.url ? daemon.url : null;
      const webUrl = web?.state === 'running' && typeof web.url === 'string' && web.url ? web.url : null;
      return { daemonUrl, webUrl };
    } catch {
      // Ignore non-JSON log prefixes before the JSON object.
    }
  }
  return { daemonUrl: null, webUrl: null };
}

export function buildWorkbenchOpenUrl(webUrl: string, projectId?: string | null): string {
  const target = new URL('/', webUrl);
  if (projectId && projectId.trim()) {
    target.searchParams.set('project', projectId.trim());
  }
  return target.href;
}

async function resolveToolsDevEntry(): Promise<{ root: string; entry: string }> {
  const root = await realpath(REPO_ROOT);
  const entry = path.join(root, 'tools/dev/bin/tools-dev.mjs');
  const [workspace, entryStat] = await Promise.all([
    stat(path.join(root, 'pnpm-workspace.yaml')),
    stat(entry),
  ]);
  if (!workspace.isFile() || !entryStat.isFile()) {
    throw new Error('Local tools-dev launcher was not found in this Proto checkout.');
  }
  return { root, entry };
}

function runToolsDev(
  root: string,
  entry: string,
  args: string[],
  captureOutput: boolean,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [entry, ...args], {
      cwd: root,
      env: process.env,
      stdio: captureOutput ? ['ignore', 'pipe', 'pipe'] : 'ignore',
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    });
    child.on('error', reject);
    // Use `exit` when launching background supervisors so inherited stdio never hangs the CLI.
    child.on(captureOutput ? 'close' : 'exit', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

function openBrowserUrl(url: string): boolean {
  try {
    let command: string;
    let args: string[];
    if (process.platform === 'darwin') {
      command = 'open';
      args = [url];
    } else if (process.platform === 'win32') {
      command = 'cmd';
      args = ['/c', 'start', '', url];
    } else {
      command = 'xdg-open';
      args = [url];
    }
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export async function runOpen(argv: string[]): Promise<void> {
  if (argv.includes('--help') || argv.includes('-h') || argv[0] === 'help') {
    console.log(usage);
    return;
  }
  const json = argv.includes('--json');
  try {
    const { values } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        project: { type: 'string' },
        port: { type: 'string' },
        'no-open': { type: 'boolean' },
        json: { type: 'boolean' },
      },
    });
    const port = values.port?.trim();
    if (port !== undefined && (!/^\d{2,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)) {
      throw new Error('Pass a valid local --port between 1024 and 65535.');
    }

    const { root, entry } = await resolveToolsDevEntry();
    const initial = await runToolsDev(root, entry, ['status', '--json'], true);
    let { daemonUrl, webUrl } = parseToolsDevStatus(initial.stdout);
    let started = false;

    if (!daemonUrl) {
      const startDaemon = await runToolsDev(root, entry, ['start', 'daemon'], false);
      if (startDaemon.code !== 0) {
        throw new Error('Could not start the local Proto daemon.');
      }
      started = true;
    }

    if (!webUrl) {
      const webArgs = ['start', 'web', ...(port ? ['--web-port', port] : [])];
      const startWeb = await runToolsDev(root, entry, webArgs, false);
      if (startWeb.code !== 0) {
        throw new Error('Could not start the local Proto web server.');
      }
      started = true;
    }

    if (started) {
      const refreshed = await runToolsDev(root, entry, ['status', '--json'], true);
      ({ daemonUrl, webUrl } = parseToolsDevStatus(refreshed.stdout));
    }

    if (!daemonUrl || !webUrl) {
      throw new Error('Local Proto server started, but its local URL could not be discovered.');
    }

    const url = buildWorkbenchOpenUrl(webUrl, values.project);
    const openedBrowser = values['no-open'] ? false : openBrowserUrl(url);
    const result: OpenWorkbenchResult = {
      ok: true,
      url,
      daemonUrl,
      started,
      openedBrowser,
    };

    await new Promise<void>((resolve, reject) =>
      process.stdout.write(`${json ? JSON.stringify(result) : url}\n`, (err) => (err ? reject(err) : resolve())),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const output = json ? JSON.stringify({ ok: false, error: message }) : `Error: ${message}`;
    await new Promise<void>((resolve) => process.stderr.write(`${output}\n`, () => resolve()));
    process.exitCode = 1;
  }
}
