'use client';

import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { InfoIcon } from '@phosphor-icons/react/dist/ssr/Info';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { useEffect, useRef, useState } from 'react';
import styles from './system-toast.module.css';

export type SystemToastTone = 'success' | 'info' | 'error';

export interface SystemToastOptions {
  tone?: SystemToastTone;
  durationMs?: number;
}

interface ToastPayload {
  id: number;
  message: string;
  tone: SystemToastTone;
  durationMs: number;
}

type Listener = (toast: ToastPayload) => void;

const listeners = new Set<Listener>();
let nextToastId = 1;

export function showSystemToast(message: string, options?: SystemToastOptions): void {
  const trimmed = message.trim();
  if (!trimmed) return;
  const payload: ToastPayload = {
    id: nextToastId++,
    message: trimmed,
    tone: options?.tone ?? 'success',
    durationMs: options?.durationMs ?? 3200,
  };
  for (const listener of listeners) {
    listener(payload);
  }
}

export function SystemToastHost() {
  const [toast, setToast] = useState<ToastPayload | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [paused, setPaused] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onToast: Listener = (next) => {
      setLeaving(false);
      setToast(next);
    };
    listeners.add(onToast);
    return () => {
      listeners.delete(onToast);
    };
  }, []);

  useEffect(() => {
    const host = hostRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!host) return;
    if (toast) {
      try {
        if (typeof host.showPopover === 'function' && !host.matches(':popover-open')) {
          host.showPopover();
        }
      } catch {
        // Fallback to fixed z-index positioning when Popover API is unavailable.
      }
    } else {
      try {
        if (typeof host.hidePopover === 'function' && host.matches(':popover-open')) {
          host.hidePopover();
        }
      } catch {
        // Ignore popover close errors in non-supporting environments.
      }
    }
  }, [toast]);

  useEffect(() => {
    if (!toast || paused) return;
    const leaveDelay = Math.max(400, toast.durationMs - 180);
    const leaveTimer = window.setTimeout(() => setLeaving(true), leaveDelay);
    const clearTimer = window.setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
      setLeaving(false);
    }, toast.durationMs);
    return () => {
      window.clearTimeout(leaveTimer);
      window.clearTimeout(clearTimer);
    };
  }, [toast, paused]);

  return (
    <div
      ref={hostRef}
      popover="manual"
      className={styles.host}
      aria-live={toast?.tone === 'error' ? 'assertive' : 'polite'}
    >
      {toast && (
        <div
          key={toast.id}
          className={styles.toast}
          data-tone={toast.tone}
          data-leaving={leaving ? '' : undefined}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          onPointerEnter={() => setPaused(true)}
          onPointerLeave={() => setPaused(false)}
        >
          {toast.tone === 'error' ? (
            <WarningCircleIcon size={15} weight="fill" aria-hidden="true" className={styles.iconError} />
          ) : toast.tone === 'info' ? (
            <InfoIcon size={15} weight="fill" aria-hidden="true" className={styles.iconInfo} />
          ) : (
            <CheckCircleIcon size={15} weight="fill" aria-hidden="true" className={styles.iconSuccess} />
          )}
          <span className={styles.message}>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
