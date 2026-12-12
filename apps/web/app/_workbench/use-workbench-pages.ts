'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { WorkbenchPageDocumentBinding, WorkbenchPageDraft, WorkbenchPagesClient } from './workbench-pages-client';

const noSubscription = () => () => {};
const noContent = { status: 'idle', value: undefined, error: undefined } as const;
const emptySnapshot = () => noContent;

/** Memoize the client by project and account. The shell owns URL navigation and draft guards. */
export function useWorkbenchPages(client: WorkbenchPagesClient, pageId: string | null) {
  const index = useSyncExternalStore(client.subscribeIndex, client.indexSnapshot, emptySnapshot);
  const subscribe = useCallback((listener: () => void) => pageId
    ? client.subscribeContent(pageId, listener) : noSubscription(), [client, pageId]);
  const snapshot = useCallback(() => pageId ? client.contentSnapshot(pageId) : noContent, [client, pageId]);
  const page = useSyncExternalStore(subscribe, snapshot, emptySnapshot);
  useEffect(() => {
    void client.readIndex().catch(() => {});
  }, [client]);
  useEffect(() => {
    if (pageId) void client.readContent(pageId).catch(() => {});
  }, [client, pageId]);
  useEffect(() => {
    // Focus refresh used to force-refetch the index AND the full page content
    // (entire revision history) on EVERY window focus — the main source of
    // Pages sluggishness when alt-tabbing. Index is cheap, content is heavy:
    // refresh the index always, but re-read content only if it was never
    // loaded or errored. Freshness while away is covered by realtime
    // (onRemotePage) and by the version fence on save.
    function refresh() {
      void client.readIndex(true).catch(() => {});
      if (pageId && client.contentSnapshot(pageId).status !== 'ready') {
        void client.readContent(pageId, true).catch(() => {});
      }
    }
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [client, pageId]);
  return { index, page };
}

/** Report a stable draft handle that always acts on the latest content of this mount. */
export function useWorkbenchPageDraft(binding: WorkbenchPageDocumentBinding | undefined, draft: WorkbenchPageDraft) {
  const scopeKey = binding?.scopeKey;
  const onDraftChange = binding?.onDraftChange;
  const { dirty, saving } = draft;
  const latest = useRef(draft);
  useEffect(() => { latest.current = draft; });
  const save = useCallback(() => latest.current.save(), []);
  const discard = useCallback(() => latest.current.discard(), []);
  useEffect(() => {
    if (scopeKey !== undefined) onDraftChange?.(scopeKey, { dirty, saving, save, discard });
  }, [scopeKey, onDraftChange, dirty, saving, save, discard]);
  useEffect(() => () => {
    if (scopeKey !== undefined) onDraftChange?.(scopeKey, null);
  }, [scopeKey, onDraftChange]);
}
