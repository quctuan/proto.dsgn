// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkbenchPageCommand, WorkbenchPageContentResponse, WorkbenchPageIndex } from '@open-design/contracts';
import {
  createWorkbenchPagesClient, createWorkbenchPagesTransport, displayedPageRevision, pageContentFence,
  prepareWorkbenchPageLegacy, workbenchPageCanManage, workbenchPageUrl, WorkbenchPagesRequestError,
} from '../../app/_workbench/workbench-pages-client';
import { resetWorkbenchSnapshots, syncDesktopWorkbenchPages } from '../../app/_workbench/local-state';
import { readRemotePageChange } from '../../src/runtime/cloud-realtime';

const cloud = vi.hoisted(() => ({ desktop: false, request: vi.fn() }));
vi.mock('../../src/runtime/workbench-cloud', () => ({
  cloudEndpoint: (action: string, params: Record<string, string>) => '/cloud?' + new URLSearchParams({ action, ...params }),
  cloudFetch: (...args: Parameters<typeof fetch>) => fetch(...args),
  cloudJson: (method: string, value: unknown) => ({ method, body: JSON.stringify(value) }),
  cloudRequest: cloud.request,
  cloudWorkbenchEnabled: false,
  isDesktopWorkbench: () => cloud.desktop,
  protoCloudOrigin: 'https://example.test',
}));

const project = '00000000-0000-4000-8000-000000000000';
const account = '00000000-0000-4000-8000-000000000001';
const pageA = '00000000-0000-4000-8000-000000000002';
const pageB = '00000000-0000-4000-8000-000000000003';
const version1 = '00000000-0000-4000-8000-000000000004';
const version2 = '00000000-0000-4000-8000-000000000005';
const requestId = '00000000-0000-4000-8000-000000000006';
const entry = 'src/App.tsx';
const flowFile = 'user-flow.json';
const index: WorkbenchPageIndex = {
  version: version1, defaultPageId: pageA, legacyPageId: pageA,
  pages: [
    { pageId: pageA, name: 'Onboarding', position: 0, archivedAt: null },
    { pageId: pageB, name: 'Thanh toán', position: 1, archivedAt: '2026-12-10' },
  ],
};
const conflicts = () => new WorkbenchPagesRequestError('Reload the Page.', 409, 'PAGE_VERSION_CONFLICT');

function content(pageId: string, version = version1, headRevisionId = 1): WorkbenchPageContentResponse {
  return {
    pageId, version, headRevisionId,
    revisions: Array.from({ length: headRevisionId }, (_, position) => ({
      id: position + 1, label: 'Prototype', snapshot: {
        entryFile: entry, files: { [entry]: pageId + ':' + position, [flowFile]: '{}' },
        screens: [{ id: 'overview', file: entry, route: '/' }], board: { pan: 1 }, flow: {},
      },
    })),
  };
}

function transport() {
  const readContent = vi.fn(async (pageId: string) => content(pageId));
  const readIndex = vi.fn<() => Promise<{ pageIndex: WorkbenchPageIndex | null }>>(async () => ({ pageIndex: index }));
  const change = vi.fn(async (command: WorkbenchPageCommand) => 'pageVersion' in command
    ? { pageId: command.pageId, pageVersion: version2, headRevisionId: 2 }
    : { pageId: pageA, indexVersion: version2 });
  return { readContent, readIndex, change };
}

function delayed<T>() {
  let resolve!: (value: T) => void;
  const result = new Promise<T>(done => { resolve = done; });
  return { result, resolve };
}

beforeEach(() => {
  resetWorkbenchSnapshots();
  cloud.desktop = false;
  cloud.request.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Workbench Pages client', () => {
  it('keeps same-path files and same-numbered revisions scoped to their Page', async () => {
    const api = transport();
    const client = createWorkbenchPagesClient({ projectId: project, canManage: true, transport: api });
    const old = delayed<WorkbenchPageContentResponse>();
    api.readContent.mockImplementationOnce(() => old.result);
    const slow = client.readContent(pageA);
    const current = await client.readContent(pageB);
    expect(current.revisions[0]?.snapshot.files[entry]).toBe(pageB + ':0');
    expect(client.contentSnapshot(pageA).status).toBe('loading');
    old.resolve(content(pageA));
    await slow;
    expect(client.contentSnapshot(pageB).value).toBe(current);

    api.readContent.mockResolvedValueOnce(content(pageB, version2, 2));
    const receipt = await client.saveDocument('flow', { moved: true }, pageContentFence(current));
    expect(receipt.headRevisionId).toBe(2);
    expect(api.change).toHaveBeenCalledWith({
      operation: 'commit', requestId: expect.any(String),
      pageId: pageB, pageVersion: version1, baseRevisionId: 1, label: 'User Flow',
      snapshot: { ...current.revisions[0]?.snapshot, flow: { moved: true },
        files: { [entry]: pageB + ':0', [flowFile]: '{\n  "moved": true\n}\n' } },
    });
    const updated = client.contentSnapshot(pageB).value!;
    expect(displayedPageRevision(updated, null)?.id).toBe(2);
    expect(displayedPageRevision(updated, 1)?.snapshot.files[entry]).toBe(pageB + ':0');
  });

  it('folds a commit receipt into the cache without a blocking refetch', async () => {
    const api = transport();
    const client = createWorkbenchPagesClient({ projectId: project, canManage: true, transport: api });
    const current = await client.readContent(pageB);
    const readsBefore = api.readContent.mock.calls.length;
    const receipt = await client.saveDocument('board', { moved: true }, pageContentFence(current));
    expect(receipt.headRevisionId).toBe(2);
    // The mutation must resolve from the receipt + the snapshot the client
    // itself sent, not by re-downloading the whole revision history first.
    // A background refresh may follow, but the cached head is already correct
    // synchronously after the await.
    const cached = client.contentSnapshot(pageB).value!;
    expect(cached.version).toBe(version2);
    expect(cached.headRevisionId).toBe(2);
    expect(displayedPageRevision(cached, null)?.snapshot.board).toEqual({ moved: true });
    expect(displayedPageRevision(cached, 1)?.snapshot.files[entry]).toBe(pageB + ':0');
    expect(api.readContent.mock.calls.length).toBe(readsBefore);
  });

  it('refreshes the conflicting Page while keeping the original fence and untouched Pages', async () => {
    const api = transport();
    const client = createWorkbenchPagesClient({ projectId: project, canManage: true, transport: api });
    const [left, right] = await Promise.all([client.readContent(pageA), client.readContent(pageB)]);
    api.change.mockRejectedValueOnce(conflicts());
    api.readContent.mockResolvedValueOnce(content(pageA, version2, 2));

    await expect(client.saveDocument('board', { changed: true }, pageContentFence(left))).rejects.toMatchObject({ code: 'PAGE_VERSION_CONFLICT' });
    expect(client.contentSnapshot(pageA).value?.headRevisionId).toBe(2);
    expect(client.contentSnapshot(pageB).value).toBe(right);
    api.readContent.mockResolvedValueOnce(content(pageA, version2, 2));
    await expect(client.saveDocument('board', { changed: true }, pageContentFence(left))).rejects.toMatchObject({ code: 'PAGE_VERSION_CONFLICT' });
    expect(api.change).toHaveBeenCalledTimes(1);
  });

  it('invalidates only the matching Page and supersedes an older read during realtime refresh', async () => {
    const api = transport();
    const client = createWorkbenchPagesClient({ projectId: project, canManage: true, transport: api });
    const earlier = delayed<WorkbenchPageContentResponse>();
    api.readContent.mockImplementationOnce(() => earlier.result);
    const olderRead = client.readContent(pageA);
    const other = await client.readContent(pageB);
    const news = readRemotePageChange(project, 'page:' + pageA, version2)!;
    client.onRemotePage({ ...news, projectId: account });
    expect(api.readContent).toHaveBeenCalledTimes(2);
    api.readContent.mockResolvedValueOnce(content(pageA, version2, 2));
    client.onRemotePage(news);
    expect(await client.readContent(pageA)).toMatchObject({ version: version2 });
    earlier.resolve(content(pageA));
    expect(await olderRead).toMatchObject({ version: version2 });
    expect(client.contentSnapshot(pageB).value).toBe(other);
    client.onRemotePage(news);
    expect(api.readContent).toHaveBeenCalledTimes(3);
    expect(readRemotePageChange(project, 'page-index', version2)).toEqual({ projectId: project, pageId: null, version: version2 });
    expect(readRemotePageChange(project, 'page:invalid', version2)).toBeNull();
  });

  it('retries migration readback without starting another migration after a lost read', async () => {
    const api = transport();
    api.readIndex.mockResolvedValueOnce({ pageIndex: null });
    api.readContent.mockRejectedValueOnce(new Error('Page history unavailable'));
    const client = createWorkbenchPagesClient({ projectId: project, canManage: true, transport: api });
    const prepare = vi.fn(async () => ({ entryFile: entry }));
    const migration = client.migrate(requestId, prepare);
    const parallel = client.migrate(requestId, prepare);
    const results = await Promise.allSettled([migration, parallel]);
    expect(results.map(result => result.status)).toEqual(['rejected', 'rejected']);
    expect(api.change).toHaveBeenCalledExactlyOnceWith({ operation: 'migrate', requestId, legacy: { entryFile: entry } });

    await expect(client.migrate(requestId, prepare)).resolves.toEqual({ mode: 'pages', index });
    expect(client.contentSnapshot(pageA).status).toBe('ready');
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(api.change).toHaveBeenCalledTimes(1);
  });

  it('only falls back before initialization for a missing backend and keeps permissions intact', async () => {
    const missing = new WorkbenchPagesRequestError('Update Pages.', 503, 'PAGE_BACKEND_UNAVAILABLE');
    const api = transport();
    api.readIndex.mockRejectedValueOnce(missing);
    const client = createWorkbenchPagesClient({ projectId: project, canManage: false, transport: api });
    await expect(client.readIndex()).resolves.toEqual({ mode: 'legacy', reason: 'backend-unavailable' });
    await expect(client.readIndex(true)).resolves.toEqual({ mode: 'pages', index });
    api.readIndex.mockRejectedValueOnce(missing);
    await expect(client.readIndex(true)).rejects.toBe(missing);
    expect(client.indexSnapshot().value).toEqual({ mode: 'pages', index });
    await expect(client.change({ operation: 'archive', requestId, indexVersion: version1, pageId: pageB }))
      .rejects.toMatchObject({ code: 'PAGE_READ_ONLY' });
    expect(api.change).not.toHaveBeenCalled();
    const forbidden = new WorkbenchPagesRequestError('Forbidden', 403);
    api.readIndex.mockRejectedValueOnce(forbidden);
    await expect(createWorkbenchPagesClient({ projectId: project, canManage: false, transport: api }).readIndex()).rejects.toBe(forbidden);
    expect(workbenchPageCanManage({ workspaceRole: 'viewer' })).toBe(false);
    expect(workbenchPageCanManage({ workspaceRole: 'editor' })).toBe(true);
    expect(workbenchPageUrl('https://example.test/?project=id&view=user-flow#anchor', pageA).href)
      .toBe('https://example.test/?project=id&view=user-flow&page=' + pageA + '#anchor');
  });

  it('distinguishes an older HTTP route from a real Page 404', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(new Response('Not found', { status: 404 }))
      .mockResolvedValueOnce(Response.json({ error: 'Page not found', code: 'PAGE_NOT_FOUND' }, { status: 404 }));
    vi.stubGlobal('fetch', request);
    const api = createWorkbenchPagesTransport(project);
    await expect(api.readIndex()).rejects.toMatchObject({ code: 'PAGE_BACKEND_UNAVAILABLE' });
    await expect(api.readContent(pageA)).rejects.toMatchObject({ code: 'PAGE_NOT_FOUND' });
    expect(request.mock.calls[1]?.[0]).toBe('/api/workbench/pages?project=' + project + '&page=' + pageA);
  });
});

describe('workbenchPageCanManage', () => {
  it('honours the authoritative server flag over every derived signal', () => {
    // A server "can_manage: true" wins even when the client cannot match owner_id/role.
    expect(workbenchPageCanManage({ canManage: true, userId: 'u', ownerId: 'different' })).toBe(true);
    expect(workbenchPageCanManage({ canManage: true, workspaceRole: 'viewer' })).toBe(true);
    // A server "can_manage: false" locks out even a plausible owner/editor.
    expect(workbenchPageCanManage({ canManage: false, userId: 'u', ownerId: 'u' })).toBe(false);
    expect(workbenchPageCanManage({ canManage: false, workspaceRole: 'editor' })).toBe(false);
  });

  it('treats local mode as always manageable', () => {
    expect(workbenchPageCanManage({ local: true, canManage: false })).toBe(true);
  });

  it('derives ownership and workspace role when the server flag is absent', () => {
    expect(workbenchPageCanManage({ userId: 'u', ownerId: 'u' })).toBe(true);
    expect(workbenchPageCanManage({ userId: 'u', ownerId: 'different' })).toBe(false);
    expect(workbenchPageCanManage({ workspaceRole: 'owner' })).toBe(true);
    expect(workbenchPageCanManage({ workspaceRole: 'editor' })).toBe(true);
    expect(workbenchPageCanManage({ workspaceRole: 'viewer' })).toBe(false);
    expect(workbenchPageCanManage({})).toBe(false);
  });
});

describe('legacy data and Desktop archive', () => {
  it('keeps durable revisions, brings browser board data and reads the standalone flow first', async () => {
    const history = [{ id: 4, label: 'Legacy', files: { [entry]: 'stable', [flowFile]: '{"from":"embedded"}' } }];
    localStorage.setItem('revisions', 'obsolete browser data');
    localStorage.setItem('board', '{"positions":{"one":{"x":12,"y":28}}}');
    const request = vi.fn(async (url: string) => Response.json(url.endsWith('/revisions')
      ? { version: 'hash', data: history } : { version: null, data: null }));
    vi.stubGlobal('fetch', request);
    const result = await prepareWorkbenchPageLegacy({
      browserKeys: { revisions: 'revisions', board: 'board' }, entryFile: entry,
      readFlowFile: async () => '{"from":"standalone"}',
    });
    expect(result.legacy).toEqual({ entryFile: entry, board: { positions: { one: { x: 12, y: 28 } } } });
    expect(result.readOnlyRevisions()).toMatchObject([{ id: 4, snapshot: {
      entryFile: entry, flow: { from: 'standalone' }, files: history[0]?.files,
    } }]);
    expect(request).toHaveBeenCalledTimes(3);
    expect(localStorage.getItem('board')).toBe('{"positions":{"one":{"x":12,"y":28}}}');
  });

  it('aborts migration input preparation when a browser snapshot cannot be read', async () => {
    localStorage.setItem('board', '{broken');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ version: null, data: null })));
    await expect(prepareWorkbenchPageLegacy({ browserKeys: { board: 'board' } }))
      .rejects.toThrow('Saved browser board could not be read');
    expect(localStorage.getItem('board')).toBe('{broken');
  });

  it('mirrors each Page after reading its archive fence and writes the index last', async () => {
    cloud.desktop = true;
    resetWorkbenchSnapshots(account);
    const operations: string[] = [];
    const request = vi.fn(async (url: string, init: RequestInit) => {
      const parsed = new URL(url, 'https://desktop.test');
      if (parsed.pathname === '/cloud') {
        operations.push('Cloud page-index');
        expect(parsed.searchParams.get('project')).toBe(project);
        return Response.json({ pageIndex: index });
      }
      expect(parsed.searchParams.get('project')).toBe(account + '_' + project);
      expect(parsed.searchParams.get('archive')).toBe('1');
      const collection = parsed.pathname.split('/').at(-1);
      operations.push((init.method ?? 'GET') + ' ' + collection);
      if (init.method === 'PUT') {
        const body = JSON.parse(String(init.body));
        expect(body.version).toBe('daemon-cas');
        expect(body.data).toEqual(collection === 'page-index' ? index : content(collection!.slice(5)));
      }
      return Response.json({ version: 'daemon-cas', data: null });
    });
    vi.stubGlobal('fetch', request);
    cloud.request.mockImplementation(async (_action, { page }) => {
      operations.push('Cloud page:' + page);
      return content(page);
    });

    await syncDesktopWorkbenchPages(project);
    expect(operations).toEqual([
      'GET page-index', 'Cloud page-index',
      'GET page:' + pageA, 'Cloud page:' + pageA, 'PUT page:' + pageA,
      'GET page:' + pageB, 'Cloud page:' + pageB, 'PUT page:' + pageB,
      'PUT page-index',
    ]);
  });

  it('leaves the legacy Desktop copy available before the Pages archive endpoint ships', async () => {
    cloud.desktop = true;
    resetWorkbenchSnapshots(account);
    const request = vi.fn(async () => Response.json({ error: 'Invalid Workbench project archive.' }, { status: 400 }));
    vi.stubGlobal('fetch', request);
    await syncDesktopWorkbenchPages(project);
    expect(request).toHaveBeenCalledTimes(1);
    expect(cloud.request).not.toHaveBeenCalled();
  });

  it('drops archive work when the account changes before the Cloud read resolves', async () => {
    cloud.desktop = true;
    resetWorkbenchSnapshots(account);
    const pending = delayed<WorkbenchPageContentResponse>();
    cloud.request.mockReturnValue(pending.result);
    const request = vi.fn(async () => Response.json({ version: null, data: null }));
    vi.stubGlobal('fetch', request);
    const first = syncDesktopWorkbenchPages(project, { pageId: pageA });
    const queued = syncDesktopWorkbenchPages(project, { pageId: pageA });
    const finished = Promise.allSettled([first, queued]);
    await vi.waitFor(() => expect(cloud.request).toHaveBeenCalledTimes(1));
    resetWorkbenchSnapshots(pageB);
    pending.resolve(content(pageA));
    await finished;
    expect(request).toHaveBeenCalledTimes(1);
    expect(cloud.request).toHaveBeenCalledTimes(1);
  });
});
