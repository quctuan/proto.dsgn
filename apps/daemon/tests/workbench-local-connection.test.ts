import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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

  it('rejects untrusted, missing, or desktop-origin companion requests with 403', async () => {
    const missing = await fetch(`${baseUrl}${WORKBENCH_LOCAL_CONNECT_PATH}`);
    expect(missing.status).toBe(403);

    const untrusted = await fetch(`${baseUrl}${WORKBENCH_LOCAL_CONNECT_PATH}?origin=${encodeURIComponent('https://evil.example')}`);
    expect(untrusted.status).toBe(403);

    const desktopOrigin = await fetch(`${baseUrl}${WORKBENCH_LOCAL_CONNECT_PATH}?origin=${encodeURIComponent('od://app')}`);
    expect(desktopOrigin.status).toBe(403);
  });

  it('allows the desktop od://app origin to read and write local workbench state', async () => {
    const endpoint = `${baseUrl}/api/workbench/local-state/agent?project=user-1_proj-1`;
    const writeRes = await fetch(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Origin: 'od://app' },
      body: JSON.stringify({ version: null, data: { turns: ['hello'] } }),
    });
    expect(writeRes.status).toBe(200);
    const saved = await writeRes.json() as { version: string };
    expect(saved.version).toBeTruthy();

    const readRes = await fetch(endpoint, { headers: { Origin: 'od://app' } });
    expect(readRes.status).toBe(200);
    await expect(readRes.json()).resolves.toMatchObject({ version: saved.version, data: { turns: ['hello'] } });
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

  it('writes an account-scoped project copy and rejects stale writes and cross-origin access', async () => {
    const account = '00000000-0000-4000-8000-000000000001';
    const project = '00000000-0000-4000-8000-000000000002';
    const endpoint = `${baseUrl}/api/workbench/local-state/revisions?archive=1&project=${account}_${project}`;
    const data = [{ id: 1, files: { 'index.html': '<h1>Local project</h1>' } }];
    const body = JSON.stringify({ version: null, data });
    const headers = { 'Content-Type': 'application/json', Origin: baseUrl };
    const write = await fetch(endpoint, { method: 'PUT', headers, body });
    expect(write.status).toBe(200);
    const version = (await write.json() as { version: string }).version;
    await expect(readFile(path.join(dataDir, 'Project', account, project, 'revisions.json'), 'utf8'))
      .resolves.toContain('<h1>Local project</h1>');
    await expect((await fetch(endpoint, { headers })).json()).resolves.toEqual({ version, data });
    expect((await fetch(endpoint, { method: 'PUT', headers, body })).status).toBe(409);
    expect((await fetch(endpoint, { headers: { Origin: 'https://proto-dsgn-cloud.vercel.app' } })).status).toBe(403);
    expect((await fetch(endpoint.replace(`${account}_${project}`, '../bad'), { headers })).status).toBe(400);
  });

  it('mirrors a Page index and individual histories in the Desktop project copy', async () => {
    const account = '00000000-0000-4000-8000-000000000011';
    const project = '00000000-0000-4000-8000-000000000012';
    const pageId = '00000000-0000-4000-8000-000000000013';
    const endpoint = (key: string) => `${baseUrl}/api/workbench/local-state/${encodeURIComponent(key)}?archive=1&project=${account}_${project}`;
    const headers = { 'Content-Type': 'application/json', Origin: 'od://app' };
    const save = (url: string, data: unknown, version: string | null = null) => fetch(url, {
      method: 'PUT', headers, body: JSON.stringify({ version, data }),
    });
    const index = {
      version: account, defaultPageId: project, legacyPageId: project,
      pages: [
        { pageId: project, name: 'Default', position: 0, archivedAt: null },
        { pageId, name: 'Payments', position: 1, archivedAt: '2026-12-10T12:00:00Z' },
      ],
    };
    const content = { pageId, version: project, headRevisionId: 1, revisions: [{
      id: 1, label: 'Payment', snapshot: {
        entryFile: 'index.html', files: { 'index.html': '<h1>Review payment</h1>' },
        screens: [{ id: 'review', file: 'index.html' }], board: { frames: ['review'] }, flow: { steps: ['review'] },
      },
    }] };
    const pageUrl = endpoint(`page:${pageId}`);
    expect((await save(endpoint('page-index'), index)).status).toBe(200);
    expect((await save(pageUrl, { ...content, pageId: project })).status).toBe(400);
    const written = await save(pageUrl, content);
    expect(written.status).toBe(200);
    const { version } = await written.json() as { version: string };
    await expect((await fetch(pageUrl, { headers })).json()).resolves.toEqual({ version, data: content });
    await expect((await fetch(endpoint('page-index'), { headers })).json()).resolves.toMatchObject({ data: index });
    expect((await save(pageUrl, content)).status).toBe(409);
    await expect((await fetch(pageUrl.replace(account, pageId), { headers })).json()).resolves.toEqual({ version: null, data: null });
    expect((await fetch(pageUrl.replace('archive=1&', ''), { headers })).status).toBe(404);
    await expect(readFile(path.join(dataDir, 'Project', account, project, `page-${pageId}.json`), 'utf8')).resolves.toContain('Review payment');
  });
});
