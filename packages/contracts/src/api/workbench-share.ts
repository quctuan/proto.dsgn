export const WORKBENCH_SHARE_CHANNEL_PREFIX = 'proto:share:';
export const WORKBENCH_SHARE_MAX_HTML_BYTES = 1_700_000;
/**
 * Supabase Realtime broadcast payloads are capped around ~250 KB on hosted tiers.
 * Snapshots within this budget stream inline over the outbound WebSocket for
 * near-instant live updates; larger builds broadcast a lightweight ref so viewers
 * pull the updated snapshot from the cloud or local preview endpoint.
 */
export const WORKBENCH_SHARE_INLINE_BROADCAST_BYTES = 180_000;

export const WORKBENCH_SHARE_EVENTS = {
  snapshot: 'share:snapshot',
  requestSnapshot: 'share:request-snapshot',
  hostOffline: 'share:host-offline',
  revoked: 'share:revoked',
} as const;

export type WorkbenchShareRelayState = 'offline' | 'connecting' | 'live' | 'error';
export type WorkbenchShareCloudSyncState = 'idle' | 'syncing' | 'synced' | 'unavailable' | 'error';

export interface WorkbenchShareSession {
  projectId: string;
  pageId: string | null;
  token: string;
  title: string;
  entry: string;
  revisionId: number;
  react: boolean;
  liveEnabled: boolean;
  relayState: WorkbenchShareRelayState;
  viewerCount: number;
  shareUrl: string;
  localUrl: string;
  cloudSyncState: WorkbenchShareCloudSyncState;
  cloudSnapshotUpdatedAt: string | null;
  cloudSnapshotHash: string | null;
  cloudSyncError: string | null;
  updatedAt: string;
}

export interface WorkbenchSharePublishRequest {
  projectId: string;
  pageId?: string | null;
  title: string;
  entry: string;
  revisionId: number;
  html: string;
  react: boolean;
  liveEnabled?: boolean;
  cloudOrigin?: string;
}

export interface WorkbenchShareToggleRequest {
  projectId: string;
  pageId?: string | null;
  liveEnabled: boolean;
}

export interface WorkbenchSharePreviewPayload {
  title: string;
  html: string;
  react: boolean;
  revisionId?: number;
  entry?: string;
  hash?: string;
  updatedAt?: string;
  mode?: 'live-share' | 'snapshot';
  hostOnline?: boolean;
}

export interface WorkbenchShareBroadcastSnapshot {
  token: string;
  title: string;
  entry: string;
  revisionId: number;
  react: boolean;
  hash: string;
  updatedAt: string;
  /** Present when the build fits inside the Realtime broadcast budget. */
  html?: string;
  /** When true, viewers should fetch the updated build from the preview endpoint. */
  fetchRequired?: boolean;
}

const SHARE_TOKEN_RE = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const SHARE_SECRET_RE = /^[a-zA-Z0-9_-]{32,128}$/;

export function isWorkbenchShareToken(value: unknown): value is string {
  return typeof value === 'string' && SHARE_TOKEN_RE.test(value);
}

export function isWorkbenchShareSecret(value: unknown): value is string {
  return typeof value === 'string' && SHARE_SECRET_RE.test(value);
}

export function workbenchShareChannelTopic(token: string): string {
  return `${WORKBENCH_SHARE_CHANNEL_PREFIX}${token.toLowerCase()}`;
}

export function workbenchShareRealtimeTopic(token: string): string {
  return `realtime:${workbenchShareChannelTopic(token)}`;
}
