type LocalKey = 'agent' | 'board' | 'comments' | 'flow' | 'revisions';
type Snapshot = { version: string | null; data: unknown };

const snapshots = new Map<LocalKey, Snapshot>();
const loading = new Map<LocalKey, Promise<unknown>>();
const writes = new Map<LocalKey, Promise<void>>();

function endpoint(key: LocalKey) {
  return '/api/workbench/local-state/' + key;
}

async function writeSnapshot(key: LocalKey, version: string | null, data: unknown): Promise<Snapshot> {
  const body = JSON.stringify({ version, data });
  const response = await fetch(endpoint(key), {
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

export async function loadLocalState<T>(key: LocalKey, legacyKey?: string, valid?: (data: T) => boolean): Promise<T | null> {
  const saved = snapshots.get(key);
  if (saved) return saved.data as T | null;
  const pending = loading.get(key);
  if (pending) return pending as Promise<T | null>;

  const request = (async () => {
    const response = await fetch(endpoint(key), { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not read the local Workbench.');
    let snapshot: Snapshot = await response.json();
    if (snapshot.version === null && legacyKey) {
      let legacy: T | null = null;
      try { legacy = JSON.parse(localStorage.getItem(legacyKey) ?? 'null'); } catch { /* Invalid legacy data stays untouched. */ }
      if (legacy !== null && (!valid || valid(legacy))) {
        try {
          snapshot = await writeSnapshot(key, null, legacy);
        } catch (error) {
          // Another window may have migrated the same browser data first.
          const fresh = await fetch(endpoint(key), { cache: 'no-store' });
          if (!fresh.ok) throw error;
          snapshot = await fresh.json();
          if (snapshot.version === null) throw error;
        }
      }
    }
    if (snapshot.data !== null && valid && !valid(snapshot.data as T)) throw new Error('The local Workbench file is invalid.');
    snapshots.set(key, snapshot);
    return snapshot.data as T | null;
  })();
  loading.set(key, request);
  try { return await request; } finally { loading.delete(key); }
}

export async function saveLocalState(key: LocalKey, data: unknown) {
  const pending = writes.get(key);
  const operation = (pending ?? Promise.resolve()).catch(() => {}).then(async () => {
    const previous = snapshots.get(key);
    if (!previous) throw new Error('The local Workbench file is still loading.');
    if (previous.data === data) return;
    snapshots.set(key, await writeSnapshot(key, previous.version, data));
  });
  writes.set(key, operation);
  try { await operation; } finally {
    if (writes.get(key) === operation) writes.delete(key);
  }
}
