'use client';

import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/ssr/ArrowSquareOut';
import { BroadcastIcon } from '@phosphor-icons/react/dist/ssr/Broadcast';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { CircleNotchIcon } from '@phosphor-icons/react/dist/ssr/CircleNotch';
import { CloudCheckIcon } from '@phosphor-icons/react/dist/ssr/CloudCheck';
import { CloudSlashIcon } from '@phosphor-icons/react/dist/ssr/CloudSlash';
import { CopyIcon } from '@phosphor-icons/react/dist/ssr/Copy';
import { ShareNetworkIcon } from '@phosphor-icons/react/dist/ssr/ShareNetwork';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import type { WorkbenchShareSession } from '@open-design/contracts';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from './arc/button';
import { bundlePreviewProject } from '@open-design/tailwind-ast-engine';
import { getBrowserEsbuild } from '../../src/canvas-v2/esbuild-browser';
import { cloudJson, cloudRequest, isDesktopWorkbench } from '../../src/runtime/workbench-cloud';
import {
  publishLocalShareSession,
  publishWorkbenchPagePreview,
  readLocalShareSession,
  readWorkbenchPagePreviewLink,
  revokeLocalShareSession,
  revokeWorkbenchPagePreview,
  toggleLocalShareLive,
  workbenchPagePreviewUrl,
  type WorkbenchPagePreviewLink,
} from './page-share';
import styles from './share-preview.module.css';

type ShareMode = 'cloud' | 'local';

type PreviewSelection = {
  mode: ShareMode;
  project: string;
  projectTitle: string;
  pageId?: string;
  revision: number;
  entry: string;
  files: Record<string, string>;
  previewHtml?: string;
  controller: AbortController;
};

function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

async function buildLocalShareHtml(
  entry: string,
  files: Record<string, string>,
  previewHtml?: string,
): Promise<{ html: string; react: boolean }> {
  const react = /\.[jt]sx$/i.test(entry);
  if (!react) {
    const html = files[entry] ?? previewHtml ?? '';
    if (!html) throw new Error('This screen could not be built. Fix the preview before sharing.');
    return { html, react: false };
  }
  const bundled = await bundlePreviewProject({
    files,
    entryFile: entry === 'src/App.tsx' && files['src/main.tsx'] ? 'src/main.tsx' : entry,
    ...(files['src/globals.css'] ? { globalCss: files['src/globals.css'] } : {}),
    esbuild: await getBrowserEsbuild(),
    instrument: false,
  });
  if (!bundled.ok || !bundled.html) {
    throw new Error('This screen could not be built. Fix the preview before publishing.');
  }
  return { html: bundled.html, react: true };
}

function relayBadgeLabel(session: WorkbenchShareSession): string {
  if (!session.liveEnabled) return 'Paused';
  if (session.relayState === 'live') {
    return session.viewerCount > 0 ? `Live · ${session.viewerCount}` : 'Live';
  }
  if (session.relayState === 'connecting') return 'Connecting…';
  if (session.relayState === 'error') return 'Local only';
  return 'Offline';
}

function cloudSnapshotLabel(session: WorkbenchShareSession): string {
  if (session.cloudSyncState === 'syncing') return 'Syncing…';
  if (session.cloudSyncState === 'synced') {
    const time = formatTimeShort(session.cloudSnapshotUpdatedAt);
    return time ? `Saved ${time}` : 'Saved';
  }
  if (session.cloudSyncState === 'unavailable') return 'Local only';
  if (session.cloudSyncState === 'error') return 'Sync failed';
  return 'Not synced';
}

export function SharePreview({
  project,
  projectTitle = 'Untitled prototype',
  pageId,
  revision,
  entry,
  disabled,
  files,
  previewHtml,
  mode = 'cloud',
  onClose,
}: {
  project: string;
  projectTitle?: string;
  revision: number;
  entry: string;
  disabled: boolean;
  files: Record<string, string>;
  previewHtml?: string;
  pageId?: string;
  mode?: ShareMode;
  onClose?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const selection = useRef<PreviewSelection | null>(null);
  const titleId = useId();
  const linkInputId = useId();

  const [openedRevision, setOpenedRevision] = useState(revision);
  const [share, setShare] = useState<WorkbenchPagePreviewLink | null>(null);
  const [localSession, setLocalSession] = useState<WorkbenchShareSession | null>(null);
  const [initialLoading, setInitialLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  // Keep a lightweight live status check for local mode so the header dot & auto-sync stay accurate.
  useEffect(() => {
    if (mode !== 'local' || !project) return;
    const controller = new AbortController();
    void readLocalShareSession(project, pageId, controller.signal)
      .then((session) => {
        if (!controller.signal.aborted) setLocalSession(session);
      })
      .catch(() => { /* ignore initial background probe errors */ });
    return () => controller.abort();
  }, [mode, project, pageId]);

  // Auto-push updated local builds while live sharing is active.
  const lastAutoSyncRef = useRef<string>('');
  useEffect(() => {
    if (mode !== 'local' || !localSession?.liveEnabled || !project || !entry || disabled) return;
    const syncKey = `${project}:${pageId ?? ''}:${revision}:${entry}`;
    if (localSession.revisionId === revision && localSession.entry === entry) {
      lastAutoSyncRef.current = syncKey;
      return;
    }
    if (lastAutoSyncRef.current === syncKey) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const built = await buildLocalShareHtml(entry, files, previewHtml);
          if (controller.signal.aborted) return;
          const next = await publishLocalShareSession({
            projectId: project,
            pageId: pageId ?? null,
            title: projectTitle,
            entry,
            revisionId: revision,
            html: built.html,
            react: built.react,
            liveEnabled: true,
          }, controller.signal);
          if (!controller.signal.aborted) {
            lastAutoSyncRef.current = syncKey;
            setLocalSession(next);
          }
        } catch {
          // Background auto-sync is best-effort; user can still manually sync in the Share dialog.
        }
      })();
    }, 650);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mode, localSession?.liveEnabled, localSession?.revisionId, localSession?.entry, project, projectTitle, pageId, revision, entry, files, previewHtml, disabled]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const open = useCallback(async () => {
    if (!dialog.current || selection.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    selection.current = { mode, project, projectTitle, pageId, revision, entry, files, previewHtml, controller };
    if (!dialog.current.open) {
      if (typeof dialog.current.showModal === 'function') dialog.current.showModal();
      else dialog.current.setAttribute('open', '');
      dialog.current.focus({ preventScroll: true });
    }
    setOpenedRevision(revision);
    setShare(null);
    setInitialLoading(true);
    setBusy(true);
    setCopied(false);
    setError('');
    setStatus('');
    try {
      if (mode === 'local') {
        const current = await readLocalShareSession(project, pageId, signal);
        if (!signal.aborted) setLocalSession(current);
      } else {
        const current = pageId
          ? await readWorkbenchPagePreviewLink(project, pageId, signal)
          : await cloudRequest<WorkbenchPagePreviewLink | null>('share', { project }, { signal });
        if (!signal.aborted) setShare(current);
      }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load the preview link.');
    } finally {
      if (!signal.aborted) {
        setInitialLoading(false);
        setBusy(false);
      }
    }
  }, [mode, project, projectTitle, pageId, revision, entry, files, previewHtml]);

  const clearSelection = useCallback(() => {
    selection.current?.controller.abort();
    selection.current = null;
  }, []);
  useEffect(() => clearSelection, [clearSelection]);

  const openedFromMenu = Boolean(onClose);
  useEffect(() => {
    if (openedFromMenu) void open();
  }, [openedFromMenu, open]);

  // Refresh live viewer count / relay state while the local Share dialog is open.
  useEffect(() => {
    if (mode !== 'local' || !dialog.current?.open || !localSession?.liveEnabled) return;
    const interval = window.setInterval(() => {
      const selected = selection.current;
      if (!selected || selected.mode !== 'local') return;
      void readLocalShareSession(selected.project, selected.pageId, selected.controller.signal)
        .then((next) => {
          if (!selected.controller.signal.aborted && next) setLocalSession(next);
        })
        .catch(() => {});
    }, 5_000);
    return () => window.clearInterval(interval);
  }, [mode, localSession?.liveEnabled]);

  async function publish() {
    const selected = selection.current;
    if (!selected || busy) return;
    const { mode: activeMode, project: targetProject, projectTitle: title, pageId: targetPageId, revision: targetRevision, entry: targetEntry, files: targetFiles, previewHtml: targetHtml, controller: { signal } } = selected;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (activeMode === 'local') {
        const built = await buildLocalShareHtml(targetEntry, targetFiles, targetHtml);
        signal.throwIfAborted();
        const next = await publishLocalShareSession({
          projectId: targetProject,
          pageId: targetPageId ?? null,
          title,
          entry: targetEntry,
          revisionId: targetRevision,
          html: built.html,
          react: built.react,
          liveEnabled: localSession?.liveEnabled ?? true,
        }, signal);
        if (signal.aborted) return;
        setLocalSession(next);
        setStatus(next.cloudSyncState === 'synced' ? 'Live link and cloud snapshot updated.' : 'Local preview link is ready.');
      } else {
        let html: string | undefined;
        if (!targetPageId && isDesktopWorkbench() && /\.[jt]sx$/i.test(targetEntry)) {
          const built = await buildLocalShareHtml(targetEntry, targetFiles, targetHtml);
          html = built.html;
        }
        signal.throwIfAborted();
        const result = targetPageId
          ? await publishWorkbenchPagePreview(targetProject, { pageId: targetPageId, revisionId: targetRevision }, targetEntry, signal)
          : await cloudRequest<{ token: string }>('share', { project: targetProject }, { ...cloudJson('POST', { revision: targetRevision, entry: targetEntry, html }), signal });
        if (signal.aborted) return;
        setShare({ token: result.token, revision_id: targetRevision });
        setStatus('Preview link is ready.');
      }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not publish this preview.');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  async function toggleLive() {
    const selected = selection.current;
    if (!selected || selected.mode !== 'local' || !localSession || busy) return;
    const nextEnabled = !localSession.liveEnabled;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const updated = await toggleLocalShareLive({
        projectId: selected.project,
        pageId: selected.pageId ?? null,
        liveEnabled: nextEnabled,
      }, selected.controller.signal);
      if (selected.controller.signal.aborted) return;
      setLocalSession(updated);
      setStatus(nextEnabled ? 'Live session resumed.' : 'Live session paused. Cloud snapshot stays available.');
    } catch (cause) {
      if (!selected.controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Could not update live sharing.');
      }
    } finally {
      if (!selected.controller.signal.aborted) setBusy(false);
    }
  }

  async function revoke() {
    const selected = selection.current;
    if (!selected || busy) return;
    const { mode: activeMode, project: targetProject, pageId: targetPageId, controller: { signal } } = selected;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (activeMode === 'local') {
        await revokeLocalShareSession(targetProject, targetPageId, signal);
        if (signal.aborted) return;
        setLocalSession(null);
        setStatus('Preview link revoked.');
      } else {
        if (targetPageId) await revokeWorkbenchPagePreview(targetProject, targetPageId, signal);
        else await cloudRequest('share', { project: targetProject }, { method: 'DELETE', signal });
        if (signal.aborted) return;
        setShare(null);
        setStatus('Preview link revoked.');
      }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not revoke this preview link.');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  const link = typeof window === 'undefined'
    ? ''
    : mode === 'local'
      ? localSession
        ? (localSession.cloudSyncState === 'synced' || localSession.relayState === 'live'
          ? localSession.shareUrl
          : new URL(localSession.localUrl, window.location.origin).href)
        : ''
      : share
        ? workbenchPagePreviewUrl(share.token)
        : '';

  const publishedRevision = mode === 'local' ? localSession?.revisionId : share?.revision_id;
  const triggerLive = mode === 'local' && Boolean(localSession?.liveEnabled && localSession.relayState === 'live');
  const primaryLabel = busy
    ? 'Working…'
    : mode === 'local' && localSession
      ? `Sync v${openedRevision}`
      : `Publish v${openedRevision}`;

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setStatus('Preview link copied.');
    } catch {
      setStatus('Select and copy the preview link.');
    }
  }

  return <>
    {!onClose && (
      <Button
        ref={trigger}
        variant="secondary"
        size="sm"
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        className={styles.trigger}
        onClick={() => void open()}
      >
        <ShareNetworkIcon aria-hidden="true" />
        <span className={styles.triggerLabel}>Share</span>
        {triggerLive && <span className={styles.triggerLiveDot} aria-hidden="true" />}
      </Button>
    )}
    <dialog
      ref={dialog}
      tabIndex={-1}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
      }}
      onClose={() => {
        clearSelection();
        setCopied(false);
        trigger.current?.focus({ preventScroll: true });
        onClose?.();
      }}
    >
      <header className={styles.dialogHeader}>
        <div className={styles.dialogTitleGroup}>
          <ShareNetworkIcon size={17} className={styles.dialogTitleIcon} aria-hidden="true" />
          <h2 id={titleId}>Share preview</h2>
          <span className={styles.versionPill}>v{openedRevision}</span>
        </div>
        <button
          type="button"
          className={styles.closeButton}
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          <XIcon size={15} aria-hidden="true" />
        </button>
      </header>

      <div className={styles.body}>
        {initialLoading && (
          <div className={styles.skeletonCard} aria-hidden="true">
            <div className={`${styles.skeletonLine} ${styles.skeletonLineShort}`} />
            <div className={styles.skeletonLine} />
          </div>
        )}

        {!initialLoading && !link && (
          <div className={styles.sectionCard}>
            <div className={styles.settingRow}>
              <span className={styles.settingLabelGroup}>
                <BroadcastIcon size={16} aria-hidden="true" />
                <span>Live session</span>
              </span>
              <span className={styles.statusBadge}>
                <span className={styles.statusDot} data-state="offline" aria-hidden="true" />
                <span>Not shared</span>
              </span>
            </div>
            <div className={styles.divider} role="separator" />
            <div className={styles.metaRow}>
              <span>Target</span>
              <span className={styles.metaValue}>v{openedRevision} · {entry}</span>
            </div>
          </div>
        )}

        {!initialLoading && mode === 'local' && localSession && (
          <div className={styles.sectionCard}>
            <div className={styles.settingRow}>
              <span className={styles.settingLabelGroup}>
                <BroadcastIcon size={16} aria-hidden="true" />
                <span>Live session</span>
              </span>
              <div className={styles.dialogTitleGroup}>
                <span className={styles.statusBadge}>
                  <span
                    className={styles.statusDot}
                    data-state={localSession.liveEnabled ? localSession.relayState : 'offline'}
                    aria-hidden="true"
                  />
                  <span>{relayBadgeLabel(localSession)}</span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={localSession.liveEnabled}
                  aria-label="Live session"
                  className={styles.switch}
                  disabled={busy}
                  onClick={() => void toggleLive()}
                >
                  <span className={styles.switchThumb} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className={styles.divider} role="separator" />
            <div className={styles.metaRow}>
              <span>Cloud fallback</span>
              <span className={styles.metaValue} title={localSession.cloudSyncError ?? undefined}>
                {localSession.cloudSyncState === 'synced' ? (
                  <CloudCheckIcon size={14} aria-hidden="true" />
                ) : localSession.cloudSyncState === 'syncing' ? (
                  <CircleNotchIcon size={14} className={styles.spin} aria-hidden="true" />
                ) : (
                  <CloudSlashIcon size={14} aria-hidden="true" />
                )}
                <span>{cloudSnapshotLabel(localSession)}</span>
              </span>
            </div>
          </div>
        )}

        {!initialLoading && link && (
          <div className={styles.linkSection}>
            <div className={styles.linkHeader}>
              <label htmlFor={linkInputId} className={styles.fieldLabel}>
                Published preview · v{publishedRevision}
              </label>
            </div>
            <div className={styles.linkRow}>
              <input
                id={linkInputId}
                className={styles.linkInput}
                readOnly
                value={link}
                onFocus={(event) => event.currentTarget.select()}
              />
              <button
                type="button"
                className={styles.iconAction}
                onClick={() => void copy()}
              >
                {copied ? <CheckIcon size={14} weight="bold" aria-hidden="true" /> : <CopyIcon size={14} aria-hidden="true" />}
                <span>{copied ? 'Copied' : 'Copy link'}</span>
              </button>
              <a
                href={link}
                target="_blank"
                rel="noreferrer"
                className={styles.iconOnlyAction}
                aria-label="Open preview link"
                title="Open preview"
              >
                <ArrowSquareOutIcon size={15} aria-hidden="true" />
              </a>
            </div>
          </div>
        )}

        {error && <p className={styles.alertBox} role="alert">{error}</p>}
        <p className={styles.statusText} role="status">{status}</p>
      </div>

      <footer className={styles.footer}>
        <div className={styles.footerStart}>
          {link && (
            <button
              type="button"
              className={styles.revokeButton}
              disabled={busy}
              onClick={() => void revoke()}
            >
              <TrashIcon size={14} aria-hidden="true" />
              <span>Revoke link</span>
            </button>
          )}
        </div>
        <div className={styles.footerEnd}>
          <button
            type="button"
            className={styles.primaryButton}
            disabled={busy}
            onClick={() => void publish()}
          >
            {busy && <CircleNotchIcon size={14} className={styles.spin} aria-hidden="true" />}
            <span>{primaryLabel}</span>
          </button>
        </div>
      </footer>
    </dialog>
  </>;
}
