import type {
  WorkbenchPagePreviewTarget,
  WorkbenchSharePublishRequest,
  WorkbenchShareSession,
  WorkbenchShareToggleRequest,
} from '@open-design/contracts';
import { cloudJson, cloudRequest, isDesktopWorkbench, protoCloudOrigin } from '../../src/runtime/workbench-cloud';

export type WorkbenchPagePreviewLink = { token: string; revision_id: number };

export function readWorkbenchPagePreviewLink(project: string, page: string, signal?: AbortSignal) {
  return cloudRequest<WorkbenchPagePreviewLink | null>('share', { project, page }, { signal });
}

/** Publish the stored Page revision and Screen entry selected when Share was opened. */
export async function publishWorkbenchPagePreview(project: string, target: WorkbenchPagePreviewTarget, entry: string, signal?: AbortSignal) {
  const { pageId, revisionId } = target;
  const { token } = await cloudRequest<{ token: string }>('share', { project, page: pageId }, {
    ...cloudJson('POST', { revision: revisionId, entry }), signal,
  });
  return { token, revision_id: revisionId } satisfies WorkbenchPagePreviewLink;
}

export function revokeWorkbenchPagePreview(project: string, page: string, signal?: AbortSignal) {
  return cloudRequest<{ revoked: boolean }>('share', { project, page }, { method: 'DELETE', signal });
}

export function workbenchPagePreviewUrl(token: string) {
  return new URL('/#share=' + encodeURIComponent(token), isDesktopWorkbench() ? protoCloudOrigin : window.location.origin).href;
}

async function readLocalShareError(response: Response, fallback: string): Promise<Error> {
  const detail = await response.json().catch(() => null) as { error?: string } | null;
  return new Error(detail?.error ?? fallback);
}

export async function readLocalShareSession(
  projectId: string,
  pageId?: string,
  signal?: AbortSignal,
): Promise<WorkbenchShareSession | null> {
  const params = new URLSearchParams({ project: projectId, ...(pageId ? { page: pageId } : {}) });
  const response = await fetch(`/api/workbench/share?${params}`, { cache: 'no-store', signal });
  if (!response.ok) throw await readLocalShareError(response, 'Could not load share status.');
  const payload = await response.json() as { session?: WorkbenchShareSession | null };
  return payload.session ?? null;
}

export async function publishLocalShareSession(
  input: WorkbenchSharePublishRequest,
  signal?: AbortSignal,
): Promise<WorkbenchShareSession> {
  const response = await fetch('/api/workbench/share', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw await readLocalShareError(response, 'Could not publish this preview.');
  const payload = await response.json() as { session: WorkbenchShareSession };
  return payload.session;
}

export async function toggleLocalShareLive(
  input: WorkbenchShareToggleRequest,
  signal?: AbortSignal,
): Promise<WorkbenchShareSession> {
  const response = await fetch('/api/workbench/share', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw await readLocalShareError(response, 'Could not update live sharing.');
  const payload = await response.json() as { session: WorkbenchShareSession };
  return payload.session;
}

export async function revokeLocalShareSession(
  projectId: string,
  pageId?: string,
  signal?: AbortSignal,
): Promise<{ revoked: boolean }> {
  const params = new URLSearchParams({ project: projectId, ...(pageId ? { page: pageId } : {}) });
  const response = await fetch(`/api/workbench/share?${params}`, {
    method: 'DELETE',
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw await readLocalShareError(response, 'Could not revoke this preview link.');
  return await response.json() as { revoked: boolean };
}
