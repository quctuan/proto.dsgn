import { cloudEndpoint, cloudFetch, cloudWorkbenchEnabled, isDesktopWorkbench, protoCloudOrigin } from '../../src/runtime/workbench-cloud';

type LocalKey = 'agent' | 'annotations' | 'board' | 'comments' | 'flow' | 'revisions';
type Snapshot = { version: string | null; data: unknown };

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

async function writeSnapshot(url: string, version: string | null, data: unknown): Promise<Snapshot> {
  const body = JSON.stringify({ version, data });
  const response = await requestFor(url)(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: new Blob([body]).size < 48_000,
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(detail?.error ?? 'Could not save to the local Workbench.');
  }
  return { version: (await response.json()).version, data };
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
    if (generation === accountGeneration) snapshots.set(url, snapshot);
  });
  writes.set(url, operation);
  try { await operation; } finally {
    if (writes.get(url) === operation) writes.delete(url);
  }
}
