import { WORKBENCH_PROJECT_ARCHIVE_COLLECTIONS } from '@open-design/contracts';
import { cloudEndpoint, cloudFetch, cloudRequest, cloudWorkbenchEnabled, isDesktopWorkbench, protoCloudOrigin } from '../../src/runtime/workbench-cloud';

type LocalKey = 'agent' | 'annotations' | 'board' | 'comments' | 'flow' | 'revisions';
type Snapshot = { version: string | null; data: unknown };
type ArchiveCollection = typeof WORKBENCH_PROJECT_ARCHIVE_COLLECTIONS[number];
type ArchiveProject = { id: string; title: string; entry_file: string; updated_at: string; workspace_id?: string | null };

const snapshots = new Map<string, Snapshot>();
const loading = new Map<string, Promise<unknown>>();
const writes = new Map<string, Promise<void>>();
let accountGeneration = 0;
let desktopAccount: string | undefined;

export function resetWorkbenchSnapshots(account?: string) {
  accountGeneration += 1;
  desktopAccount = account;
  snapshots.clear();
  loading.clear();
  writes.clear();
}

export function getSnapshotVersion(key: LocalKey, project?: string): string | null {
  return snapshots.get(endpoint(key, project))?.version ?? null;
}

/**
 * Applies a remote Realtime snapshot if its version differs from the cached
 * version. Returns true when the local cache was updated (i.e. remote change).
 */
export function applyRemoteSnapshot(
  key: LocalKey,
  version: string,
  data: unknown,
  project?: string,
): boolean {
  const url = endpoint(key, project);
  const current = snapshots.get(url);
  if (current?.version === version) return false;
  snapshots.set(url, { version, data });
  return true;
}

function endpoint(key: LocalKey, project?: string) {
  if (cloudWorkbenchEnabled || (isDesktopWorkbench() && key !== 'agent')) {
    return cloudEndpoint('state', { collection: key, project: project ?? '' });
  }
  const localProject = isDesktopWorkbench() && desktopAccount && project ? desktopAccount + '_' + project : project;
  return '/api/workbench/local-state/' + key + (localProject ? '?project=' + encodeURIComponent(localProject) : '');
}

function requestFor(url: string) {
  return cloudWorkbenchEnabled || url.startsWith(protoCloudOrigin + '/api/') ? cloudFetch : fetch;
}

async function writeSnapshot(url: string, version: string | null, data: unknown, signal?: AbortSignal): Promise<Snapshot> {
  const body = JSON.stringify({ version, data });
  const response = await requestFor(url)(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal,
    keepalive: new Blob([body]).size < 48_000,
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(detail?.error ?? 'Could not save to the local Workbench.');
  }
  return { version: (await response.json()).version, data };
}

async function writeProjectArchive(project: string, key: ArchiveCollection | 'project', read: () => Promise<unknown>, signal?: AbortSignal) {
  const account = desktopAccount;
  if (!account || !isDesktopWorkbench()) return;
  const generation = accountGeneration;
  const params = new URLSearchParams({ project: account + '_' + project, archive: '1' });
  const url = `/api/workbench/local-state/${key}?${params}`;
  const pending = writes.get(url);
  const operation = (pending ?? Promise.resolve()).catch(() => {}).then(async () => {
    signal?.throwIfAborted();
    const response = await fetch(url, { cache: 'no-store', signal });
    if (!response.ok) throw new Error('Could not read the local project copy.');
    const previous = await response.json() as Snapshot;
    // Read the authoritative snapshot after the local version. Another window
    // that writes first will invalidate this update through the local CAS.
    const data = await read();
    if (accountGeneration !== generation || data === null) return;
    await writeSnapshot(url, previous.version, data, signal);
  });
  writes.set(url, operation);
  try { await operation; } finally {
    if (writes.get(url) === operation) writes.delete(url);
  }
}

function syncProjectCollection(project: string, key: ArchiveCollection, signal?: AbortSignal) {
  return writeProjectArchive(project, key, async () => {
    const { data } = await cloudRequest<Snapshot>('state', { project, collection: key }, { signal });
    return data;
  }, signal);
}

export async function syncDesktopProject(project: ArchiveProject, signal?: AbortSignal) {
  if (!desktopAccount || !isDesktopWorkbench()) return;
  const { id, title, entry_file, updated_at, workspace_id } = project;
  await Promise.all([
    writeProjectArchive(id, 'project', async () => ({ id, title, entry_file, updated_at, workspace_id }), signal),
    ...WORKBENCH_PROJECT_ARCHIVE_COLLECTIONS.map(key => syncProjectCollection(id, key, signal)),
  ]);
}

export async function loadLocalState<T>(key: LocalKey, legacyKey?: string, valid?: (data: T) => boolean, project?: string): Promise<T | null> {
  const url = endpoint(key, project);
  const saved = snapshots.get(url);
  if (saved) return saved.data as T | null;
  const pending = loading.get(url);
  if (pending) return pending as Promise<T | null>;

  const generation = accountGeneration;
  const request = (async () => {
    const response = await requestFor(url)(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not read the local Workbench.');
    let snapshot: Snapshot = await response.json();
    if (url.startsWith('/api/workbench/local-state/') && snapshot.version === null && legacyKey) {
      let legacy: T | null = null;
      try { legacy = JSON.parse(localStorage.getItem(legacyKey) ?? 'null'); } catch { /* Invalid legacy data stays untouched. */ }
      if (legacy !== null && (!valid || valid(legacy))) {
        try {
          snapshot = await writeSnapshot(url, null, legacy);
        } catch (error) {
          // Another window may have migrated the same browser data first.
          const fresh = await fetch(url, { cache: 'no-store' });
          if (!fresh.ok) throw error;
          snapshot = await fresh.json();
          if (snapshot.version === null) throw error;
        }
      }
    }
    if (snapshot.data !== null && valid && !valid(snapshot.data as T)) throw new Error('The local Workbench file is invalid.');
    if (generation === accountGeneration) snapshots.set(url, snapshot);
    return snapshot.data as T | null;
  })();
  loading.set(url, request);
  try { return await request; } finally { if (loading.get(url) === request) loading.delete(url); }
}

export async function saveLocalState(key: LocalKey, data: unknown, project?: string) {
  const url = endpoint(key, project);
  const generation = accountGeneration;
  const pending = writes.get(url);
  const operation = (pending ?? Promise.resolve()).catch(() => {}).then(async () => {
    if (generation !== accountGeneration) throw new Error('The workspace session changed.');
    const previous = snapshots.get(url);
    if (!previous) throw new Error('The local Workbench file is still loading.');
    if (previous.data === data) return;
    const snapshot = await writeSnapshot(url, previous.version, data);
    if (generation === accountGeneration) {
      snapshots.set(url, snapshot);
      const archiveKey = WORKBENCH_PROJECT_ARCHIVE_COLLECTIONS.find(collection => collection === key);
      if (archiveKey && project && isDesktopWorkbench()) {
        await syncProjectCollection(project, archiveKey).catch(error => console.warn('Could not update the local project copy.', error));
      }
    }
  });
  writes.set(url, operation);
  try { await operation; } finally {
    if (writes.get(url) === operation) writes.delete(url);
  }
}
