'use client';

import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowLeft';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { CircleNotchIcon } from '@phosphor-icons/react/dist/ssr/CircleNotch';
import { PlugsConnectedIcon } from '@phosphor-icons/react/dist/ssr/PlugsConnected';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { McpOAuthPostMessage, McpTransport } from '@open-design/contracts';
import {
  disconnectMcpOAuth,
  fetchMcpOAuthStatus,
  fetchMcpServers,
  saveMcpServers,
  startMcpOAuth,
  suggestMcpServerId,
  type McpServerConfig,
} from '../../src/state/mcp';
import ui from './proto-ui.module.css';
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
    id: 'miro',
    label: 'Miro',
    description: 'Connect to Miro to pull boards, frames, and visual context into your designs.',
    url: 'https://mcp.miro.com/',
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

const FEATURED_IDS = new Set(FEATURED_CONNECTORS.map((item) => item.id));

function ConnectorBrandMark({ id }: { id: string }) {
  switch (id) {
    case 'granola':
      return (
        <span className={styles.brandBadge} style={{ background: '#95d600', color: '#111800' }} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
            <path d="M12.5 11.5c0-1.1.9-2 2-2 1.7 0 3 1.4 3 3.2 0 2.6-2.1 4.8-5 4.8-3.5 0-6-2.6-6-6 0-4 3.1-7 7.2-7 3.3 0 5.8 1.9 6.6 4.7" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
          </svg>
        </span>
      );
    case 'notion':
      return (
        <span className={styles.brandBadge} style={{ background: '#ffffff', color: '#111111' }} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
            <rect x="4" y="4" width="16" height="16" rx="3" stroke="currentColor" strokeWidth="2" />
            <path d="M8.5 16V8h1.7l4.3 5.4V8h1.5v8h-1.7L10 10.6V16H8.5Z" fill="currentColor" />
          </svg>
        </span>
      );
    case 'linear':
      return (
        <span className={styles.brandBadge} style={{ background: '#1c1d24', color: '#f5f5f5', border: '1px solid #383a47' }} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
            <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.8" />
            <path d="M5.5 14.5 9.5 18.5M6.2 10.6 13.4 17.8M9.2 7.6 16.4 14.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </span>
      );
    case 'miro':
      return (
        <span className={styles.brandBadge} style={{ background: '#ffd02f', color: '#050038' }} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
            <path d="M17.5 5H15l2 3.7L12.7 5h-2.5l2 4.3L8.2 5H5.8l2 5.4L5 19h2.5l2.7-7.7L8.5 19H11l3-8.6L12.5 19H15l4-10.3L17.5 5Z" />
          </svg>
        </span>
      );
    case 'jira':
      return (
        <span className={styles.brandBadge} style={{ background: '#2684ff', color: '#ffffff' }} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor">
            <path d="M19.5 4.5h-7.8a3.6 3.6 0 0 0 3.6 3.6h1.5v1.4a3.6 3.6 0 0 0 3.6 3.6V5.4a.9.9 0 0 0-.9-.9ZM15.2 8.8H7.4A3.6 3.6 0 0 0 11 12.4h1.5v1.4a3.6 3.6 0 0 0 3.6 3.6V9.7a.9.9 0 0 0-.9-.9ZM10.9 13.1H3.6a3.6 3.6 0 0 0 3.6 3.6h1.5v1.4a3.6 3.6 0 0 0 3.6 3.6v-7.7a.9.9 0 0 0-.9-.9Z" />
          </svg>
        </span>
      );
    case 'mobbin':
      return (
        <span className={styles.brandBadge} style={{ background: '#111111', color: '#ffffff', border: '1px solid #333333' }} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
            <path d="M4.5 16.5V8.8c0-1.1 1.3-1.7 2.1-.9l3.1 3 3.1-3c.8-.8 2.1-.2 2.1.9v7.7h-2.4v-4.7l-2.8 2.7-2.8-2.7v4.7H4.5Zm11.7 0v-5.2a2.2 2.2 0 1 1 4.4 0v5.2h-4.4Z" />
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
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [customMode, setCustomMode] = useState(false);

  // Custom MCP server form state
  const [customLabel, setCustomLabel] = useState('');
  const [customTransport, setCustomTransport] = useState<McpTransport>('http');
  const [customUrl, setCustomUrl] = useState('');
  const [customCommand, setCustomCommand] = useState('');
  const [customArgs, setCustomArgs] = useState('');
  const [customAuthMode, setCustomAuthMode] = useState<'oauth' | 'none'>('oauth');
  const [customToken, setCustomToken] = useState('');
  const [savingCustom, setSavingCustom] = useState(false);

  const pollTimer = useRef<number | null>(null);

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
      setError('Could not load MCP connectors from the local daemon.');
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
    const hasCustomDraft = customMode && Boolean(customLabel.trim() || customUrl.trim() || customCommand.trim());
    onDirtyChange?.(hasCustomDraft);
  }, [customMode, customLabel, customUrl, customCommand, onDirtyChange]);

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
          setConnectedIds((prev) => ({ ...prev, [data.serverId!]: true }));
          setConnectingId((curr) => (curr === data.serverId ? null : curr));
          setStatus(`Connected to ${data.serverId}.`);
          setError('');
        } else if (!data.ok && data.message) {
          setConnectingId(null);
          setError(data.message);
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
    setError('');
    setStatus('');
    setConnectingId(connector.id);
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
        window.open(oauth.response.authorizeUrl, '_blank', 'noopener,noreferrer');
      }
      setStatus(`Finish signing in to ${connector.label} in the browser window.`);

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
            setStatus(`Connected to ${connector.label}.`);
            setError('');
          }
        });
      }, 2000);
    } catch (cause) {
      setConnectingId(null);
      setError(cause instanceof Error ? cause.message : `Could not connect to ${connector.label}.`);
    }
  }

  async function disconnectServer(serverId: string, label: string, removeFromList = false) {
    if (busyId) return;
    setBusyId(serverId);
    setError('');
    setStatus('');
    try {
      await disconnectMcpOAuth(serverId);
      const nextServers = removeFromList
        ? servers.filter((s) => s.id !== serverId)
        : servers.map((s) => (s.id === serverId ? { ...s, enabled: false } : s));
      const saved = await saveMcpServers(nextServers);
      if (saved) setServers(saved.servers);
      setConnectedIds((prev) => ({ ...prev, [serverId]: false }));
      setStatus(removeFromList ? `Removed ${label}.` : `Disconnected ${label}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not disconnect ${label}.`);
    } finally {
      setBusyId(null);
    }
  }

  async function saveCustomServer(event: React.FormEvent) {
    event.preventDefault();
    if (savingCustom) return;
    const label = customLabel.trim();
    if (!label) {
      setError('Enter a connector name.');
      return;
    }
    if ((customTransport === 'http' || customTransport === 'sse') && !customUrl.trim()) {
      setError('Enter the MCP server URL.');
      return;
    }
    if (customTransport === 'stdio' && !customCommand.trim()) {
      setError('Enter a command to run.');
      return;
    }
    setSavingCustom(true);
    setError('');
    setStatus('');
    try {
      const taken = new Set(servers.map((s) => s.id));
      const id = suggestMcpServerId(label, taken);
      const parsedArgs = customArgs.trim() ? customArgs.trim().split(/\s+/) : undefined;
      const entry: McpServerConfig =
        customTransport === 'stdio'
          ? {
              id,
              label,
              transport: 'stdio',
              enabled: true,
              command: customCommand.trim(),
              ...(parsedArgs ? { args: parsedArgs } : {}),
            }
          : {
              id,
              label,
              transport: customTransport,
              enabled: true,
              authMode: customToken.trim() ? 'none' : customAuthMode,
              url: customUrl.trim(),
              ...(customToken.trim()
                ? { headers: { Authorization: customToken.trim().startsWith('Bearer ') ? customToken.trim() : `Bearer ${customToken.trim()}` } }
                : {}),
            };
      const saved = await saveMcpServers([...servers, entry]);
      if (!saved) throw new Error('Could not save custom connector.');
      setServers(saved.servers);
      await refreshStatuses(saved.servers);
      setCustomLabel('');
      setCustomUrl('');
      setCustomCommand('');
      setCustomArgs('');
      setCustomToken('');
      setCustomMode(false);
      setStatus(`Added ${label}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save custom connector.');
    } finally {
      setSavingCustom(false);
    }
  }

  const customServers = servers.filter((s) => !FEATURED_IDS.has(s.id) && !FEATURED_IDS.has(s.templateId ?? ''));

  return (
    <div className={styles.panel}>
      <div className={styles.topActions}>
        {customMode ? (
          <button
            type="button"
            className={`${ui.button} ${ui.ghost} ${styles.backButton}`}
            onClick={() => {
              setCustomMode(false);
              setError('');
            }}
          >
            <ArrowLeftIcon size={15} aria-hidden="true" />
            <span>Back</span>
          </button>
        ) : (
          <button
            type="button"
            className={`${ui.button} ${ui.primary} ${styles.addCustomButton}`}
            onClick={() => {
              setCustomMode(true);
              setError('');
            }}
          >
            <PlusIcon size={15} aria-hidden="true" />
            <span>Add Custom</span>
          </button>
        )}
      </div>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {status && <p className={styles.status} role="status">{status}</p>}

      {customMode ? (
        <form className={styles.customForm} onSubmit={(e) => void saveCustomServer(e)}>
          <label className={styles.field}>
            <span>Name</span>
            <input
              type="text"
              className={ui.input}
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              placeholder="My MCP server"
              required
            />
          </label>
          <div className={styles.fieldRow}>
            <label className={styles.field}>
              <span>Transport</span>
              <select
                className={ui.input}
                value={customTransport}
                onChange={(e) => setCustomTransport(e.target.value as McpTransport)}
              >
                <option value="http">Streamable HTTP</option>
                <option value="sse">SSE</option>
                <option value="stdio">Local command (stdio)</option>
              </select>
            </label>
            {customTransport !== 'stdio' && (
              <label className={styles.field}>
                <span>Authentication</span>
                <select
                  className={ui.input}
                  value={customAuthMode}
                  onChange={(e) => setCustomAuthMode(e.target.value as 'oauth' | 'none')}
                >
                  <option value="oauth">OAuth</option>
                  <option value="none">API key / None</option>
                </select>
              </label>
            )}
          </div>
          {customTransport === 'stdio' ? (
            <>
              <label className={styles.field}>
                <span>Command</span>
                <input
                  type="text"
                  className={ui.input}
                  value={customCommand}
                  onChange={(e) => setCustomCommand(e.target.value)}
                  placeholder="npx"
                  required
                />
              </label>
              <label className={styles.field}>
                <span>Arguments</span>
                <input
                  type="text"
                  className={ui.input}
                  value={customArgs}
                  onChange={(e) => setCustomArgs(e.target.value)}
                  placeholder="-y @scope/mcp-server"
                />
              </label>
            </>
          ) : (
            <>
              <label className={styles.field}>
                <span>Server URL</span>
                <input
                  type="url"
                  className={ui.input}
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="https://mcp.example.com/mcp"
                  required
                />
              </label>
              <label className={styles.field}>
                <span>Bearer token (optional)</span>
                <input
                  type="password"
                  className={ui.input}
                  value={customToken}
                  onChange={(e) => setCustomToken(e.target.value)}
                  placeholder="Leave empty for OAuth"
                />
              </label>
            </>
          )}
          <div className={styles.customActions}>
            <button
              type="button"
              className={`${ui.button} ${ui.outline}`}
              disabled={savingCustom}
              onClick={() => setCustomMode(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`${ui.button} ${ui.primary}`}
              disabled={savingCustom}
            >
              {savingCustom ? 'Adding…' : 'Add connector'}
            </button>
          </div>
        </form>
      ) : (
        <div className={styles.listCard}>
          {loading ? (
            <p className={styles.loading} role="status">Loading connectors…</p>
          ) : (
            <>
              <ul className={styles.connectorList} aria-label="Available MCP connectors">
                {FEATURED_CONNECTORS.map((connector) => {
                  const saved = servers.find((s) => s.id === connector.id || s.templateId === connector.id);
                  const isConnected = Boolean(saved && connectedIds[saved.id]);
                  const isConnecting = connectingId === connector.id || (saved && connectingId === saved.id);
                  const isBusy = busyId === saved?.id;
                  return (
                    <li key={connector.id} className={styles.connectorRow}>
                      <ConnectorBrandMark id={connector.id} />
                      <div className={styles.connectorInfo}>
                        <strong>{connector.label}</strong>
                        <p>{connector.description}</p>
                      </div>
                      <div className={styles.connectorControl}>
                        {isConnected && saved ? (
                          <button
                            type="button"
                            className={`${ui.button} ${ui.outline} ${styles.connectedButton}`}
                            disabled={Boolean(isBusy)}
                            onClick={() => void disconnectServer(saved.id, connector.label)}
                          >
                            <CheckCircleIcon size={14} weight="fill" aria-hidden="true" className={styles.connectedIcon} />
                            <span>Connected</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${ui.button} ${ui.outline} ${styles.connectButton}`}
                            disabled={Boolean(connectingId || busyId)}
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

              {customServers.length > 0 && (
                <div className={styles.customSection}>
                  <div className={styles.customHeading}>Custom connectors</div>
                  <ul className={styles.connectorList} aria-label="Custom MCP connectors">
                    {customServers.map((server) => (
                      <li key={server.id} className={styles.connectorRow}>
                        <ConnectorBrandMark id={server.id} />
                        <div className={styles.connectorInfo}>
                          <strong>{server.label || server.id}</strong>
                          <p>{server.url || [server.command, ...(server.args ?? [])].join(' ')}</p>
                        </div>
                        <div className={styles.connectorControl}>
                          <button
                            type="button"
                            className={`${ui.button} ${ui.ghost} ${styles.removeButton}`}
                            aria-label={`Remove ${server.label || server.id}`}
                            disabled={busyId === server.id}
                            onClick={() => void disconnectServer(server.id, server.label || server.id, true)}
                          >
                            <TrashIcon size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
