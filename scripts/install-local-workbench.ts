import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, renameSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createConnection } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { WORKBENCH_MACOS_INSTALL_SCRIPT } from '../packages/contracts/src/api/workbench-local-connection.js';

if (process.platform !== 'darwin') throw new Error('This installer requires macOS.');

const root = fileURLToPath(new URL('../', import.meta.url));
const daemon = path.join(root, 'apps/daemon/dist/cli.js');
accessSync(daemon);
accessSync(path.join(root, 'apps/web/out/index.html'));

const label = 'com.proto.dsgn.workbench';
const agentBundleId = 'com.proto.dsgn.local-agent';
const domain = 'gui/' + process.getuid?.();
const agents = path.join(homedir(), 'Library/LaunchAgents');
const plist = path.join(agents, label + '.plist');
const data = path.join(homedir(), 'Library/Application Support/proto.dsgn');
const application = path.join(homedir(), 'Applications', 'Proto Local Agent.app');
const launcherIcon = 'ProtoAppIcon.icns';
const bundledCodex = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS';
const bin = [
  path.dirname(process.execPath),
  ...(process.env.PATH ?? '').split(path.delimiter).filter(entry => path.isAbsolute(entry)),
  path.join(homedir(), '.local/bin'),
  '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', bundledCodex,
];

function installLauncher() {
  const applications = path.dirname(application);
  mkdirSync(applications, { recursive: true });
  const target = application;
  const stage = mkdtempSync(path.join(applications, '.proto-install-'));
  try {
    const bundle = path.join(stage, 'Proto Local Agent.app');
    const contents = path.join(bundle, 'Contents');
    const executable = path.join(contents, 'MacOS', 'Proto Local Agent');
    mkdirSync(path.dirname(executable), { recursive: true });
    execFileSync('/usr/bin/swiftc', [path.join(root, 'scripts/proto-local-agent.swift'), '-o', executable]);
    const iconRenderer = path.join(stage, 'render-icon');
    const iconset = path.join(stage, 'AppIcon.iconset');
    const resources = path.join(contents, 'Resources');
    mkdirSync(resources, { recursive: true });
    execFileSync('/usr/bin/swiftc', [path.join(root, 'scripts/proto-local-agent-icon.swift'), '-o', iconRenderer]);
    execFileSync(iconRenderer, [iconset]);
    execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', path.join(resources, launcherIcon)]);
    const manifest = {
      CFBundleIdentifier: agentBundleId,
      CFBundleName: 'Proto Local Agent',
      CFBundleExecutable: 'Proto Local Agent',
      CFBundleIconFile: launcherIcon,
      CFBundlePackageType: 'APPL',
      CFBundleShortVersionString: '1.0.1',
      CFBundleVersion: '2',
      CFBundleURLTypes: [{ CFBundleURLName: agentBundleId, CFBundleURLSchemes: ['proto-local-agent'] }],
    };
    const plist = execFileSync('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', '-'], { input: JSON.stringify(manifest) });
    writeFileSync(path.join(contents, 'Info.plist'), plist);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', bundle]);
    const previous = path.join(stage, 'Previous.app');
    try { renameSync(target, previous); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    try {
      renameSync(bundle, target);
    } catch (error) {
      try { renameSync(previous, target); } catch { /* A first install has no backup. */ }
      throw error;
    }
    execFileSync('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-f', target]);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function createMacFolder() {
  const folder = path.join(homedir(), 'Documents', 'Proto');
  const projectFolder = path.join(data, 'Project');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  mkdirSync(projectFolder, { recursive: true, mode: 0o700 });

  const createOnce = (create: () => void) => {
    try { create(); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  };
  createOnce(() => symlinkSync(application, path.join(folder, 'Proto Local Agent.app')));
  createOnce(() => symlinkSync(projectFolder, path.join(folder, 'Project')));
  createOnce(() => symlinkSync(projectFolder, path.join(root, 'Project', 'Local')));
  createOnce(() => writeFileSync(path.join(folder, 'Install or Update Proto.command'),
    '#!/bin/bash\nexport PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"\n' + WORKBENCH_MACOS_INSTALL_SCRIPT + '\n',
    { mode: 0o700, flag: 'wx' }));
  createOnce(() => writeFileSync(path.join(folder, 'README.md'), [
    '# Proto on this Mac',
    '',
    'Open **Proto Local Agent.app** to sign in and work on your projects.',
    'Run **Install or Update Proto.command** to install the latest version from the Proto repository.',
    'Open **Project** to find this Mac’s copies of your project information, versions, and design data.',
    '',
    'Source code and storage format are documented in the [Proto repository](https://github.com/quctuan/proto.dsgn/tree/main/Project).',
    '',
  ].join('\n'), { mode: 0o600, flag: 'wx' }));
}

installLauncher();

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
createMacFolder();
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
const readyBy = performance.now() + 60_000;
while (performance.now() < readyBy) {
  const health = await fetch('http://127.0.0.1:29576/api/workbench/bridge-health', { signal: AbortSignal.timeout(1_000) })
    .then(async response => response.ok ? await response.json() as { ok?: boolean; bridge?: string; companion?: boolean; subscriptionSetup?: boolean } : null)
    .catch(() => null);
  if (health?.ok === true && health.bridge === 'proto-local' && health.companion === true && health.subscriptionSetup === true) {
    console.log('Proto Local Agent is ready. Return to AI accounts in Proto Cloud, choose your provider, then select Open Proto Local Agent.');
    process.exit(0);
  }
  await delay(500);
}
throw new Error('Proto Local Agent did not start. Check daemon-error.log in the configured daemon data directory.');
