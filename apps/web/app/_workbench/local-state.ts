type LocalKey = 'agent' | 'annotations' | 'board' | 'comments' | 'flow' | 'revisions';
type Snapshot = { version: string | null; data: unknown };

const snapshots = new Map<string, Snapshot>();
const loading = new Map<string, Promise<unknown>>();
const writes = new Map<string, Promise<void>>();

function endpoint(key: LocalKey, project?: string) {
  return '/api/workbench/local-state/' + key + (project ? '?project=' + encodeURIComponent(project) : '');
}

async function writeSnapshot(url: string, version: string | null, data: unknown): Promise<Snapshot> {
  const body = JSON.stringify({ version, data });
  const response = await fetch(url, {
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

  const request = (async () => {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not read the local Workbench.');
    let snapshot: Snapshot = await response.json();
    if (snapshot.version === null && legacyKey) {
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
    snapshots.set(url, snapshot);
    return snapshot.data as T | null;
  })();
  loading.set(url, request);
  try { return await request; } finally { loading.delete(url); }
}

export async function saveLocalState(key: LocalKey, data: unknown, project?: string) {
  const url = endpoint(key, project);
  const pending = writes.get(url);
  const operation = (pending ?? Promise.resolve()).catch(() => {}).then(async () => {
    const previous = snapshots.get(url);
    if (!previous) throw new Error('The local Workbench file is still loading.');
    if (previous.data === data) return;
    snapshots.set(url, await writeSnapshot(url, previous.version, data));
  });
  writes.set(url, operation);
  try { await operation; } finally {
    if (writes.get(url) === operation) writes.delete(url);
  }
}
