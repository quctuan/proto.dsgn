'use client';

import { useRef, useState } from 'react';
import { Button } from './arc/button';
import { bundlePreviewProject } from '@open-design/tailwind-ast-engine';
import { getBrowserEsbuild } from '../../src/canvas-v2/esbuild-browser';
import { cloudJson, cloudRequest, isDesktopWorkbench, protoCloudOrigin } from '../../src/runtime/workbench-cloud';
import styles from './cloud-entry.module.css';
import shell from './workbench.module.css';

type Share = { token: string; revision_id: number };

export function SharePreview({ project, revision, entry, disabled, files }: {
  project: string; revision: number; entry: string; disabled: boolean; files: Record<string, string>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [share, setShare] = useState<Share | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const params = { project };

  async function open() {
    dialog.current?.showModal();
    setBusy(true);
    setError('');
    setStatus('');
    try { setShare(await cloudRequest<Share | null>('share', params)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load the preview link.'); }
    finally { setBusy(false); }
  }

  async function publish() {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      let html: string | undefined;
      if (isDesktopWorkbench() && /\.[jt]sx$/i.test(entry)) {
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
      const result = await cloudRequest<{ token: string }>('share', params, cloudJson('POST', { revision, entry, html }));
      setShare({ token: result.token, revision_id: revision });
      setStatus('Preview link is ready.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not publish this preview.'); }
    finally { setBusy(false); }
  }

  async function revoke() {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await cloudRequest('share', params, { method: 'DELETE' });
      setShare(null);
      setStatus('Preview link revoked.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not revoke this preview link.'); }
    finally { setBusy(false); }
  }

  const link = share && typeof window !== 'undefined'
    ? new URL('/#share=' + encodeURIComponent(share.token), isDesktopWorkbench() ? protoCloudOrigin : window.location.origin).href : '';

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setStatus('Preview link copied.');
    } catch {
      setStatus('Select and copy the preview link.');
    }
  }

  return <>
    <Button ref={trigger} variant="secondary" disabled={disabled} aria-haspopup="dialog" className={shell.button} onClick={() => void open()}>Share</Button>
    <dialog ref={dialog} className={styles.shareDialog} aria-label="Share preview" onClose={() => trigger.current?.focus()}>
      <h2>Share preview</h2>
      <p>Anyone with the link can view the published screen. Publishing another version or screen replaces the previous link.</p>
      {link && <div className={styles.form}>
        <label htmlFor="cloud-preview-link">Published preview · v{share?.revision_id}</label>
        <div className={styles.shareLink}>
          <input id="cloud-preview-link" readOnly value={link} onFocus={event => event.currentTarget.select()} />
          <Button type="button" onClick={() => void copy()}>Copy link</Button>
        </div>
      </div>}
      {error && <p role="alert">{error}</p>}
      <p role="status">{status}</p>
      <div className={styles.shareActions}>
        <Button type="button" disabled={busy} onClick={() => void publish()}>{busy ? 'Working…' : `Publish v${revision}`}</Button>
        {link && <Button type="button" variant="ghost" disabled={busy} onClick={() => void revoke()}>Revoke link</Button>}
        <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>Close</Button>
      </div>
    </dialog>
  </>;
}
