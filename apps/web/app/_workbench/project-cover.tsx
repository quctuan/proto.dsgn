'use client';

import { FileCodeIcon } from '@phosphor-icons/react/dist/ssr/FileCode';
import { useEffect, useRef, useState } from 'react';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { cloudRequest } from '../../src/runtime/workbench-cloud';
import type { Revision } from './version-history';
import styles from './cloud-entry.module.css';

const covers = new Map<string, string>();
let captureQueue = Promise.resolve();

async function captureCover(project: string, entry: string, signal: AbortSignal) {
  const snapshot = await cloudRequest<{ data: Revision[] | null }>('state', { project, collection: 'revisions' }, { signal });
  const files = snapshot.data?.at(-1)?.files;
  if (!files) return;
  return captureCoverFromFiles(files, entry, signal);
}

export async function captureCoverFromFiles(files: Record<string, string>, entry: string, signal: AbortSignal) {
  const isScreen = (path: string) => /\.(?:html?|[jt]sx)$/i.test(path);
  const isBootstrap = (path: string) => /(?:^|\/)main\.[jt]sx?$/i.test(path);
  const screen = files && (
    (files[entry] && isScreen(entry) && !isBootstrap(entry) ? entry : undefined)
    ?? (files['src/App.tsx'] ? 'src/App.tsx' : undefined)
    ?? (files['index.html'] ? 'index.html' : undefined)
    ?? Object.keys(files).find(path => isScreen(path) && !isBootstrap(path))
    ?? Object.keys(files).find(isScreen)
  );
  if (!files || !screen) return;

  let html = files[screen]!;
  if (/\.[jt]sx$/i.test(screen)) {
    const [{ bundlePreviewProject }, { getBrowserEsbuild }] = await Promise.all([
      import('@open-design/tailwind-ast-engine'),
      import('../../src/canvas-v2/esbuild-browser'),
    ]);
    const result = await bundlePreviewProject({
      files,
      entryFile: screen === 'src/App.tsx' && files['src/main.tsx'] ? 'src/main.tsx' : screen,
      globalCss: files['src/globals.css'],
      esbuild: await getBrowserEsbuild(),
      instrument: false,
    });
    if (!result.ok || !result.html) return;
    html = result.html;
  } else {
    // Static Workbench Preview disables authored HTML scripts. The export
    // bridge still needs permission to run inside the opaque capture frame.
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    // The capture frame is opaque, so a linked stylesheet would never load;
    // inline the project's own CSS (resolved relative to the screen file).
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
    parsed.querySelectorAll('script, meta[http-equiv="refresh" i]').forEach(node => node.remove());
    for (const element of parsed.querySelectorAll('*')) {
      for (const name of element.getAttributeNames()) {
        if (name.startsWith('on')) element.removeAttribute(name);
      }
    }
    html = '<!doctype html>' + parsed.documentElement.outerHTML;
  }

  const { exportArtifactImageDataUrl } = await import('../../src/runtime/exports');
  signal.throwIfAborted();
  const isReact = /\.[jt]sx$/i.test(screen);
  const { dataUrl } = await exportArtifactImageDataUrl(cloudPreviewDocument(html, true), {
    deck: false, viewport: { width: 1280, height: 640 }, timeoutMs: isReact ? 14_000 : 8_000,
  });
  if (!dataUrl.startsWith('data:image/png;base64,')) return;
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 320;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.drawImage(image, 0, 0, 640, 320);
  return canvas.toDataURL('image/jpeg', 0.84);
}

export function ProjectCover({ project, entry, updatedAt, userId, trashed = false }: {
  project: string; entry: string; updatedAt: string; userId: string; trashed?: boolean;
}) {
  const key = JSON.stringify([userId, project, entry, updatedAt]);
  const cover = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState(() => covers.get(key));

  useEffect(() => {
    if (!cover.current || covers.has(key) || trashed) return;
    const controller = new AbortController();
    const observe = new IntersectionObserver(entries => {
      if (!entries.some(item => item.isIntersecting)) return;
      observe.disconnect();
      captureQueue = captureQueue.then(async () => {
        if (controller.signal.aborted) return;
        const url = covers.get(key) ?? await captureCover(project, entry, controller.signal);
        if (url && !controller.signal.aborted) {
          covers.set(key, url);
          if (covers.size > 48) covers.delete(covers.keys().next().value!);
          setImage(url);
        }
      }).catch(() => { /* Keep the fallback when the default screen cannot be captured. */ });
    });
    observe.observe(cover.current);
    return () => { observe.disconnect(); controller.abort(); };
  }, [key, project, entry, trashed]);

  return <div ref={cover} className={styles.projectCover} aria-hidden="true">
    {image ? <img className={styles.projectCoverImage} src={image} alt="" decoding="async" /> : <FileCodeIcon size={28} weight="duotone" />}
  </div>;
}
