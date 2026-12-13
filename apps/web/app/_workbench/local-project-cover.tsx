'use client';

import { FileCodeIcon } from '@phosphor-icons/react/dist/ssr/FileCode';
import { useEffect, useRef, useState } from 'react';
import { projectCoverUrl, selectProjectFileCover } from '../../src/components/project-cover';
import { fetchProjectFiles, fetchProjectFileText } from '../../src/providers/registry';
import styles from './cloud-entry.module.css';
import { initialFiles, renderScreen } from './fixture';
import { captureCoverFromFiles } from './project-cover';

const covers = new Map<string, string>();
let captureQueue = Promise.resolve();

const TEXT_FILE_KINDS = new Set(['html', 'code', 'text']);
const MAX_TEXT_FILE_BYTES = 1_000_000;

export async function loadLocalFiles(projectId: string, signal?: AbortSignal): Promise<Record<string, string>> {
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

  useEffect(() => {
    if (!cover.current || covers.has(key) || trashed) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const controller = new AbortController();
    const observe = new IntersectionObserver((entries) => {
      if (!entries.some((item) => item.isIntersecting)) return;
      observe.disconnect();
      captureQueue = captureQueue.then(async () => {
        if (controller.signal.aborted) return;
        try {
          if (isSample) {
            const html = renderScreen(initialFiles, 'home');
            const url = await captureCoverFromFiles({ 'index.html': html }, 'index.html', controller.signal);
            if (url && !controller.signal.aborted) {
              covers.set(key, url);
              setImage(url);
            }
            return;
          }
          const list = await fetchProjectFiles(projectId, { signal: controller.signal });
          if (controller.signal.aborted) return;
          const selected = selectProjectFileCover(list);
          if ((selected?.kind === 'image' || selected?.kind === 'video') && selected) {
            setDirectSrc(projectCoverUrl(projectId, selected.name));
            return;
          }
          const files = await loadLocalFiles(projectId, controller.signal);
          if (controller.signal.aborted) return;
          const preferred = entryFile && files[entryFile] ? entryFile : (selected?.name ?? 'index.html');
          const url = await captureCoverFromFiles(files, preferred, controller.signal);
          if (url && !controller.signal.aborted) {
            if (covers.size > 48) covers.delete(covers.keys().next().value!);
            covers.set(key, url);
            setImage(url);
          }
        } catch {
          // Keep the fallback icon when the screen cannot be captured.
        }
      });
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
      ) : (
        <FileCodeIcon size={28} weight="duotone" />
      )}
    </div>
  );
}
