import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WORKBENCH_LOCAL_CONNECT_PATH, WORKBENCH_LOCAL_PROTOCOL } from '@open-design/contracts';
import { registerWorkbenchLocalRoutes } from '../src/routes/workbench-local.js';

describe('workbench-local companion connection route', () => {
  let server: http.Server;
  let baseUrl: string;
  let dataDir: string;

  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'proto-local-conn-'));
    const app = express();
    app.use(express.json());
    registerWorkbenchLocalRoutes(app, dataDir, {
      detectAgents: async () => [{ id: 'codex', name: 'Codex CLI', available: true, authStatus: 'ok', models: [] }],
    });
    server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    await rm(dataDir, { recursive: true, force: true });
  });

  it('advertises companion support on bridge-health', async () => {
    const res = await fetch(`${baseUrl}/api/workbench/bridge-health`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      ok: true,
      bridge: 'proto-local',
      companion: true,
      subscriptionSetup: true,
    });
  });

  it('serves a strict CSP companion approval page for allowlisted origins', async () => {
    const origin = 'https://proto-dsgn-cloud.vercel.app';
    const res = await fetch(`${baseUrl}${WORKBENCH_LOCAL_CONNECT_PATH}?origin=${encodeURIComponent(origin)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    const html = await res.text();
    expect(html).toContain('Allow connection');
    expect(html).toContain(origin);
    expect(html).toContain(WORKBENCH_LOCAL_PROTOCOL);
  });

  it('rejects untrusted or missing origins with 403', async () => {
    const missing = await fetch(`${baseUrl}${WORKBENCH_LOCAL_CONNECT_PATH}`);
    expect(missing.status).toBe(403);

    const untrusted = await fetch(`${baseUrl}${WORKBENCH_LOCAL_CONNECT_PATH}?origin=${encodeURIComponent('https://evil.example')}`);
    expect(untrusted.status).toBe(403);
  });

  it('advertises subscription setup and accepts actions only as trusted JSON requests', async () => {
    const discovery = await fetch(`${baseUrl}/api/workbench/bridge-agents`);
    await expect(discovery.json()).resolves.toMatchObject({ ok: true, subscriptionSetup: true });

    const endpoint = `${baseUrl}/api/workbench/codex-login`;
    const body = JSON.stringify({ action: 'cancel' });
    const missing = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    expect(missing.status).toBe(403);

    const forbidden = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.example' }, body,
    });
    expect(forbidden.status).toBe(403);

    const headers = { 'Content-Type': 'application/json', Origin: 'https://proto-dsgn-cloud.vercel.app' };
    const invalid = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ action: 'unrecognized' }) });
    expect(invalid.status).toBe(400);

    const canceled = await fetch(endpoint, { method: 'POST', headers, body });
    expect(canceled.status).toBe(200);
    await expect(canceled.json()).resolves.toEqual({});
  });
});
