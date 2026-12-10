import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import handler from '../../api/workbench-cloud.js';

const project = '00000000-0000-0000-0000-000000000001';
const page = '00000000-0000-0000-0000-000000000002';
const turnId = '00000000-0000-0000-0000-000000000003';
const leaseId = '00000000-0000-0000-0000-000000000004';
const fetchHttp = globalThis.fetch;
const upstream = vi.fn<typeof globalThis.fetch>();
const target = { projectId: project, pageId: page, turnId, baseRevisionId: null };
const snapshot = (title: string) => ({
  entryFile: 'index.html', files: { 'index.html': `<h1>${title}</h1>`, 'notes.html': '<p>Private notes</p>' },
  screens: [{ id: 'start', file: 'index.html' }], flow: null, board: null,
});

let origin: string;
const server = createServer(handler);
beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  upstream.mockReset();
});

function mockServices(rpc: Record<string, unknown>, completion?: unknown) {
  vi.stubEnv('SUPABASE_URL', 'https://db.invalid');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_fixture');
  vi.stubEnv('OPENAI_API_KEY', 'fixture');
  vi.stubGlobal('fetch', upstream);
  upstream.mockImplementation(async url => {
    const address = new URL(String(url));
    if (address.pathname === '/auth/v1/user') return Response.json({ id: 'fixture-user' });
    if (address.hostname === 'api.openai.com' && completion) return Response.json({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(completion) } }],
    });
    const key = address.pathname.split('/').at(-1)!;
    if (Object.hasOwn(rpc, key)) return Response.json(rpc[key]);
    return Response.json({ error: 'Unexpected upstream request' }, { status: 500 });
  });
}

async function request(action: string, body: unknown, pageParam?: string, method = 'POST') {
  const params = new URLSearchParams({ action, project, ...(pageParam ? { page: pageParam } : {}) });
  return fetchHttp(`${origin}/api/workbench-cloud?${params}`, {
    method, headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function rpcCalls() {
  return upstream.mock.calls.filter(([url]) => String(url).includes('/rpc/')).map(([url, init]) =>
    [String(url).split('/').at(-1), JSON.parse(String(init?.body))]);
}

describe('Cloud Page Builder and Share Preview', () => {
  it('streams a saved Page history above the buffered response limit', async () => {
    const content = {
      pageId: page, version: leaseId, headRevisionId: 2,
      revisions: [1, 2].map(id => ({ id, label: `Revision ${id}`, snapshot: snapshot('Thanh toán '.repeat(210_000)) })),
    };
    expect(Buffer.byteLength(JSON.stringify(content))).toBeGreaterThan(4_500_000);
    mockServices({ proto_read_workbench_pages: content });
    const result = await request('pages', undefined, page, 'GET');
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toBe('private, no-store');
    expect(result.headers.get('content-length')).toBeNull();
    expect(result.headers.get('transfer-encoding')).toBe('chunked');
    await expect(result.json()).resolves.toEqual(content);
  });

  it('returns a first Build candidate without calling a state mutation', async () => {
    const flow = {
      version: 1, spec: 'Confirm payment', removedBranches: [],
      steps: [
        { id: 'start', kind: 'screen', label: 'Confirm', hint: 'Confirm', candidates: ['index.html'], screenId: 'index.html', position: { x: 0, y: 0 } },
        { id: 'retry', kind: 'screen', label: 'Retry', hint: 'Retry', candidates: [], screenId: null, position: { x: 120, y: 0 } },
      ],
      branches: [{ id: 'retry-payment', source: 'start', target: 'retry', label: 'Payment failed' }],
    };
    mockServices({ proto_read_workbench_pages: { pageId: page, headRevisionId: null, revisions: [] },
      proto_claim_page_ai_run: leaseId, proto_release_page_ai_run: null }, {
      summary: 'Built Checkout.', files: [{ path: 'index.html', content: '<button>Pay</button>' },
        { path: 'user-flow.json', content: JSON.stringify(flow) }],
    });
    const result = await request('run', { target, mode: 'Build', prompt: 'Build Checkout' });
    expect(result.status).toBe(200);
    await expect(result.json()).resolves.toMatchObject({ target, pageResult: { target, snapshot: {
      entryFile: 'index.html', screens: [{ id: 'index.html', file: 'index.html' }], files: { 'index.html': '<button>Pay</button>' }, flow,
    } } });
    expect(rpcCalls()).toEqual([
      ['proto_read_workbench_pages', { p_project: project, p_page: page }],
      ['proto_claim_page_ai_run', { p_project: project, p_page: page, p_base: null, p_turn: turnId, p_mode: 'Build', p_cloud: true }],
      ['proto_release_page_ai_run', { p_project: project, p_lease: leaseId }],
    ]);
  });

  it('resolves the signed-in Desktop base by target and rejects a changed head', async () => {
    const persisted = snapshot('Checkout v7');
    mockServices({ proto_read_workbench_pages: { pageId: page, headRevisionId: 7, revisions: [{ id: 7, snapshot: persisted }] },
      proto_claim_page_ai_run: leaseId, proto_release_page_ai_run: null });
    const stale = await request('page-run-lease', { target, mode: 'Plan' });
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({ code: 'PAGE_VERSION_CONFLICT' });
    const current = { ...target, baseRevisionId: 7 };
    const prepared = await request('page-run-lease', { target: current, mode: 'Plan' });
    await expect(prepared.json()).resolves.toEqual({ target: current, baseSnapshot: persisted, leaseId });
    expect(rpcCalls()).toContainEqual(['proto_claim_page_ai_run', {
      p_project: project, p_page: page, p_base: 7, p_turn: turnId, p_mode: 'Plan', p_cloud: false,
    }]);
    expect((await request('page-run-lease', { leaseId }, undefined, 'DELETE')).status).toBe(200);
  });

  it('publishes the selected historical Page snapshot and rejects a non-Screen file', async () => {
    mockServices({ proto_read_workbench_pages: { pageId: page, headRevisionId: 8, revisions: [
      { id: 7, snapshot: snapshot('Checkout v7') }, { id: 8, snapshot: snapshot('Checkout v8') },
    ] }, proto_publish_page_preview: 'published' });
    expect((await request('share', { revision: 7, entry: 'notes.html' }, page)).status).toBe(404);
    const shared = await request('share', { revision: 7, entry: 'index.html' }, page);
    expect(shared.status).toBe(200);
    await expect(shared.json()).resolves.toEqual({ token: 'published' });
    expect(rpcCalls()).toEqual([
      ['proto_read_workbench_pages', { p_project: project, p_page: page }],
      ['proto_read_workbench_pages', { p_project: project, p_page: page }],
      ['proto_publish_page_preview', { p_project: project, p_page: page, p_revision: 7, p_entry: 'index.html', p_html: '<h1>Checkout v7</h1>', p_react: false }],
    ]);
  });
});
