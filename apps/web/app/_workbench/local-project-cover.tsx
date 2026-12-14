'use client';

import { FileCodeIcon } from '@phosphor-icons/react/dist/ssr/FileCode';
import { useEffect, useRef, useState } from 'react';
import { projectCoverUrl, selectProjectFileCover } from '../../src/components/project-cover';
import { fetchProjectFiles, fetchProjectFileText } from '../../src/providers/registry';
import styles from './cloud-entry.module.css';
import { bundleScreen } from './bundle-screen';
import { initialFiles, renderScreen } from './fixture';
import { captureCoverFromFiles } from './project-cover';

const covers = new Map<string, string>();
const liveDocs = new Map<string, { html: string; react: boolean }>();
let captureQueue = Promise.resolve();

const TEXT_FILE_KINDS = new Set(['html', 'code', 'text']);
const MAX_TEXT_FILE_BYTES = 1_000_000;
const BOOTSTRAP_ENTRY_RE = /(?:^|\/)main\.[jt]sx?$/i;

interface PageIndexResponse {
  pageIndex?: {
    defaultPageId?: string | null;
    pages?: Array<{ pageId: string; archivedAt?: string | null; position?: number }>;
  };
}

interface PageContentResponse {
  revisions?: Array<{
    snapshot?: {
      entryFile?: string | null;
      files?: Record<string, string>;
    };
  }>;
}

function pickPreferredEntry(files: Record<string, string>, candidates: Array<string | undefined>): string | undefined {
  const isScreen = (path: string) => /\.(?:html?|[jt]sx)$/i.test(path);
  for (const candidate of candidates) {
    if (candidate && files[candidate] && isScreen(candidate) && !BOOTSTRAP_ENTRY_RE.test(candidate)) {
      return candidate;
    }
  }
  if (files['src/App.tsx']) return 'src/App.tsx';
  if (files['index.html']) return 'index.html';
  return Object.keys(files).find((path) => isScreen(path) && !BOOTSTRAP_ENTRY_RE.test(path))
    ?? Object.keys(files).find(isScreen);
}

function inlineHtmlForCover(files: Record<string, string>, screen: string): string {
  const html = files[screen] ?? '';
  if (typeof DOMParser === 'undefined') return html;
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const screenDir = screen.includes('/') ? screen.slice(0, screen.lastIndexOf('/') + 1) : '';
  for (const link of parsed.querySelectorAll('link[rel="stylesheet"][href]')) {
    const href = link.getAttribute('href') ?? '';
    if (/^(?:https?:|data:|blob:|\/\/)/i.test(href)) continue;
    const target = href.startsWith('/') ? href.slice(1) : screenDir + href;
    const sheet = files[decodeURIComponent(target.split(/[?#]/)[0]!)];
    if (sheet === undefined) continue;
    const style = parsed.createElement('style');
    style.textContent = sheet.replace(/<\/style/gi, '<\\/style');
    link.replaceWith(style);
  }
  parsed.querySelectorAll('script, meta[http-equiv="refresh" i]').forEach((node) => node.remove());
  return '<!doctype html>' + parsed.documentElement.outerHTML;
}

/**
 * Loads the latest saved Workbench Page snapshot files for a local project.
 */
export async function loadLatestPageSnapshot(
  projectId: string,
  signal?: AbortSignal,
): Promise<{ files: Record<string, string>; entryFile?: string } | null> {
  try {
    const indexResp = await fetch(`/api/workbench/pages?project=${encodeURIComponent(projectId)}`, {
      cache: 'no-store',
      signal,
    });
    if (!indexResp.ok) return null;
    const indexJson = (await indexResp.json()) as PageIndexResponse;
    const activePages = (indexJson.pageIndex?.pages ?? [])
      .filter((page) => !page.archivedAt)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const defaultId = indexJson.pageIndex?.defaultPageId ?? activePages[0]?.pageId;
    const candidateIds = Array.from(
      new Set([defaultId, ...activePages.map((page) => page.pageId)].filter((id): id is string => Boolean(id))),
    );

    for (const pageId of candidateIds) {
      if (signal?.aborted) return null;
      const contentResp = await fetch(
        `/api/workbench/pages?project=${encodeURIComponent(projectId)}&page=${encodeURIComponent(pageId)}`,
        { cache: 'no-store', signal },
      );
      if (!contentResp.ok) continue;
      const contentJson = (await contentResp.json()) as PageContentResponse;
      const latest = contentJson.revisions?.at(-1)?.snapshot;
      if (latest?.files && Object.keys(latest.files).length > 0) {
        return {
          files: latest.files,
          entryFile: latest.entryFile ?? undefined,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function loadLocalFiles(projectId: string, signal?: AbortSignal): Promise<Record<string, string>> {
  const pageSnapshot = await loadLatestPageSnapshot(projectId, signal);
  if (pageSnapshot && Object.keys(pageSnapshot.files).length > 0) {
    return pageSnapshot.files;
  }
  const list = await fetchProjectFiles(projectId, { signal });
  const textFiles = list.filter(
    (file) => TEXT_FILE_KINDS.has(file.kind) && file.size <= MAX_TEXT_FILE_BYTES,
  );
  const entries = await Promise.all(
    textFiles.map(async (file) => {
      const path = file.path ?? file.name;
      const content = await fetchProjectFileText(projectId, path, { signal });
      return content == null ? null : ([path, content] as const);
    }),
  );
  return Object.fromEntries(entries.filter((entry) => entry !== null));
}

export function LocalProjectCover({ projectId, entryFile, updatedAt, trashed = false, isSample = false }: {
  projectId: string;
  entryFile?: string;
  updatedAt: string;
  trashed?: boolean;
  isSample?: boolean;
}) {
  const key = JSON.stringify([isSample ? 'atlas-sample' : projectId, entryFile ?? null, isSample ? null : updatedAt]);
  const cover = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState(() => covers.get(key));
  const [directSrc, setDirectSrc] = useState<string>();
  const [liveDoc, setLiveDoc] = useState<{ html: string; react: boolean } | undefined>(() => liveDocs.get(key));

  useEffect(() => {
    const el = cover.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) el.style.setProperty('--cover-scale', String(entry.contentRect.width / 1280));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!cover.current || covers.has(key) || liveDocs.has(key) || trashed) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const controller = new AbortController();
    const observe = new IntersectionObserver((entries) => {
      if (!entries.some((item) => item.isIntersecting)) return;
      observe.disconnect();
      void (async () => {
        if (controller.signal.aborted) return;
        try {
          if (isSample) {
            const html = renderScreen(initialFiles, 'home');
            captureQueue = captureQueue.then(async () => {
              if (controller.signal.aborted) return;
              const url = await captureCoverFromFiles({ 'index.html': html }, 'index.html', controller.signal).catch(() => undefined);
              if (controller.signal.aborted) return;
              if (url) {
                covers.set(key, url);
                setImage(url);
              } else {
                const next = { html, react: false };
                liveDocs.set(key, next);
                setLiveDoc(next);
              }
            });
            return;
          }

          // 1. Prefer the latest saved Workbench Page snapshot so React & multi-page
          //    projects render their real current UI instead of the initial starter stub.
          let files: Record<string, string> | null = null;
          let preferred: string | undefined;
          const pageSnapshot = await loadLatestPageSnapshot(projectId, controller.signal);
          if (controller.signal.aborted) return;
          if (pageSnapshot && Object.keys(pageSnapshot.files).length > 0) {
            files = pageSnapshot.files;
            preferred = pickPreferredEntry(files, [pageSnapshot.entryFile, entryFile]);
          } else {
            const list = await fetchProjectFiles(projectId, { signal: controller.signal });
            if (controller.signal.aborted) return;
            const selected = selectProjectFileCover(list);
            if ((selected?.kind === 'image' || selected?.kind === 'video') && selected) {
              setDirectSrc(projectCoverUrl(projectId, selected.name));
              return;
            }
            const textFiles = list.filter(
              (file) => TEXT_FILE_KINDS.has(file.kind) && file.size <= MAX_TEXT_FILE_BYTES,
            );
            const fileEntries = await Promise.all(
              textFiles.map(async (file) => {
                const path = file.path ?? file.name;
                const content = await fetchProjectFileText(projectId, path, { signal: controller.signal });
                return content == null ? null : ([path, content] as const);
              }),
            );
            files = Object.fromEntries(fileEntries.filter((entry) => entry !== null));
            if (controller.signal.aborted) return;
            preferred = pickPreferredEntry(files, [entryFile, selected?.name]);
          }

          if (!files || !preferred) return;

          // React + Tailwind v4 projects bundle directly into a crisp scaled iframe
          // (~300ms) instead of timing out in the opaque screenshot capture queue.
          if (/\.[jt]sx$/i.test(preferred)) {
            const bundled = await bundleScreen(files, preferred);
            if (bundled && !controller.signal.aborted) {
              if (liveDocs.size > 48) liveDocs.delete(liveDocs.keys().next().value!);
              const next = { html: bundled, react: true };
              liveDocs.set(key, next);
              setLiveDoc(next);
            }
            return;
          }

          const htmlFiles = files;
          const htmlEntry = preferred;
          captureQueue = captureQueue.then(async () => {
            if (controller.signal.aborted) return;
            try {
              const url = await captureCoverFromFiles(htmlFiles, htmlEntry, controller.signal);
              if (url && !controller.signal.aborted) {
                if (covers.size > 48) covers.delete(covers.keys().next().value!);
                covers.set(key, url);
                setImage(url);
                return;
              }
            } catch {
              // Fall back to direct scaled HTML frame below.
            }
            if (!controller.signal.aborted) {
              const inlined = inlineHtmlForCover(htmlFiles, htmlEntry);
              if (inlined) {
                const next = { html: inlined, react: false };
                liveDocs.set(key, next);
                setLiveDoc(next);
              }
            }
          });
        } catch {
          // Keep the fallback icon when the screen cannot be rendered.
        }
      })();
    });
    observe.observe(cover.current);
    return () => {
      observe.disconnect();
      controller.abort();
    };
  }, [key, projectId, entryFile, trashed, isSample]);

  return (
    <div ref={cover} className={styles.projectCover} aria-hidden="true">
      {image ? (
        <img className={styles.projectCoverImage} src={image} alt="" decoding="async" />
      ) : directSrc ? (
        <img className={styles.projectCoverImage} src={directSrc} alt="" decoding="async" loading="lazy" />
      ) : liveDoc ? (
        <iframe
          className={styles.projectCoverFrame}
          title=""
          tabIndex={-1}
          loading="lazy"
          sandbox={liveDoc.react ? 'allow-scripts' : ''}
          srcDoc={liveDoc.html}
        />
      ) : (
        <FileCodeIcon size={28} weight="duotone" />
      )}
    </div>
  );
}
