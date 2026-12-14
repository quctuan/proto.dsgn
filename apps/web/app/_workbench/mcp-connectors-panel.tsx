'use client';

import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/ssr/ArrowSquareOut';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { CircleNotchIcon } from '@phosphor-icons/react/dist/ssr/CircleNotch';
import { PlugsConnectedIcon } from '@phosphor-icons/react/dist/ssr/PlugsConnected';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { McpOAuthPostMessage } from '@open-design/contracts';
import {
  disconnectMcpOAuth,
  fetchMcpOAuthStatus,
  fetchMcpServers,
  saveMcpServers,
  startMcpOAuth,
  type McpServerConfig,
} from '../../src/state/mcp';
import ui from './proto-ui.module.css';
import { showSystemToast } from './system-toast';
import styles from './mcp-connectors-panel.module.css';

export interface FeaturedConnector {
  id: string;
  label: string;
  description: string;
  url: string;
  transport: 'http';
  authMode: 'oauth';
}

export const FEATURED_CONNECTORS: readonly FeaturedConnector[] = [
  {
    id: 'granola',
    label: 'Granola',
    description: 'Connect to Granola to pull meeting notes and context into your designs.',
    url: 'https://mcp.granola.ai/mcp',
    transport: 'http',
    authMode: 'oauth',
  },
  {
    id: 'notion',
    label: 'Notion',
    description: 'Connect to Notion to pull pages, databases, and content into your designs.',
    url: 'https://mcp.notion.com/mcp',
    transport: 'http',
    authMode: 'oauth',
  },
  {
    id: 'linear',
    label: 'Linear',
    description: 'Connect to Linear to pull issues, projects, and roadmaps into your designs.',
    url: 'https://mcp.linear.app/mcp',
    transport: 'http',
    authMode: 'oauth',
  },
  {
    id: 'jira',
    label: 'Jira',
    description: 'Connect to Jira to pull project context into your designs.',
    url: 'https://mcp.atlassian.com/v2/mcp',
    transport: 'http',
    authMode: 'oauth',
  },
  {
    id: 'mobbin',
    label: 'Mobbin',
    description: 'Connect to Mobbin to pull real-world UI design patterns into your designs.',
    url: 'https://api.mobbin.com/mcp',
    transport: 'http',
    authMode: 'oauth',
  },
] as const;

function ConnectorBrandMark({ id }: { id: string }) {
  switch (id) {
    case 'granola':
      return (
        <span className={styles.brandBadge} style={{ background: '#a4be37' }} aria-hidden="true">
          <img src="/brand/connectors/granola.png" alt="" className={styles.brandImg} />
        </span>
      );
    case 'notion':
      return (
        <span className={styles.brandBadge} style={{ background: '#ffffff', color: '#000000' }} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
            <path d="M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.968c-.42-.326-.981-.7-2.055-.607L3.01 2.295c-.466.046-.56.28-.374.466zm.793 3.08v13.904c0 .747.373 1.027 1.214.98l14.523-.84c.841-.046.935-.56.935-1.167V6.354c0-.606-.233-.933-.748-.887l-15.177.887c-.56.047-.747.327-.747.933zm14.337.745c.093.42 0 .84-.42.888l-.7.14v10.264c-.608.327-1.168.514-1.635.514-.748 0-.935-.234-1.495-.933l-4.577-7.186v6.952L12.21 19s0 .84-1.168.84l-3.222.186c-.093-.186 0-.653.327-.746l.84-.233V9.854L7.822 9.76c-.094-.42.14-1.026.793-1.073l3.456-.233 4.764 7.279v-6.44l-1.215-.139c-.093-.514.28-.887.747-.933zM1.936 1.035l13.31-.98c1.634-.14 2.055-.047 3.082.7l4.249 2.986c.7.513.934.653.934 1.213v16.378c0 1.026-.373 1.634-1.68 1.726l-15.458.934c-.98.047-1.448-.093-1.962-.747l-3.129-4.06c-.56-.747-.793-1.306-.793-1.96V2.667c0-.839.374-1.54 1.447-1.632z" />
          </svg>
        </span>
      );
    case 'linear':
      return (
        <span className={styles.brandBadge} style={{ background: '#1c1d24', color: '#ffffff', border: '1px solid #323440' }} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
            <path d="M2.886 4.18A11.982 11.982 0 0 1 11.99 0C18.624 0 24 5.376 24 12.009c0 3.64-1.62 6.903-4.18 9.105L2.887 4.18ZM1.817 5.626l16.556 16.556c-.524.33-1.075.62-1.65.866L.951 7.277c.247-.575.537-1.126.866-1.65ZM.322 9.163l14.515 14.515c-.71.172-1.443.282-2.195.322L0 11.358a12 12 0 0 1 .322-2.195Zm-.17 4.862 9.823 9.824a12.02 12.02 0 0 1-9.824-9.824Z" />
          </svg>
        </span>
      );
    case 'jira':
      return (
        <span className={styles.brandBadge} style={{ background: '#2684ff', color: '#ffffff' }} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
            <path d="M11.571 11.513H0a5.218 5.218 0 0 0 5.232 5.215h2.13v2.057A5.215 5.215 0 0 0 12.575 24V12.518a1.005 1.005 0 0 0-1.005-1.005zm5.723-5.756H5.736a5.215 5.215 0 0 0 5.215 5.214h2.129v2.058a5.218 5.218 0 0 0 5.215 5.214V6.758a1.001 1.001 0 0 0-1.001-1.001zM23.013 0H11.455a5.215 5.215 0 0 0 5.215 5.215h2.129v2.057A5.215 5.215 0 0 0 24 12.483V1.005A1.001 1.001 0 0 0 23.013 0Z" />
          </svg>
        </span>
      );
    case 'mobbin':
      return (
        <span className={styles.brandBadge} style={{ background: '#000000', color: '#ffffff', border: '1px solid #303030' }} aria-hidden="true">
          <svg viewBox="0 0 80 80" width="24" height="24" fill="currentColor">
            <path d="M46.3034 53.5H30.9461V46.461L24.3242 53.4995L10.5 53.4933V39.1358L22.5165 26.5H39.1273V33.2168L45.5978 26.5H59.9889V37.5478H69.5V53.5H52.5709V46.8378L46.3034 53.5Z" />
          </svg>
        </span>
      );
    default:
      return (
        <span className={styles.brandBadge} style={{ background: 'var(--ui-accent)', color: 'var(--ui-foreground)' }} aria-hidden="true">
          <PlugsConnectedIcon size={17} />
        </span>
      );
  }
}

export function McpConnectorsPanel({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void }) {
  const [servers, setServers] = useState<McpServerConfig[]>([]);
  const [connectedIds, setConnectedIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingAuth, setPendingAuth] = useState<{ label: string; url: string } | null>(null);

  const pollTimer = useRef<number | null>(null);

  useEffect(() => {
    onDirtyChange?.(false);
  }, [onDirtyChange]);

  const refreshStatuses = useCallback(async (list: McpServerConfig[]) => {
    const httpServers = list.filter((s) => s.transport === 'http' || s.transport === 'sse');
    const pairs = await Promise.all(
      httpServers.map(async (s) => {
        if (s.headers?.Authorization) return [s.id, true] as const;
        const oauth = await fetchMcpOAuthStatus(s.id);
        const alive = Boolean(oauth?.connected && (!oauth.expiresAt || oauth.expiresAt > Date.now()));
        return [s.id, alive] as const;
      }),
    );
    const next: Record<string, boolean> = {};
    for (const [id, ok] of pairs) next[id] = ok;
    for (const s of list) {
      if (s.transport === 'stdio' && s.enabled) next[s.id] = true;
    }
    setConnectedIds(next);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const data = await fetchMcpServers();
    if (!data) {
      showSystemToast('Could not load MCP connectors from the local daemon.', { tone: 'error' });
      setLoading(false);
      return;
    }
    setServers(data.servers);
    await refreshStatuses(data.servers);
    setLoading(false);
  }, [refreshStatuses]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return () => {
      if (pollTimer.current !== null) window.clearInterval(pollTimer.current);
    };
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('open-design-mcp-oauth');
      channel.onmessage = (event) => {
        const data = event.data as McpOAuthPostMessage | null;
        if (!data || data.type !== 'mcp-oauth') return;
        if (data.ok && data.serverId) {
          const matched = FEATURED_CONNECTORS.find((c) => c.id === data.serverId);
          setConnectedIds((prev) => ({ ...prev, [data.serverId!]: true }));
          setConnectingId((curr) => (curr === data.serverId ? null : curr));
          setPendingAuth(null);
          showSystemToast(`Connected to ${matched?.label ?? data.serverId}.`, { tone: 'success' });
        } else if (!data.ok && data.message) {
          setConnectingId(null);
          setPendingAuth(null);
          showSystemToast(data.message, { tone: 'error' });
        }
      };
    } catch {
      // BroadcastChannel unavailable
    }
    return () => {
      channel?.close();
    };
  }, []);

  async function connectFeatured(connector: FeaturedConnector) {
    if (connectingId || busyId) return;
    setPendingAuth(null);
    setConnectingId(connector.id);
    // Pre-open a tab synchronously inside the click gesture so Safari/Chrome
    // popup blockers do not block the OAuth sign-in page after async DCR.
    let popup: Window | null = null;
    try {
      popup = window.open('', '_blank');
    } catch {
      popup = null;
    }
    try {
      const existing = servers.find((s) => s.id === connector.id || s.templateId === connector.id);
      const serverId = existing?.id ?? connector.id;
      const nextServers = existing
        ? servers.map((s) =>
            s.id === existing.id
              ? { ...s, enabled: true, url: s.url || connector.url, transport: 'http' as const, authMode: 'oauth' as const }
              : s,
          )
        : [
            ...servers,
            {
              id: connector.id,
              label: connector.label,
              templateId: connector.id,
              transport: 'http' as const,
              enabled: true,
              authMode: 'oauth' as const,
              url: connector.url,
            },
          ];

      const saved = await saveMcpServers(nextServers);
      if (!saved) throw new Error(`Could not save ${connector.label} connector.`);
      setServers(saved.servers);

      const oauth = await startMcpOAuth(serverId);
      if (!oauth.ok) {
        throw new Error(oauth.message || `Could not start ${connector.label} OAuth.`);
      }
      if (oauth.response.authorizeUrl) {
        setPendingAuth({ label: connector.label, url: oauth.response.authorizeUrl });
        if (popup && !popup.closed) {
          popup.location.href = oauth.response.authorizeUrl;
        } else {
          window.open(oauth.response.authorizeUrl, '_blank', 'noopener,noreferrer');
        }
      } else {
        popup?.close();
      }
      showSystemToast(`Finish signing in to ${connector.label} in the browser window.`, { tone: 'info' });

      if (pollTimer.current !== null) window.clearInterval(pollTimer.current);
      const startedAt = Date.now();
      pollTimer.current = window.setInterval(() => {
        if (Date.now() - startedAt > 180_000) {
          if (pollTimer.current !== null) window.clearInterval(pollTimer.current);
          setConnectingId((curr) => (curr === serverId ? null : curr));
          return;
        }
        void fetchMcpOAuthStatus(serverId).then((res) => {
          if (res?.connected && (!res.expiresAt || res.expiresAt > Date.now())) {
            if (pollTimer.current !== null) window.clearInterval(pollTimer.current);
            setConnectedIds((prev) => ({ ...prev, [serverId]: true }));
            setConnectingId(null);
            setPendingAuth(null);
            showSystemToast(`Connected to ${connector.label}.`, { tone: 'success' });
          }
        });
      }, 2000);
    } catch (cause) {
      popup?.close();
      setConnectingId(null);
      setPendingAuth(null);
      showSystemToast(
        cause instanceof Error ? cause.message : `Could not connect to ${connector.label}.`,
        { tone: 'error' },
      );
    }
  }

  async function disconnectServer(serverId: string, label: string) {
    if (busyId) return;
    setBusyId(serverId);
    setPendingAuth(null);
    try {
      await disconnectMcpOAuth(serverId);
      const nextServers = servers.map((s) => (s.id === serverId ? { ...s, enabled: false } : s));
      const saved = await saveMcpServers(nextServers);
      if (saved) setServers(saved.servers);
      setConnectedIds((prev) => ({ ...prev, [serverId]: false }));
      showSystemToast(`Disconnected ${label}.`, { tone: 'info' });
    } catch (cause) {
      showSystemToast(
        cause instanceof Error ? cause.message : `Could not disconnect ${label}.`,
        { tone: 'error' },
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className={styles.panel}>
      {pendingAuth && (
        <div className={styles.status}>
          <span>Waiting for {pendingAuth.label} sign-in…</span>
          <a
            href={pendingAuth.url}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.authLink}
          >
            <span>Open {pendingAuth.label}</span>
            <ArrowSquareOutIcon size={13} aria-hidden="true" />
          </a>
        </div>
      )}

      {loading ? (
        <p className={styles.loading}>Loading connectors…</p>
      ) : (
        <div className={styles.listCard}>
          <ul className={styles.connectorList}>
            {FEATURED_CONNECTORS.map((connector) => {
              const existing = servers.find((s) => s.id === connector.id || s.templateId === connector.id);
              const serverId = existing?.id ?? connector.id;
              const isConnected = Boolean(connectedIds[serverId] && existing?.enabled !== false);
              const isConnecting = connectingId === connector.id || connectingId === serverId;
              const isBusy = busyId === serverId;
              return (
                <li key={connector.id} className={styles.connectorRow}>
                  <ConnectorBrandMark id={connector.id} />
                  <div className={styles.connectorInfo}>
                    <strong>{connector.label}</strong>
                    <p>{connector.description}</p>
                  </div>
                  <div className={styles.connectorControl}>
                    {isConnected ? (
                      <button
                        type="button"
                        className={`${ui.button} ${ui.outline} ${styles.connectedButton}`}
                        disabled={isBusy}
                        onClick={() => void disconnectServer(serverId, connector.label)}
                      >
                        <CheckCircleIcon size={15} weight="fill" className={styles.connectedIcon} aria-hidden="true" />
                        <span>{isBusy ? 'Disconnecting…' : 'Connected'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={`${ui.button} ${ui.outline} ${styles.connectButton}`}
                        disabled={Boolean(connectingId) || isBusy}
                        onClick={() => void connectFeatured(connector)}
                      >
                        {isConnecting && <CircleNotchIcon size={14} className={styles.spin} aria-hidden="true" />}
                        <span>{isConnecting ? 'Connecting…' : 'Connect'}</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
