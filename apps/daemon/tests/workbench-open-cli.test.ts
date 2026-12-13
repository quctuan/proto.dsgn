import { describe, expect, it } from 'vitest';
import { buildWorkbenchOpenUrl, parseToolsDevStatus } from '../src/workbench/open-cli.js';

describe('workbench open-cli helpers', () => {
  it('parses running daemon and web URLs from tools-dev status output with log prefixes', () => {
    const stdout = `[tools-dev] notice\n${JSON.stringify({
      apps: {
        daemon: { state: 'running', url: 'http://127.0.0.1:52379' },
        web: { state: 'running', url: 'http://127.0.0.1:52383' },
      },
    })}`;
    expect(parseToolsDevStatus(stdout)).toEqual({
      daemonUrl: 'http://127.0.0.1:52379',
      webUrl: 'http://127.0.0.1:52383',
    });
  });

  it('ignores idle services', () => {
    const stdout = JSON.stringify({
      apps: {
        daemon: { state: 'idle', url: null },
        web: { state: 'idle', url: null },
      },
    });
    expect(parseToolsDevStatus(stdout)).toEqual({ daemonUrl: null, webUrl: null });
  });

  it('builds local Workbench URLs with optional project query', () => {
    expect(buildWorkbenchOpenUrl('http://127.0.0.1:52383')).toBe('http://127.0.0.1:52383/');
    expect(buildWorkbenchOpenUrl('http://127.0.0.1:52383', 'checkout-flow')).toBe(
      'http://127.0.0.1:52383/?project=checkout-flow',
    );
  });
});
