import { cloudWorkbenchEnabled, isDesktopWorkbench } from '../../src/runtime/workbench-cloud';
import type { UIAnnotation } from '../../src/annotations';
import { screenFile, type Screen } from './fixture';
import { loadLocalState } from './local-state';
import type { loadWorkbenchBoard } from './screens-board';
import { viewportPreset } from './viewport-picker';

type LegacyComment = {
  id: number;
  body: string;
  replies: { body: string }[];
  screen: Screen;
  revision: number;
  resolved: boolean;
  x: number;
  y: number;
  viewport?: { x: number; y: number };
};
type SavedAnnotations = UIAnnotation[] | { items: UIAnnotation[] };

export async function loadWorkbenchAnnotations(
  projectKey: string,
  projectId: string | undefined,
  loadBoard: () => ReturnType<typeof loadWorkbenchBoard>,
): Promise<UIAnnotation[]> {
  const storagePrefix = `proto.dsgn:${projectKey}`;
  const saved = await loadLocalState<SavedAnnotations>(
    'annotations', storagePrefix + ':annotations:v1',
    data => Array.isArray(data) || Array.isArray(data?.items), projectId,
  );
  // The object format records that this workspace has already imported comments.
  // It also prevents deleted annotations from reappearing from the old snapshot.
  if (saved && !Array.isArray(saved)) return saved.items;
  if (cloudWorkbenchEnabled || isDesktopWorkbench()) return saved ?? [];
  const existing = saved ?? [];
  const comments = await loadLocalState<LegacyComment[]>('comments', storagePrefix + ':comments:v1', Array.isArray, projectId);
  if (!comments?.length) return existing;

  const board = await loadBoard();
  return [...existing, ...comments.map((comment): UIAnnotation => {
    const anchor = board?.pinAnchors?.[comment.id];
    const movedToFrame = anchor && 'screen' in anchor ? anchor : undefined;
    const screen = movedToFrame?.screen ?? comment.screen;
    const { w, h } = viewportPreset(board?.presets[screen]);
    const position = movedToFrame?.viewport ?? comment.viewport ?? { x: comment.x / w, y: comment.y / h };
    const pin = { x: Math.max(0, Math.min(1, position.x)), y: Math.max(0, Math.min(1, position.y)) };
    return {
      id: 'legacy-comment-' + comment.id,
      screen,
      revision: comment.revision,
      status: comment.resolved ? 'resolved' : 'open',
      mode: 'element',
      note: [comment.body, ...comment.replies.map(reply => reply.body)].join('\n\n'),
      target: {
        filePath: screenFile(screen),
        cssSelector: '',
        elementLabel: 'Imported comment',
        tailwindClasses: [],
        computedStyles: { color: '', fontSize: '', backgroundColor: '', padding: '', margin: '', display: '' },
        boundingBox: { x: pin.x * w, y: pin.y * h, width: 0, height: 0 },
        viewport: { width: w, height: h, route: '/' + screen },
      },
      pin,
      createdAt: comment.id,
    };
  })];
}
