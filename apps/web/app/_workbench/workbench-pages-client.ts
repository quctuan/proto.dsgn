import {
  checkWorkbenchPageLegacyRevisions,
  isWorkbenchPageDocument,
  isWorkbenchPageId,
  isWorkbenchPageRevisionId,
  migrateWorkbenchPageRevisions,
  type WorkbenchPageCommand,
  type WorkbenchPageCommandResponse,
  type WorkbenchPageContentResponse,
  type WorkbenchPageDocument,
  type WorkbenchPageIndex,
  type WorkbenchPageIndexResponse,
  type WorkbenchPageLegacyData,
  type WorkbenchPageLegacyRevision,
} from '@open-design/contracts';
import { USER_FLOW_FILE } from '../../src/user-flow/model';
import type { RemotePageChange } from '../../src/runtime/cloud-realtime';
import { cloudEndpoint, cloudFetch, cloudJson, cloudWorkbenchEnabled, isDesktopWorkbench } from '../../src/runtime/workbench-cloud';
import { cloudPagesBackendUnavailable, readLegacyPageState, syncDesktopWorkbenchPages, workbenchSessionGuard, workbenchSessionSignal } from './local-state';

export interface PageContentFence {
  pageId: string;
  pageVersion: string;
  baseRevisionId: number | null;
}

export function pageContentFence(content: WorkbenchPageContentResponse): PageContentFence {
  return { pageId: content.pageId, pageVersion: content.version, baseRevisionId: content.headRevisionId };
}

/** A null revision follows the head. An explicit revision stays pinned after refetch. */
export function displayedPageRevision(content: WorkbenchPageContentResponse, revisionId: number | null) {
  return content.revisions.find(revision => revision.id === (revisionId ?? content.headRevisionId)) ?? null;
}

export function workbenchPageCanManage(access: {
  local?: boolean;
  /** Authoritative server-side edit access. When present it overrides the derived checks. */
  canManage?: boolean;
  userId?: string;
  ownerId?: string;
  workspaceRole?: 'owner' | 'editor' | 'viewer';
}): boolean {
  if (access.local === true) return true;
  if (typeof access.canManage === 'boolean') return access.canManage;
  return (Boolean(access.userId) && access.userId === access.ownerId)
    || access.workspaceRole === 'owner' || access.workspaceRole === 'editor';
}

export function workbenchPageUrl(current: string | URL, pageId: string | null): URL {
  const url = new URL(current);
  if (pageId === null) url.searchParams.delete('page');
  else url.searchParams.set('page', pageId);
  return url;
}

export class WorkbenchPagesRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

export interface WorkbenchPagesTransport {
  readIndex(): Promise<WorkbenchPageIndexResponse>;
  readContent(pageId: string): Promise<WorkbenchPageContentResponse>;
  change(command: WorkbenchPageCommand): Promise<WorkbenchPageCommandResponse>;
}

export function createWorkbenchPagesTransport(projectId: string): WorkbenchPagesTransport {
  const cloud = cloudWorkbenchEnabled || isDesktopWorkbench();
  const checkSession = workbenchSessionGuard();
  const signal = workbenchSessionSignal();
  async function request<T>(pageId?: string, command?: WorkbenchPageCommand): Promise<T> {
    checkSession();
    const params = { project: projectId, ...(pageId === undefined ? {} : { page: pageId }) };
    const url = cloud ? cloudEndpoint('pages', params) : '/api/workbench/pages?' + new URLSearchParams(params);
    const response = await (cloud ? cloudFetch : fetch)(url, {
      cache: 'no-store',
      signal,
      ...(command ? cloudJson('POST', command) : {}),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => null) as { error?: string; code?: string } | null;
      const unavailable = cloud ? cloudPagesBackendUnavailable(response.status, detail)
        : response.status === 404 && !detail?.code && !response.headers.get('content-type')?.includes('application/json');
      throw new WorkbenchPagesRequestError(detail?.error ?? 'Could not access Pages. Try again.', response.status,
        unavailable ? 'PAGE_BACKEND_UNAVAILABLE' : detail?.code);
    }
    const result = await response.json() as T;
    checkSession();
    return result;
  }
  return {
    readIndex: () => request(),
    readContent: pageId => request(pageId),
    change: command => request(undefined, command),
  };
}

export interface WorkbenchPageLegacyInputs {
  /** Omit for Atlas, whose legacy local-state endpoints are unscoped. */
  legacyProjectId?: string;
  browserKeys?: Partial<Record<'revisions' | 'board' | 'flow', string>>;
  entryFile?: string;
  /** For the Atlas fixture or a caller-owned legacy starter absent from durable state. */
  starter?: () => WorkbenchPageLegacyRevision[] | undefined;
  /** Return null only when the legacy project file is known to be absent. */
  readFlowFile?: () => Promise<string | null>;
}

function readLegacyDocument(raw: unknown): WorkbenchPageDocument {
  if (!isWorkbenchPageDocument(raw)) throw new Error('Saved layout could not be read. Page migration has not started.');
  return raw;
}

/** Collect browser-only inputs for migration and a read-only legacy view for fallback. */
export async function prepareWorkbenchPageLegacy(inputs: WorkbenchPageLegacyInputs) {
  const { legacyProjectId, browserKeys, entryFile, starter, readFlowFile } = inputs;
  const checkSession = workbenchSessionGuard();
  const [revisionsState, boardState, flowState] = await Promise.all([
    readLegacyPageState('revisions', legacyProjectId, browserKeys?.revisions),
    readLegacyPageState('board', legacyProjectId, browserKeys?.board),
    readLegacyPageState('flow', legacyProjectId, browserKeys?.flow),
  ]);
  const history = revisionsState.durable ?? revisionsState.browser;
  const revisions = checkWorkbenchPageLegacyRevisions(history ?? []);
  const preparedRevisions = revisions.length ? revisions : checkWorkbenchPageLegacyRevisions(starter?.() ?? []);
  const board = boardState.durable ?? boardState.browser;
  const legacy: WorkbenchPageLegacyData = {
    ...(entryFile === undefined ? {} : { entryFile }),
    ...(revisionsState.durable === null && preparedRevisions.length ? { revisions: preparedRevisions } : {}),
    ...(boardState.durable === null && board !== null ? { board: readLegacyDocument(board) } : {}),
  };
  // A separate project file takes precedence over an embedded copy on the local daemon.
  const externalFlow = flowState.durable === null ? await readFlowFile?.() : null;
  checkSession();
  const embeddedFlow = preparedRevisions.at(-1)?.files[USER_FLOW_FILE];
  const flowText = externalFlow ?? embeddedFlow;
  const flow = flowState.durable ?? (flowText === undefined ? flowState.browser : readLegacyDocument(JSON.parse(flowText)));
  if (flowState.durable === null && embeddedFlow === undefined && flow !== null) legacy.flow = readLegacyDocument(flow);
  return {
    legacy,
    readOnlyRevisions: () => migrateWorkbenchPageRevisions(
      preparedRevisions.length || (board === null && flow === null) ? preparedRevisions : [{ id: 1, label: 'Imported layout', files: {} }],
      entryFile, board, flow,
    ),
  };
}

export type PageRead<T> = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  value: T | undefined;
  error: unknown;
};

type IndexValue = { mode: 'pages'; index: WorkbenchPageIndex }
  | { mode: 'legacy'; reason: 'uninitialized' | 'backend-unavailable' };
type Listener = () => void;
const idle = { status: 'idle', value: undefined, error: undefined } as const;

function readSlot<T>() {
  let state: PageRead<T> = idle;
  let pending: Promise<T> | undefined;
  let generation = 0;
  const listeners = new Set<Listener>();
  const publish = (next: PageRead<T>) => {
    state = next;
    listeners.forEach(listener => listener());
  };
  return {
    snapshot: () => state,
    pinned: () => listeners.size > 0 || pending !== undefined,
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    publish(value: PageRead<T>) {
      publish(value);
    },
    read(load: () => Promise<T>, refresh = false): Promise<T> {
      if (!refresh && pending) return pending;
      if (!refresh && state.status === 'ready') return Promise.resolve(state.value as T);
      const request = ++generation;
      const current = Promise.resolve().then(load).then(value => {
        if (generation !== request) return pending ?? (state.status === 'ready'
          ? state.value as T : Promise.reject(state.error));
        pending = undefined;
        publish({ status: 'ready', value, error: undefined });
        return value;
      }, error => {
        if (generation !== request) return pending ?? (state.status === 'ready'
          ? state.value as T : Promise.reject(state.error));
        pending = undefined;
        publish({ status: 'error', value: state.value, error });
        throw error;
      });
      pending = current;
      publish({ ...state, status: 'loading', error: undefined });
      return current;
    },
  };
}

type IndexCommand = Extract<WorkbenchPageCommand, { indexVersion: string }>;
type ContentCommand = Extract<WorkbenchPageCommand, { pageVersion: string }>;
type ContentReceipt = Extract<WorkbenchPageCommandResponse, { pageVersion: string }>;
type IndexReceipt = Extract<WorkbenchPageCommandResponse, { indexVersion: string }>;

type PageDocumentKind = 'board' | 'flow';
export type WorkbenchPageDraft = {
  dirty: boolean;
  saving: boolean;
  /** A false result keeps navigation on the current Page. */
  save: () => Promise<boolean>;
  discard: () => boolean;
};

export interface WorkbenchPageDocumentBinding {
  /** Use project + Page + view identity (head or historical revision). */
  scopeKey: string;
  document: WorkbenchPageDocument | null;
  /** Fence of the displayed head. Omit with save for viewers, history, or a Page without an entry. */
  base?: PageContentFence;
  save?: (document: WorkbenchPageDocument, base: PageContentFence) => Promise<ContentReceipt>;
  /** Use a stable callback. Unmount clears the draft for this view's scope key. */
  onDraftChange?: (scopeKey: string, draft: WorkbenchPageDraft | null) => void;
}

function versionConflict() {
  return new WorkbenchPagesRequestError('This Page changed. Reload and try again.', 409, 'PAGE_VERSION_CONFLICT');
}

export function createWorkbenchPagesClient({
  projectId, canManage, transport = createWorkbenchPagesTransport(projectId),
}: { projectId: string; canManage: boolean; transport?: WorkbenchPagesTransport }) {
  const index = readSlot<IndexValue>();
  const content = new Map<string, ReturnType<typeof readSlot<WorkbenchPageContentResponse>>>();
  const session = workbenchSessionSignal();
  let initialized = false;
  let migration: Promise<IndexValue> | undefined;
  function pageSlot(pageId: string) {
    let slot = content.get(pageId);
    if (!slot) slot = readSlot<WorkbenchPageContentResponse>();
    content.delete(pageId);
    content.set(pageId, slot);
    return slot;
  }
  function contentSlotOrNull(pageId: string) {
    return content.get(pageId);
  }
  function pruneContent() {
    const inactive = [...content].filter(([, slot]) => !slot.pinned());
    for (const [pageId] of inactive.slice(0, -2)) content.delete(pageId);
  }
  function readIndex(refresh = false) {
    return index.read(async () => {
      try {
        const { pageIndex } = await transport.readIndex();
        if (pageIndex === null && !initialized) return { mode: 'legacy', reason: 'uninitialized' };
        if (!pageIndex || !isWorkbenchPageId(pageIndex.version) || !isWorkbenchPageId(pageIndex.legacyPageId)
          || !isWorkbenchPageId(pageIndex.defaultPageId) || !Array.isArray(pageIndex.pages)
          || !pageIndex.pages.every(page => isWorkbenchPageId(page?.pageId))) throw new Error('Could not read the Page list.');
        initialized = true;
        return { mode: 'pages', index: pageIndex };
      } catch (error) {
        if (error instanceof WorkbenchPagesRequestError && error.code === 'PAGE_BACKEND_UNAVAILABLE'
          && !initialized) return { mode: 'legacy', reason: 'backend-unavailable' };
        throw error;
      }
    }, refresh);
  }
  function readContent(pageId: string, refresh = false) {
    return pageSlot(pageId).read(async () => {
      const response = await transport.readContent(pageId);
      if (response.pageId !== pageId || !isWorkbenchPageId(response.version) || !Array.isArray(response.revisions)) {
        throw new Error('Could not verify the Page content.');
      }
      return response;
    }, refresh).finally(pruneContent);
  }
  function refreshChange(pageId?: string) {
    return pageId === undefined ? readIndex(true) : readContent(pageId, true);
  }
  function requireWrite() {
    if (!canManage) throw new WorkbenchPagesRequestError('You have view access to these Pages.', 403, 'PAGE_READ_ONLY');
  }
  function mirror(pageId?: string) {
    if (session.aborted) return;
    void syncDesktopWorkbenchPages(projectId, { pageId, signal: session }).catch(error => {
      if (!session.aborted) console.warn('Could not update Pages in the local project copy.', error);
    });
  }
  async function change(command: IndexCommand): Promise<IndexReceipt>;
  async function change(command: ContentCommand): Promise<ContentReceipt>;
  async function change(command: IndexCommand | ContentCommand) {
    requireWrite();
    const pageId = 'pageVersion' in command ? command.pageId : undefined;
    try {
      const receipt = await transport.change(command);
      const valid = receipt && (pageId === undefined
        ? 'indexVersion' in receipt && isWorkbenchPageId(receipt.indexVersion)
        : 'pageVersion' in receipt && receipt.pageId === pageId
          && isWorkbenchPageId(receipt.pageVersion) && isWorkbenchPageRevisionId(receipt.headRevisionId));
      if (!valid) {
        await refreshChange(pageId).catch(() => {});
        throw new Error('Could not verify the Page update. Reload and try again.');
      }
      // Desktop mirror is fire-and-forget background work; it must never block
      // the change from resolving (see mirror()).
      mirror(pageId);
      // Optimistically fold the receipt into the cached slot so callers do NOT
      // pay a full refetch (the whole revision history) after every mutation.
      // The server already returned the new version/head; only the fields the
      // receipt does not carry stay stale until the next read/realtime event.
      // For index commands the receipt carries no page list, so refresh the
      // (small) index only — never the page content.
      if (pageId !== undefined) {
        const slot = contentSlotOrNull(pageId);
        const cached = slot?.snapshot().value;
        if (cached && 'pageVersion' in receipt) {
          // For 'commit' the client sent the new snapshot, so fold it into the
          // cache (next save then starts from the right head without a read).
          // For 'restore-revision' the snapshot lives server-side only; keep
          // the cached revisions and let the background refresh replace them.
          const revisions = command.operation === 'commit'
            ? [...cached.revisions.filter(r => r.id !== receipt.headRevisionId), {
                id: receipt.headRevisionId, label: command.label, snapshot: command.snapshot,
              }]
            : cached.revisions;
          slot!.publish({ status: 'ready', value: { ...cached, version: receipt.pageVersion, headRevisionId: receipt.headRevisionId, revisions }, error: undefined });
        }
      } else {
        await Promise.allSettled([readIndex(true)]);
      }
      if ((command.operation === 'archive' || command.operation === 'restore')
        && content.has(command.pageId) && command.operation === 'archive') {
        // Archived page content is no longer displayed as editable head; drop
        // its slot so a later restore re-reads instead of serving stale head.
        content.delete(command.pageId);
      }
      // The server has written the change; returning the receipt now keeps the
      // UI responsive instead of blocking on a full history refetch. The cache
      // already reflects the receipt (and, for commit, the sent snapshot);
      // realtime delivers the authoritative copy, and the version fence on the
      // next save guards against any drift. Only restore-revision needs the
      // server-side snapshot, so only it schedules a background refresh.
      if (pageId !== undefined && command.operation === 'restore-revision') {
        void refreshChange(pageId).catch(() => {});
      }
      return receipt;
    } catch (error) {
      if (error instanceof WorkbenchPagesRequestError && error.code === 'PAGE_VERSION_CONFLICT') {
        await refreshChange(pageId).catch(() => {});
      }
      if (error instanceof WorkbenchPagesRequestError && error.code === 'PAGE_ARCHIVED') {
        await Promise.allSettled([readIndex(true), ...(pageId ? [readContent(pageId, true)] : [])]);
      }
      throw error;
    }
  }

  async function migrate(requestId: string, prepare: () => Promise<WorkbenchPageLegacyData>) {
    requireWrite();
    if (migration) return migration;
    migration = (async () => {
      let current = await readIndex(true);
      if (current.mode === 'legacy') {
        if (current.reason === 'backend-unavailable') return current;
        const legacy = await prepare();
        await transport.change({ operation: 'migrate', requestId, legacy });
        initialized = true;
        current = await readIndex(true);
        if (current.mode !== 'pages') throw new Error('Could not verify the migrated Page list. Reload and try again.');
      }
      await readContent(current.index.legacyPageId, true);
      mirror();
      return current;
    })();
    try { return await migration; } finally { migration = undefined; }
  }

  async function saveDocument(kind: PageDocumentKind, document: WorkbenchPageDocument, base: PageContentFence) {
    requireWrite();
    const cached = content.get(base.pageId)?.snapshot().value;
    const current = cached?.version === base.pageVersion ? cached : await readContent(base.pageId, true);
    if (current.version !== base.pageVersion || current.headRevisionId !== base.baseRevisionId) throw versionConflict();
    const snapshot = displayedPageRevision(current, null)?.snapshot;
    if (!snapshot?.entryFile) throw new Error('Build the Page prototype before saving its layout.');
    const files = kind === 'flow' && Object.hasOwn(snapshot.files, USER_FLOW_FILE)
      ? { ...snapshot.files, [USER_FLOW_FILE]: JSON.stringify(document, null, 2) + '\n' } : snapshot.files;
    return change({
      operation: 'commit', requestId: crypto.randomUUID(), ...base,
      label: kind === 'board' ? 'Screens layout' : 'User Flow',
      snapshot: { ...snapshot, files, [kind]: document },
    });
  }

  return {
    projectId, canManage, readIndex, readContent, migrate, change, saveDocument,
    indexSnapshot: index.snapshot,
    subscribeIndex: index.subscribe,
    contentSnapshot: (pageId: string): PageRead<WorkbenchPageContentResponse> => content.get(pageId)?.snapshot() ?? idle,
    subscribeContent(pageId: string, listener: Listener) {
      const unsubscribe = pageSlot(pageId).subscribe(listener);
      return () => { unsubscribe(); pruneContent(); };
    },
    onRemotePage(change: RemotePageChange) {
      if (change.projectId !== projectId) return;
      if (change.pageId === null) {
        const value = index.snapshot().value;
        if (value?.mode !== 'pages' || value.index.version !== change.version) {
          void readIndex(true).catch(() => {});
          // Mirror only the index flip locally; do NOT re-download every
          // page's full history. The changed page arrives via its own
          // page:<id> realtime event and is mirrored then.
          mirror();
        }
        return;
      }
      const slot = content.get(change.pageId);
      if (slot && slot.snapshot().value?.version !== change.version) void readContent(change.pageId, true).catch(() => {});
      if (slot?.snapshot().value?.version !== change.version) mirror(change.pageId);
    },
  };
}

export type WorkbenchPagesClient = ReturnType<typeof createWorkbenchPagesClient>;
