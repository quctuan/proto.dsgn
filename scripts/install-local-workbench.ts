import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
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
const codex = spawnSync('/usr/bin/which', ['codex'], { encoding: 'utf8' }).stdout?.trim();
const bin = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', bundledCodex];
if (codex) bin.unshift(path.dirname(codex));
bin.unshift(path.dirname(process.execPath));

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
writeFileSync(temporary, xml, { mode: 0o600, flag: 'wx' });
renameSync(temporary, plist);

const service = domain + '/' + label;
const existing = spawnSync('/bin/launchctl', ['print', service], { stdio: 'ignore' });
if (existing.status === 0) execFileSync('/bin/launchctl', ['bootout', service]);
execFileSync('/bin/launchctl', ['enable', service]);
let launch = spawnSync('/bin/launchctl', ['bootstrap', domain, plist], { encoding: 'utf8' });
for (let retry = 0; launch.status === 5 && retry < 5; retry += 1) {
  // launchd may still be removing the previous instance after bootout returns.
  await delay(500);
  launch = spawnSync('/bin/launchctl', ['bootstrap', domain, plist], { encoding: 'utf8' });
}
if (launch.status !== 0) throw new Error(launch.stderr?.trim() || 'Could not register the local Workbench.');
console.log('proto.dsgn · http://127.0.0.1:29576');
