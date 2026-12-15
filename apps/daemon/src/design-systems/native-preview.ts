import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import * as fs from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { isWorkbenchPageRunFile } from '@open-design/contracts';

/**
 * Marker file stored inside Page snapshot files to link an editable Page
 * revision to a live sandboxed native preview session owned by the daemon.
 *
 * Security invariant: trust comes exclusively from the daemon operator via
 * `PROTO_TRUSTED_FE_ROOTS`, never from imported package metadata, prompts,
 * or browser requests.
 */
export const nativeMarker = 'src/components/ui/proto-source/session.json';

export type TrustedFrontendApp = {
  root: string;
  bin: 'next' | 'vite';
  executable: string;
};

type NativeSession = {
  key: string;
  child: ChildProcess;
  url: string;
  timer: NodeJS.Timeout;
};

const MAX_CONCURRENT_SESSIONS = 4;
const SESSION_TTL_MS = 3_600_000;
const STARTUP_TIMEOUT_MS = 45_000;
const POLL_INTERVAL_MS = 350;
const IGNORED_COPY_ENTRY = /^(?:\.|node_modules$|dist$|build$|coverage$|secrets?\b|credentials?\b|id_rsa)|\.(?:pem|p12|key)$/i;

const sessions = new Map<string, NativeSession>();

function terminateProcessGroup(child: ChildProcess): void {
  if (child.pid) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      /* process already stopped */
    }
  }
}

export function stopNative(token: string): void {
  const previous = sessions.get(token);
  if (!previous) return;
  clearTimeout(previous.timer);
  sessions.delete(token);
  terminateProcessGroup(previous.child);
}

export function nativeUrl(token: string): string | undefined {
  return sessions.get(token)?.url;
}

export function snapshotFilesSignature(files: Record<string, string>): string {
  const canonical = JSON.stringify(
    Object.entries(files)
      .filter(([file]) => file !== nativeMarker)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  return createHash('sha256').update(canonical).digest('hex');
}

process.once('exit', () => {
  for (const token of [...sessions.keys()]) {
    stopNative(token);
  }
});

async function allocateFreePort(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).listen(0, '127.0.0.1', resolve);
  });
  const addr = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (!addr || typeof addr === 'string') {
    throw new Error('Could not allocate a free loopback port for native preview');
  }
  return String(addr.port);
}

/**
 * Verifies whether the imported design-system directory points to a local
 * frontend repository explicitly trusted by `PROTO_TRUSTED_FE_ROOTS` on macOS.
 */
export async function trustedApp(dsDir: string): Promise<TrustedFrontendApp | undefined> {
  const trustedRoots = (process.env.PROTO_TRUSTED_FE_ROOTS ?? '')
    .split(path.delimiter)
    .filter((entry) => path.isAbsolute(entry));
  if (trustedRoots.length === 0 || process.platform !== 'darwin') return undefined;

  const manifest = JSON.parse(await fs.readFile(path.join(dsDir, 'manifest.json'), 'utf8')) as {
    source?: { type?: string; path?: string };
    importProfile?: { kind?: string };
  };
  if (manifest.source?.type !== 'local' || !manifest.source.path || manifest.importProfile?.kind !== 'frontend') {
    return undefined;
  }

  const root = await fs.realpath(manifest.source.path);
  const resolvedTrusted = await Promise.all(
    trustedRoots.map((entry) => fs.realpath(entry).catch(() => entry)),
  );
  if (!resolvedTrusted.includes(root) || root === '/') return undefined;

  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const deps = { ...pkg.devDependencies, ...pkg.dependencies };
  const bin: 'next' | 'vite' | undefined = deps.next ? 'next' : deps.vite && deps.react ? 'vite' : undefined;
  if (!bin) return undefined;

  const executable = await fs.realpath(path.join(root, 'node_modules', '.bin', bin));
  if (!executable.startsWith(`${root}/node_modules/`)) return undefined;

  return { root, bin, executable };
}

function buildMacSandboxProfile(workspaceDir: string, port: string): string {
  const quotedWorkspace = JSON.stringify(workspaceDir);
  const quotedNode = JSON.stringify(process.execPath);
  return [
    '(version 1)',
    '(deny default)',
    '(import "system.sb")',
    '(allow file-map-executable process* sysctl-read mach-lookup ipc-posix* signal)',
    '(allow file-read-metadata)',
    `(allow file-read* (subpath "/System")(subpath "/Library")(subpath "/usr")(subpath "/opt/homebrew")(subpath "/dev")(subpath "/private/etc")(subpath "/bin")(subpath ${quotedWorkspace})(literal ${quotedNode}))`,
    `(allow file-write* (subpath ${quotedWorkspace})(literal "/dev/null"))`,
    '(allow network-bind network-inbound (local ip "localhost:*"))',
    `(allow network-outbound (remote ip "localhost:${port}"))`,
  ].join('\n');
}

/**
 * Launches a disposable, sandboxed copy of a trusted Vite or Next.js frontend
 * repository with the Page's edited files overlaid on top, returning a session token.
 */
export async function launchNative(
  dataDir: string,
  key: string,
  app: TrustedFrontendApp,
  overrides: Record<string, string>,
): Promise<string> {
  const parent = path.join(dataDir, 'workbench', 'native-preview');
  await fs.mkdir(parent, { recursive: true });
  const cwd = await fs.realpath(await fs.mkdtemp(path.join(parent, 'app-')));
  const depsDir = path.join(app.root, 'node_modules');
  let child: ChildProcess | undefined;

  try {
    if (cwd.startsWith(`${app.root}/`)) {
      throw new Error('Disposable workspace cannot be nested inside the source repository');
    }

    await fs.cp(app.root, cwd, {
      recursive: true,
      filter: async (sourcePath) => {
        if (sourcePath === app.root) return true;
        const name = path.basename(sourcePath);
        if (IGNORED_COPY_ENTRY.test(name)) return false;
        const stat = await fs.lstat(sourcePath);
        return stat.isDirectory() || stat.isFile();
      },
    });

    for (const [file, text] of Object.entries(overrides)) {
      if (!isWorkbenchPageRunFile(file) || !/\.(?:[jt]sx?|css)$/.test(file)) {
        throw new Error(`Invalid overlay path: ${file}`);
      }
      const dest = path.join(cwd, file);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, text, 'utf8');
    }

    // Clone node_modules via APFS copy-on-write so build caches stay isolated.
    await fs.cp(depsDir, path.join(cwd, 'node_modules'), {
      recursive: true,
      verbatimSymlinks: true,
      mode: fsConstants.COPYFILE_FICLONE,
    });

    const port = await allocateFreePort();
    const url = `http://127.0.0.1:${port}`;
    const exe = path.join(cwd, path.relative(app.root, app.executable));
    const args =
      app.bin === 'vite'
        ? ['--host', '127.0.0.1', '--port', port, '--strictPort']
        : ['dev', '--webpack', '-H', '127.0.0.1', '-p', port];

    const profile = buildMacSandboxProfile(cwd, port);
    child = spawn('/usr/bin/sandbox-exec', ['-p', profile, process.execPath, exe, ...args], {
      cwd,
      detached: true,
      env: {
        HOME: cwd,
        TMPDIR: cwd,
        PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
        NEXT_TELEMETRY_DISABLED: '1',
        CI: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let logTail = '';
    child.on('error', (error) => {
      logTail = error.message;
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream?.on('data', (chunk) => {
        logTail = (logTail + String(chunk)).slice(-1000);
      });
    }

    const token = randomUUID();
    const proc = child;
    proc.once('exit', () => {
      stopNative(token);
      void fs.rm(cwd, { recursive: true, force: true }).catch(() => {});
    });

    const deadline = Date.now() + STARTUP_TIMEOUT_MS;
    while (Date.now() < deadline && proc.exitCode === null && !proc.signalCode) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      const response = await fetch(url, {
        signal: AbortSignal.timeout(5000),
        redirect: 'manual',
      }).catch(() => null);
      if (!response) continue;
      await response.body?.cancel();
      if (!response.ok) break;

      for (const [oldToken, session] of sessions) {
        if (session.key === key) stopNative(oldToken);
      }
      if (sessions.size >= MAX_CONCURRENT_SESSIONS) {
        const oldest = sessions.keys().next().value;
        if (oldest) stopNative(oldest);
      }

      const timer = setTimeout(() => stopNative(token), SESSION_TTL_MS);
      timer.unref();
      sessions.set(token, { child: proc, key, url, timer });
      return token;
    }

    throw new Error(`Preview unavailable (${proc.exitCode ?? 'running'} ${proc.signalCode ?? ''}): ${logTail}`.trim());
  } catch (err) {
    if (child) {
      terminateProcessGroup(child);
    } else {
      await fs.rm(cwd, { recursive: true, force: true }).catch(() => {});
    }
    throw err;
  }
}

/**
 * Maps editable Page files back onto their original repository paths inside the
 * disposable copy, restoring relative imports from staged `@/components/ui/proto-source/...` aliases.
 */
export function nativeOverlay(
  runtime: { entry?: string | undefined; base: string },
  files: Record<string, string>,
): Record<string, string> | undefined {
  if (!runtime.entry || !files['src/App.tsx'] || !files['src/main.tsx']) return undefined;

  const entry = runtime.entry.slice(runtime.base.length);
  const overlay: Record<string, string> = {};
  const aliasPrefix = `@/${runtime.base.slice(4)}`;

  function restoreImports(targetFile: string, source: string): string {
    return source.replace(/(['"])(@\/components\/ui\/proto-source\/[^'"]+)\1/g, (whole, quote: string, id: string) => {
      if (!id.startsWith(aliasPrefix)) return whole;
      const rel = path.posix.relative(path.posix.dirname(targetFile), id.slice(aliasPrefix.length));
      return `${quote}${rel.startsWith('.') ? rel : `./${rel}`}${quote}`;
    });
  }

  for (const [name, text] of Object.entries(files)) {
    if (name.startsWith(runtime.base)) {
      const rel = name.slice(runtime.base.length);
      overlay[rel] = restoreImports(rel, text);
    }
  }

  const appSource = files['src/App.tsx'];
  const bootstrapSource = files['src/main.tsx'];

  if (/(?:^|\/)(?:main|index)\.[jt]sx?$/.test(entry) && !entry.includes('pages/')) {
    if (bootstrapSource === "import './App';") {
      overlay[entry] = restoreImports(entry, appSource);
    } else {
      const appPath = path.posix.join(path.posix.dirname(entry), 'App.tsx');
      overlay[appPath] = restoreImports(appPath, appSource);
      overlay[entry] = restoreImports(entry, bootstrapSource.replace(/(['"])\.\/App\1/g, "'./App.tsx'"));
    }
  } else {
    overlay[entry] = restoreImports(entry, appSource);
  }

  return overlay;
}
