'use client';

import { readWorkbenchPageLocation, type WorkbenchPageLocation, type WorkbenchPageTab } from './workbench-page-navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  isWorkbenchPageId,
  type WorkbenchPageCommand, type WorkbenchPageIndex, type WorkbenchPageRevision, type WorkbenchPageSnapshot,
} from '@open-design/contracts';
import { rewriteInlinedCssAssetRefs } from '../../src/components/file-viewer-preview-assets';
import { fetchProjectPreviewBaseHref } from '../../src/providers/registry';
import { initialFiles, renderScreen, screenFile, screenName, type Screen } from './fixture';
import { discoverReactVirtualScreens, isBootstrapEntryFile } from './react-virtual-screens';
import { useWorkbenchPages } from './use-workbench-pages';
import {
  createWorkbenchPagesClient, displayedPageRevision, pageContentFence, prepareWorkbenchPageLegacy, workbenchPageCanManage,
  type WorkbenchPageDraft, type WorkbenchPageLegacyInputs,
} from './workbench-pages-client';

const atlasPageId = 'a71a5000-0000-4000-8000-000000000001';

export function nearestActivePage(index: WorkbenchPageIndex, pageId: string) {
  const ordered = index.pages.filter(item => item.archivedAt === null).sort((a, b) => a.position - b.position);
  const position = ordered.findIndex(item => item.pageId === pageId);
  return position < 0 ? index.defaultPageId : ordered[position + 1]?.pageId ?? ordered[position - 1]?.pageId;
}

export function atlasLegacyInputs(title: string): WorkbenchPageLegacyInputs {
  return { entryFile: 'index.html', starter: () => [{ id: 1, label: title, files: initialFiles }] };
}

function seedAtlasFlow(legacy: Awaited<ReturnType<typeof prepareWorkbenchPageLegacy>>) {
  const revisions = legacy.readOnlyRevisions();
  // Atlas shipped a default flow even before the user saved a graph.
  const last = revisions.at(-1);
  if (last?.snapshot.flow || !last) return revisions;
  const flow = {
    positions: { home: { x: 0, y: 0 }, guide: { x: 545, y: 0 } },
    decisions: [],
    links: [
      { id: 'screen-home-guide', source: 'home', target: 'guide', label: 'Explore the guide ↗' },
      { id: 'screen-guide-home', source: 'guide', target: 'home', label: '← Back to overview' },
    ],
  };
  legacy.legacy.flow = flow;
  last.snapshot.flow = flow;
  return revisions;
}

type Unfenced<T> = T extends { indexVersion: string } ? Omit<T, 'indexVersion' | 'requestId'> : never;
type IndexMutation = Unfenced<WorkbenchPageCommand>;

export function useWorkbenchPageShell({
  projectId, initialTab, access, legacyInputs,
}: {
  projectId: string;
  initialTab: WorkbenchPageTab;
  access: Parameters<typeof workbenchPageCanManage>[0];
  legacyInputs: WorkbenchPageLegacyInputs;
}) {
  const canManage = workbenchPageCanManage(access);
  const client = useMemo(() => createWorkbenchPagesClient({ projectId, canManage }), [projectId, access.userId, canManage]);
  const [location, setLocation] = useState<WorkbenchPageLocation>(() => typeof window === 'undefined'
    ? { pageId: null, revisionId: null, tab: initialTab }
    : readWorkbenchPageLocation(new URL(window.location.href), initialTab));
  const [fallback, setFallback] = useState<WorkbenchPageRevision[]>();
  const [migrationError, setMigrationError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const requestId = useRef<string>();
  const drafts = useRef(new Map<string, WorkbenchPageDraft>());
  const onDraftChange = useCallback((scope: string, draft: WorkbenchPageDraft | null) => {
    if (draft) drafts.current.set(scope, draft);
    else drafts.current.delete(scope);
  }, []);

  const indexRead = useSyncExternalStore(client.subscribeIndex, client.indexSnapshot, client.indexSnapshot);
  const pageIndex = indexRead.value?.mode === 'pages' ? indexRead.value.index : undefined;
  const legacyReason = indexRead.value?.mode === 'legacy' ? indexRead.value.reason : undefined;
  const fallbackId = projectId === 'atlas' ? atlasPageId : projectId;
  const legacyLink = location.revisionId !== null || windowHasLegacyComment();
  const pageId = location.pageId ?? (legacyLink ? pageIndex?.legacyPageId : pageIndex?.defaultPageId)
    ?? (fallback ? fallbackId : null);
  const metadata = pageIndex?.pages.find(item => item.pageId === pageId);
  const { page } = useWorkbenchPages(client, metadata && isWorkbenchPageId(pageId) ? pageId : null);
  const displayingFallback = !pageIndex && legacyReason !== undefined && Boolean(fallback)
    && (location.pageId === null || location.pageId === fallbackId);
  const content = metadata ? page.value : undefined;
  const revision = content ? displayedPageRevision(content, location.revisionId) : displayingFallback
    ? (location.revisionId === null ? fallback?.at(-1) : fallback?.find(revision => revision.id === location.revisionId)) ?? null
    : null;
  const base = content && metadata?.archivedAt === null && canManage ? pageContentFence(content) : undefined;
  const scopeKey = JSON.stringify([projectId, pageId, location.revisionId]);
  const error = indexRead.error ?? migrationError ?? page.error;
  const notFound = (Boolean(pageIndex) && !metadata)
    || (Boolean(fallback) && !pageIndex && !displayingFallback)
    || (location.revisionId !== null && Boolean(content ?? (displayingFallback && fallback)) && !revision);
  const ready = displayingFallback || Boolean(content);
  const archived = Boolean(metadata?.archivedAt);

  useEffect(() => {
    if (!legacyReason) return;
    const controller = new AbortController();
    setMigrationError(undefined);
    async function prepare() {
      const prepared = await prepareWorkbenchPageLegacy(legacyInputs);
      const revisions = projectId === 'atlas' ? seedAtlasFlow(prepared) : prepared.readOnlyRevisions();
      return { legacy: prepared.legacy, revisions };
    }
    void (async () => {
      if (legacyReason === 'uninitialized' && canManage) {
        const result = await client.migrate(requestId.current ??= crypto.randomUUID(), async () => (await prepare()).legacy);
        if (result.mode === 'pages') return;
      }
      const { revisions } = await prepare();
      if (!controller.signal.aborted) setFallback(revisions);
    })().catch(cause => { if (!controller.signal.aborted) setMigrationError(cause); });
    return () => controller.abort();
  // Wait for the first uninitialized result again when the user explicitly retries.
  }, [attempt, canManage, client, legacyInputs, legacyReason, projectId]);

  function retry() {
    setMigrationError(undefined);
    setAttempt(previous => previous + 1);
    if (pageIndex && metadata) void client.readContent(metadata.pageId, true).catch(() => {});
    void client.readIndex(true).catch(() => {});
  }

  async function changeIndex(command: IndexMutation) {
    if (!pageIndex) throw new Error('Pages are still loading. Try again.');
    return client.change({ ...command, requestId: crypto.randomUUID(), indexVersion: pageIndex.version });
  }

  return {
    client, location, setLocation, pageIndex, pageId, metadata, revision, content, base, scopeKey, canManage,
    drafts, onDraftChange, retry, changeIndex, ready, archived, notFound, error,
    indexError: indexRead.error ?? migrationError, legacy: displayingFallback,
    legacyFallbackId: fallbackId, fallback,
  };
}

function windowHasLegacyComment() {
  return typeof window !== 'undefined' && /^#comment-\d+(?:-reply-\d+)?$/.test(window.location.hash);
}

export function workbenchPageScreens(snapshot: WorkbenchPageSnapshot | undefined, atlas: boolean) {
  const rawBoard = snapshot?.board && typeof snapshot.board === 'object' && !Array.isArray(snapshot.board)
    ? snapshot.board as Record<string, unknown>
    : undefined;
  const frameNames = rawBoard?.frameNames && typeof rawBoard.frameNames === 'object' && !Array.isArray(rawBoard.frameNames)
    ? rawBoard.frameNames as Record<string, unknown>
    : undefined;
  const rawScreens = snapshot?.screens ?? [];
  const hasNonBootstrapScreen = rawScreens.some(item => !isBootstrapEntryFile(item.file));
  const filteredRawScreens = hasNonBootstrapScreen
    ? rawScreens.filter(item => !isBootstrapEntryFile(item.file))
    : rawScreens;

  type ResolvedPageScreen = (typeof rawScreens)[number] & {
    key: string;
    label?: string;
    virtualScreen?: string;
  };

  const screens: ResolvedPageScreen[] = [];
  for (const item of filteredRawScreens) {
    const virtual = !atlas && !item.route ? discoverReactVirtualScreens(snapshot, item.file) : [];
    if (virtual.length > 0) {
      for (const vs of virtual) {
        screens.push({
          ...item,
          id: vs.id,
          key: vs.id,
          file: vs.file,
          label: vs.label,
          virtualScreen: vs.virtualScreen,
        });
      }
      continue;
    }
    screens.push({
      ...item,
      key: atlas && item.file === 'index.html' && item.id === 'index.html' ? 'home'
        : atlas && item.file === 'trail.html' && item.id === 'trail.html' ? 'guide' : item.id,
    });
  }

  const entry = screens.find(item => item.file === snapshot?.entryFile && !item.route)
    ?? screens.find(item => item.file === snapshot?.entryFile)
    ?? screens[0];
  const entryKey = entry?.key ?? snapshot?.entryFile ?? '';
  const resolve = (key: Screen) => screens.find(item => item.key === key);
  const virtualScreenIds = screens
    .map(item => item.virtualScreen)
    .filter((id): id is string => Boolean(id));
  return {
    screens, entryKey, virtualScreenIds,
    file: (key: Screen) => resolve(key)?.file ?? (key === entryKey ? snapshot?.entryFile ?? '' : ''),
    virtualScreen: (key: Screen) => resolve(key)?.virtualScreen,
    name: (key: Screen) => {
      const custom = frameNames?.[key] ?? (resolve(key)?.id ? frameNames?.[resolve(key)!.id] : undefined);
      if (typeof custom === 'string' && custom.trim()) return custom.trim();
      const resolved = resolve(key);
      if (resolved?.label) return resolved.label;
      return resolved?.route || screenName(atlas ? key : resolved?.file ?? key);
    },
    resolve,
  };
}

export function useLegacyPagePreviewBase(projectId: string | undefined, entry: string | null | undefined) {
  const [scope, setScope] = useState<{ projectId: string; entry: string; href: string }>();
  useEffect(() => {
    if (!projectId || !entry || !/\.html?$/i.test(entry)) return;
    let active = true;
    void fetchProjectPreviewBaseHref(projectId, entry).then(result => {
      if (!active || !result) return;
      const root = '../'.repeat(entry.split('/').length - 1) || './';
      setScope({ projectId, entry, href: new URL(root, result.href).href });
    });
    return () => { active = false; };
  }, [projectId, entry]);
  return scope && scope.projectId === projectId && scope.entry === entry ? scope.href : undefined;
}

export function renderPageScreen(snapshot: WorkbenchPageSnapshot | undefined, file: string, key: string, freeze = false, legacyBase?: string) {
  if (!snapshot || !Object.hasOwn(snapshot.files, file)) return '';
  if (key === 'home' || key === 'guide') {
    if (screenFile(key) === file) return renderScreen(snapshot.files, key, undefined, freeze);
  }
  const html = renderScreen(snapshot.files, file, legacyBase, freeze);
  if (typeof DOMParser === 'undefined' || !/\.html?$/i.test(file) || !/<link\b/i.test(html)) return html;
  const document = new DOMParser().parseFromString(html, 'text/html');
  let replaced = false;
  for (const link of document.querySelectorAll('link[rel="stylesheet"][href]')) {
    const base = 'https://page.invalid/';
    let filename: string;
    try {
      const url = new URL(link.getAttribute('href') ?? '', new URL(file, base));
      if (url.origin !== new URL(base).origin) continue;
      filename = decodeURIComponent(url.pathname.slice(1));
    } catch { continue; }
    const sheet = Object.hasOwn(snapshot.files, filename) ? snapshot.files[filename] : undefined;
    if (sheet === undefined) continue;
    const style = document.createElement('style');
    style.textContent = legacyBase
      ? rewriteInlinedCssAssetRefs(sheet, filename, null, path => new URL(path.split('/').map(encodeURIComponent).join('/'), legacyBase).href)
      : sheet;
    for (const attribute of ['media', 'title']) {
      const value = link.getAttribute(attribute);
      if (value !== null) style.setAttribute(attribute, value);
    }
    link.replaceWith(style);
    replaced = true;
  }
  return replaced ? '<!doctype html>' + document.documentElement.outerHTML : html;
}
