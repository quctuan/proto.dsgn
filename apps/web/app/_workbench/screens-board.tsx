'use client';

import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CheckCircleIcon as CircleCheck } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { CopyIcon as Copy } from '@phosphor-icons/react/dist/ssr/Copy';
import { ArrowSquareOutIcon as ExternalLink } from '@phosphor-icons/react/dist/ssr/ArrowSquareOut';
import { EyeIcon as Eye } from '@phosphor-icons/react/dist/ssr/Eye';
import { EyeSlashIcon as EyeOff } from '@phosphor-icons/react/dist/ssr/EyeSlash';
import { FolderIcon as Folder } from '@phosphor-icons/react/dist/ssr/Folder';
import { HandIcon as Hand } from '@phosphor-icons/react/dist/ssr/Hand';
import { StackIcon as Layers } from '@phosphor-icons/react/dist/ssr/Stack';
import { MinusIcon as Minus } from '@phosphor-icons/react/dist/ssr/Minus';
import { CursorIcon as MousePointer2 } from '@phosphor-icons/react/dist/ssr/Cursor';
import { PauseIcon as Pause } from '@phosphor-icons/react/dist/ssr/Pause';
import { PencilSimpleIcon as Pencil } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { PlayIcon as Play } from '@phosphor-icons/react/dist/ssr/Play';
import { PlusIcon as Plus } from '@phosphor-icons/react/dist/ssr/Plus';
import { ArrowBendUpRightIcon as Redo2 } from '@phosphor-icons/react/dist/ssr/ArrowBendUpRight';
import { ArrowClockwiseIcon as RotateCw } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { SelectionIcon as ScanLine } from '@phosphor-icons/react/dist/ssr/Selection';
import { SlidersHorizontalIcon as Settings2 } from '@phosphor-icons/react/dist/ssr/SlidersHorizontal';
import { SquareIcon as Square } from '@phosphor-icons/react/dist/ssr/Square';
import { TrashIcon as Trash2 } from '@phosphor-icons/react/dist/ssr/Trash';
import { TextTIcon as Type } from '@phosphor-icons/react/dist/ssr/TextT';
import { ArrowBendUpLeftIcon as Undo2 } from '@phosphor-icons/react/dist/ssr/ArrowBendUpLeft';
import { XIcon as X } from '@phosphor-icons/react/dist/ssr/X';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import { isWorkbenchPageDocument, type WorkbenchPageDocument } from '@open-design/contracts';
import { PREVIEW_NAVIGATION_ACK_MESSAGE_TYPE, PREVIEW_NAVIGATION_MESSAGE_TYPE } from '@open-design/contracts/runtime/preview-guards';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { AnnotationComposer } from '../../src/annotations/AnnotationComposer';
import { AnnotationCopyButton } from '../../src/annotations/AnnotationCopyButton';
import { renderScreen, screenFile, screenName, type Files, type Screen } from './fixture';
import {
  describeElementSmart,
  extractElementAnnotationTarget,
  extractElementsInArea,
  type AnnotationCaptureMode,
  type AnnotationOutputDetail,
  type UIAnnotation,
  type UIAnnotationTarget,
} from '../../src/annotations';
import { Button } from './arc/button';
import { CanvasLayerTree, type Layer } from './canvas-layer-tree';
import { CanvasName } from './canvas-name';
import { bundleScreen } from './bundle-screen';
import { isReactScreenFile } from './react-screen-bridge';
import { CanvasText, TextControls, type CanvasNote } from './canvas-text';
import { FigmaMark } from './figma-mark';
import { prepareFigmaFrame } from './figma-export';
import { ViewportPicker, viewportPreset, type ViewportId } from './viewport-picker';
import styles from './screens-board.module.css';
import annStyles from '../../src/annotations/Annotations.module.css';
import { loadLocalState, saveLocalState } from './local-state';
import { useWorkbenchPageDraft } from './use-workbench-pages';
import type { PageContentFence, WorkbenchPageDocumentBinding } from './workbench-pages-client';

type Tool = 'select' | 'pan' | 'text' | 'section' | 'comment';
type Point = { x: number; y: number };
type Box = Point & { width: number; height: number };
type Draft =
  | { kind: 'text'; point: Point }
  | { kind: 'section'; box: Box }
  | {
      kind: 'comment';
      screen: Screen;
      viewport: Point;
      annotationMode: AnnotationCaptureMode;
      annotationTarget: UIAnnotationTarget;
      areaRect?: { x: number; y: number; width: number; height: number };
    };
type Corner = 'nw' | 'ne' | 'sw' | 'se';
type SectionId = number | 'group';
type Resize = { id: SectionId; corner: Corner; start: Point; box: Box; pointer: number };
type Section = Box & { id: number; name: string };
type LegacyPinAnchor = { screen: Screen; viewport: Point } | { point: Point };
type MoveTarget = { kind: 'frame'; key: Screen } | { kind: 'section'; id: number } | { kind: 'group' };
type Move = { target: MoveTarget; start: Point; frames: Screen[]; delta: Point; pointer: number; zoom: number; moved: boolean };
type Board = {
  presets: Partial<Record<Screen, ViewportId | number>>;
  names: Record<Screen, string>;
  frameOffsets: Record<Screen, Point>;
  groupName: string;
  groupOffset: Point;
  groupSize?: { width: number; height: number };
  groupDeleted?: boolean;
  deletedFrames?: Screen[];
  notes: CanvasNote[];
  sections: Section[];
  pinAnchors?: Partial<Record<number, LegacyPinAnchor>>;
  viewport?: { pan: Point; zoom: number | null };
};
const origin: Point = { x: 0, y: 0 };
const plus = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const contains = (outer: DOMRect, inner: DOMRect) =>
  inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
const sectionBox = (start: Point, end: Point): Box => ({
  x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
  width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y),
});
const shortcuts: Record<string, string> = { Select: 'V', Pan: 'H / Space', Text: 'T', Section: 'S', Annotate: 'C', Edit: 'E' };
function createBoard(screens: readonly Screen[], groupName: string): Board {
  return {
    presets: {}, names: Object.fromEntries(screens.map(key => [key, screenName(key)])), frameOffsets: {},
    groupName, groupOffset: origin, notes: [], sections: [],
  };
}
export function loadWorkbenchBoard(projectKey: string) {
  return loadLocalState<Board>('board', `proto.dsgn:${projectKey}:board-layout:v1`, saved => Boolean(
    saved.frameOffsets && saved.names && Array.isArray(saved.sections) && Array.isArray(saved.notes)
  ), projectKey === 'atlas' ? undefined : projectKey);
}

function pageBoard(document: WorkbenchPageDocument | null, fallback: Board): Board {
  if (document === null) return fallback;
  const viewport = document.viewport;
  if (!isWorkbenchPageDocument(document.frameOffsets) || !isWorkbenchPageDocument(document.names)
    || !Array.isArray(document.sections) || !Array.isArray(document.notes)
    || (viewport !== undefined && (!isWorkbenchPageDocument(viewport) || !isWorkbenchPageDocument(viewport.pan)
      || typeof viewport.pan.x !== 'number' || typeof viewport.pan.y !== 'number'
      || (viewport.zoom !== null && typeof viewport.zoom !== 'number')))) {
    throw new Error('Could not read the saved Screens layout. Reload the Page to retry.');
  }
  return { ...fallback, ...document } as unknown as Board;
}

type FrameIdentity = { frameId: string; screenId: string; file?: string; route?: string; label?: string; virtualScreen?: string };

export interface ScreensBoardPageAdapter extends WorkbenchPageDocumentBinding {
  identifyFrame?: (screen: Screen) => FrameIdentity;
  /** Supply a rendered document for a manifest route with its own preview runtime. */
  renderFrame?: (screen: Screen) => string | undefined;
  canAnnotate?: boolean;
  /** Use a new request ID each time the shell targets the same frame. */
  frameTarget?: { frameId: string; requestId: string };
}

type PendingLayout = {
  body: string;
  save: NonNullable<WorkbenchPageDocumentBinding['save']>;
  report: (error?: unknown) => void;
};

function createLayoutWriter(base: PageContentFence | undefined) {
  return {
    base,
    lastWriteFrom: undefined as string | undefined,
    desired: undefined as PendingLayout | undefined,
    saving: undefined as Promise<boolean> | undefined,
    error: undefined as unknown,
    flush(settle: () => void): Promise<boolean> {
      if (this.saving) return this.saving;
      if (!this.desired) return Promise.resolve(true);
      if (!this.base) return Promise.resolve(false);
      this.saving = Promise.resolve().then(async () => {
        while (this.desired && this.base) {
          const next = this.desired;
          this.desired = undefined;
          try {
            const previous = this.base;
            const receipt = await next.save(JSON.parse(next.body), previous);
            this.lastWriteFrom = previous.pageVersion;
            this.base = { pageId: receipt.pageId, pageVersion: receipt.pageVersion, baseRevisionId: receipt.headRevisionId };
            this.error = undefined;
            next.report();
          } catch (cause) {
            const error = cause ?? new Error('Could not save the Screens layout.');
            this.error = error;
            this.desired ??= next;
            next.report(error);
            return false;
          }
        }
        return true;
      }).finally(() => { this.saving = undefined; settle(); });
      settle();
      return this.saving;
    },
  };
}

const size = (board: Board, key: Screen) => viewportPreset(board.presets[key]);
const clamp = (value: number) => Math.min(2, Math.max(.04, value));

type Props = {
  isolated?: boolean;
  files: Files;
  screens: readonly Screen[];
  active: boolean;
  projectKey: string;
  groupName: string;
  baseHref?: string;
  revision: number;
  screen: Screen;
  onSelect: (screen: Screen) => void;
  onPreview: (screen: Screen) => void;
  annotationRequest: { tool: 'select' | 'comment' } | null;
  onOpenAnnotations: () => void;
  onCloseAnnotations?: () => void;
  onClearAnnotations?: () => void;
  annotationOutputDetail: AnnotationOutputDetail;
  onOutputDetailChange?: (detail: AnnotationOutputDetail) => void;
  annotationFrozen?: boolean;
  onToggleFreeze?: (frozen: boolean) => void;
  visualEdit: boolean;
  onStorageError: (collection: string, error?: unknown, pageScope?: string) => void;
  onVisualTool: (enabled: boolean) => void;
  onVisualToolExit: (action: () => void) => void;
  onVisualPick: (
    frame: HTMLIFrameElement,
    screen: Screen,
    x: number,
    y: number,
    parent: boolean,
    opts?: { deep?: boolean; detail?: number; frame?: FrameIdentity },
  ) => void;
  onVisualHover: (frame: HTMLIFrameElement, x: number, y: number) => void;
  annotations?: readonly UIAnnotation[];
  activeAnnotationId?: string | null;
  onSelectAnnotation?: (id: string | null) => void;
  onCreateAnnotation: (draft: {
    screen: Screen;
    frame?: FrameIdentity;
    mode: AnnotationCaptureMode;
    note: string;
    target: UIAnnotationTarget;
    pin: { x: number; y: number };
    areaRect?: { x: number; y: number; width: number; height: number };
  }) => void;
  pageAdapter?: ScreensBoardPageAdapter;
  topRightControls?: ReactNode;
};

function ToolButton({ label, children, pressed, disabled, onClick }: { label: string; children: ReactNode; pressed?: boolean; disabled?: boolean; onClick: () => void }) {
  return <Button type="button" size="sm" variant="ghost" className={styles.tool} aria-label={label} title={shortcuts[label] ? `${label} (${shortcuts[label]})` : label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>{children}</Button>;
}

export function ScreensBoard(props: Props) {
  return <ScreensBoardContent key={props.pageAdapter?.scopeKey} {...props} />;
}

function ScreensBoardContent({ isolated = false, files, screens, active: boardVisible, projectKey, groupName, baseHref, revision, screen, onSelect, onPreview, annotationRequest, onStorageError, onOpenAnnotations, onCloseAnnotations, onClearAnnotations, annotationOutputDetail, onOutputDetailChange, annotationFrozen = false, onToggleFreeze, visualEdit: editMode, onVisualTool, onVisualToolExit, onVisualPick, onVisualHover, annotations = [], activeAnnotationId = null, onSelectAnnotation, onCreateAnnotation, pageAdapter, topRightControls }: Props) {
  const [history, setHistory] = useState(() => ({ past: [] as Board[], board: createBoard(screens, groupName), future: [] as Board[] }));
  const { board } = history;
  const [writer] = useState(() => createLayoutWriter(pageAdapter?.base));
  const pageVersionSeen = useRef<string>();
  const pageDocumentSeen = useRef<WorkbenchPageDocument | null>();
  const lastLayout = useRef<{ board: Board; body: string }>();
  const viewportSave = useRef<ReturnType<typeof setTimeout>>();
  const [layoutState, setLayoutState] = useState(0);
  const [layoutError, setLayoutError] = useState('');
  const handledFrameTarget = useRef<string>();
  const readOnly = pageAdapter !== undefined && (!pageAdapter.save || !pageAdapter.base);
  const visualEdit = editMode && !readOnly;
  const canAnnotate = pageAdapter?.canAnnotate !== false;
  const frameIdentity = (key: Screen): FrameIdentity => pageAdapter?.identifyFrame?.(key)
    ?? { frameId: screenFile(key), screenId: screenFile(key) };
  const frameFile = (key: Screen) => frameIdentity(key).file ?? screenFile(key);
  const frameRoute = (key: Screen) => frameIdentity(key).route ?? `/${key}`;
  const defaultFrameName = (key: Screen) => {
    const identity = frameIdentity(key);
    return identity.label ?? screenName(identity.file ?? key);
  };
  const [reactBoardDocs, setReactBoardDocs] = useState<Record<string, string>>({});
  const [annHover, setAnnHover] = useState<{ screen: Screen; x: number; y: number; width: number; height: number; label: string } | null>(null);
  const [markersHidden, setMarkersHidden] = useState(false);
  const [annSettingsOpen, setAnnSettingsOpen] = useState(false);
  const annDragRef = useRef<{ screen: Screen; pointer: number; start: Point } | null>(null);
  const [annMarquee, setAnnMarquee] = useState<{ screen: Screen; x: number; y: number; width: number; height: number } | null>(null);
  useEffect(() => {
    if (!boardVisible) return;
    const reactKeys = screens.filter(key => isReactScreenFile(frameFile(key)) && pageAdapter?.renderFrame?.(key) === undefined);
    if (reactKeys.length === 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const knownScreenIds = reactKeys
          .map(key => frameIdentity(key).virtualScreen)
          .filter((value): value is string => Boolean(value));
        const bundled: Record<string, string> = {};
        for (const key of reactKeys) {
          const identity = frameIdentity(key);
          const file = identity.file ?? screenFile(key);
          if (cancelled) return;
          const html = await bundleScreen(files, file, {
            virtualScreen: identity.virtualScreen,
            knownScreenIds,
          });
          if (html) bundled[key] = html;
        }
        if (!cancelled) setReactBoardDocs(bundled);
      } catch {
        // Fallback keeps static placeholder doc if bundler fails to initialize
      }
    })();
    return () => { cancelled = true; };
  }, [boardVisible, files, screens, pageAdapter?.identifyFrame, pageAdapter?.renderFrame]);
  const frameDocuments = useMemo(() => boardVisible ? Object.fromEntries(screens.map(key => {
    const document = pageAdapter?.renderFrame?.(key);
    const file = frameFile(key);
    return [key, document ?? (isReactScreenFile(file)
      ? reactBoardDocs[key] ?? '<!doctype html><html><body style="margin:0;background:#0f1115;color:#9aa4b2;font:13px system-ui;display:grid;place-items:center;height:100vh">Bundling React + Tailwind…</body></html>'
      : renderScreen(files, pageAdapter?.identifyFrame?.(key)?.file ?? key, baseHref))];
  })) : {}, [boardVisible, files, screens, baseHref, reactBoardDocs, pageAdapter?.identifyFrame, pageAdapter?.renderFrame]);
  const nameOf = (key: Screen) => board.names[key] ?? defaultFrameName(key);
  const [boardLoaded, setBoardLoaded] = useState(false);
  const [fitPending, setFitPending] = useState(false);
  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<Screen | null>(screen);
  const [activeNote, setActiveNote] = useState<number | null>(null);
  const [editingNote, setEditingNote] = useState<number | null>(null);
  const nextNoteId = useRef(1);
  const resizeGesture = useRef<Resize | null>(null);
  const [resizing, setResizing] = useState<{ id: SectionId; box: Box } | null>(null);
  const noteNodes = useRef(new Map<number, HTMLDivElement>());
  const [layerParents, setLayerParents] = useState<Record<string, string>>({});
  const nextSectionId = useRef(1);
  const [selectedSection, setSelectedSection] = useState<number | 'group' | null>(null);
  const [resizeOverlay, setResizeOverlay] = useState<Box | null>(null);
  const moveRef = useRef<Move | null>(null);
  const [moving, setMoving] = useState<Move | null>(null);
  const frameNodes = useRef(new Map<Screen, HTMLElement>());
  const sectionNodes = useRef(new Map<number | 'group', HTMLDivElement>());
  const [layers, setLayers] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [manualZoom, setManualZoom] = useState<number | null>(null);
  const [bounds, setBounds] = useState({ w: 820, h: 560 });
  const [refresh, setRefresh] = useState<Record<Screen, number>>({});
  const [heldSpace, setHeldSpace] = useState(false);
  const [draggingPan, setDraggingPan] = useState(false);
  const [sketch, setSketch] = useState<Box | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [composerPosition, setComposerPosition] = useState<Point | null>(null);
  const [text, setText] = useState('');
  const [exporting, setExporting] = useState<Screen | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [copied, setCopied] = useState(false);
  const [exportStatus, setExportStatus] = useState<'preparing' | 'ready' | 'failed'>('preparing');
  const exportRequest = useRef<ReturnType<typeof prepareFigmaFrame> | null>(null);
  const copying = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const annotateButton = useRef<HTMLButtonElement>(null);
  const seenAnnotationRequest = useRef(annotationRequest);
  const group = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const frameRefs = useRef<Partial<Record<Screen, HTMLIFrameElement | null>>>({});
  // In-frame script navigations (location.assign('next.html')) are reported
  // by the preview navigation bridge; open the target frame in Preview.
  useEffect(() => {
    function onPreviewNavigationMessage(event: MessageEvent) {
      const data = event.data as { type?: unknown; href?: unknown; id?: unknown } | null;
      if (!data || data.type !== PREVIEW_NAVIGATION_MESSAGE_TYPE || typeof data.href !== 'string') return;
      const sourceKey = screens.find(key => frameRefs.current[key]?.contentWindow === event.source);
      if (!sourceKey) return;
      if (typeof data.id === 'number') {
        (event.source as Window | null)?.postMessage(
          { type: PREVIEW_NAVIGATION_ACK_MESSAGE_TYPE, id: data.id, handled: true },
          '*',
        );
      }
      try {
        const sourceFile = frameFile(sourceKey) || 'index.html';
        const base = new URL(sourceFile, 'https://workbench.invalid/');
        const target = new URL(data.href, base);
        const path = decodeURIComponent(target.pathname).replace(/^\/+/, '');
        const baseName = path.split('/').pop() ?? path;
        const targetKey = screens.find(key => key === path || key === baseName)
          ?? screens.find(key => {
            const file = frameFile(key);
            return file === path || (file.split('/').pop() ?? file) === baseName;
          });
        if (targetKey) onPreview(targetKey);
      } catch { /* Ignore navigations outside the board. */ }
    }
    window.addEventListener('message', onPreviewNavigationMessage);
    return () => window.removeEventListener('message', onPreviewNavigationMessage);
  }, [screens, onPreview, pageAdapter?.identifyFrame]);
  const drag = useRef<{ start: Point; pan: Point } | { start: Point; section: true } | null>(null);
  const suppressClick = useRef(false);
  const availableTool = (readOnly && (tool === 'section' || tool === 'text')) || (!canAnnotate && tool === 'comment') ? 'select' : tool;
  const effectiveTool = heldSpace || draggingPan ? 'pan' : visualEdit ? 'edit' : availableTool;
  const annotationActive = availableTool === 'comment' && !visualEdit;
  const focusCanvas = () => canvas.current?.focus({ preventScroll: true });
  const visibleScreens = screens.filter(key => !board.deletedFrames?.includes(key));
  const rowWidth = Math.max(1, visibleScreens.reduce((total, key) => total + size(board, key).w, 0));
  const maxHeight = Math.max(1, ...visibleScreens.map(key => size(board, key).h));
  const fit = clamp(Math.min((bounds.w - 110) / rowWidth, (bounds.h - 181) / maxHeight, .62));
  const zoom = manualZoom ?? fit;

  useLayoutEffect(() => {
    root.current?.toggleAttribute('inert', !boardLoaded);
  }, [boardLoaded]);

  useEffect(() => {
    if (pageAdapter) return;
    let active = true;
    void loadWorkbenchBoard(projectKey).then(saved => {
      if (!active) return;
      if (saved) {
        nextSectionId.current = Math.max(0, ...saved.sections.map(section => section.id)) + 1;
        nextNoteId.current = Math.max(0, ...saved.notes.map(note => note.id)) + 1;
        setHistory({ past: [], board: saved, future: [] });
      }
      setBoardLoaded(true);
    }).catch(error => { if (active) onStorageError('Screens', error); });
    return () => { active = false; };
  }, [onStorageError, projectKey, pageAdapter]);

  useEffect(() => {
    if (pageAdapter || !boardLoaded) return;
    void saveLocalState('board', board, projectKey === 'atlas' ? undefined : projectKey).then(
      () => onStorageError('Screens'),
      error => onStorageError('Screens', error),
    );
  }, [board, boardLoaded, onStorageError, projectKey, pageAdapter]);

  function hydratePageLayout(adapter: ScreensBoardPageAdapter) {
    pageDocumentSeen.current = adapter.document;
    pageVersionSeen.current = adapter.base?.pageVersion;
    writer.base = adapter.base;
    try {
      const fallback = createBoard(screens, groupName);
      fallback.names = Object.fromEntries(screens.map(key => [key, defaultFrameName(key)]));
      const saved = pageBoard(adapter.document, fallback);
      const viewport = saved.viewport ?? { pan: origin, zoom: null };
      lastLayout.current = { board: saved, body: JSON.stringify({ ...saved, viewport }) };
      nextSectionId.current = Math.max(0, ...saved.sections.map(section => section.id)) + 1;
      nextNoteId.current = Math.max(0, ...saved.notes.map(note => note.id)) + 1;
      setHistory({ past: [], board: saved, future: [] });
      setPan(viewport.pan);
      setManualZoom(viewport.zoom);
      setBoardLoaded(true);
      setLayoutError('');
      onStorageError('Screens', undefined, adapter.scopeKey);
    } catch (error) {
      setBoardLoaded(false);
      setLayoutError(error instanceof Error ? error.message : 'Could not read the Screens layout.');
      onStorageError('Screens', error, adapter.scopeKey);
    }
  }

  const refreshLayoutState = () => setLayoutState(value => value + 1);
  function saveLayout() {
    if (readOnly && (writer.desired || writer.saving)) return Promise.resolve(false);
    clearTimeout(viewportSave.current);
    viewportSave.current = undefined;
    return writer.flush(refreshLayoutState);
  }

  function discardLayout() {
    if (!pageAdapter || writer.saving) return false;
    clearTimeout(viewportSave.current);
    viewportSave.current = undefined;
    writer.desired = undefined;
    writer.error = undefined;
    hydratePageLayout(pageAdapter);
    return true;
  }

  useWorkbenchPageDraft(pageAdapter, {
    dirty: Boolean(writer.desired || writer.saving),
    saving: Boolean(writer.saving),
    save: saveLayout,
    discard: discardLayout,
  });

  useEffect(() => {
    if (!pageAdapter) return;
    const incoming = pageAdapter.base?.pageVersion;
    const body = JSON.stringify({ ...board, viewport: { pan, zoom: manualZoom } });
    const edited = boardLoaded && !readOnly && body !== lastLayout.current?.body;
    const changed = pageDocumentSeen.current !== pageAdapter.document || pageVersionSeen.current !== incoming;
    if (changed && !edited && !writer.saving && !writer.desired
      && (!incoming || incoming !== writer.lastWriteFrom)) {
      const ownSave = boardLoaded && incoming && incoming === writer.base?.pageVersion;
      if (!ownSave) {
        hydratePageLayout(pageAdapter);
        return;
      }
      pageDocumentSeen.current = pageAdapter.document;
      pageVersionSeen.current = incoming;
    }
    if (!edited || readOnly || !pageAdapter.save) return;
    const movedViewportOnly = board === lastLayout.current?.board;
    lastLayout.current = { board, body };
    clearTimeout(viewportSave.current);
    viewportSave.current = undefined;
    writer.desired = { body, save: pageAdapter.save, report(error) {
      setLayoutError(error === undefined ? '' : error instanceof Error ? error.message : 'Could not save the Screens layout.');
      onStorageError('Screens', error, pageAdapter.scopeKey);
    } };
    if (writer.error !== undefined) return;
    const persist = () => {
      viewportSave.current = undefined;
      void writer.flush(refreshLayoutState);
    };
    // Keep the trailing viewport save bound to the originating Page, including on unmount.
    if (movedViewportOnly) {
      viewportSave.current = setTimeout(persist, 350);
      refreshLayoutState();
    }
    else persist();
  }, [board, boardLoaded, groupName, layoutState, manualZoom, onStorageError, pageAdapter, pan, readOnly, screens, writer]);

  useEffect(() => {
    const target = pageAdapter?.frameTarget;
    if (!boardVisible || !boardLoaded || !target || handledFrameTarget.current === target.requestId) return;
    const key = visibleScreens.find(candidate => frameIdentity(candidate).frameId === target.frameId);
    const node = key === undefined ? undefined : frameNodes.current.get(key);
    if (key === undefined || !node) return;
    handledFrameTarget.current = target.requestId;
    selectFrame(key);
    node.querySelector<HTMLButtonElement>('button[data-movable-frame]')?.focus({ preventScroll: true });
    node.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [boardVisible, boardLoaded, pageAdapter, visibleScreens]);

  useLayoutEffect(() => {
    if (!fitPending) return;
    const surface = canvas.current?.getBoundingClientRect();
    const content = layoutBounds();
    if (surface && content) {
      setPan(previous => ({
        x: previous.x + (surface.left + surface.width / 2) - (content.left + content.right) / 2,
        y: previous.y + (surface.top + (surface.height - 70) / 2) - (content.top + content.bottom) / 2,
      }));
    }
    setFitPending(false);
  }, [fitPending]);

  useLayoutEffect(() => {
    const section = selectedSection === null ? null : sectionNodes.current.get(selectedSection);
    const surface = group.current;
    if (!section || !surface || effectiveTool !== 'select') {
      setResizeOverlay(null);
      return;
    }
    const rect = section.getBoundingClientRect();
    const world = surface.getBoundingClientRect();
    setResizeOverlay({ x: rect.left - world.left, y: rect.top - world.top, width: rect.width, height: rect.height });
  }, [selectedSection, effectiveTool, board, zoom, bounds, resizing, moving]);

  useLayoutEffect(() => {
    if (!layers) return;
    const sections = [...sectionNodes.current].map(([id, node]) => ({ id, rect: node.getBoundingClientRect() }))
      .sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height);
    const parents: Record<string, string> = {};
    function assign(id: string, rect: DOMRect) {
      const parent = sections.find(section => contains(section.rect, rect));
      if (parent) parents[id] = `section-${parent.id}`;
    }
    for (const section of sections) {
      const area = section.rect.width * section.rect.height;
      const parent = sections.find(candidate => candidate.rect.width * candidate.rect.height > area && contains(candidate.rect, section.rect));
      if (parent) parents[`section-${section.id}`] = `section-${parent.id}`;
    }
    for (const [key, node] of frameNodes.current) {
      const rect = node.querySelector('iframe')?.getBoundingClientRect();
      if (rect) assign(`frame-${key}`, rect);
    }
    for (const [id, node] of noteNodes.current) assign(`note-${id}`, node.getBoundingClientRect());
    setLayerParents(parents);
  }, [board, layers, zoom]);

  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0 && entry.contentRect.height > 0) {
        setBounds({ w: node.clientWidth, h: node.clientHeight });
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      if (resizeGesture.current) return;
      if (event.ctrlKey || event.metaKey) {
        setManualZoom(previous => clamp((previous ?? fit) * Math.exp(-event.deltaY * .006)));
      } else {
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.h : 1;
        setPan(previous => ({ x: previous.x - event.deltaX * unit, y: previous.y - event.deltaY * unit }));
      }
    }
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [fit, bounds.h]);

  useEffect(() => {
    function release() { setHeldSpace(false); }
    function press(event: KeyboardEvent) {
      if (event.code !== 'Space' || !(root.current?.contains(document.activeElement) || canvas.current?.matches(':hover'))) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, dialog, summary') || target.matches('button:focus-visible, a:focus-visible'))) return;
      event.preventDefault();
      setHeldSpace(true);
    }
    function keyup(event: KeyboardEvent) { if (event.code === 'Space') release(); }
    window.addEventListener('keydown', press);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
    return () => {
      window.removeEventListener('keydown', press);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
    };
  }, []);

  function worldPoint(event: { clientX: number; clientY: number }): Point {
    const rect = group.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom };
  }

  function beginDraft(next: Draft, clientX: number, clientY: number) {
    const rect = canvas.current!.getBoundingClientRect();
    setText('');
    setDraft(next);
    if (next.kind === 'comment') {
      setAnnHover(null);
      onSelectAnnotation?.(null);
      setComposerPosition({ x: clientX - rect.left, y: clientY - rect.top });
      return;
    }
    setComposerPosition({
      x: Math.max(8, Math.min(clientX - rect.left + 10, rect.width - 294)),
      y: Math.max(8, Math.min(clientY - rect.top + 12, rect.height - 72)),
    });
  }

  function markFrame(rect: DOMRect, key: Screen, viewport: Point) {
    const { w, h } = size(board, key);
    const localX = viewport.x * w;
    const localY = viewport.y * h;
    const frame = frameRefs.current[key];
    const doc = frame?.contentDocument;
    const filePath = frameFile(key);
    let annotationTarget: UIAnnotationTarget;
    const el = doc?.elementFromPoint?.(localX, localY);
    if (doc && el && el !== doc.documentElement && el !== doc.body) {
      annotationTarget = extractElementAnnotationTarget(doc, el, {
        filePath,
        source: files[filePath],
        viewport: { width: w, height: h, route: frameRoute(key) },
      });
    } else {
      annotationTarget = {
        filePath,
        elementLabel: nameOf(key),
        cssSelector: 'body',
        tailwindClasses: [],
        computedStyles: { fontSize: '', color: '', backgroundColor: '', padding: '', margin: '', display: '' },
        boundingBox: { x: Math.round(localX), y: Math.round(localY), width: 0, height: 0 },
        viewport: { width: w, height: h, route: frameRoute(key) },
      };
    }
    setAnnHover(null);
    beginDraft(
      {
        kind: 'comment',
        screen: key,
        viewport,
        annotationMode: 'element',
        annotationTarget,
      },
      rect.left + viewport.x * rect.width,
      rect.top + viewport.y * rect.height,
    );
  }

  function layoutBounds() {
    const rects = [...sectionNodes.current.values(), ...frameNodes.current.values()]
      .map(node => node.getBoundingClientRect()).filter(rect => rect.width && rect.height);
    if (!rects.length) return null;
    return {
      left: Math.min(...rects.map(rect => rect.left)),
      top: Math.min(...rects.map(rect => rect.top)),
      right: Math.max(...rects.map(rect => rect.right)),
      bottom: Math.max(...rects.map(rect => rect.bottom)),
    };
  }

  function fitBoard() {
    const rect = layoutBounds();
    if (!rect) return;
    const next = clamp(Math.min(
      zoom * (bounds.w - 65) / (rect.right - rect.left),
      zoom * (bounds.h - 138) / (rect.bottom - rect.top),
      .62,
    ));
    setManualZoom(next);
    setFitPending(true);
  }

  function update(edit: (current: Board) => Board) {
    if (readOnly) return;
    setHistory(current => ({ past: [...current.past, current.board], board: edit(current.board), future: [] }));
  }

  function undo() {
    if (readOnly) return;
    setHistory(current => {
      const previous = current.past.at(-1);
      return previous ? { board: previous, past: current.past.slice(0, -1), future: [current.board, ...current.future] } : current;
    });
  }

  function redo() {
    if (readOnly) return;
    setHistory(current => {
      const [next, ...future] = current.future;
      return next ? { board: next, past: [...current.past, current.board], future } : current;
    });
  }

  function chooseTool(next: Tool) {
    if ((readOnly && (next === 'section' || next === 'text')) || (next === 'comment' && !canAnnotate)) return;
    if (visualEdit) {
      onVisualToolExit(() => applyTool(next));
      return;
    }
    applyTool(next);
  }

  function clearAnnotationPointer() {
    annDragRef.current = null;
    setAnnMarquee(null);
    setAnnHover(null);
  }

  function applyTool(next: Tool) {
    setTool(next);
    setSelectedSection(null);
    setActiveNote(null);
    setEditingNote(null);
    setText('');
    setDraft(null);
    setSketch(null);
    clearAnnotationPointer();
  }

  function closeAnnotationDraft() {
    setDraft(null);
    focusCanvas();
  }

  useEffect(() => {
    if (annotationRequest === seenAnnotationRequest.current) return;
    seenAnnotationRequest.current = annotationRequest;
    if (!annotationRequest) return;
    chooseTool(annotationRequest.tool);
    focusCanvas();
  }, [annotationRequest]);

  function selectFrame(key: Screen) {
    setSelected(key);
    setSelectedSection(null);
    setActiveNote(null);
    setEditingNote(null);
    onSelect(key);
  }

  function changeNote(id: number, patch: Partial<CanvasNote>) {
    update(current => ({ ...current, notes: current.notes.map(note => note.id === id ? { ...note, ...patch } : note) }));
  }

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function prepareExport(key: Screen) {
    const frame = frameRefs.current[key];
    const { w, h } = size(board, key);
    setCopyStatus('');
    setCopied(false);
    setExportStatus('preparing');
    const request = frame
      ? prepareFigmaFrame(frame, { revision, name: nameOf(key), width: w, height: h })
      : Promise.reject(new Error('Screen is still loading.'));
    exportRequest.current = request;
    void request.then(() => {
      if (exportRequest.current === request) setExportStatus('ready');
    }, () => {
      if (exportRequest.current === request) {
        setExportStatus('failed');
        setCopyStatus('Could not prepare this screen. Try again.');
      }
    });
  }

  function openExport() {
    if (!selected) return;
    setExporting(selected);
    dialog.current?.showModal();
    // Focus the dialog, not its first control, so no focus ring paints on open.
    dialog.current?.focus({ preventScroll: true });
    prepareExport(selected);
  }

  async function copyFrame() {
    if (!exporting || !exportRequest.current || copying.current || copied) return;
    if (exportStatus === 'failed') {
      prepareExport(exporting);
      return;
    }
    const request = exportRequest.current;
    copying.current = true;
    try {
      // Defer the HTML blob, not the write, to retain browser click activation.
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': request })]);
      if (exportRequest.current === request) {
        setCopyStatus('');
        setCopied(true);
      }
    } catch {
      if (exportRequest.current === request) setCopyStatus('Could not copy. Check clipboard permissions and try again.');
    } finally {
      copying.current = false;
    }
  }

  const selectedNote = board.notes.find(note => note.id === activeNote);
  const selectionSize = selected ? size(board, selected) : null;
  const sectionSketch = sketch ?? (draft?.kind === 'section' ? draft.box : null);
  const labels = { text: 'Note text', section: 'Section name' };

  function createTextAt(point: Point) {
    const note: CanvasNote = { ...point, id: nextNoteId.current++, text: 'Text', size: 28, bold: false, italic: false, align: 'left' };
    update(current => ({ ...current, notes: [...current.notes, note] }));
    setTool('select');
    setSelected(null);
    setSelectedSection(null);
    setDraft(null);
    setSketch(null);
    setActiveNote(note.id);
    setEditingNote(note.id);
  }

  function createSectionBox(box: Box) {
    const section: Section = { ...box, name: 'Section', id: nextSectionId.current++ };
    update(current => ({ ...current, sections: [...current.sections, section] }));
    setTool('select');
    setSelected(null);
    setActiveNote(null);
    setEditingNote(null);
    setDraft(null);
    setSketch(null);
    setSelectedSection(section.id);
    focusCanvas();
  }

  function handleCanvasClick(event: React.MouseEvent<HTMLDivElement>) {
    if (suppressClick.current || effectiveTool === 'pan' || event.target instanceof Element && event.target.closest('button, form, textarea, input')) return;
    focusCanvas();
    if (effectiveTool === 'text') {
      createTextAt(worldPoint(event));
    } else if (effectiveTool === 'select') {
      setSelected(null);
      setSelectedSection(null);
      setActiveNote(null);
      setEditingNote(null);
    }
  }

  function selectSection(id: number | 'group') {
    if (effectiveTool !== 'select' || suppressClick.current) return;
    setSelected(null);
    setActiveNote(null);
    setEditingNote(null);
    setSelectedSection(id);
  }

  function resizedBox(gesture: Resize, point: Point): Box {
    const { box, corner, start } = gesture;
    const dx = point.x - start.x;
    const dy = point.y - start.y;
    const left = corner.endsWith('w') ? Math.min(box.x + dx, box.x + box.width - 48) : box.x;
    const right = corner.endsWith('e') ? Math.max(box.x + box.width + dx, box.x + 48) : box.x + box.width;
    const top = corner.startsWith('n') ? Math.min(box.y + dy, box.y + box.height - 48) : box.y;
    const bottom = corner.startsWith('s') ? Math.max(box.y + box.height + dy, box.y + 48) : box.y + box.height;
    return { x: left, y: top, width: right - left, height: bottom - top };
  }

  function saveSectionSize(id: SectionId, box: Box) {
    update(current => id === 'group'
      ? { ...current, groupOffset: { x: box.x, y: box.y }, groupSize: { width: box.width, height: box.height } }
      : { ...current, sections: current.sections.map(section => section.id === id ? { ...section, ...box } : section) });
  }

  function sectionGeometry(id: SectionId): Box | undefined {
    if (id !== 'group') return board.sections.find(section => section.id === id);
    const node = sectionNodes.current.get('group');
    if (node) return { ...board.groupOffset, width: node.offsetWidth / zoom, height: node.offsetHeight / zoom };
  }

  const selectedLayer = selectedSection !== null ? `section-${selectedSection}`
    : activeNote !== null ? `note-${activeNote}` : selected ? `frame-${selected}` : null;

  function layerItems(): Layer[] {
    const sections = board.sections.map(section => ({ id: section.id as SectionId, name: section.name }));
    if (!board.groupDeleted) sections.unshift({ id: 'group', name: board.groupName });
    const items: Layer[] = [
      ...sections.map(({ id, name }): Layer => ({
        id: `section-${id}`, kind: 'section', name,
        select: () => { chooseTool('select'); suppressClick.current = false; selectSection(id); },
      })),
      ...visibleScreens.map((key): Layer => ({
        id: `frame-${key}`, kind: 'frame', name: nameOf(key),
        select: () => { chooseTool('select'); selectFrame(key); },
      })),
      ...board.notes.map((note): Layer => ({
        id: `note-${note.id}`, kind: 'note', name: note.text,
        select: () => { chooseTool('select'); setSelected(null); setActiveNote(note.id); },
      })),
    ];
    const byId = new Map(items.map(item => [item.id, item]));
    return items.filter(item => {
      const parent = byId.get(layerParents[item.id] ?? '');
      if (!parent) return true;
      (parent.children ??= []).push(item);
      return false;
    });
  }

  function resizeHandles(id: SectionId) {
    if (selectedSection !== id || effectiveTool !== 'select') return null;
    return (['nw', 'ne', 'sw', 'se'] as const).map(corner => (
      <button type="button" key={corner} data-canvas-control className={styles.resizeHandle} data-corner={corner}
        aria-label={`Resize section ${corner.toUpperCase()}`}
        onClick={event => event.stopPropagation()}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0 || !canvas.current) return;
          const box = sectionGeometry(id);
          if (!box) return;
          event.stopPropagation();
          event.preventDefault();
          resizeGesture.current = { id, corner, start: worldPoint(event), box, pointer: event.pointerId };
          canvas.current.setPointerCapture(event.pointerId);
          suppressClick.current = true;
        }}
        onKeyDown={event => {
          const offsets: Record<string, Point> = {
            ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
            ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
          };
          const offset = offsets[event.key];
          const box = sectionGeometry(id);
          if (!offset || !box) return;
          event.preventDefault();
          const step = event.shiftKey ? 10 : 1;
          saveSectionSize(id, resizedBox({ id, corner, start: origin, box, pointer: 0 }, { x: offset.x * step, y: offset.y * step }));
        }} />
    ));
  }

  function deleteSection() {
    if (selectedSection === null) return;
    const id = selectedSection;
    update(current => id === 'group'
      ? { ...current, groupDeleted: true }
      : { ...current, sections: current.sections.filter(section => section.id !== id) });
    setSelectedSection(null);
    focusCanvas();
  }

  function deleteSelection() {
    if (selectedSection !== null) {
      deleteSection();
      return;
    } else if (selectedNote) {
      update(current => ({ ...current, notes: current.notes.filter(note => note.id !== selectedNote.id) }));
      setActiveNote(null);
      setEditingNote(null);
    } else if (selected && visibleScreens.includes(selected)) {
      update(current => ({ ...current, deletedFrames: [...(current.deletedFrames ?? []), selected] }));
      setSelected(null);
    } else {
      return;
    }
    focusCanvas();
  }

  function moveContents(target: MoveTarget) {
    const frames = target.kind === 'frame' ? [target.key] : [];
    if (target.kind === 'section' || target.kind === 'group') {
      const box = sectionNodes.current.get(target.kind === 'group' ? 'group' : target.id)?.getBoundingClientRect();
      if (box) for (const [key, node] of frameNodes.current) {
        const artboard = node.querySelector('iframe')?.getBoundingClientRect();
        if (artboard && contains(box, artboard)) frames.push(key);
      }
    }
    return frames;
  }

  function beginMove(event: ReactPointerEvent<HTMLElement>, target: MoveTarget) {
    if (readOnly || effectiveTool !== 'select' || !event.isPrimary || event.button !== 0 ||
        (event.target as Element).closest('input, textarea, [data-canvas-control]')) return;
    moveRef.current = { target, frames: moveContents(target), start: { x: event.clientX, y: event.clientY },
      delta: origin, pointer: event.pointerId, zoom, moved: false };
  }

  function trackMove(event: ReactPointerEvent<HTMLDivElement>) {
    const move = moveRef.current;
    if (!move || move.pointer !== event.pointerId) return false;
    const x = event.clientX - move.start.x;
    const y = event.clientY - move.start.y;
    if (!move.moved && Math.hypot(x, y) < 4) return true;
    if (!move.moved) {
      event.currentTarget.setPointerCapture(event.pointerId);
      if (move.target.kind === 'frame') selectFrame(move.target.key);
      if (move.target.kind === 'group' || move.target.kind === 'section') {
        selectSection(move.target.kind === 'group' ? 'group' : move.target.id);
      }
      suppressClick.current = true;
      move.moved = true;
    }
    move.delta = { x: x / move.zoom, y: y / move.zoom };
    setMoving({ ...move });
    return true;
  }

  function commitMove(event: ReactPointerEvent<HTMLDivElement>) {
    const move = moveRef.current;
    if (!move || move.pointer !== event.pointerId) return false;
    moveRef.current = null;
    setMoving(null);
    if (!move.moved) return true;
    applyMove(move.target, move.frames, {
      x: (event.clientX - move.start.x) / move.zoom,
      y: (event.clientY - move.start.y) / move.zoom,
    });
    return true;
  }

  function applyMove(target: MoveTarget, frames: Screen[], delta: Point) {
    update(current => {
      const frameOffsets = { ...current.frameOffsets };
      for (const key of frames) frameOffsets[key] = plus(frameOffsets[key] ?? origin, delta);
      if (target.kind === 'group') return { ...current, frameOffsets, groupOffset: plus(current.groupOffset, delta) };
      if (target.kind === 'section') return { ...current, frameOffsets, sections: current.sections.map(section =>
        section.id === target.id ? { ...section, ...plus(section, delta) } : section) };
      return { ...current, frameOffsets };
    });
  }

  function nudgeCanvasObject(event: React.KeyboardEvent<HTMLDivElement>) {
    if (readOnly || effectiveTool !== 'select' || event.metaKey || event.ctrlKey || event.altKey) return;
    const directions: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
    };
    const vector = directions[event.key];
    if (!vector || event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
    const element = event.target;
    const sectionId = element.closest<HTMLElement>('[data-section]')?.dataset.section;
    const frameId = element.closest<HTMLElement>('[data-screen]')?.dataset.screen;
    let target: MoveTarget | undefined;
    if (element.matches('[data-movable-frame]') && frameId && screens.includes(frameId)) target = { kind: 'frame', key: frameId };
    else if (element.matches('[data-canvas-name]') && sectionId) target = sectionId === 'group' ? { kind: 'group' } : { kind: 'section', id: Number(sectionId) };
    if (!target) return;
    event.preventDefault();
    const frames = moveContents(target);
    const step = event.shiftKey ? 10 : 1;
    applyMove(target, frames, { x: vector.x * step, y: vector.y * step });
  }

  const translation = (point: Point) => `${point.x * zoom}px ${point.y * zoom}px`;

  function finishDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (commitMove(event)) return;
    const gesture = drag.current;
    if (!gesture) return;
    drag.current = null;
    setSketch(null);
    setDraggingPan(false);
    if ('section' in gesture) {
      const box = sectionBox(gesture.start, worldPoint(event));
      if (box.width * zoom >= 12 && box.height * zoom >= 12) {
        createSectionBox(box);
      } else {
        createSectionBox({
          x: gesture.start.x,
          y: gesture.start.y,
          width: 360 / zoom,
          height: 220 / zoom,
        });
      }
    }
  }

  if (layoutError && !boardLoaded) return <div className={styles.root}><p role="alert">{layoutError}</p></div>;

  return <div ref={root} className={styles.root} aria-busy={!boardLoaded} onKeyDown={event => {
    if (event.key === 'Escape' && draft) {
      event.preventDefault();
      if (draft.kind === 'comment') closeAnnotationDraft();
      else { chooseTool('select'); focusCanvas(); }
      return;
    }
    if ((event.target as HTMLElement).closest('input, textarea, dialog, select, [contenteditable]')) return;
    if (event.key === 'Escape') {
      chooseTool('select');
      if (tool === 'comment') annotateButton.current?.focus();
    }
    if (!readOnly && !event.defaultPrevented && !event.repeat && !event.nativeEvent.isComposing &&
      !event.metaKey && !event.ctrlKey && !event.altKey &&
      effectiveTool === 'select' &&
      (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      deleteSelection();
      return;
    }
    const key = event.key.toLowerCase();
    if (!event.metaKey && !event.ctrlKey && !event.altKey) {
      if (!readOnly && key === 'e') { event.preventDefault(); onVisualTool(!visualEdit); return; }
      const tools: Partial<Record<string, Tool>> = { v: 'select', h: 'pan', t: 'text', s: 'section', c: 'comment' };
      const next = tools[key];
      if (next) {
        if (next === 'comment' && tool === 'comment') return;
        event.preventDefault();
        chooseTool(next);
      }
    }
    if (event.code === 'Digit1' && event.shiftKey) { event.preventDefault(); fitBoard(); }
    if (!readOnly && (event.metaKey || event.ctrlKey) && key === 'z') {
      if (visualEdit) return;
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    }
  }}>
    <div className={styles.canvas} ref={canvas} data-tool={effectiveTool} data-dragging={draggingPan} data-moving={!!moving} tabIndex={0} aria-label="Screens canvas"
      onKeyDown={event => {
        nudgeCanvasObject(event);
        if (event.target !== event.currentTarget || event.key !== 'Enter') return;
        const rect = canvas.current!.getBoundingClientRect();
        const clientX = rect.left + rect.width / 2;
        const clientY = rect.top + rect.height / 2;
        const point = worldPoint({ clientX, clientY });
        if (effectiveTool === 'text') createTextAt(point);
        if (effectiveTool === 'section') createSectionBox({ ...point, width: 360 / zoom, height: 220 / zoom });
      }}
      onClick={handleCanvasClick}
      onPointerDown={event => {
        suppressClick.current = false;
        if (moveRef.current?.pointer === event.pointerId) return;
        if (event.button !== 0 || (event.target as Element).closest('form, [data-canvas-control]') || (effectiveTool !== 'pan' && effectiveTool !== 'section')) return;
        event.preventDefault();
        focusCanvas();
        suppressClick.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = effectiveTool === 'pan'
          ? { start: { x: event.clientX, y: event.clientY }, pan }
          : { start: worldPoint(event), section: true };
        if (effectiveTool === 'pan') setDraggingPan(true);
      }}
      onPointerMove={event => {
        const resize = resizeGesture.current;
        if (resize?.pointer === event.pointerId) {
          setResizing({ id: resize.id, box: resizedBox(resize, worldPoint(event)) });
          return;
        }
        if (trackMove(event)) return;
        const gesture = drag.current;
        if (!gesture) return;
        if ('section' in gesture) setSketch(sectionBox(gesture.start, worldPoint(event)));
        else setPan({ x: gesture.pan.x + event.clientX - gesture.start.x, y: gesture.pan.y + event.clientY - gesture.start.y });
      }}
      onPointerUp={event => {
        const resize = resizeGesture.current;
        if (resize?.pointer !== event.pointerId) { finishDrag(event); return; }
        const point = worldPoint(event);
        if (point.x !== resize.start.x || point.y !== resize.start.y) saveSectionSize(resize.id, resizedBox(resize, point));
        resizeGesture.current = null;
        setResizing(null);
      }}
      onPointerCancel={() => { resizeGesture.current = null; setResizing(null); moveRef.current = null; setMoving(null); }}
      onLostPointerCapture={event => {
        if (event.target !== event.currentTarget) return;
        resizeGesture.current = null;
        setResizing(null);
        moveRef.current = null;
        setMoving(null);
        drag.current = null;
        setSketch(null);
        setDraggingPan(false);
      }}>
      <div className={styles.world}>
        <div ref={group} className={styles.group} aria-label={groupName} style={{ translate: `${pan.x}px ${pan.y}px` }} data-canvas-world>
          {!board.groupDeleted && <div className={styles.groupBackdrop} data-section="group" data-selected={selectedSection === 'group'}
            ref={node => { if (node) sectionNodes.current.set('group', node); else sectionNodes.current.delete('group'); }}
            style={{
              translate: translation(resizing?.id === 'group' ? resizing.box : plus(board.groupOffset, moving?.target.kind === 'group' ? moving.delta : origin)),
              width: resizing?.id === 'group' ? resizing.box.width * zoom : board.groupSize && board.groupSize.width * zoom,
              height: resizing?.id === 'group' ? resizing.box.height * zoom : board.groupSize && board.groupSize.height * zoom,
            }}
            onPointerDown={event => beginMove(event, { kind: 'group' })}
            onClick={event => { if (effectiveTool === 'select') { event.stopPropagation(); selectSection('group'); } }}>
            <div className={styles.groupTitle}><Folder size={14} />
              <CanvasName name={board.groupName} kind="section" selected={selectedSection === 'group'} editable={!readOnly && effectiveTool === 'select'}
                onSelect={() => selectSection('group')} onRename={name => update(current => ({ ...current, groupName: name }))} />
            </div>
          </div>}
          <div className={styles.groupSpacer} aria-hidden="true" />
          {board.sections.map(section => {
            const offset = moving?.target.kind === 'section' && moving.target.id === section.id ? moving.delta : origin;
            const box = resizing?.id === section.id ? resizing.box : section;
            return <div className={styles.sectionBox} data-section={section.id} data-selected={selectedSection === section.id} key={section.id}
              ref={node => { if (node) sectionNodes.current.set(section.id, node); else sectionNodes.current.delete(section.id); }}
              onPointerDown={event => beginMove(event, { kind: 'section', id: section.id })}
              onClick={event => { if (effectiveTool === 'select') { event.stopPropagation(); selectSection(section.id); } }}
              style={{ left: box.x * zoom, top: box.y * zoom, width: box.width * zoom, height: box.height * zoom, translate: translation(offset) }}>
              <div className={styles.sectionLabel}>
                <CanvasName name={section.name} kind="section" editable={!readOnly && effectiveTool === 'select'} selected={selectedSection === section.id}
                  onSelect={() => selectSection(section.id)} onRename={name => update(current => ({ ...current, sections: current.sections.map(item => item.id === section.id ? { ...item, name } : item) }))} />
              </div>
            </div>;
          })}
          {!readOnly && resizeOverlay && selectedSection !== null && <div className={styles.resizeOverlay} style={{
            left: resizeOverlay.x, top: resizeOverlay.y, width: resizeOverlay.width, height: resizeOverlay.height,
          }}>{resizeHandles(selectedSection)}</div>}
          {sectionSketch && (
            <div className={styles.sectionBox} data-sketch style={{ left: sectionSketch.x * zoom, top: sectionSketch.y * zoom, width: sectionSketch.width * zoom, height: sectionSketch.height * zoom }}>
              <div className={styles.sectionLabel}><span>Section</span></div>
            </div>
          )}
          <div className={styles.frames}>
            {visibleScreens.map(key => {
              const { w, h, label } = size(board, key);
              const active = (visualEdit ? screen : selected) === key;
              const offset = plus(board.frameOffsets[key] ?? origin, moving?.frames.includes(key) ? moving.delta : origin);
              const name = nameOf(key);
              const identity = frameIdentity(key);
              const file = identity.file ?? screenFile(key);
              const react = isReactScreenFile(file);
              return <article key={key} className={styles.frame} style={{ width: w * zoom, translate: translation(offset) }} data-selected={active}
                data-screen={key} data-frame-id={pageAdapter ? identity.frameId : undefined} ref={node => { if (node) frameNodes.current.set(key, node); else frameNodes.current.delete(key); }}
                onPointerDown={event => beginMove(event, { kind: 'frame', key })}>
                <header className={styles.frameHeader}>
                  <CanvasName name={name} kind="frame" selected={active} editable={!readOnly && effectiveTool === 'select'}
                    onSelect={() => { if (!suppressClick.current && effectiveTool === 'select') selectFrame(key); }}
                    onRename={value => update(current => ({ ...current, names: { ...current.names, [key]: value } }))} />
                  <div className={styles.frameActions} data-canvas-control>
                    <ToolButton label={`Refresh ${name}`} onClick={() => setRefresh(previous => ({ ...previous, [key]: (previous[key] ?? 0) + 1 }))}><RotateCw /></ToolButton>
                  </div>
                </header>
                <div className={styles.frameBody} style={{ height: h * zoom }}>
                  {boardVisible && <iframe key={refresh[key]} title={name} ref={node => { frameRefs.current[key] = node; }} tabIndex={-1} sandbox={react ? (isolated ? "allow-scripts" : "allow-same-origin allow-scripts") : isolated ? "allow-same-origin" : "allow-same-origin allow-scripts"}
                    referrerPolicy={isolated ? 'no-referrer' : undefined}
                    srcDoc={isolated ? cloudPreviewDocument(frameDocuments[key] ?? '', react) : frameDocuments[key]} style={{ width: w, height: h, transform: `scale(${zoom})` }} />}
                  <button type="button" data-movable-frame className={styles.frameOverlay} aria-label={effectiveTool === 'edit' ? `Pick an element on ${name}` : annotationActive ? `Annotate ${name}` : `Select ${name} frame`} aria-pressed={effectiveTool === 'select' ? active : undefined}
                    onPointerDown={event => {
                      if (effectiveTool !== 'comment' || draft || event.button !== 0) return;
                      event.stopPropagation();
                      const rect = event.currentTarget.getBoundingClientRect();
                      annDragRef.current = {
                        screen: key,
                        pointer: event.pointerId,
                        start: { x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom },
                      };
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={event => {
                      const frame = frameRefs.current[key];
                      if (effectiveTool === 'edit' && frame) {
                        const bounds = frame.getBoundingClientRect();
                        onVisualHover(frame, (event.clientX - bounds.left) / zoom, (event.clientY - bounds.top) / zoom);
                        return;
                      }
                      if (effectiveTool !== 'comment' || draft || !frame) return;
                      const rect = event.currentTarget.getBoundingClientRect();
                      const x = (event.clientX - rect.left) / zoom;
                      const y = (event.clientY - rect.top) / zoom;
                      const gesture = annDragRef.current;
                      if (gesture?.pointer === event.pointerId && gesture.screen === key) {
                        const box = sectionBox(gesture.start, {
                          x: Math.max(0, Math.min(w, x)),
                          y: Math.max(0, Math.min(h, y)),
                        });
                        setAnnHover(null);
                        setAnnMarquee(box.width * zoom >= 8 && box.height * zoom >= 8 ? {
                          screen: key, x: box.x * zoom, y: box.y * zoom,
                          width: box.width * zoom, height: box.height * zoom,
                        } : null);
                        return;
                      }
                      const doc = frame.contentDocument;
                      const el = doc?.elementFromPoint(x, y);
                      if (doc && el && el !== doc.documentElement && el !== doc.body) {
                        const bounds = el.getBoundingClientRect();
                        setAnnHover({
                          screen: key, x: bounds.left * zoom, y: bounds.top * zoom,
                          width: bounds.width * zoom, height: bounds.height * zoom,
                          label: describeElementSmart(el),
                        });
                      } else {
                        setAnnHover(null);
                      }
                    }}
                    onPointerUp={event => {
                      const gesture = annDragRef.current;
                      if (gesture?.pointer !== event.pointerId || gesture.screen !== key) return;
                      clearAnnotationPointer();
                      if (effectiveTool !== 'comment' || draft) return;
                      const rect = event.currentTarget.getBoundingClientRect();
                      const end = {
                        x: Math.max(0, Math.min(w, (event.clientX - rect.left) / zoom)),
                        y: Math.max(0, Math.min(h, (event.clientY - rect.top) / zoom)),
                      };
                      const { x: left, y: top, width, height } = sectionBox(gesture.start, end);
                      if (width * zoom < 8 || height * zoom < 8) {
                        markFrame(rect, key, { x: end.x / w, y: end.y / h });
                        return;
                      }
                      const doc = frameRefs.current[key]?.contentDocument;
                      const containedElements = doc ? extractElementsInArea(doc, { left, top, width, height }) : [];
                      const pinX = left + width;
                      beginDraft(
                        {
                          kind: 'comment',
                          screen: key,
                          viewport: { x: pinX / w, y: top / h },
                          annotationMode: 'area',
                          areaRect: { x: left / w, y: top / h, width: width / w, height: height / h },
                          annotationTarget: {
                            filePath: file,
                            elementLabel: containedElements.length > 0 ? `Area (${containedElements.length} el)` : `Area ${Math.round(width)}×${Math.round(height)}`,
                            cssSelector: `area(${Math.round(left)},${Math.round(top)},${Math.round(width)}×${Math.round(height)})`,
                            tailwindClasses: [],
                            ...(containedElements.length > 0 ? { containedElements } : {}),
                            computedStyles: { fontSize: '', color: '', backgroundColor: '', padding: '', margin: '', display: '' },
                            boundingBox: { x: Math.round(left), y: Math.round(top), width: Math.round(width), height: Math.round(height) },
                            viewport: { width: w, height: h, route: frameRoute(key) },
                          },
                        },
                        rect.left + pinX * zoom,
                        rect.top + top * zoom,
                      );
                    }}
                    onPointerCancel={clearAnnotationPointer}
                    onLostPointerCapture={() => { if (annDragRef.current?.screen === key) clearAnnotationPointer(); }}
                    onPointerLeave={() => {
                      const frame = frameRefs.current[key];
                      if (effectiveTool === 'edit' && frame) onVisualHover(frame, -1, -1);
                      if (effectiveTool === 'comment') setAnnHover((cur) => (cur?.screen === key ? null : cur));
                    }}
                    onClick={event => {
                      if (effectiveTool === 'comment') {
                        if (event.detail === 0 && !draft) markFrame(event.currentTarget.getBoundingClientRect(), key, { x: .5, y: .5 });
                        return;
                      }
                      if ((suppressClick.current && event.detail > 0) || effectiveTool === 'pan') return;
                      if (effectiveTool === 'edit') {
                        const frame = frameRefs.current[key];
                        if (!frame) return;
                        event.stopPropagation();
                        focusCanvas();
                        const bounds = frame.getBoundingClientRect();
                        const x = event.detail ? event.clientX - bounds.left : bounds.width / 2;
                        const y = event.detail ? event.clientY - bounds.top : bounds.height / 2;
                        onVisualPick(frame, key, x / zoom, y / zoom, event.shiftKey, {
                          deep: event.metaKey || event.ctrlKey,
                          detail: event.detail,
                          ...(pageAdapter && { frame: identity }),
                        });
                        return;
                      }
                      if (effectiveTool === 'text') {
                        const rect = event.currentTarget.getBoundingClientRect();
                        const location = event.detail ? event : { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
                        createTextAt(worldPoint(location));
                        return;
                      }
                      selectFrame(key);
                    }} onDoubleClick={() => { if (effectiveTool === 'select') onPreview(key); }} />
                  {effectiveTool === 'comment' && !draft && annHover?.screen === key && (
                    <div className={styles.annHoverBox} style={{ left: annHover.x, top: annHover.y, width: annHover.width, height: annHover.height }}>
                      <span className={styles.annHoverLabel}>{annHover.label}</span>
                    </div>
                  )}
                  {effectiveTool === 'comment' && annMarquee?.screen === key && (
                    <div className={styles.annMarquee} style={{ left: annMarquee.x, top: annMarquee.y, width: annMarquee.width, height: annMarquee.height }} />
                  )}
                  {!markersHidden && annotations.map((item, idx) => {
                    const isActive = item.id === activeAnnotationId;
                    const matches = pageAdapter && item.frameId ? item.frameId === identity.frameId
                      : item.target.filePath === file && (!pageAdapter || !item.screen || item.screen === key || item.screen === identity.screenId);
                    if ((!annotationActive && !isActive) || !matches) return null;
                    return (
                      <div key={item.id}>
                        {item.mode === 'area' && item.areaRect && (
                          <div className={styles.annSavedArea} style={{ left: `${item.areaRect.x * 100}%`, top: `${item.areaRect.y * 100}%`, width: `${item.areaRect.width * 100}%`, height: `${item.areaRect.height * 100}%` }} />
                        )}
                        <button
                          type="button"
                          data-canvas-control
                          className={styles.annPin}
                          data-annotation-id={item.id}
                          data-mode={item.mode}
                          data-status={item.status}
                          data-active={isActive ? 'true' : undefined}
                          style={{ left: `${Math.min(item.pin.x, 1) * 100}%`, top: `${Math.min(item.pin.y, 1) * 100}%` }}
                          aria-label={`UI Annotation #${idx + 1}: ${item.note}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectAnnotation?.(isActive ? null : item.id);
                            onOpenAnnotations();
                          }}
                        >
                          {item.status === 'resolved' ? <Check size={12} weight="bold" /> : idx + 1}
                          <span className={styles.annPinHint}>{item.note}</span>
                        </button>
                      </div>
                    );
                  })}
                  {annotationActive && draft?.kind === 'comment' && draft.screen === key && <>
                    {draft.areaRect && <div className={styles.annSavedArea} style={{ left: `${draft.areaRect.x * 100}%`, top: `${draft.areaRect.y * 100}%`, width: `${draft.areaRect.width * 100}%`, height: `${draft.areaRect.height * 100}%` }} />}
                    <span aria-hidden="true" className={styles.annPin} data-mode={draft.annotationMode} style={{ left: `${draft.viewport.x * 100}%`, top: `${draft.viewport.y * 100}%`, pointerEvents: 'none' }}>{annotations.length + 1}</span>
                  </>}
                  {active && <span aria-hidden className={styles.handles}><i /><i /><i /><i /></span>}
                </div>
                <div className={styles.frameMeta}>{label}<span>{w} × {h}</span></div>
              </article>;
            })}
          </div>
          {board.notes.map(note => <CanvasText
            key={note.id}
            elementRef={node => { if (node) noteNodes.current.set(note.id, node); else noteNodes.current.delete(note.id); }}
            note={note}
            zoom={zoom}
            selected={note.id === activeNote}
            enabled={!readOnly && effectiveTool === 'select'}
            editing={!readOnly && note.id === editingNote}
            onSelect={() => { setActiveNote(note.id); setSelected(null); setSelectedSection(null); }}
            onEdit={() => setEditingNote(note.id)}
            onEditEnd={() => setEditingNote(null)}
            onChange={patch => changeNote(note.id, patch)}
            onDelete={() => {
              update(current => ({ ...current, notes: current.notes.filter(item => item.id !== note.id) }));
              setActiveNote(current => current === note.id ? null : current);
            }}
          />)}
        </div>
      </div>
    </div>
    <div className={styles.layersDock}>
      <ToolButton label="Toggle layers" pressed={layers} onClick={() => setLayers(!layers)}><Layers /></ToolButton>
      {layers && (() => {
        const items = layerItems();
        const count = items.reduce((sum, item) => sum + 1 + (item.children?.length ?? 0), 0);
        return (
          <aside className={styles.layers} aria-label="Layers">
            <div className={styles.layersHeader}>
              <strong>Layers</strong>
              <span className={styles.layersCount}>{count}</span>
            </div>
            <CanvasLayerTree items={items} selected={selectedLayer} />
          </aside>
        );
      })()}
    </div>
    <div className={styles.bottom}>
      {!readOnly && selectedSection !== null && effectiveTool === 'select' && <div className={styles.selectedTools} aria-label="Selected section actions">
        <ToolButton label="Delete section" onClick={deleteSection}><Trash2 /></ToolButton>
      </div>}
      {!readOnly && selectedNote && effectiveTool === 'select' && <TextControls
        note={selectedNote}
        onChange={patch => changeNote(selectedNote.id, patch)}
        onEdit={() => setEditingNote(selectedNote.id)}
      />}
      {selected && selectionSize && effectiveTool === 'select' && <div className={styles.selectedTools} aria-label="Selected frame actions">
        {!readOnly && <ViewportPicker
          key={selected}
          current={selectionSize}
          label="Frame device"
          placement="above"
          onChange={preset => update(current => ({ ...current, presets: { ...current.presets, [selected]: preset } }))}
        />}
        <ToolButton label="Copy to Figma" onClick={openExport}><FigmaMark /></ToolButton>
      </div>}
      <div className={styles.toolbar} role="group" aria-label="Canvas tools">
        {([{ id: 'select', name: 'Select', Icon: MousePointer2 }, { id: 'pan', name: 'Pan', Icon: Hand }, { id: 'text', name: 'Text', Icon: Type }, { id: 'section', name: 'Section', Icon: Square }] as const)
          .filter(({ id }) => !readOnly || id === 'select' || id === 'pan')
          .map(({ id, name, Icon }) => <ToolButton key={id} label={name} pressed={effectiveTool === id} onClick={() => { chooseTool(id); focusCanvas(); }}><Icon /></ToolButton>)}
        {!readOnly && <>
          <ToolButton label="Edit" pressed={effectiveTool === 'edit'} onClick={() => { onVisualTool(!visualEdit); focusCanvas(); }}><Pencil /></ToolButton>
          <span className={styles.divider} />
          <ToolButton label="Undo" disabled={!history.past.length} onClick={undo}><Undo2 /></ToolButton>
          <ToolButton label="Redo" disabled={!history.future.length} onClick={redo}><Redo2 /></ToolButton>
        </>}
      </div>
      {layoutError && <div className={styles.hint} style={{ pointerEvents: 'auto', whiteSpace: 'normal', maxWidth: 'min(30rem, calc(100vw - 2rem))' }}><span role="alert">{layoutError}</span>{writer.desired && !writer.saving && <>
        {!readOnly && <Button type="button" variant="ghost" size="sm" onClick={() => void saveLayout()}>Try again</Button>}
        <Button type="button" variant="ghost" size="sm" onClick={discardLayout}>Discard changes</Button>
      </>}</div>}
      {!draft && effectiveTool === 'text' && <span className={styles.hint} role="status">Click anywhere to type text</span>}
      {!draft && effectiveTool === 'section' && <span className={styles.hint} role="status">Click or drag to create a section</span>}
    </div>
    {canAnnotate && annotationActive && <>
      {annSettingsOpen && (
        <div className={`${annStyles.settingsPopover} ${styles.annotationSettings}`} role="dialog" aria-label="Annotation settings">
          <div className={annStyles.settingsSection}>
            <span className={annStyles.settingsLabel}>Output Detail</span>
            <div className={annStyles.formatGrid} role="group" aria-label="Output detail">
              {([
                ['compact', 'Compact'],
                ['standard', 'Standard'],
                ['detailed', 'Detailed'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={annotationOutputDetail === id}
                  className={annStyles.formatBtn}
                  onClick={() => onOutputDetailChange?.(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className={`${annStyles.dockBottomRight} ${styles.annotationDock}`} role="group" aria-label="Annotation tools">
        <button
          type="button"
          className={`${annStyles.dockIconBtn} ${annStyles.dockIconBtnFreeze}`}
          aria-pressed={annotationFrozen}
          aria-label={annotationFrozen ? 'Resume animations' : 'Freeze animations'}
          title={annotationFrozen ? 'Resume animations' : 'Pause / Freeze animations'}
          onClick={() => onToggleFreeze?.(!annotationFrozen)}
        >
          {annotationFrozen ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className={annStyles.dockIconBtn}
          aria-pressed={markersHidden}
          aria-label={markersHidden ? 'Show annotation markers' : 'Hide annotation markers'}
          title={markersHidden ? 'Show markers' : 'Hide markers'}
          onClick={() => setMarkersHidden(v => !v)}
        >
          {markersHidden ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
        </button>
        <AnnotationCopyButton annotations={annotations} detail={annotationOutputDetail} />
        <button
          type="button"
          className={annStyles.dockIconBtn}
          disabled={!onClearAnnotations || annotations.length === 0}
          aria-label="Clear all annotations"
          title="Clear all annotations"
          onClick={() => onClearAnnotations?.()}
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={annStyles.dockIconBtn}
          aria-pressed={annSettingsOpen}
          aria-label="Annotation settings"
          title="Output format settings"
          onClick={() => setAnnSettingsOpen(v => !v)}
        >
          <Settings2 size={14} aria-hidden="true" />
        </button>
        <span className={annStyles.dockDivider} aria-hidden="true" />
        <button
          ref={annotateButton}
          type="button"
          className={annStyles.dockIconBtn}
          aria-label="Exit UI annotation mode"
          title="Exit annotation mode (Esc)"
          onClick={() => {
            setAnnSettingsOpen(false);
            chooseTool('select');
            onCloseAnnotations?.();
          }}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </>}
    {annotationActive && draft?.kind === 'comment' && composerPosition && (
      <AnnotationComposer
        anchor={composerPosition}
        onCancel={closeAnnotationDraft}
        onAdd={(note) => {
          onCreateAnnotation({
            screen: draft.screen,
            ...(pageAdapter && { frame: frameIdentity(draft.screen) }),
            mode: draft.annotationMode,
            note,
            target: draft.annotationTarget,
            pin: draft.viewport,
            areaRect: draft.areaRect,
          });
          closeAnnotationDraft();
        }}
      />
    )}
    {!readOnly && draft && draft.kind !== 'comment' && composerPosition && <form className={styles.addForm} data-kind={draft.kind} style={{ left: composerPosition.x, top: composerPosition.y }} onSubmit={event => {
      event.preventDefault();
      const value = text.trim();
      if (!value) return;
      let newNoteId: number | null = null;
      let newSectionId: number | null = null;
      if (draft.kind === 'text') {
        const note: CanvasNote = { ...draft.point, id: nextNoteId.current++, text: value, size: 32, bold: false, italic: false, align: 'left' };
        newNoteId = note.id;
        update(current => ({ ...current, notes: [...current.notes, note] }));
      }
      if (draft.kind === 'section') {
        const section = { ...draft.box, name: value, id: nextSectionId.current++ };
        newSectionId = section.id;
        update(current => ({ ...current, sections: [...current.sections, section] }));
      }
      chooseTool('select');
      if (newSectionId !== null) { setSelected(null); setSelectedSection(newSectionId); }
      if (newNoteId !== null) { setActiveNote(newNoteId); setSelected(null); }
      focusCanvas();
    }}>
      <input key={draft.kind} aria-label={labels[draft.kind]} placeholder={labels[draft.kind]} autoFocus value={text} onChange={event => setText(event.target.value)} maxLength={240} />
      <button type="submit" disabled={!text.trim()}>Add</button>
      <ToolButton label="Cancel" onClick={() => { chooseTool('select'); focusCanvas(); }}><X /></ToolButton>
    </form>}
    <div className={styles.topRight}>
      {topRightControls}
      <div className={styles.fullscreen}><ToolButton label="Toggle fullscreen canvas" onClick={() => {
        if (document.fullscreenElement === root.current) void document.exitFullscreen();
        else void root.current?.requestFullscreen?.().catch(() => undefined);
      }}><ExternalLink /></ToolButton></div>
    </div>
    <div className={styles.zoom} role="group" aria-label="Zoom controls">
      <ToolButton label="Zoom out" onClick={() => setManualZoom(clamp(zoom / 1.2))}><Minus /></ToolButton><details className={styles.zoomPicker}><summary aria-label="Zoom options">{Math.round(zoom * 100)}%</summary><div>
        <button onClick={event => { fitBoard(); event.currentTarget.closest('details')?.removeAttribute('open'); }}>Fit screens</button>
        <button onClick={event => { setManualZoom(1); event.currentTarget.closest('details')?.removeAttribute('open'); }}>100%</button>
      </div></details>
      <ToolButton label="Zoom in" onClick={() => setManualZoom(clamp(zoom * 1.2))}><Plus /></ToolButton>
      <ToolButton label="Fit screens" onClick={fitBoard}><ScanLine /></ToolButton>
    </div>
    <dialog ref={dialog} className={styles.exportDialog} aria-labelledby="atlas-export-title" onClose={() => { exportRequest.current = null; setCopied(false); }}>
      <header><FigmaMark size={19} /><h2 id="atlas-export-title">Export to Figma</h2><form method="dialog"><button aria-label="Close export"><X size={17} /></button></form></header>
      <ol>
        <li><span className={styles.exportStep}>1</span><div><strong>Copy design data</strong><p>{exporting ? nameOf(exporting) : ''} · Editable layers</p></div><Button type="button" size="sm" className={styles.exportAction} data-copied={copied} aria-label={copied ? 'Copied!' : exportStatus === 'failed' ? 'Retry' : 'Copy'} aria-disabled={copied || undefined} onClick={() => void copyFrame()}>
          {copied ? <><CircleCheck size={15} /> Copied!</> : <><Copy size={14} />{exportStatus === 'failed' ? 'Retry' : 'Copy'}</>}
        </Button></li>
        <li><span className={styles.exportStep}>2</span><div><strong>Paste in Figma</strong><p>Press ⌘V or Ctrl+V in a design file.</p></div><a href="https://www.figma.com/files" target="_blank" rel="noreferrer">Open Figma <ExternalLink size={13} /></a></li>
      </ol>
      <span className={styles.copyAnnouncement} role="status">{copied ? 'Copied editable layers. Paste in Figma.' : ''}</span>
      <p role="status">{copyStatus || (exportStatus === 'preparing' ? 'Preparing layers…' : '')}</p>
    </dialog>
  </div>;
}
