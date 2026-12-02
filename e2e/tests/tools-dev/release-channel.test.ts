// @vitest-environment node

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'vitest';

import {
  composeToolsDevEnv,
  E2E_TOOLS_DEV_RELEASE_CHANNEL,
} from '@/tools-dev/cli';
import type { ToolsDevSuiteSpec } from '@/tools-dev/types';
import { resolveAppVersionInfo } from '../../../apps/daemon/src/app-version.ts';
import { whatsNewSourceUrl } from '../../../apps/daemon/src/services/whats-new.ts';

/**
 * Where GitHub's hosted Linux runners install the Node toolchain. The daemon's
 * `isPackagedRuntime` treats any linux `execPath` under `/opt/` as a packaged
 * install, which is what makes a CI daemon claim a release channel.
 */
const GITHUB_RUNNER_EXEC_PATH = '/opt/hostedtoolcache/node/24.13.0/x64/bin/node';

const DAEMON_VERSION = readDaemonVersion();

const SUITE: ToolsDevSuiteSpec = {
  codexHomeDir: '/tmp/od-e2e-release-channel/codex-home',
  dataDir: '/tmp/od-e2e-release-channel/data',
  namespace: 'e2e-release-channel',
  root: '/tmp/od-e2e-release-channel',
  toolsDevRoot: '/tmp/od-e2e-release-channel/tools-dev',
};

function resolveCiShapedChannel(env: NodeJS.ProcessEnv): string {
  return resolveAppVersionInfo({
    arch: 'x64',
    env,
    execPath: GITHUB_RUNNER_EXEC_PATH,
    packageMetadata: { version: DAEMON_VERSION },
    platform: 'linux',
    resourcesPath: undefined,
  }).channel;
}

describe('e2e tools-dev release channel', () => {
  test('a packaged runtime has no release card without a configured URL', () => {
    const ciShaped = resolveAppVersionInfo({
      arch: 'x64',
      env: {},
      execPath: GITHUB_RUNNER_EXEC_PATH,
      packageMetadata: { version: DAEMON_VERSION },
      platform: 'linux',
      resourcesPath: undefined,
    });

    expect(ciShaped.packaged).toBe(true);
    expect(whatsNewSourceUrl({})).toBeNull();
  });

  test('the harness environment resolves that same runtime to no release card', () => {
    const env = composeToolsDevEnv(SUITE, {}, {});

    expect(env.OD_RELEASE_CHANNEL).toBe(E2E_TOOLS_DEV_RELEASE_CHANNEL);
    expect(env.OD_WEB_DEV_BUNDLER).toBe('turbopack');
    expect(resolveCiShapedChannel(env)).toBe('development');
    expect(whatsNewSourceUrl(env)).toBeNull();
  });

  test('an ambient shell channel cannot pull the card back into a test run', () => {
    const env = composeToolsDevEnv(SUITE, {}, { OD_RELEASE_CHANNEL: 'stable' });

    expect(resolveCiShapedChannel(env)).toBe('development');
    expect(whatsNewSourceUrl(env)).toBeNull();
  });

  test('a spec can override the release channel', () => {
    const env = composeToolsDevEnv(SUITE, { OD_RELEASE_CHANNEL: 'beta' }, {});

    expect(resolveCiShapedChannel(env)).toBe('beta');
  });

  test('a spec can still select webpack explicitly', () => {
    expect(composeToolsDevEnv(SUITE, { OD_WEB_DEV_BUNDLER: 'webpack' }, {}).OD_WEB_DEV_BUNDLER).toBe('webpack');
  });

  test('an explicit highlight URL works on the development channel', () => {
    const env = composeToolsDevEnv(SUITE, {}, { OD_WHATS_NEW_URL: 'https://example.test/card.json' });

    expect(resolveCiShapedChannel(env)).toBe('development');
    expect(whatsNewSourceUrl(env)).toBe('https://example.test/card.json');
  });

  test('per-suite runtime identity stays below every override', () => {
    const env = composeToolsDevEnv(
      SUITE,
      { OD_DATA_DIR: '/tmp/not-this-suite' },
      { CODEX_HOME: '/tmp/developer-home' },
    );

    expect(env.CODEX_HOME).toBe(SUITE.codexHomeDir);
    expect(env.OD_DATA_DIR).toBe(SUITE.dataDir);
    expect(env.OD_MEDIA_CONFIG_DIR).toBe(SUITE.dataDir);
  });
});

function readDaemonVersion(): string {
  const packageJsonPath = fileURLToPath(new URL('../../../apps/daemon/package.json', import.meta.url));
  const parsed = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version?: unknown };
  if (typeof parsed.version !== 'string' || parsed.version.trim() === '') {
    throw new Error(`apps/daemon/package.json has no usable version: ${String(parsed.version)}`);
  }
  return parsed.version;
}
