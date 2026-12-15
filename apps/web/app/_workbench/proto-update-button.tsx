'use client';

import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowsClockwise';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/ssr/DownloadSimple';
import { useCallback, useEffect, useRef, useState } from 'react';
import { showSystemToast } from './system-toast';
import styles from './proto-update-button.module.css';

interface LocalUpdateStatus {
  supported: boolean;
  state: 'idle' | 'updating' | 'done' | 'error';
  currentCommit: string | null;
  remoteCommit: string | null;
  updateAvailable: boolean;
  message?: string;
}

export function ProtoUpdateButton() {
  const [status, setStatus] = useState<LocalUpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState(false);
  const beforeCommitRef = useRef<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchStatus = useCallback(async (refresh = false): Promise<LocalUpdateStatus | null> => {
    try {
      const resp = await fetch(`/api/workbench/local-update/status${refresh ? '?refresh=1' : ''}`, {
        cache: 'no-store',
      });
      if (!resp.ok) return null;
      return (await resp.json()) as LocalUpdateStatus;
    } catch {
      return null;
    }
  }, []);

  const beginPolling = useCallback(() => {
    stopPolling();
    pollTimerRef.current = window.setInterval(() => {
      void fetchStatus(false).then((next) => {
        if (!next) return; // Brief disconnect while the local daemon restarts.
        setStatus(next);
        const switchedCommit = Boolean(
          beforeCommitRef.current
          && next.currentCommit
          && next.currentCommit !== beforeCommitRef.current
          && next.state !== 'updating',
        );
        if (next.state === 'done' || switchedCommit) {
          stopPolling();
          setUpdating(false);
          showSystemToast(next.message || 'Proto updated! Reloading…', { tone: 'success' });
          window.setTimeout(() => window.location.reload(), 900);
        } else if (next.state === 'error') {
          stopPolling();
          setUpdating(false);
          showSystemToast(next.message || 'Update failed.', { tone: 'error' });
        }
      });
    }, 2500);
  }, [fetchStatus, stopPolling]);

  useEffect(() => {
    let cancelled = false;
    void fetchStatus(false).then((initial) => {
      if (cancelled || !initial) return;
      setStatus(initial);
      if (initial.state === 'updating') {
        beforeCommitRef.current = initial.currentCommit;
        setUpdating(true);
        beginPolling();
      }
    });
    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [fetchStatus, beginPolling, stopPolling]);

  if (!status?.supported) return null;

  const handleClick = async () => {
    if (updating || checking) return;
    if (!status.updateAvailable) {
      setChecking(true);
      const next = await fetchStatus(true);
      setChecking(false);
      if (!next) {
        showSystemToast('Could not check for updates.', { tone: 'error' });
        return;
      }
      setStatus(next);
      if (next.updateAvailable) {
        showSystemToast(`New version available (${next.remoteCommit}). Click Update Proto to install.`, { tone: 'info' });
      } else {
        showSystemToast(`Proto is up to date (${next.currentCommit ?? 'latest'}).`, { tone: 'info' });
      }
      return;
    }

    beforeCommitRef.current = status.currentCommit;
    setUpdating(true);
    try {
      const resp = await fetch('/api/workbench/local-update/start', { method: 'POST' });
      const data = (await resp.json().catch(() => null)) as { ok?: boolean; error?: string; status?: LocalUpdateStatus } | null;
      if (!resp.ok || !data?.ok) {
        setUpdating(false);
        showSystemToast(data?.error || 'Could not start Proto update.', { tone: 'error' });
        return;
      }
      if (data.status) setStatus(data.status);
      showSystemToast('Updating Proto… This page will reload automatically when ready.', { tone: 'info' });
      beginPolling();
    } catch {
      setUpdating(false);
      showSystemToast('Could not reach local daemon to start update.', { tone: 'error' });
    }
  };

  if (updating) {
    return (
      <button
        type="button"
        className={styles.button}
        disabled
        title={status.message || 'Updating Proto…'}
        aria-label="Updating Proto"
      >
        <ArrowsClockwiseIcon size={14} aria-hidden="true" className={styles.spinning} />
        <span>Updating…</span>
      </button>
    );
  }

  if (status.updateAvailable) {
    return (
      <button
        type="button"
        className={`${styles.button} ${styles.available}`}
        onClick={() => void handleClick()}
        title={`Update Proto (${status.currentCommit ?? 'local'} → ${status.remoteCommit ?? 'latest'})`}
      >
        <span className={styles.dot} aria-hidden="true" />
        <DownloadSimpleIcon size={14} aria-hidden="true" />
        <span>Update Proto</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`${styles.button} ${styles.iconOnly}`}
      disabled={checking}
      onClick={() => void handleClick()}
      aria-label="Check for Proto updates"
      title={`Proto is up to date (${status.currentCommit ?? 'local'}). Click to check for updates.`}
    >
      <ArrowsClockwiseIcon size={15} aria-hidden="true" className={checking ? styles.spinning : undefined} />
    </button>
  );
}
