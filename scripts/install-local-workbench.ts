import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createConnection } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

if (process.platform !== 'darwin') throw new Error('This installer requires macOS.');

const root = fileURLToPath(new URL('../', import.meta.url));
const daemon = path.join(root, 'apps/daemon/dist/cli.js');
accessSync(daemon);
accessSync(path.join(root, 'apps/web/out/index.html'));

const label = 'com.proto.dsgn.workbench';
const domain = 'gui/' + process.getuid?.();
const agents = path.join(homedir(), 'Library/LaunchAgents');
const plist = path.join(agents, label + '.plist');
const data = path.join(homedir(), 'Library/Application Support/proto.dsgn');
const bundledCodex = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS';
const bin = [
  path.dirname(process.execPath),
  ...(process.env.PATH ?? '').split(path.delimiter).filter(entry => path.isAbsolute(entry)),
  path.join(homedir(), '.local/bin'),
  '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', bundledCodex,
];

const configuration = {
  Label: label,
  ProgramArguments: [process.execPath, daemon, 'daemon', 'start', '--serve-web', '--host', '127.0.0.1', '--port', '29576'],
  WorkingDirectory: root,
  EnvironmentVariables: {
    PATH: [...new Set(bin)].join(':'),
    OD_DATA_DIR: data,
    OPEN_DESIGN_VELA_TELEMETRY: '0',
    OPEN_DESIGN_TELEMETRY_RELAY_URL: '',
    OPEN_DESIGN_OBJECT_RELAY_URL: '',
    LANGFUSE_PUBLIC_KEY: '',
    LANGFUSE_SECRET_KEY: '',
    POSTHOG_KEY: '',
  },
  RunAtLoad: true,
  KeepAlive: true,
  ThrottleInterval: 5,
  StandardOutPath: path.join(data, 'daemon.log'),
  StandardErrorPath: path.join(data, 'daemon-error.log'),
};
const xml = execFileSync('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', '-'], { input: JSON.stringify(configuration) });
mkdirSync(agents, { recursive: true, mode: 0o700 });
mkdirSync(data, { recursive: true, mode: 0o700 });
const temporary = plist + '.' + process.pid;

const service = domain + '/' + label;
const existing = spawnSync('/bin/launchctl', ['print', service], { stdio: 'ignore' });
if (existing.status === 0) execFileSync('/bin/launchctl', ['bootout', service]);
function portIsInUse(): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port: 29576 });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED') resolve(false);
      else if (error.code === 'ECONNRESET') resolve(true);
      else reject(error);
    });
  });
}

for (let retry = 0; retry < 10 && await portIsInUse(); retry += 1) await delay(300);
if (await portIsInUse()) {
  throw new Error('Port 29576 is in use. Stop the other local server on that port, then rerun setup.');
}
writeFileSync(temporary, xml, { mode: 0o600, flag: 'wx' });
renameSync(temporary, plist);
execFileSync('/bin/launchctl', ['enable', service]);
let launch = spawnSync('/bin/launchctl', ['bootstrap', domain, plist], { encoding: 'utf8' });
for (let retry = 0; launch.status === 5 && retry < 5; retry += 1) {
  // launchd may still be removing the previous instance after bootout returns.
  await delay(500);
  launch = spawnSync('/bin/launchctl', ['bootstrap', domain, plist], { encoding: 'utf8' });
}
if (launch.status !== 0) throw new Error(launch.stderr?.trim() || 'Could not register the local Workbench.');
for (let attempt = 0; attempt < 30; attempt += 1) {
  const health = await fetch('http://127.0.0.1:29576/api/workbench/bridge-health', { signal: AbortSignal.timeout(1_000) })
    .then(async response => response.ok ? await response.json() as { ok?: boolean; bridge?: string; companion?: boolean } : null)
    .catch(() => null);
  if (health?.ok === true && health.bridge === 'proto-local' && health.companion === true) {
    console.log('Proto Local Agent is ready. Return to Proto Cloud and select Connect local agent.');
    process.exit(0);
  }
  await delay(500);
}
throw new Error('Proto Local Agent did not start. Check daemon-error.log in the configured daemon data directory.');
