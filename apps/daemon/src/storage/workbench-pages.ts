import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  WORKBENCH_PAGE_REQUEST_BYTES,
  WORKBENCH_PAGE_STORAGE_BYTES,
  WorkbenchPageError,
  checkWorkbenchPageLegacyRevisions,
  isWorkbenchPageDocument,
  isWorkbenchPageEntry,
  isWorkbenchPageFile,
  isWorkbenchPageId,
  migrateWorkbenchPageRevisions,
  type WorkbenchPageCommand,
  type WorkbenchPageCommandResponse,
  type WorkbenchPageContentResponse,
  type WorkbenchPageIndex,
  type WorkbenchPageLegacyRevision,
} from '@open-design/contracts';

interface PageStore {
  pageIndex: WorkbenchPageIndex;
  contents: Record<string, WorkbenchPageContentResponse>;
  receipts: Record<string, { hash: string; response: WorkbenchPageCommandResponse }>;
}

export async function readWorkbenchState(file: string) {
  try {
    const source = await readFile(file, 'utf8');
    return { version: createHash('sha256').update(source).digest('hex'), data: JSON.parse(source) as unknown };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: null, data: null };
    throw error;
  }
}

export async function writeWorkbenchState(file: string, source: string, verify = false) {
  const parent = path.dirname(file);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const temporary = path.join(parent, randomUUID() + '.tmp');
  try {
    await writeFile(temporary, source, { mode: 0o600, flag: 'wx' });
    if (verify && await readFile(temporary, 'utf8') !== source) {
      throw new Error('Could not verify migrated Workbench Pages.');
    }
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export function createWorkbenchStateQueue() {
  const writes = new Map<string, Promise<unknown>>();
  return async function enqueue<T>(directory: string, action: () => Promise<T>): Promise<T> {
    const operation = (writes.get(directory) ?? Promise.resolve()).catch(() => {}).then(action);
    writes.set(directory, operation);
    try {
      return await operation;
    } finally {
      if (writes.get(directory) === operation) writes.delete(directory);
    }
  };
}

export async function readLocalWorkbenchPages(directory: string): Promise<PageStore | null> {
  const state = await readWorkbenchState(path.join(directory, 'pages.json'));
  if (state.version === null) return null;
  const store = state.data as PageStore;
  if (!store?.pageIndex || !store.contents || !store.receipts) {
    throw new Error('Invalid persisted Page store.');
  }
  return store;
}

function canonicalize(key: string, value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
    : value;
}

const emptyPage = (pageId: string): WorkbenchPageContentResponse =>
  ({ pageId, version: randomUUID(), headRevisionId: null, revisions: [] });

export interface LocalWorkbenchLegacySource {
  entryFile?: string;
  /** Keep the prototype file catalog and User Flow outside the Page snapshot as backups. */
  readStarter: () => Promise<{ entryFile?: string; revision?: WorkbenchPageLegacyRevision }>;
  readFlow: () => Promise<unknown>;
}

export function createLocalWorkbenchLegacySource(
  title: string,
  list: () => Promise<{ name: string; type: string }[]>,
  resolve: (name: string) => Promise<{ filePath: string; size: number }>,
  entryFile?: string,
): LocalWorkbenchLegacySource {
  async function readText(name: string, remaining: number) {
    const target = await resolve(name);
    if (target.size > remaining) throw new WorkbenchPageError('PWB09');
    const buffer = await readFile(target.filePath);
    if (buffer.length > remaining) throw new WorkbenchPageError('PWB09');
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), bytes: buffer.length };
    } catch {
      throw new WorkbenchPageError('PWB08');
    }
  }
  return {
    ...(entryFile === undefined ? {} : { entryFile }),
    async readStarter() {
      const catalog = (await list()).filter(file => file.type !== 'dir');
      if (catalog.length === 0 || (catalog.length === 1 && catalog[0]!.name === 'user-flow.json')) return {};
      const entries = catalog.map(file => file.name).filter(isWorkbenchPageEntry);
      const preferred = [entryFile, 'index.html', 'src/App.tsx', 'src/main.tsx']
        .find(candidate => candidate !== undefined && entries.includes(candidate));
      const previewEntry = preferred ?? entries[0];
      if (!previewEntry) throw new WorkbenchPageError('PWB08');
      let remaining = WORKBENCH_PAGE_STORAGE_BYTES;
      const files: [string, string][] = [];
      for (const file of catalog) {
        if (!/\.(?:html?|css|[jt]sx?|[cm]js|json|svg|mdx?|txt|csv|ya?ml|toml)$/i.test(file.name)) continue;
        if (!isWorkbenchPageFile(file.name)) throw new WorkbenchPageError('PWB08');
        const { text, bytes } = await readText(file.name, remaining);
        files.push([file.name, text]);
        remaining -= bytes;
      }
      return {
        entryFile: previewEntry,
        revision: { id: 1, label: title, files: Object.fromEntries(files) },
      };
    },
    async readFlow() {
      // A new Project may have no directory yet. Let the project catalog establish
      // whether there's a flow before resolving a path inside that directory.
      if (!(await list()).some(file => file.name === 'user-flow.json' && file.type !== 'dir')) return null;
      try {
        const { text } = await readText('user-flow.json', WORKBENCH_PAGE_STORAGE_BYTES);
        return readLegacyFlowDocument(text);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
    },
  };
}

async function readLegacyState(directory: string, key: string) {
  try {
    const { version, data } = await readWorkbenchState(path.join(directory, `${key}.json`));
    if (version === null) return undefined;
    if (data !== null) return data;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  throw new WorkbenchPageError('PWB08');
}

function readLegacyFlowDocument(text: string) {
  let flow: unknown;
  try {
    flow = JSON.parse(text);
  } catch {
    throw new WorkbenchPageError('PWB08');
  }
  if (!isWorkbenchPageDocument(flow)) throw new WorkbenchPageError('PWB08');
  return flow;
}

async function migrate(directory: string, projectId: string, input: Extract<WorkbenchPageCommand, { operation: 'migrate' }>,
  source: LocalWorkbenchLegacySource): Promise<PageStore> {
  const [savedRevisions, savedBoard, savedFlow] = await Promise.all([
    readLegacyState(directory, 'revisions'), readLegacyState(directory, 'board'), readLegacyState(directory, 'flow'),
  ]);
  let history = savedRevisions ?? input.legacy?.revisions;
  let entryFile = source.entryFile ?? input.legacy?.entryFile;
  if (history === undefined || (Array.isArray(history) && history.length === 0)) {
    const starter = await source.readStarter();
    history = starter.revision ? [starter.revision] : [];
    entryFile = starter.entryFile ?? entryFile;
  }
  const checked = checkWorkbenchPageLegacyRevisions(history);
  const board = savedBoard ?? input.legacy?.board ?? null;
  const storedFlow = checked.at(-1)?.files['user-flow.json'];
  const flow = savedFlow ?? await source.readFlow()
    ?? (storedFlow === undefined ? input.legacy?.flow ?? null : readLegacyFlowDocument(storedFlow));
  // The fixture has a non-UUID project key. Real project UUIDs are also the
  // stable legacy Page UUIDs across runtimes.
  const pageId = isWorkbenchPageId(projectId) ? projectId : 'a71a5000-0000-4000-8000-000000000001';
  const page = emptyPage(pageId);
  const revisions = checked.length || (board === null && flow === null)
    ? checked : [{ id: 1, label: 'Imported layout', files: {} }];
  page.revisions = migrateWorkbenchPageRevisions(revisions, entryFile, board, flow);
  page.headRevisionId = page.revisions.at(-1)?.id ?? null;
  return {
    pageIndex: {
      version: randomUUID(), defaultPageId: pageId, legacyPageId: pageId,
      pages: [{ pageId, name: 'Default', position: 0, archivedAt: null }],
    },
    contents: { [pageId]: page },
    receipts: {},
  };
}

export async function changeLocalWorkbenchPages(
  directory: string,
  projectId: string,
  input: WorkbenchPageCommand,
  source: LocalWorkbenchLegacySource,
): Promise<WorkbenchPageCommandResponse> {
  let store = await readLocalWorkbenchPages(directory);
  const initialized = store !== null;
  const hash = createHash('sha256').update(JSON.stringify(input, canonicalize)).digest('hex');
  const receipt = store?.receipts[input.requestId];
  if (receipt) {
    if (receipt.hash !== hash) throw new WorkbenchPageError('PWB07');
    return receipt.response;
  }

  if (!store) {
    if (input.operation !== 'migrate') throw new WorkbenchPageError('PWB02');
    store = await migrate(directory, projectId, input, source);
  }

  const index = store.pageIndex;
  let response: WorkbenchPageCommandResponse;
  if (input.operation === 'migrate') {
    response = { indexVersion: index.version, pageId: index.legacyPageId };
  } else if (input.operation === 'commit' || input.operation === 'restore-revision') {
    const metadata = index.pages.find(page => page.pageId === input.pageId);
    if (!metadata) throw new WorkbenchPageError('PWB01');
    if (metadata.archivedAt !== null) throw new WorkbenchPageError('PWB04');
    const page = store.contents[input.pageId]!;
    if (input.pageVersion !== page.version || input.baseRevisionId !== page.headRevisionId) {
      throw new WorkbenchPageError('PWB03');
    }
    const snapshot = input.operation === 'commit' ? input.snapshot
      : page.revisions.find(revision => revision.id === input.revisionId)?.snapshot;
    if (!snapshot) throw new WorkbenchPageError('PWB01');
    const id = (page.headRevisionId ?? 0) + 1;
    if (!Number.isSafeInteger(id)) throw new WorkbenchPageError('PWB09');
    page.revisions.push({ id, label: input.label, createdAt: Date.now(), snapshot });
    page.version = randomUUID();
    page.headRevisionId = id;
    response = { pageId: page.pageId, pageVersion: page.version, headRevisionId: id };
  } else {
    if (index.version !== input.indexVersion) throw new WorkbenchPageError('PWB03');
    const active = index.pages.filter(page => page.archivedAt === null).sort((a, b) => a.position - b.position);
    function checkName(name: string, except?: string) {
      if (active.some(page => page.pageId !== except && page.name.toLowerCase() === name.toLowerCase())) {
        throw new WorkbenchPageError('PWB05');
      }
    }

    let pageId: string | null;
    if (input.operation === 'create') {
      checkName(input.name);
      pageId = randomUUID();
      index.pages.push({ pageId, name: input.name, position: active.length, archivedAt: null });
      store.contents[pageId] = emptyPage(pageId);
    } else if (input.operation === 'reorder') {
      if (input.pageIds.length !== active.length || active.some(page => !input.pageIds.includes(page.pageId))) {
        throw new WorkbenchPageError('PWB08');
      }
      for (const page of active) page.position = input.pageIds.indexOf(page.pageId);
      pageId = null;
    } else {
      pageId = input.pageId;
      const page = index.pages.find(page => page.pageId === pageId);
      if (!page) throw new WorkbenchPageError('PWB01');
      if (input.operation === 'restore') {
        if (page.archivedAt === null) throw new WorkbenchPageError('PWB08');
        const name = input.name ?? page.name;
        checkName(name);
        page.name = name;
        page.position = active.length;
        page.archivedAt = null;
      } else {
        if (page.archivedAt !== null) throw new WorkbenchPageError('PWB04');
        if (input.operation === 'rename') {
          checkName(input.name, pageId);
          page.name = input.name;
        } else {
          if (active.length === 1) throw new WorkbenchPageError('PWB06');
          const position = page.position;
          page.archivedAt = new Date().toISOString();
          if (index.defaultPageId === pageId) {
            index.defaultPageId = active[position + 1]?.pageId ?? active[position - 1]!.pageId;
          }
          for (const other of active.slice(position + 1)) other.position -= 1;
        }
      }
      // Fence work prepared before an archive, including an archive followed by restore.
      if (input.operation !== 'rename') store.contents[pageId]!.version = randomUUID();
    }
    index.pages.sort((a, b) => Number(a.archivedAt !== null) - Number(b.archivedAt !== null)
      || a.position - b.position || a.pageId.localeCompare(b.pageId));
    index.version = randomUUID();
    response = { indexVersion: index.version, pageId };
  }
  store.receipts[input.requestId] = { hash, response };
  const affectedPage = response.pageId && store.contents[response.pageId];
  if ((affectedPage && Buffer.byteLength(JSON.stringify(affectedPage)) > WORKBENCH_PAGE_STORAGE_BYTES)
    || Buffer.byteLength(JSON.stringify(index)) > WORKBENCH_PAGE_REQUEST_BYTES) {
    throw new WorkbenchPageError('PWB09');
  }
  await writeWorkbenchState(path.join(directory, 'pages.json'), JSON.stringify(store), !initialized);
  return response;
}
