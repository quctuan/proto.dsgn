'use client';

import type { RealtimeChannel } from '@supabase/supabase-js';
import { isWorkbenchPageId } from '@open-design/contracts';
import { cloudConnection, cloudWorkbenchEnabled, isDesktopWorkbench } from './workbench-cloud';

export interface OnlineCollaborator {
  userId: string;
  email: string;
  initials: string;
  color: string;
  tab: string;
  isSelf: boolean;
}

export interface RemoteStateChange {
  collection: 'revisions' | 'annotations' | 'board' | 'flow' | 'agent';
  version: string;
  data: unknown;
}

export interface RemotePageChange {
  projectId: string;
  /** Null identifies a change to the Page index. */
  pageId: string | null;
  version: string;
}

export function readRemotePageChange(projectId: string, collection: string, version: string): RemotePageChange | null {
  if (!isWorkbenchPageId(version)) return null;
  if (collection === 'page-index') return { projectId, pageId: null, version };
  const pageId = collection.startsWith('page:') ? collection.slice(5) : null;
  return isWorkbenchPageId(pageId) ? { projectId, pageId, version } : null;
}

export interface ProjectRealtimeHandle {
  updatePresence: (patch: { tab?: string }) => void;
  unsubscribe: () => void;
}

const PRESENCE_PALETTE = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#8b5cf6',
] as const;

export function collaboratorColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PRESENCE_PALETTE[hash % PRESENCE_PALETTE.length] ?? '#3b82f6';
}

export function collaboratorInitials(email: string): string {
  const local = (email.split('@')[0] ?? '').replace(/[^a-zA-Z0-9]+/g, ' ').trim();
  if (!local) return 'TM';
  const parts = local.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

const VALID_COLLECTIONS = new Set(['revisions', 'annotations', 'board', 'flow', 'agent']);

export function subscribeProjectRealtime(options: {
  projectId: string;
  initialTab: string;
  onCollaborators: (collaborators: OnlineCollaborator[]) => void;
  onRemoteState: (change: RemoteStateChange) => void;
  onRemotePage?: (change: RemotePageChange) => void;
}): ProjectRealtimeHandle {
  let disposed = false;
  let channel: RealtimeChannel | null = null;
  let selfUserId = '';
  let selfEmail = '';
  let currentTab = options.initialTab;

  const trackSelf = () => {
    if (!channel || !selfUserId || disposed) return;
    void channel.track({
      userId: selfUserId,
      email: selfEmail,
      tab: currentTab,
      color: collaboratorColor(selfUserId),
    });
  };

  if ((cloudWorkbenchEnabled || isDesktopWorkbench()) && options.projectId) {
    void cloudConnection()
      .then(async ({ auth }) => {
        if (disposed) return;
        const { data } = await auth.auth.getSession();
        const user = data.session?.user;
        if (!user || disposed) return;

        selfUserId = user.id;
        selfEmail = user.email ?? 'Teammate';

        const ch = auth.channel(`proto:project:${options.projectId}`, {
          config: { presence: { key: user.id } },
        });
        channel = ch;

        ch.on('presence', { event: 'sync' }, () => {
          if (disposed) return;
          const state = ch.presenceState<{
            userId?: string;
            email?: string;
            tab?: string;
            color?: string;
          }>();
          const list: OnlineCollaborator[] = [];
          for (const [key, metas] of Object.entries(state)) {
            const first = metas[0];
            if (!first) continue;
            const userId = first.userId ?? key;
            const email = first.email ?? 'Teammate';
            list.push({
              userId,
              email,
              initials: collaboratorInitials(email),
              color: first.color ?? collaboratorColor(userId),
              tab: first.tab ?? 'Preview',
              isSelf: userId === selfUserId,
            });
          }
          list.sort((a, b) => (a.isSelf === b.isSelf ? a.email.localeCompare(b.email) : a.isSelf ? -1 : 1));
          options.onCollaborators(list);
        });

        ch.on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'proto_project_state',
            filter: `project_id=eq.${options.projectId}`,
          },
          (payload) => {
            if (disposed) return;
            const row = payload.new as { collection?: string; version?: string; data?: unknown } | null;
            if (typeof row?.collection !== 'string' || typeof row.version !== 'string') return;
            const pageChange = readRemotePageChange(options.projectId, row.collection, row.version);
            if (pageChange) {
              options.onRemotePage?.(pageChange);
              return;
            }
            if (!VALID_COLLECTIONS.has(row.collection)) return;
            options.onRemoteState({
              collection: row.collection as RemoteStateChange['collection'],
              version: row.version,
              data: row.data,
            });
          },
        );

        ch.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            trackSelf();
          }
        });
      })
      .catch(() => {
        /* Realtime is best-effort; REST polling/saving still works offline. */
      });
  }

  return {
    updatePresence(patch) {
      if (patch.tab && patch.tab !== currentTab) {
        currentTab = patch.tab;
        trackSelf();
      }
    },
    unsubscribe() {
      disposed = true;
      const ch = channel;
      channel = null;
      if (ch) {
        void ch.unsubscribe();
      }
    },
  };
}
