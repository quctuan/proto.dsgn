'use client';

import { ArrowClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { CopyIcon } from '@phosphor-icons/react/dist/ssr/Copy';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import {
  WORKBENCH_SHARE_EVENTS,
  workbenchShareChannelTopic,
  type WorkbenchShareBroadcastSnapshot,
  type WorkbenchSharePreviewPayload,
} from '@open-design/contracts';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProtoWordmark } from '../../src/components/ProtoBrand';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { PREVIEW_NAVIGATION_ACK_MESSAGE_TYPE, PREVIEW_NAVIGATION_MESSAGE_TYPE } from '@open-design/contracts/runtime/preview-guards';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { cloudConnection, cloudEndpoint, cloudError, cloudWorkbenchEnabled } from '../../src/runtime/workbench-cloud';
import styles from './share-preview.module.css';

interface ViewerState {
  title: string;
  html: string;
  react: boolean;
  revisionId?: number;
  updatedAt?: string;
  mode?: 'live-share' | 'snapshot';
}

type HostState = 'checking' | 'live' | 'offline' | 'revoked';

function formatUpdatedAt(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

async function fetchPreviewSnapshot(token: string, signal?: AbortSignal): Promise<WorkbenchSharePreviewPayload> {
  // In local mode, check the local daemon snapshot first so offline/local previews work immediately.
  if (!cloudWorkbenchEnabled) {
    const localResponse = await fetch(`/api/workbench/share-preview/${encodeURIComponent(token)}`, {
      cache: 'no-store',
      signal,
    }).catch(() => null);
    if (localResponse?.ok) {
      return await localResponse.json() as WorkbenchSharePreviewPayload;
    }
  }
  const response = await fetch(cloudEndpoint('preview', { token }), { cache: 'no-store', signal });
  if (!response.ok) throw await cloudError(response);
  return await response.json() as WorkbenchSharePreviewPayload;
}

export function SharedPreviewViewer({ token }: { token: string }) {
  const [state, setState] = useState<ViewerState>();
  const [hostState, setHostState] = useState<HostState>('checking');
  const [error, setError] = useState('');
  const viewerKeyRef = useRef<string>(`viewer-${Math.random().toString(36).slice(2, 10)}`);
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  // A shared snapshot is a single document: inter-screen navigation cannot
  // be honored here. Ack with handled:false so the in-document navigation
  // bridge falls back to native behavior instead of swallowing the click.
  useEffect(() => {
    function onNavigationMessage(event: MessageEvent) {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { type?: unknown; id?: unknown } | null;
      if (!data || data.type !== PREVIEW_NAVIGATION_MESSAGE_TYPE) return;
      if (typeof data.id === 'number') {
        frameRef.current?.contentWindow?.postMessage(
          { type: PREVIEW_NAVIGATION_ACK_MESSAGE_TYPE, id: data.id, handled: false },
          '*',
        );
      }
    }
    window.addEventListener('message', onNavigationMessage);
    return () => window.removeEventListener('message', onNavigationMessage);
  }, []);

  const applySnapshot = useCallback((preview: WorkbenchSharePreviewPayload) => {
    setState({
      title: preview.title,
      html: cloudPreviewDocument(preview.html, preview.react),
      react: preview.react,
      revisionId: preview.revisionId,
      updatedAt: preview.updatedAt,
      mode: preview.mode,
    });
  }, []);

  const refreshFromServer = useCallback(async (signal?: AbortSignal) => {
    const preview = await fetchPreviewSnapshot(token, signal);
    if (!signal?.aborted) {
      applySnapshot(preview);
      setError('');
      if (preview.hostOnline) setHostState('live');
      else if (preview.mode !== 'live-share') setHostState('offline');
    }
  }, [token, applySnapshot]);

  useEffect(() => {
    const controller = new AbortController();
    void refreshFromServer(controller.signal).catch((cause) => {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Preview not found.');
      }
    });
    return () => controller.abort();
  }, [refreshFromServer]);

  useEffect(() => {
    let disposed = false;
    let channel: RealtimeChannel | null = null;

    void cloudConnection()
      .then(({ auth }) => {
        if (disposed) return;
        const ch = auth.channel(workbenchShareChannelTopic(token), {
          config: {
            broadcast: { self: false, ack: false },
            presence: { key: viewerKeyRef.current },
          },
        });
        channel = ch;

        const syncHostPresence = () => {
          if (disposed) return;
          const presence = ch.presenceState();
          const hostPresent = Boolean(presence.host && presence.host.length > 0);
          setHostState((current) => (current === 'revoked' ? 'revoked' : hostPresent ? 'live' : 'offline'));
        };

        ch.on('presence', { event: 'sync' }, syncHostPresence);
        ch.on('presence', { event: 'join' }, syncHostPresence);
        ch.on('presence', { event: 'leave' }, syncHostPresence);

        ch.on('broadcast', { event: WORKBENCH_SHARE_EVENTS.snapshot }, ({ payload }) => {
          if (disposed || !payload || typeof payload !== 'object') return;
          const next = payload as Partial<WorkbenchShareBroadcastSnapshot>;
          setHostState('live');
          if (typeof next.html === 'string' && next.html.length > 0 && typeof next.title === 'string' && typeof next.react === 'boolean') {
            applySnapshot({
              title: next.title,
              html: next.html,
              react: next.react,
              revisionId: next.revisionId,
              entry: next.entry,
              hash: next.hash,
              updatedAt: next.updatedAt,
              mode: 'live-share',
              hostOnline: true,
            });
            setError('');
            return;
          }
          if (next.fetchRequired) {
            void refreshFromServer().catch(() => {});
          }
        });

        ch.on('broadcast', { event: WORKBENCH_SHARE_EVENTS.hostOffline }, () => {
          if (!disposed) setHostState((current) => (current === 'revoked' ? 'revoked' : 'offline'));
        });

        ch.on('broadcast', { event: WORKBENCH_SHARE_EVENTS.revoked }, () => {
          if (!disposed) {
            setHostState('revoked');
            setState(undefined);
            setError('This preview link was revoked.');
          }
        });

        ch.subscribe((status) => {
          if (status !== 'SUBSCRIBED' || disposed) return;
          void ch.track({ role: 'viewer', joinedAt: new Date().toISOString() });
          void ch.send({
            type: 'broadcast',
            event: WORKBENCH_SHARE_EVENTS.requestSnapshot,
            payload: { token },
          });
          syncHostPresence();
        });
      })
      .catch(() => {
        if (!disposed) setHostState((current) => (current === 'checking' ? 'offline' : current));
      });

    return () => {
      disposed = true;
      const ch = channel;
      channel = null;
      if (ch) void ch.unsubscribe();
    };
  }, [token, applySnapshot, refreshFromServer]);

  if (!state) {
    return (
      <main className={styles.viewerShell}>
        <header className={styles.viewerHeader}>
          {cloudWorkbenchEnabled ? (
            <span className={styles.viewerBrand}>
              <ProtoWordmark size={18} fontSize={15} />
            </span>
          ) : (
            <a href="/" aria-label="proto.dsgn" className={styles.viewerBrand}>
              <ProtoWordmark size={18} fontSize={15} />
            </a>
          )}
        </header>
        {error ? (
          <div className={styles.viewerEmpty}>
            <p className={styles.alertBox} role="alert">{error}</p>
            {hostState !== 'revoked' && (
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => {
                  setError('');
                  void refreshFromServer().catch((cause) => {
                    setError(cause instanceof Error ? cause.message : 'Preview not found.');
                  });
                }}
              >
                <ArrowClockwiseIcon size={14} aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
          </div>
        ) : (
          <ProtoLoadingOverlay variant="fullscreen" label="Loading preview…" />
        )}
      </main>
    );
  }

  const savedAt = formatUpdatedAt(state.updatedAt);
  const badgeLabel = hostState === 'live'
    ? 'Live'
    : savedAt
      ? `Offline · Last updated ${savedAt}`
      : 'Snapshot';

  return (
    <main className={styles.viewerShell}>
      <header className={styles.viewerHeader}>
        <div className={styles.viewerLeft}>
          {cloudWorkbenchEnabled ? (
            <span className={styles.viewerBrand}>
              <ProtoWordmark size={18} fontSize={15} />
            </span>
          ) : (
            <a href="/" aria-label="proto.dsgn" className={styles.viewerBrand}>
              <ProtoWordmark size={18} fontSize={15} />
            </a>
          )}
          <span className={styles.viewerSlash} aria-hidden="true">/</span>
          <h1 className={styles.viewerTitle}>{state.title}</h1>
          {typeof state.revisionId === 'number' && (
            <span className={styles.versionPill}>v{state.revisionId}</span>
          )}
        </div>
        <div className={styles.viewerRight}>
          <span className={styles.statusBadge} role="status">
            <span
              className={styles.statusDot}
              data-state={hostState === 'live' ? 'live' : 'offline'}
              aria-hidden="true"
            />
            <span>{badgeLabel}</span>
          </span>
        </div>
      </header>
      <iframe
        ref={frameRef}
        title={state.title}
        srcDoc={state.html}
        className={styles.viewerFrame}
        sandbox={state.react ? 'allow-scripts' : ''}
        referrerPolicy="no-referrer"
      />
    </main>
  );
}

const LOCAL_OPEN_COMMAND = 'od open';

/**
 * Shown on the public share-viewer host when opened without a `#share=<token>` link.
 * Proto itself only runs locally; this host exclusively renders shared previews.
 */
export function ShareViewerLanding() {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(LOCAL_OPEN_COMMAND);
      setCopied(true);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  return (
    <main className={styles.viewerShell}>
      <header className={styles.viewerHeader}>
        <span className={styles.viewerBrand}>
          <ProtoWordmark size={18} fontSize={15} />
        </span>
        <span className={styles.statusBadge}>Preview only</span>
      </header>
      <div className={styles.viewerEmpty}>
        <section className={styles.landingCard} aria-labelledby="share-viewer-landing-title">
          <div className={styles.landingHeader}>
            <h1 id="share-viewer-landing-title" className={styles.landingTitle}>Run Proto locally</h1>
            <TerminalWindowIcon size={17} className={styles.dialogTitleIcon} aria-hidden="true" />
          </div>
          <div className={styles.commandRow}>
            <code className={styles.commandCode}>{LOCAL_OPEN_COMMAND}</code>
            <button
              type="button"
              className={styles.iconAction}
              onClick={() => void copyCommand()}
            >
              {copied ? <CheckIcon size={14} weight="bold" aria-hidden="true" /> : <CopyIcon size={14} aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
