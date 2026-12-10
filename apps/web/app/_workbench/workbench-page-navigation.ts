export type WorkbenchPageTab = 'Preview' | 'Screens' | 'User Flow' | 'Code';

export interface WorkbenchPageLocation {
  /** Null asks the shell to resolve the default Page (or the legacy Page for old links). */
  pageId: string | null;
  /** Null follows the Page head. */
  revisionId: number | null;
  tab: WorkbenchPageTab;
}

export interface WorkbenchNavigationDraft {
  dirty: boolean;
  saving?: boolean;
  save: () => boolean | Promise<boolean>;
  discard: () => boolean | Promise<boolean>;
}

export type WorkbenchDraftDecision = 'save' | 'discard' | 'cancel';
type NavigationSource = 'initial' | 'history' | 'action';

interface NavigationOptions {
  /** The value of the project query parameter, or null for the local sample. */
  projectId: string | null;
  initialTab: WorkbenchPageTab;
  /** Read the mounted draft handles for the currently committed scope. */
  getDrafts?: (current: WorkbenchPageLocation) => readonly WorkbenchNavigationDraft[];
  requestDraftDecision: (
    drafts: readonly WorkbenchNavigationDraft[], signal: AbortSignal,
  ) => WorkbenchDraftDecision | Promise<WorkbenchDraftDecision>;
  /**
   * Receives URL intent. Resolve Page access, archived status, default/legacy
   * Page and revision in the shell before loading content. Use the signal to
   * fence any asynchronous lookup, selection, or focus for this arrival.
   */
  onCommit: (target: WorkbenchPageLocation, arrival: { source: NavigationSource; signal: AbortSignal }) => void;
}

const viewByTab = {
  Preview: 'preview',
  Screens: 'screens',
  'User Flow': 'user-flow',
  Code: 'code',
} satisfies Record<WorkbenchPageTab, string>;

export function readWorkbenchPageLocation(url: URL, initialTab: WorkbenchPageTab): WorkbenchPageLocation {
  const view = url.searchParams.get('view');
  const revision = url.searchParams.get('revision') ?? '';
  const revisionId = /^\d+$/.test(revision) ? Number(revision) : NaN;
  return {
    pageId: url.searchParams.get('page'),
    revisionId: Number.isSafeInteger(revisionId) && revisionId > 0 ? revisionId : null,
    tab: view === 'screens' ? 'Screens'
      : view === 'flow' || view === 'user-flow' ? 'User Flow'
      : view === 'code' ? 'Code'
      : view === 'preview' ? 'Preview' : initialTab,
  };
}

export function workbenchPageNavigationUrl(current: string | URL, target: WorkbenchPageLocation): URL {
  const url = new URL(current);
  const { searchParams } = url;
  if (searchParams.get('view') === 'files') return url;
  if (target.pageId === null) searchParams.delete('page');
  else searchParams.set('page', target.pageId);
  if (target.revisionId === null) searchParams.delete('revision');
  else searchParams.set('revision', String(target.revisionId));
  searchParams.set('view', viewByTab[target.tab]);
  return url;
}

const entryKey = '__protoWorkbenchPage';

interface EntryPosition {
  chain: string;
  index: number;
}

interface HistoryEntry {
  url: URL;
  position?: EntryPosition;
  browserIndex?: number;
}

function historyDistance(from: HistoryEntry, to: HistoryEntry): number | undefined {
  // Navigation API indexes also cover entries created before the controller mounted.
  if (from.browserIndex !== undefined && to.browserIndex !== undefined) return to.browserIndex - from.browserIndex;
  if (from.position && to.position && from.position.chain === to.position.chain) {
    return to.position.index - from.position.index;
  }
}

function sameEntry(a: HistoryEntry, b: HistoryEntry) {
  const distance = historyDistance(a, b);
  return distance === 0 || (distance === undefined && a.url.href === b.url.href);
}

function sameLocation(a: WorkbenchPageLocation, b: WorkbenchPageLocation) {
  return a.pageId === b.pageId && a.revisionId === b.revisionId && a.tab === b.tab;
}

/** Mount once per Workbench Project. Dispose on unmount or change of Project/account. */
export function createWorkbenchPageNavigation(browser: Window, options: NavigationOptions) {
  const { history, location } = browser;
  const pathname = location.pathname;
  let approved: { entry: HistoryEntry; target: WorkbenchPageLocation } | undefined;
  let arrival: AbortController | undefined;
  let request = 0;
  let disposed = false;
  let guard: { controller: AbortController; result: Promise<boolean> } | undefined;
  let returning: { result: Promise<boolean>; finish: (restored: boolean) => void } | undefined;

  function readEntry(): HistoryEntry {
    const position = history.state?.[entryKey] as EntryPosition | undefined;
    const index = (browser as Window & { navigation?: { currentEntry?: { index: number } } })
      .navigation?.currentEntry?.index;
    return {
      url: new URL(location.href),
      position: typeof position?.chain === 'string' && Number.isSafeInteger(position.index) ? position : undefined,
      browserIndex: typeof index === 'number' && index >= 0 ? index : undefined,
    };
  }

  function owns(url: URL) {
    return !disposed && url.pathname === pathname
      && url.searchParams.get('project') === options.projectId
      && url.searchParams.get('view') !== 'files'
      && !new URLSearchParams(url.hash.slice(1)).get('share');
  }

  function newPosition(): EntryPosition {
    return { chain: browser.crypto.getRandomValues(new Uint32Array(4)).join('-'), index: 0 };
  }

  function writeEntry(method: 'pushState' | 'replaceState', position: EntryPosition, url?: URL) {
    // Keep the Next router tree and other shell metadata on same-Project entries.
    history[method]({ ...history.state, [entryKey]: position }, '', url);
    return readEntry();
  }

  function commit(entry: HistoryEntry, target: WorkbenchPageLocation, source: NavigationSource) {
    approved = { entry, target };
    arrival?.abort();
    arrival = new AbortController();
    options.onCommit(target, { source, signal: arrival.signal });
    return arrival.signal;
  }

  function markEntry(entry: HistoryEntry) {
    return entry.position ? entry : writeEntry('replaceState', newPosition());
  }

  function cancelGuard() {
    guard?.controller.abort();
    guard = undefined;
  }

  function mayLeave() {
    if (guard) return guard.result;
    const handles = approved && options.getDrafts?.(approved.target);
    if (handles?.some(draft => draft.saving)) return false;
    const drafts = handles?.filter(draft => draft.dirty);
    if (!drafts?.length) return true;

    const controller = new AbortController();
    const { signal } = controller;
    const result = Promise.resolve().then(async () => {
      if (signal.aborted) return false;
      const decision = await options.requestDraftDecision(drafts, signal);
      if (decision === 'cancel') return false;
      for (const draft of drafts) {
        if (signal.aborted || !owns(new URL(location.href)) || !await draft[decision]()) return false;
      }
      return !signal.aborted;
    }).catch(() => false).finally(() => {
      if (guard?.controller === controller) guard = undefined;
    });
    guard = { controller, result };
    return result;
  }

  function restoreAddress(current: HistoryEntry, previous: HistoryEntry) {
    if (returning) return returning.result;
    const delta = historyDistance(current, previous);
    if (!delta) {
      // An older, unmarked entry can lack a usable index. Restore the address
      // in place and start a new chain so future deltas remain reliable.
      const position = delta === 0 && previous.position ? previous.position : newPosition();
      if (approved) approved.entry = writeEntry('replaceState', position, previous.url);
      return true;
    }
    let finish!: (restored: boolean) => void;
    const result = new Promise<boolean>(resolve => { finish = resolve; });
    returning = { result, finish };
    history.go(delta);
    return result;
  }

  function onPopState() {
    const current = readEntry();
    const restoration = returning;
    if (restoration) {
      returning = undefined;
      if (owns(current.url) && approved && sameEntry(current, approved.entry)) {
        approved.entry = current;
        restoration.finish(true);
        return;
      }
      restoration.finish(false);
    }
    const ticket = ++request;
    if (!owns(current.url)) {
      cancelGuard();
      arrival?.abort();
      return; // Cloud/Next keeps ownership of project and dashboard navigation.
    }
    const target = readWorkbenchPageLocation(current.url, options.initialTab);
    if (!approved || (arrival?.signal.aborted && sameLocation(target, approved.target))) {
      commit(markEntry(current), target, approved ? 'history' : 'initial');
      return;
    }
    if (sameLocation(target, approved.target)) {
      approved.entry = markEntry(current);
      cancelGuard();
      return;
    }

    void (async () => {
      const allowed = await mayLeave();
      const here = readEntry();
      if (ticket !== request || !owns(here.url) || !sameEntry(current, here) || current.url.href !== here.url.href) return;
      if (allowed) commit(markEntry(here), target, 'history');
      else if (approved) await restoreAddress(here, approved.entry);
    })();
  }

  browser.addEventListener('popstate', onPopState);
  const initial = readEntry();
  if (owns(initial.url)) commit(markEntry(initial), readWorkbenchPageLocation(initial.url, options.initialTab), 'initial');

  return {
    /**
     * Pass a full destination for a Page switch, tab change, annotation or
     * chat result. Use replace for tab-only changes. Same-address actions
     * still run the draft guard, since they can select a different screen.
     */
    async navigate(
      destination: WorkbenchPageLocation | (() => Promise<WorkbenchPageLocation | null>),
      mode: 'push' | 'replace' = 'push',
    ): Promise<AbortSignal | null> {
      if (!approved || !owns(new URL(location.href))) return null;
      const ticket = ++request;
      const previous = approved.entry;
      const allowed = await mayLeave();
      let here = readEntry();
      if (ticket !== request || !owns(here.url)) return null;

      const stayingOnUnapprovedUrl = !allowed
        && !sameLocation(readWorkbenchPageLocation(here.url, options.initialTab), approved.target);
      if (!sameEntry(here, previous) || stayingOnUnapprovedUrl) {
        const restored = await restoreAddress(here, previous);
        here = readEntry();
        if (!restored || ticket !== request || !owns(here.url)) return null;
      }
      if (!allowed) return null;

      const target = typeof destination === 'function' ? await destination() : destination;
      if (!target || ticket !== request || !owns(new URL(location.href))) return null;
      const url = workbenchPageNavigationUrl(here.url, target);
      if (url.href !== here.url.href) {
        const position = here.position ?? newPosition();
        here = mode === 'push'
          ? writeEntry('pushState', { ...position, index: position.index + 1 }, url)
          : writeEntry('replaceState', position, url);
      }
      return commit(here, target, 'action');
    },
    dispose() {
      disposed = true;
      ++request;
      cancelGuard();
      arrival?.abort();
      returning?.finish(false);
      returning = undefined;
      browser.removeEventListener('popstate', onPopState);
    },
  };
}
