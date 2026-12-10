'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './arc/button';
import { bundlePreviewProject } from '@open-design/tailwind-ast-engine';
import { getBrowserEsbuild } from '../../src/canvas-v2/esbuild-browser';
import { cloudJson, cloudRequest, isDesktopWorkbench } from '../../src/runtime/workbench-cloud';
import {
  publishWorkbenchPagePreview, readWorkbenchPagePreviewLink, revokeWorkbenchPagePreview,
  workbenchPagePreviewUrl, type WorkbenchPagePreviewLink,
} from './page-share';
import styles from './cloud-entry.module.css';
import shell from './workbench.module.css';

type PreviewSelection = {
  project: string;
  pageId?: string;
  revision: number;
  entry: string;
  files: Record<string, string>;
  controller: AbortController;
};

export function SharePreview({ project, pageId, revision, entry, disabled, files, onClose }: {
  project: string; revision: number; entry: string; disabled: boolean; files: Record<string, string>;
  pageId?: string;
  onClose?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const selection = useRef<PreviewSelection | null>(null);
  const [openedRevision, setOpenedRevision] = useState(revision);
  const [share, setShare] = useState<WorkbenchPagePreviewLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const open = useCallback(async () => {
    if (!dialog.current || selection.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    selection.current = { project, pageId, revision, entry, files, controller };
    if (!dialog.current.open) dialog.current.showModal();
    setOpenedRevision(revision);
    setShare(null);
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const current = pageId ? await readWorkbenchPagePreviewLink(project, pageId, signal)
        : await cloudRequest<WorkbenchPagePreviewLink | null>('share', { project }, { signal });
      if (!signal.aborted) setShare(current);
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load the preview link.');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }, [project, pageId, revision, entry, files]);

  const clearSelection = useCallback(() => {
    selection.current?.controller.abort();
    selection.current = null;
  }, []);
  useEffect(() => clearSelection, [clearSelection]);

  const openedFromMenu = Boolean(onClose);
  useEffect(() => {
    if (openedFromMenu) void open();
  }, [openedFromMenu, open]);

  async function publish() {
    const selected = selection.current;
    if (!selected || busy) return;
    const { project, pageId, revision, entry, files, controller: { signal } } = selected;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      let html: string | undefined;
      if (!pageId && isDesktopWorkbench() && /\.[jt]sx$/i.test(entry)) {
        const preview = await bundlePreviewProject({
          files,
          entryFile: entry === 'src/App.tsx' && files['src/main.tsx'] ? 'src/main.tsx' : entry,
          ...(files['src/globals.css'] ? { globalCss: files['src/globals.css'] } : {}),
          esbuild: await getBrowserEsbuild(),
          instrument: false,
        });
        if (!preview.ok || !preview.html) throw new Error('This screen could not be built. Fix the preview before publishing.');
        html = preview.html;
      }
      signal.throwIfAborted();
      const result = pageId ? await publishWorkbenchPagePreview(project, { pageId, revisionId: revision }, entry, signal)
        : await cloudRequest<{ token: string }>('share', { project }, { ...cloudJson('POST', { revision, entry, html }), signal });
      if (signal.aborted) return;
      setShare({ token: result.token, revision_id: revision });
      setStatus('Preview link is ready.');
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not publish this preview.');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  async function revoke() {
    const selected = selection.current;
    if (!selected || busy) return;
    const { project, pageId, controller: { signal } } = selected;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (pageId) await revokeWorkbenchPagePreview(project, pageId, signal);
      else await cloudRequest('share', { project }, { method: 'DELETE', signal });
      if (signal.aborted) return;
      setShare(null);
      setStatus('Preview link revoked.');
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not revoke this preview link.');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  const link = share && typeof window !== 'undefined'
    ? workbenchPagePreviewUrl(share.token) : '';

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setStatus('Preview link copied.');
    } catch {
      setStatus('Select and copy the preview link.');
    }
  }

  return <>
    {!onClose && <Button ref={trigger} variant="secondary" disabled={disabled} aria-haspopup="dialog" className={shell.button} onClick={() => void open()}>Share</Button>}
    <dialog ref={dialog} className={styles.shareDialog} aria-label="Share preview" onClose={() => { clearSelection(); trigger.current?.focus(); onClose?.(); }}>
      <h2>Share preview</h2>
      <p>Anyone with the link can view the published screen. Publishing another version or screen replaces the previous link.</p>
      {link && <div className={styles.form}>
        <label htmlFor="cloud-preview-link">Published preview · v{share?.revision_id}</label>
        <div className={styles.shareLink}>
          <input id="cloud-preview-link" className={styles.input} readOnly value={link} onFocus={event => event.currentTarget.select()} />
          <button type="button" className={styles.ghostCta} onClick={() => void copy()}>Copy link</button>
        </div>
      </div>}
      {error && <p role="alert">{error}</p>}
      <p role="status">{status}</p>
      <div className={styles.shareActions}>
        <button type="button" className={styles.primaryCta} disabled={busy} onClick={() => void publish()}>{busy ? 'Working…' : `Publish v${openedRevision}`}</button>
        {link && <button type="button" className={styles.ghostCta} disabled={busy} onClick={() => void revoke()}>Revoke link</button>}
        <button type="button" className={styles.ghostCta} onClick={() => dialog.current?.close()}>Close</button>
      </div>
    </dialog>
  </>;
}
