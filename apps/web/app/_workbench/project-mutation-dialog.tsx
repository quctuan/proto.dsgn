'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { WorkbenchProjectMutation, WorkbenchProjectSummary } from '@open-design/contracts';
import styles from './cloud-entry.module.css';

export function ProjectMutationDialog({ operation, project, onClose, onSubmit }: {
  operation: 'rename' | 'delete';
  project: WorkbenchProjectSummary;
  onClose: () => void;
  onSubmit: (mutation: WorkbenchProjectMutation) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const initialFocus = useRef<HTMLElement | null>(null);
  const [title, setTitle] = useState(project.title);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const errorId = useId();
  const descriptionId = useId();
  const deleting = operation === 'delete';

  useEffect(() => {
    dialog.current?.showModal();
    initialFocus.current?.focus();
    if (initialFocus.current instanceof HTMLInputElement) initialFocus.current.select();
  }, []);

  return <dialog ref={dialog} className={styles.shareDialog} role={deleting ? 'alertdialog' : undefined}
    aria-labelledby={titleId} aria-describedby={deleting ? descriptionId : undefined} onClose={onClose}
    onCancel={event => { if (busy) event.preventDefault(); }}>
    <h2 id={titleId}>{deleting ? 'Permanently delete project?' : 'Rename project'}</h2>
    {deleting && <p id={descriptionId}>{project.title} will be deleted from this workspace, including its saved versions and shared preview.</p>}
    <form className={styles.projectMutationForm} onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setError('');
      setBusy(true);
      try {
        await onSubmit(deleting ? { operation: 'delete' } : { operation: 'rename', title: title.trim() });
        dialog.current?.close();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not update the project. Try again.');
      } finally { setBusy(false); }
    }}>
      {!deleting && <label className={styles.fieldLabel}>Project name
        <input ref={node => { initialFocus.current = node; }} className={styles.input} value={title} required maxLength={100}
          disabled={busy} onChange={event => setTitle(event.target.value)} aria-describedby={error ? errorId : undefined} />
      </label>}
      {error && <p id={errorId} role="alert" className={styles.alertBox}>{error}</p>}
      <div className={styles.shareActions}>
        <button ref={deleting ? node => { initialFocus.current = node; } : undefined} type="button"
          className={styles.ghostCta} disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit" className={deleting ? styles.projectDangerButton : styles.primaryCta}
          disabled={busy || (!deleting && !title.trim())}>
          {deleting ? 'Permanently delete' : 'Rename'}
        </button>
      </div>
    </form>
  </dialog>;
}
