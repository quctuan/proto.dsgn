import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import type {
  WorkbenchPageCommandResponse, WorkbenchPageContentResponse, WorkbenchPageIndex, WorkbenchPageIndexResponse, WorkbenchPageSnapshot,
} from '@open-design/contracts';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerWorkbenchLocalRoutes } from '../src/routes/workbench-local.js';
import { createLocalWorkbenchLegacySource, type LocalWorkbenchLegacySource } from '../src/storage/workbench-pages.js';

vi.mock('node:child_process', async (load) => ({ ...await load<typeof import('node:child_process')>(), spawn: vi.fn() }));
vi.mock('../src/routes/workbench-subscriptions.js', async (load) => ({
  ...await load<typeof import('../src/routes/workbench-subscriptions.js')>(),
  createWorkbenchSubscriptions: () => ({ status: async () => ({ state: 'connected' }), binary: () => 'fixture' }),
}));

const snapshot: WorkbenchPageSnapshot = {
  entryFile: 'index.html', files: { 'index.html': '<h1>Home</h1>' },
  screens: [{ id: 'home', file: 'index.html' }], board: null, flow: null,
};
type IndexReceipt = Extract<WorkbenchPageCommandResponse, { indexVersion: string }>;

describe('local Workbench Pages', () => {
  let baseUrl: string;
  let dataDir: string;
  let server: http.Server;
  const projects = new Map<string, LocalWorkbenchLegacySource>();

  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'proto-pages-'));
    const app = express();
    app.use(express.json());
    registerWorkbenchLocalRoutes(app, dataDir, {
      pageProjects: {
        authorize: async (req, res, _id, options) => {
          if (req.get('x-test-role') === 'viewer' && options?.mode === 'write') {
            res.status(403).end();
            return false;
          }
          return true;
        },
        legacySource: id => projects.get(id) ?? null,
      },
    });
    server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await rm(dataDir, { recursive: true, force: true });
  });

  function projectUrl(source: LocalWorkbenchLegacySource = { readStarter: async () => ({}), readFlow: async () => null }) {
    const id = randomUUID();
    projects.set(id, source);
    return { id, url: `${baseUrl}/api/workbench/pages?project=${id}` };
  }

  async function projectWithSource(files: Record<string, string>, entryFile?: string) {
    const root = await mkdtemp(path.join(dataDir, 'source-'));
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(root, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
    }
    return projectUrl(createLocalWorkbenchLegacySource('Local prototype', async () =>
      Object.keys(files).map(name => ({ name, type: 'file' })), async name => {
      const filePath = path.join(root, name);
      return { filePath, size: (await stat(filePath)).size };
    }, entryFile));
  }

  function send(url: string, body: object, method = 'POST', headers: Record<string, string> = {}) {
    return fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  }

  async function expectError(response: Response, status: number, code: string) {
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ code });
  }

  async function index(url: string): Promise<WorkbenchPageIndex> {
    const response = await fetch(url);
    expect(response.status).toBe(200);
    const { pageIndex } = await response.json() as WorkbenchPageIndexResponse;
    if (!pageIndex) throw new Error('Expected a migrated project.');
    return pageIndex;
  }

  async function content(url: string, page: string): Promise<WorkbenchPageContentResponse> {
    const response = await fetch(`${url}&page=${page}`);
    expect(response.status).toBe(200);
    return response.json() as Promise<WorkbenchPageContentResponse>;
  }

  it('stages the original Page, streams a candidate, and only commits through the version fence', async () => {
    const { id, url } = projectUrl();
    await send(url, { operation: 'migrate', requestId: randomUUID() });
    const before = await index(url);
    const created = await send(url, { operation: 'create', requestId: randomUUID(), indexVersion: before.version, name: 'Checkout' });
    const { pageId } = await created.json() as { pageId: string };
    const empty = await content(url, pageId);
    const target = { projectId: id, pageId, baseRevisionId: null, turnId: randomUUID() };
    const run = { target, agentId: 'codex', mode: 'Build', prompt: 'Build checkout' };
    const flow = {
      version: 1, spec: 'Checkout', removedBranches: [],
      steps: [
        { id: 'start', kind: 'screen', label: 'Start', hint: 'Start', candidates: ['index.html'], screenId: 'index.html', position: { x: 0, y: 0 } },
        { id: 'success', kind: 'screen', label: 'Success', hint: 'Success', candidates: ['success.html'], screenId: 'success.html', position: { x: 200, y: 0 } },
      ],
      branches: [{ id: 'pay', source: 'start', target: 'success', label: 'Paid' }],
    };
    const launch = vi.mocked(spawn).mockImplementation((_bin, _args, options) => {
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
      child.stdin.on('finish', async () => {
        const cwd = String(options?.cwd);
        await writeFile(path.join(cwd, 'index.html'), '<a href="success.html">Pay</a>');
        await writeFile(path.join(cwd, 'success.html'), '<h1>Paid</h1>');
        await writeFile(path.join(cwd, 'user-flow.json'), JSON.stringify(flow));
        child.stdout.end('{"type":"item.completed","item":{"type":"agent_message","text":"Built checkout."}}\n');
        child.emit('close', 0);
      });
      return child as unknown as ChildProcess;
    });
    const pageRunUrl = baseUrl + '/api/workbench/page-run';
    await expectError(await send(pageRunUrl, { ...run, files: { 'index.html': 'Injected' } }), 400, 'INVALID_PAGE_DATA');
    const response = await send(pageRunUrl, run);
    expect(response.headers.get('Content-Type')).toContain('application/x-ndjson');
    const frames = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
    const result = frames.at(-1);
    expect(result).toMatchObject({ type: 'done', status: 'succeeded', target, files: {}, pageResult: { target, snapshot: {
      entryFile: 'index.html', files: { 'index.html': '<a href="success.html">Pay</a>', 'success.html': '<h1>Paid</h1>' },
      screens: [{ id: 'index.html', file: 'index.html' }, { id: 'success.html', file: 'success.html' }], flow,
    } } });
    expect(await content(url, pageId)).toEqual(empty);
    expect((await content(url, id)).headRevisionId).toBeNull();

    const commit = { operation: 'commit', requestId: target.turnId, pageId, pageVersion: empty.version, baseRevisionId: null,
      label: 'Checkout build', snapshot: result.pageResult.snapshot };
    const saved = await send(url, commit);
    expect(saved.ok).toBe(true);
    const receipt = await saved.json();
    expect(await (await send(url, commit)).json()).toEqual(receipt);
    expect((await content(url, pageId)).revisions).toEqual([expect.objectContaining({ snapshot: result.pageResult.snapshot })]);
    await expectError(await send(pageRunUrl, run), 409, 'PAGE_VERSION_CONFLICT');

    // The signed-in Desktop uses the existing OD bridge and its prepared cloud snapshot.
    launch.mockImplementationOnce((_bin, args, options) => {
      expect(args).toContain('read-only');
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
      child.stdin.on('finish', async () => {
        const cwd = String(options?.cwd);
        expect(await readFile(path.join(cwd, 'index.html'), 'utf8')).toBe('<h1>Cloud Page v9</h1>');
        expect(JSON.parse(await readFile(path.join(cwd, 'user-flow.json'), 'utf8'))).toEqual(flow);
        await writeFile(path.join(cwd, 'index.html'), 'Transient');
        child.emit('close', 0);
      });
      return child as unknown as ChildProcess;
    });
    const desktopTarget = { ...target, baseRevisionId: 9, turnId: randomUUID() };
    const ask = await send(baseUrl + '/api/workbench/bridge-run', {
      ...run, target: desktopTarget, mode: 'Ask', baseSnapshot: { ...result.pageResult.snapshot,
        files: { ...result.pageResult.snapshot.files, 'index.html': '<h1>Cloud Page v9</h1>' } },
    }, 'POST', { Origin: 'od://app' });
    expect(ask.ok).toBe(true);
    const done = (await ask.text()).trim().split('\n').map(line => JSON.parse(line)).at(-1);
    expect(done).toMatchObject({ target: desktopTarget, status: 'succeeded', files: {} });
    expect(done).not.toHaveProperty('pageResult');
    expect((await content(url, pageId)).revisions).toHaveLength(1);
    launch.mockReset();
  });

  it('uses durable legacy history and flow, preserves the old snapshot, and fences old writes', async () => {
    const { id, url } = projectUrl();
    const legacyUrl = `${baseUrl}/api/workbench/local-state/revisions?project=${id}`;
    const flow = { steps: ['saved in latest revision'] };
    const data = [{ id: 8, label: 'Durable', files: { ...snapshot.files, 'user-flow.json': JSON.stringify(flow) } }];
    const legacyResponse = await send(legacyUrl, { version: null, data }, 'PUT');
    expect(legacyResponse.status).toBe(200);
    const previous = await legacyResponse.json() as { version: string };
    const migration = { operation: 'migrate', requestId: randomUUID(), legacy: { revisions: [], flow: { steps: ['browser fallback'] } } };

    await expect((await fetch(url)).json()).resolves.toEqual({ pageIndex: null });
    const result = await send(url, migration);
    expect(result.status).toBe(200);
    const receipt = await result.json();
    expect(receipt).toEqual({ indexVersion: expect.any(String), pageId: id });
    expect((await index(url)).legacyPageId).toBe(id);
    expect(await content(url, id)).toMatchObject({ headRevisionId: 8, revisions: [{ id: 8, snapshot: { flow } }] });
    await expect((await send(url, migration)).json()).resolves.toEqual(receipt);
    await expectError(await send(legacyUrl, { ...previous, data: [] }, 'PUT'), 409, 'PAGE_LEGACY_WRITE_BLOCKED');
    await expect((await fetch(legacyUrl)).json()).resolves.toEqual({ ...previous, data });
  });

  it('migrates a new project without resolving files absent from its catalog', async () => {
    const source = createLocalWorkbenchLegacySource('New project', async () => [], async () => {
      throw new Error('The project directory does not exist yet');
    });
    const { url, id } = projectUrl(source);
    const response = await send(url, { operation: 'migrate', requestId: randomUUID() });
    expect(response.status).toBe(200);
    await expect((await fetch(url + '&page=' + id)).json()).resolves.toMatchObject({
      pageId: id, headRevisionId: null, revisions: [],
    });
  });

  it('rejects corrupt durable input atomically and leaves legacy writes available until migration succeeds', async () => {
    const { id, url } = projectUrl();
    const legacyUrl = `${baseUrl}/api/workbench/local-state/revisions?project=${id}`;
    const data = [{ id: 1, label: 'Legacy', files: { ...snapshot.files, 'user-flow.json': 'broken' } }];
    const saved = await send(legacyUrl, { version: null, data }, 'PUT');
    expect(saved.status).toBe(200);
    const previous = await saved.json() as { version: string };
    const migration = { operation: 'migrate', requestId: randomUUID(), legacy: { flow: { steps: ['fallback'] } } };
    await expectError(await send(url, migration), 400, 'INVALID_PAGE_DATA');
    await expect((await fetch(url)).json()).resolves.toEqual({ pageIndex: null });
    await expectError(await fetch(`${url}&page=${id}`), 404, 'PAGE_NOT_FOUND');
    await expect((await fetch(legacyUrl)).json()).resolves.toEqual({ ...previous, data });

    const legacyFile = path.join(dataDir, 'workbench', 'projects', id, 'revisions.json');
    await writeFile(legacyFile, 'null');
    await expectError(await send(url, migration), 400, 'INVALID_PAGE_DATA');
    const { version } = await (await fetch(legacyUrl)).json() as { version: string };
    const corrected = await send(legacyUrl, { version, data: [{ id: 1, label: 'Repaired', files: snapshot.files }] }, 'PUT');
    expect(corrected.status).toBe(200);
    expect((await send(url, migration)).status).toBe(200);
  });

  it('migrates a React entry and its dependencies before there is Workbench history', async () => {
    const files = {
      'src/App.tsx': 'export default function App() { return null; }',
      'src/Payment.tsx': 'import { title } from "./lib"; export default () => <h1>{title}</h1>;',
      'src/lib.ts': 'export { title } from "./data.json";',
      'src/data.json': '{"title":"Payment"}',
      'src/globals.css': 'h1 { color: black; }',
    };
    const { id, url } = await projectWithSource(files, 'src/Payment.tsx');
    const migration = { operation: 'migrate', requestId: randomUUID(), legacy: { revisions: [] } };
    const response = await send(url, migration);
    expect(response.status).toBe(200);
    expect(await content(url, id)).toMatchObject({
      headRevisionId: 1,
      revisions: [{ id: 1, snapshot: { entryFile: 'src/Payment.tsx', files } }],
    });
  });

  it('keeps a populated project without a supported entry unmigrated', async () => {
    const { id, url } = await projectWithSource({ 'brief.pdf': 'design brief' });
    await expectError(await send(url, { operation: 'migrate', requestId: randomUUID() }), 400, 'INVALID_PAGE_DATA');
    await expect((await fetch(url)).json()).resolves.toEqual({ pageIndex: null });
    expect((await send(`${baseUrl}/api/workbench/local-state/revisions?project=${id}`, {
      version: null, data: [{ id: 1, label: 'Recovered', files: snapshot.files }],
    }, 'PUT')).status).toBe(200);
  });

  it('handles permission checks and scopes Page content to its project', async () => {
    const first = projectUrl();
    const second = projectUrl();
    const migration = { operation: 'migrate', requestId: randomUUID() };
    expect((await fetch(first.url, { headers: { 'x-test-role': 'viewer' } })).status).toBe(200);
    expect((await send(first.url, migration, 'POST', { 'x-test-role': 'viewer' })).status).toBe(403);
    expect((await send(first.url, migration)).status).toBe(200);
    expect((await send(second.url, migration)).status).toBe(200);
    await expectError(await fetch(`${first.url}&page=${second.id}`), 404, 'PAGE_NOT_FOUND');
  });

  it('serializes idempotent retries and version conflicts while keeping Page histories independent', async () => {
    const { id, url } = projectUrl();
    const migrate = { operation: 'migrate', requestId: randomUUID() };
    await expectError(await send(url, { operation: 'create', requestId: randomUUID(), indexVersion: randomUUID(), name: 'Second' }),
      409, 'PAGE_MIGRATION_REQUIRED');
    expect((await send(url, migrate)).status).toBe(200);
    const first = await index(url);
    const create = { operation: 'create', requestId: randomUUID(), indexVersion: first.version, name: 'Thanh toán' };
    const [createResponse, retryResponse] = await Promise.all([send(url, create), send(url, create)]);
    expect([createResponse.status, retryResponse.status]).toEqual([200, 200]);
    const receipt = await createResponse.json() as IndexReceipt & { pageId: string };
    await expect(retryResponse.json()).resolves.toEqual(receipt);
    const { pageId, indexVersion } = receipt;
    expect((await index(url)).pages).toHaveLength(2);
    await expectError(await send(url, { ...create, name: 'Different' }), 409, 'PAGE_REQUEST_CONFLICT');
    await expectError(await send(url, { ...create, requestId: randomUUID(), indexVersion, name: '  THANH TOÁN ' }), 409, 'PAGE_NAME_CONFLICT');

    const original = await content(url, id);
    const second = await content(url, pageId);
    const build = { operation: 'commit', requestId: randomUUID(), pageId,
      pageVersion: second.version, baseRevisionId: null, label: 'Build', snapshot };
    const concurrent = { ...build, requestId: randomUUID(), label: 'Concurrent edit' };
    const [winner, stale, independent] = await Promise.all([
      send(url, build), send(url, concurrent),
      send(url, { ...build, requestId: randomUUID(), pageId: id, pageVersion: original.version }),
    ]);
    const successful = winner.ok ? winner : stale;
    const rejected = winner.ok ? stale : winner;
    expect(successful.status).toBe(200);
    await expectError(rejected, 409, 'PAGE_VERSION_CONFLICT');
    expect(independent.status).toBe(200);
    const revision = await successful.json();
    expect(revision).toMatchObject({ pageId, headRevisionId: 1 });
    await expect((await send(url, winner.ok ? build : concurrent)).json()).resolves.toEqual(revision);
    expect(await content(url, id)).toMatchObject({ headRevisionId: 1 });
    expect((await index(url)).version).toBe(indexVersion);
  });

  it('keeps archived history readable and invalidates writes prepared before archive and restore', async () => {
    const { id, url } = projectUrl();
    await send(url, { operation: 'migrate', requestId: randomUUID(), legacy: {
      revisions: [{ id: 5, label: 'Original', files: snapshot.files }],
    } });
    const initialIndex = await index(url);
    const previous = await content(url, id);
    const pendingBuild = { operation: 'commit', requestId: randomUUID(), pageId: id,
      pageVersion: previous.version, baseRevisionId: 5, snapshot, label: 'Late Build' };
    const archive = { operation: 'archive', requestId: randomUUID(), pageId: id, indexVersion: initialIndex.version };
    await expectError(await send(url, archive), 409, 'LAST_ACTIVE_PAGE');

    const created = await (await send(url, { operation: 'create', requestId: randomUUID(), indexVersion: initialIndex.version, name: 'Next' })).json() as IndexReceipt;
    expect((await send(url, { ...archive, indexVersion: created.indexVersion })).status).toBe(200);
    const archivedIndex = await index(url);
    expect(archivedIndex).toMatchObject({ defaultPageId: created.pageId, legacyPageId: id });
    expect(await content(url, id)).toMatchObject({ headRevisionId: 5 });
    await expectError(await send(url, pendingBuild), 409, 'PAGE_ARCHIVED');
    expect((await send(url, { operation: 'restore', requestId: randomUUID(), pageId: id, indexVersion: archivedIndex.version })).status).toBe(200);
    await expectError(await send(url, pendingBuild), 409, 'PAGE_VERSION_CONFLICT');
    const restored = await content(url, id);
    const rollback = { operation: 'restore-revision', requestId: randomUUID(), pageId: id, pageVersion: restored.version,
      baseRevisionId: 5, revisionId: 5, label: 'Restore revision 5' };
    const receipt = await (await send(url, rollback)).json();
    expect(receipt).toMatchObject({ pageId: id, headRevisionId: 6 });
    await expect((await send(url, rollback)).json()).resolves.toEqual(receipt);
    expect((await content(url, id)).revisions.map(revision => revision.id)).toEqual([5, 6]);
  });

  it('reorders exactly the active Pages and requires a replacement name when restoring a reused name', async () => {
    const { id, url } = projectUrl();
    await send(url, { operation: 'migrate', requestId: randomUUID() });
    const initial = await index(url);
    const create = { operation: 'create', requestId: randomUUID(), indexVersion: initial.version, name: 'Details' };
    const { pageId, indexVersion } = await (await send(url, create)).json() as IndexReceipt;
    const reorder = { operation: 'reorder', requestId: randomUUID(), indexVersion, pageIds: [pageId, randomUUID()] };
    await expectError(await send(url, reorder), 400, 'INVALID_PAGE_DATA');
    const ordered = await (await send(url, { ...reorder, pageIds: [pageId, id] })).json() as IndexReceipt;
    expect(ordered.pageId).toBeNull();
    expect(await index(url)).toMatchObject({ defaultPageId: id, pages: [{ pageId, position: 0 }, { pageId: id, position: 1 }] });

    const archive = { operation: 'archive', requestId: randomUUID(), pageId: id, indexVersion: ordered.indexVersion };
    const archived = await (await send(url, archive)).json() as IndexReceipt;
    const renamed = await (await send(url, { operation: 'rename', requestId: randomUUID(), pageId,
      indexVersion: archived.indexVersion, name: '  DEFAULT  ' })).json() as IndexReceipt;
    const restore = { operation: 'restore', requestId: randomUUID(), pageId: id, indexVersion: renamed.indexVersion };
    await expectError(await send(url, restore), 409, 'PAGE_NAME_CONFLICT');
    expect((await send(url, { ...restore, name: 'Original' })).status).toBe(200);
    expect(await index(url)).toMatchObject({ defaultPageId: pageId, legacyPageId: id, pages: [
      { pageId, name: 'DEFAULT', position: 0 }, { pageId: id, name: 'Original', position: 1 },
    ] });
  });

  it('reads existing local User Flow files and distinguishes malformed files from missing files', async () => {
    const flowPath = path.join(dataDir, 'user-flow.json');
    const source = createLocalWorkbenchLegacySource('Legacy', async () => [{ name: 'user-flow.json', type: 'file' }], async () => ({ filePath: flowPath, size: 100 }));
    await expect(source.readFlow()).resolves.toBeNull();
    await writeFile(flowPath, '[]');
    await expect(source.readFlow()).rejects.toMatchObject({ code: 'INVALID_PAGE_DATA' });
    await writeFile(flowPath, '{"steps":[]}');
    await expect(source.readFlow()).resolves.toEqual({ steps: [] });
  });
});
