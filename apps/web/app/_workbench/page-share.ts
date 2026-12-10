import type { WorkbenchPagePreviewTarget } from '@open-design/contracts';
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
