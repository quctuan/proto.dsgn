'use client';

import { ArrowUp, Check, ChevronDown, CircleCheck, Copy, ExternalLink, Folder, Hand, Layers, MessageSquareCode, Minus, Monitor, MousePointer2, Pencil, Plus, Redo2, RotateCw, ScanLine, Smartphone, Square, Tablet, Trash2, Type, Undo2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import { renderScreen, screenFile, screenName, type Files, type Screen } from './fixture';
import {
  describeElementSmart,
  extractElementAnnotationTarget,
  extractElementsInArea,
  type AnnotationCaptureMode,
  type UIAnnotation,
  type UIAnnotationTarget,
} from '../../src/annotations';
import { Button } from './arc/button';
import { CanvasLayerTree, type Layer } from './canvas-layer-tree';
import { CanvasName } from './canvas-name';
import { bundlePreviewProject } from '@open-design/tailwind-ast-engine';
import { getBrowserEsbuild } from '../../src/canvas-v2/esbuild-browser';
import { isReactScreenFile } from './react-screen-bridge';
import { CanvasText, TextControls, type CanvasNote } from './canvas-text';
import { CommentAvatar, ThreadPopup, type CommentActions, type CommentThread } from './comment-thread';
import { FigmaMark } from './figma-mark';
import { prepareFigmaFrame } from './figma-export';
import { SharedLayoutBg } from './shared-layout-bg';
import styles from './screens-board.module.css';
import { loadLocalState, saveLocalState } from './local-state';

const presets = [
  { label: 'Responsive', w: 900, h: 600, icon: Monitor },
  { label: 'Tablet', w: 768, h: 1024, icon: Tablet },
  { label: 'iPad 13″', w: 1024, h: 1366, icon: Tablet },
  { label: 'iPad 11″', w: 834, h: 1210, icon: Tablet },
  { label: 'Mobile', w: 375, h: 667, icon: Smartphone },
  { label: 'iPhone 16', w: 393, h: 852, icon: Smartphone },
  { label: 'iPhone 17 / 17 Pro', w: 402, h: 874, icon: Smartphone },
  { label: 'Android Compact', w: 412, h: 917, icon: Smartphone },
] as const;

type Tool = 'select' | 'pan' | 'text' | 'section' | 'comment';
type Point = { x: number; y: number };
type Box = Point & { width: number; height: number };
type Draft =
  | { kind: 'text'; point: Point }
  | { kind: 'section'; box: Box }
  | {
      kind: 'comment';
      screen: Screen;
      point: Point;
      viewport?: Point;
      annotationMode?: AnnotationCaptureMode;
      annotationTarget?: UIAnnotationTarget;
      areaRect?: { x: number; y: number; width: number; height: number };
    };
type Corner = 'nw' | 'ne' | 'sw' | 'se';
type SectionId = number | 'group';
type Resize = { id: SectionId; corner: Corner; start: Point; box: Box; pointer: number };
type Section = Box & { id: number; name: string };
export type PinAnchor = { screen: Screen; viewport: Point } | { point: Point };
type MoveTarget = { kind: 'frame'; key: Screen } | { kind: 'section'; id: number } | { kind: 'group' } | { kind: 'pin'; id: number };
type Move = { target: MoveTarget; start: Point; frames: Screen[]; delta: Point; tip?: Point; pointer: number; zoom: number; moved: boolean };
type Board = {
  presets: Record<Screen, number>;
  names: Record<Screen, string>;
  frameOffsets: Record<Screen, Point>;
  groupName: string;
  groupOffset: Point;
  groupSize?: { width: number; height: number };
  groupDeleted?: boolean;
  deletedFrames?: Screen[];
  notes: CanvasNote[];
  sections: Section[];
  pinAnchors: Partial<Record<number, PinAnchor>>;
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
    groupName, groupOffset: origin, notes: [], sections: [], pinAnchors: {},
  };
}
const size = (board: Board, key: Screen) => presets[board.presets[key] ?? 0] ?? presets[0];
const clamp = (value: number) => Math.min(2, Math.max(.04, value));

type Props = {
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
  onComment: (screen: Screen, point: Point, viewport: Point | undefined, text: string) => void;
  pins: CommentThread[];
  commentRequest: { tool: 'select' | 'comment' } | null;
  commentActions: CommentActions;
  previewPinMove: { id: number; anchor: PinAnchor } | null;
  onPinAnchorsChange: (anchors: Board['pinAnchors']) => void;
  onCommentTool: () => void;
  onClosePin: () => void;
  activePin: number | null;
  onOpenPin: (id: number) => void;
  visualEdit: boolean;
  onStorageError: (collection: string, error?: unknown) => void;
  onVisualTool: (enabled: boolean) => void;
  onVisualToolExit: (panel: 'Agent' | 'Comments', action: () => void) => void;
  onVisualPick: (
    frame: HTMLIFrameElement,
    screen: Screen,
    x: number,
    y: number,
    parent: boolean,
    opts?: { deep?: boolean; detail?: number },
  ) => void;
  onVisualHover: (frame: HTMLIFrameElement, x: number, y: number) => void;
  annotations?: readonly UIAnnotation[];
  activeAnnotationId?: string | null;
  onSelectAnnotation?: (id: string | null) => void;
  onCreateAnnotation?: (draft: {
    mode: AnnotationCaptureMode;
    note: string;
    target: UIAnnotationTarget;
    pin: { x: number; y: number };
    areaRect?: { x: number; y: number; width: number; height: number };
  }) => void;
};

function ToolButton({ label, children, pressed, disabled, onClick }: { label: string; children: ReactNode; pressed?: boolean; disabled?: boolean; onClick: () => void }) {
  return <Button type="button" size="sm" variant="ghost" className={styles.tool} aria-label={label} title={shortcuts[label] ? `${label} (${shortcuts[label]})` : label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>{children}</Button>;
}

export function ScreensBoard({ files, screens, active: boardVisible, projectKey, groupName, baseHref, revision, screen, onSelect, onPreview, onComment, pins, activePin, onOpenPin, commentRequest, commentActions, previewPinMove, onPinAnchorsChange, onStorageError, onCommentTool, onClosePin, visualEdit, onVisualTool, onVisualToolExit, onVisualPick, onVisualHover, annotations = [], activeAnnotationId = null, onSelectAnnotation, onCreateAnnotation }: Props) {
  const [history, setHistory] = useState(() => ({ past: [] as Board[], board: createBoard(screens, groupName), future: [] as Board[] }));
  const { board } = history;
  const [reactBoardDocs, setReactBoardDocs] = useState<Record<string, string>>({});
  const [annHover, setAnnHover] = useState<{ screen: Screen; x: number; y: number; width: number; height: number; label: string } | null>(null);
  const annDragRef = useRef<{ screen: Screen; startX: number; startY: number; curX: number; curY: number; dragged: boolean } | null>(null);
  const [annMarquee, setAnnMarquee] = useState<{ screen: Screen; x: number; y: number; width: number; height: number } | null>(null);
  useEffect(() => {
    if (!boardVisible) return;
    const reactKeys = screens.filter((key) => isReactScreenFile(key));
    if (reactKeys.length === 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const esbuild = await getBrowserEsbuild();
        const bundled: Record<string, string> = {};
        for (const key of reactKeys) {
          const entryFile = files['src/main.tsx'] && key === 'src/App.tsx' ? 'src/main.tsx' : key;
          const result = await bundlePreviewProject({
            entryFile,
            files,
            globalCss: files['src/globals.css'],
            esbuild,
          });
          if (result.ok && result.html) bundled[key] = result.html;
        }
        if (!cancelled) setReactBoardDocs(bundled);
      } catch {
        // Fallback keeps static placeholder doc if bundler fails to initialize
      }
    })();
    return () => { cancelled = true; };
  }, [boardVisible, files, screens]);
  const frameDocuments = useMemo(() => boardVisible ? Object.fromEntries(screens.map(key => [key, isReactScreenFile(key) ? (reactBoardDocs[key] ?? '<!doctype html><html><body style="margin:0;background:#0f1115;color:#9aa4b2;font:13px system-ui;display:grid;place-items:center;height:100vh">Bundling React + Tailwind…</body></html>') : renderScreen(files, key, baseHref)])) : {}, [boardVisible, files, screens, baseHref, reactBoardDocs]);
  const boardStorageKey = `proto.dsgn:${projectKey}:board-layout:v1`;
  const nameOf = (key: Screen) => board.names[key] ?? screenName(key);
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
  const [deviceMenu, setDeviceMenu] = useState(false);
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
  const pinRefs = useRef(new Map<number, HTMLButtonElement>());
  const popupRef = useRef<HTMLElement>(null);
  const seenCommentRequest = useRef(commentRequest);
  const [popupPosition, setPopupPosition] = useState<Point>({ x: 8, y: 8 });
  const group = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const frameRefs = useRef<Partial<Record<Screen, HTMLIFrameElement | null>>>({});
  const deviceTrigger = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ start: Point; pan: Point } | { start: Point; section: true } | null>(null);
  const suppressClick = useRef(false);
  const effectiveTool = heldSpace || draggingPan ? 'pan' : visualEdit ? 'edit' : tool;
  const focusCanvas = () => canvas.current?.focus({ preventScroll: true });
  const visibleScreens = screens.filter(key => !board.deletedFrames?.includes(key));
  const rowWidth = Math.max(1, visibleScreens.reduce((total, key) => total + size(board, key).w, 0));
  const maxHeight = Math.max(1, ...visibleScreens.map(key => size(board, key).h));
  const fit = clamp(Math.min((bounds.w - 110) / rowWidth, (bounds.h - 181) / maxHeight, .62));
  const zoom = manualZoom ?? fit;
  const activeThread = effectiveTool === 'pan' || moving ? undefined : pins.find(pin => pin.id === activePin);

  useEffect(() => {
    let active = true;
    void loadLocalState<Board>('board', boardStorageKey, saved => Boolean(
      saved.frameOffsets && saved.names && saved.pinAnchors && Array.isArray(saved.sections) && Array.isArray(saved.notes)
    ), projectKey === 'atlas' ? undefined : projectKey).then(saved => {
      if (!active) return;
      if (saved) {
        nextSectionId.current = Math.max(0, ...saved.sections.map(section => section.id)) + 1;
        nextNoteId.current = Math.max(0, ...saved.notes.map(note => note.id)) + 1;
        setHistory({ past: [], board: saved, future: [] });
      }
      setBoardLoaded(true);
    }).catch(error => { if (active) onStorageError('Screens', error); });
    return () => { active = false; };
  }, [boardStorageKey, onStorageError, projectKey]);

  useEffect(() => {
    if (!boardLoaded) return;
    void saveLocalState('board', board, projectKey === 'atlas' ? undefined : projectKey).then(
      () => onStorageError('Screens'),
      error => onStorageError('Screens', error),
    );
  }, [board, boardLoaded, onStorageError, projectKey]);

  const appliedPreviewMove = useRef(previewPinMove);
  useEffect(() => {
    if (!boardLoaded || !previewPinMove || appliedPreviewMove.current === previewPinMove) return;
    appliedPreviewMove.current = previewPinMove;
    const { id, anchor } = previewPinMove;
    update(current => ({ ...current, pinAnchors: { ...current.pinAnchors, [id]: anchor } }));
  }, [boardLoaded, previewPinMove]);

  useEffect(() => {
    if (boardLoaded) onPinAnchorsChange(board.pinAnchors);
  }, [boardLoaded, board.pinAnchors, onPinAnchorsChange]);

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
    const popup = popupRef.current;
    const surface = root.current;
    const anchor = activeThread && pinRefs.current.get(activeThread.id);
    if (!popup || !surface || !anchor) return;
    function place() {
      if (!popup || !surface || !anchor) return;
      const pin = anchor.getBoundingClientRect();
      const area = surface.getBoundingClientRect();
      const width = popup.offsetWidth;
      const right = pin.right - area.left + 8;
      const left = right + width < area.width - 8 ? right : pin.left - area.left - width - 8;
      setPopupPosition({
        x: Math.max(8, Math.min(left, area.width - width - 8)),
        y: Math.max(8, Math.min(pin.top - area.top, area.height - popup.offsetHeight - 8)),
      });
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(popup);
    return () => observer.disconnect();
  }, [activeThread, zoom, pan, bounds, board]);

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
    for (const [id, node] of pinRefs.current) {
      const frame = node.closest<HTMLElement>('[data-screen]')?.dataset.screen;
      if (frame) parents[`pin-${id}`] = `frame-${frame}`;
      else assign(`pin-${id}`, node.getBoundingClientRect());
    }
    setLayerParents(parents);
  }, [board, layers, pins, zoom]);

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
    setComposerPosition({
      x: Math.max(8, Math.min(clientX - rect.left + 10, rect.width - 294)),
      y: Math.max(8, Math.min(clientY - rect.top + 12, rect.height - 72)),
    });
  }

  function markFrame(event: React.MouseEvent<HTMLButtonElement>, key: Screen) {
    if (effectiveTool !== 'comment') return;
    const rect = event.currentTarget.getBoundingClientRect();
    const viewport = event.detail
      ? { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
      : { x: .5, y: .5 };
    const { w, h } = size(board, key);
    const localX = viewport.x * w;
    const localY = viewport.y * h;
    const frame = frameRefs.current[key];
    const doc = frame?.contentDocument;
    const filePath = screenFile(key);
    let annotationTarget: UIAnnotationTarget;
    const el = doc?.elementFromPoint(localX, localY);
    if (doc && el && el !== doc.documentElement && el !== doc.body) {
      annotationTarget = extractElementAnnotationTarget(doc, el, {
        filePath,
        source: files[filePath],
        viewport: { width: w, height: h, route: `/${key}` },
      });
    } else {
      annotationTarget = {
        filePath,
        elementLabel: screenName(key),
        cssSelector: 'body',
        tailwindClasses: [],
        computedStyles: { fontSize: '', color: '', backgroundColor: '', padding: '', margin: '', display: '' },
        boundingBox: { x: Math.round(localX), y: Math.round(localY), width: 0, height: 0 },
        viewport: { width: w, height: h, route: `/${key}` },
      };
    }
    setAnnHover(null);
    beginDraft(
      {
        kind: 'comment',
        screen: key,
        point: { x: localX, y: localY },
        viewport,
        annotationMode: 'element',
        annotationTarget,
      },
      rect.left + viewport.x * rect.width,
      rect.top + viewport.y * rect.height,
    );
  }

  function layoutBounds() {
    const rects = [...sectionNodes.current.values(), ...frameNodes.current.values(), ...pinRefs.current.values()]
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
    setHistory(current => ({ past: [...current.past, current.board], board: edit(current.board), future: [] }));
  }

  function undo() {
    setHistory(current => {
      const previous = current.past.at(-1);
      return previous ? { board: previous, past: current.past.slice(0, -1), future: [current.board, ...current.future] } : current;
    });
  }

  function redo() {
    setHistory(current => {
      const [next, ...future] = current.future;
      return next ? { board: next, past: [...current.past, current.board], future } : current;
    });
  }

  function chooseTool(next: Tool) {
    if (visualEdit) {
      onVisualToolExit(next === 'comment' ? 'Comments' : 'Agent', () => applyTool(next, false));
      return;
    }
    applyTool(next, true);
  }

  function applyTool(next: Tool, notifyComment: boolean) {
    setTool(next);
    setSelectedSection(null);
    setActiveNote(null);
    setEditingNote(null);
    setText('');
    setDraft(null);
    setSketch(null);
    setDeviceMenu(false);
    onClosePin();
    if (next === 'comment' && notifyComment) onCommentTool();
  }

  useEffect(() => {
    if (commentRequest === seenCommentRequest.current) return;
    seenCommentRequest.current = commentRequest;
    if (!commentRequest) return;
    chooseTool(commentRequest.tool);
    focusCanvas();
  }, [commentRequest]);

  function selectFrame(key: Screen) {
    setSelected(key);
    setSelectedSection(null);
    setActiveNote(null);
    setEditingNote(null);
    onSelect(key);
    setDeviceMenu(false);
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
  const labels = { text: 'Note text', section: 'Section name', comment: 'Annotation note' };

  function createTextAt(point: Point) {
    const note: CanvasNote = { ...point, id: nextNoteId.current++, text: 'Text', size: 28, bold: false, italic: false, align: 'left' };
    update(current => ({ ...current, notes: [...current.notes, note] }));
    setTool('select');
    setSelected(null);
    setSelectedSection(null);
    setDeviceMenu(false);
    setDraft(null);
    setSketch(null);
    onClosePin();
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
    setDeviceMenu(false);
    setDraft(null);
    setSketch(null);
    onClosePin();
    setSelectedSection(section.id);
    focusCanvas();
  }

  function handleCanvasClick(event: React.MouseEvent<HTMLDivElement>) {
    if (suppressClick.current || effectiveTool === 'pan' || event.target instanceof Element && event.target.closest('button, form, textarea, input')) return;
    focusCanvas();
    onClosePin();
    if (effectiveTool === 'text') {
      createTextAt(worldPoint(event));
    } else if (effectiveTool === 'comment') {
      beginDraft({ kind: 'comment', screen, point: worldPoint(event) }, event.clientX, event.clientY);
    } else if (effectiveTool === 'select') {
      setSelected(null);
      setSelectedSection(null);
      setActiveNote(null);
      setEditingNote(null);
      setDeviceMenu(false);
    }
  }

  function selectSection(id: number | 'group') {
    if (effectiveTool !== 'select' || suppressClick.current) return;
    setSelected(null);
    setActiveNote(null);
    setEditingNote(null);
    setDeviceMenu(false);
    setSelectedSection(id);
    onClosePin();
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

  const selectedLayer = activePin !== null ? `pin-${activePin}`
    : selectedSection !== null ? `section-${selectedSection}`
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
      ...pins.map((pin): Layer => ({
        id: `pin-${pin.id}`, kind: 'comment', name: pin.body,
        select: () => { chooseTool('select'); setSelected(null); onOpenPin(pin.id); },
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
    if (activeThread) {
      commentActions.onDelete(activeThread.id);
      onClosePin();
    } else if (selectedSection !== null) {
      deleteSection();
      return;
    } else if (selectedNote) {
      update(current => ({ ...current, notes: current.notes.filter(note => note.id !== selectedNote.id) }));
      setActiveNote(null);
      setEditingNote(null);
    } else if (selected && visibleScreens.includes(selected)) {
      update(current => ({ ...current, deletedFrames: [...(current.deletedFrames ?? []), selected] }));
      setSelected(null);
      setDeviceMenu(false);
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
    let tip: Point | undefined;
    if (target.kind === 'pin') {
      const rect = pinRefs.current.get(target.id)?.getBoundingClientRect();
      if (rect) tip = { x: rect.left + 2, y: rect.bottom - 2 };
    }
    return { frames, tip };
  }

  function beginMove(event: ReactPointerEvent<HTMLElement>, target: MoveTarget) {
    if (effectiveTool !== 'select' || !event.isPrimary || event.button !== 0 ||
        (event.target as Element).closest('input, textarea, [data-canvas-control]:not([data-movable-pin])')) return;
    moveRef.current = { target, ...moveContents(target), start: { x: event.clientX, y: event.clientY },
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
      onClosePin();
      suppressClick.current = true;
      move.moved = true;
    }
    move.delta = { x: x / move.zoom, y: y / move.zoom };
    setMoving({ ...move });
    return true;
  }

  function dropPin(point: Point): PinAnchor {
    for (const [key, node] of [...frameNodes.current].reverse()) {
      const rect = node.querySelector('iframe')?.getBoundingClientRect();
      if (rect && point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom) {
        return { screen: key, viewport: { x: (point.x - rect.left) / rect.width, y: (point.y - rect.top) / rect.height } };
      }
    }
    return { point: worldPoint({ clientX: point.x, clientY: point.y }) };
  }

  function commitMove(event: ReactPointerEvent<HTMLDivElement>) {
    const move = moveRef.current;
    if (!move || move.pointer !== event.pointerId) return false;
    moveRef.current = null;
    setMoving(null);
    if (!move.moved) return true;
    applyMove(move.target, move.frames, move.tip, {
      x: (event.clientX - move.start.x) / move.zoom,
      y: (event.clientY - move.start.y) / move.zoom,
    });
    return true;
  }

  function applyMove(target: MoveTarget, frames: Screen[], tip: Point | undefined, delta: Point) {
    if (target.kind === 'pin' && tip) {
      const anchor = dropPin(plus(tip, { x: delta.x * zoom, y: delta.y * zoom }));
      update(current => ({ ...current, pinAnchors: { ...current.pinAnchors, [target.id]: anchor } }));
    } else {
      update(current => {
        const frameOffsets = { ...current.frameOffsets };
        for (const key of frames) frameOffsets[key] = plus(frameOffsets[key] ?? origin, delta);
        if (target.kind === 'group') return { ...current, frameOffsets, groupOffset: plus(current.groupOffset, delta) };
        if (target.kind === 'section') return { ...current, frameOffsets, sections: current.sections.map(section =>
          section.id === target.id ? { ...section, ...plus(section, delta) } : section) };
        return { ...current, frameOffsets };
      });
    }
  }

  function nudgeCanvasObject(event: React.KeyboardEvent<HTMLDivElement>) {
    if (effectiveTool !== 'select' || event.metaKey || event.ctrlKey || event.altKey) return;
    const directions: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
    };
    const vector = directions[event.key];
    if (!vector || event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
    const element = event.target;
    const pinId = element.dataset.movablePin;
    const sectionId = element.closest<HTMLElement>('[data-section]')?.dataset.section;
    const frameId = element.closest<HTMLElement>('[data-screen]')?.dataset.screen;
    let target: MoveTarget | undefined;
    if (pinId) target = { kind: 'pin', id: Number(pinId) };
    else if (element.matches('[data-movable-frame]') && frameId && screens.includes(frameId)) target = { kind: 'frame', key: frameId };
    else if (element.matches('[data-canvas-name]') && sectionId) target = sectionId === 'group' ? { kind: 'group' } : { kind: 'section', id: Number(sectionId) };
    if (!target) return;
    event.preventDefault();
    const { frames, tip } = moveContents(target);
    const step = event.shiftKey ? 10 : 1;
    applyMove(target, frames, tip, { x: vector.x * step, y: vector.y * step });
  }

  const translation = (point: Point) => `${point.x * zoom}px ${point.y * zoom}px`;
  function pinButton(pin: CommentThread, style: React.CSSProperties) {
    const isMoving = moving?.target.kind === 'pin' && moving.target.id === pin.id;
    return <button key={pin.id} type="button" data-canvas-control data-movable-pin={pin.id} className={styles.pin}
      aria-expanded={activePin === pin.id}
      ref={node => { if (node) pinRefs.current.set(pin.id, node); else pinRefs.current.delete(pin.id); }}
      style={{ ...style, translate: isMoving ? translation(moving.delta) : undefined }}
      aria-label={`Open comment: ${pin.body}`}
      onPointerDown={event => beginMove(event, { kind: 'pin', id: pin.id })}
      onClick={event => {
        if (suppressClick.current && event.detail > 0) return;
        if (activePin === pin.id) { onClosePin(); return; }
        setDraft(null);
        const anchor = board.pinAnchors[pin.id];
        if (anchor ? 'point' in anchor : pin.canvasPoint) {
          setSelected(null);
          setSelectedSection(null);
        } else {
          selectFrame(anchor && 'screen' in anchor ? anchor.screen : pin.screen);
        }
        onOpenPin(pin.id);
      }}><CommentAvatar /><span aria-hidden="true" className={styles.pinHint}><strong>{pin.body}</strong>{pin.replies.length > 0 && <small>{pin.replies.length} {pin.replies.length === 1 ? 'reply' : 'replies'}</small>}</span></button>;
  }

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

  function closeThread() {
    if (activePin !== null) pinRefs.current.get(activePin)?.focus({ preventScroll: true });
    onClosePin();
  }

  return <div ref={root} className={styles.root} inert={!boardLoaded} aria-busy={!boardLoaded} onKeyDown={event => {
    if (event.key === 'Escape' && activeThread) {
      event.stopPropagation();
      closeThread();
      return;
    }
    if (event.key === 'Escape' && draft) {
      event.preventDefault();
      chooseTool('select');
      focusCanvas();
      return;
    }
    if ((event.target as HTMLElement).closest('input, textarea, dialog, select, [contenteditable]')) return;
    if (event.key === 'Escape') chooseTool('select');
    if (!event.defaultPrevented && !event.repeat && !event.nativeEvent.isComposing &&
      !event.metaKey && !event.ctrlKey && !event.altKey &&
      (effectiveTool === 'select' || (effectiveTool === 'comment' && activeThread)) &&
      (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      deleteSelection();
      return;
    }
    const key = event.key.toLowerCase();
    if (!event.metaKey && !event.ctrlKey && !event.altKey) {
      if (key === 'e') { event.preventDefault(); onVisualTool(!visualEdit); return; }
      const tools: Partial<Record<string, Tool>> = { v: 'select', h: 'pan', t: 'text', s: 'section', c: 'comment' };
      const next = tools[key];
      if (next) chooseTool(next);
    }
    if (event.code === 'Digit1' && event.shiftKey) { event.preventDefault(); fitBoard(); }
    if ((event.metaKey || event.ctrlKey) && key === 'z') {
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
        if (tool === 'text') createTextAt(point);
        if (tool === 'comment') beginDraft({ kind: 'comment', screen, point }, clientX, clientY);
        if (tool === 'section') createSectionBox({ ...point, width: 360 / zoom, height: 220 / zoom });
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
              <CanvasName name={board.groupName} kind="section" selected={selectedSection === 'group'} editable={effectiveTool === 'select'}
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
                <CanvasName name={section.name} kind="section" editable={effectiveTool === 'select'} selected={selectedSection === section.id}
                  onSelect={() => selectSection(section.id)} onRename={name => update(current => ({ ...current, sections: current.sections.map(item => item.id === section.id ? { ...item, name } : item) }))} />
              </div>
            </div>;
          })}
          {resizeOverlay && selectedSection !== null && <div className={styles.resizeOverlay} style={{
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
              return <article key={key} className={styles.frame} style={{ width: w * zoom, translate: translation(offset) }} data-selected={active}
                data-screen={key} ref={node => { if (node) frameNodes.current.set(key, node); else frameNodes.current.delete(key); }}
                onPointerDown={event => {
                  if (!(event.target as Element).closest('[data-movable-pin]')) beginMove(event, { kind: 'frame', key });
                }}>
                <header className={styles.frameHeader}>
                  <CanvasName name={name} kind="frame" selected={active} editable={effectiveTool === 'select'}
                    onSelect={() => { if (!suppressClick.current && effectiveTool === 'select') selectFrame(key); }}
                    onRename={value => update(current => ({ ...current, names: { ...current.names, [key]: value } }))} />
                  <div className={styles.frameActions} data-canvas-control>
                    <ToolButton label={`Refresh ${name}`} onClick={() => setRefresh(previous => ({ ...previous, [key]: (previous[key] ?? 0) + 1 }))}><RotateCw /></ToolButton>
                  </div>
                </header>
                <div className={styles.frameBody} style={{ height: h * zoom }}>
                  {boardVisible && <iframe key={refresh[key]} title={name} ref={node => { frameRefs.current[key] = node; }} tabIndex={-1} sandbox={isReactScreenFile(key) ? "allow-same-origin allow-scripts" : "allow-same-origin"} srcDoc={frameDocuments[key]} style={{ width: w, height: h, transform: `scale(${zoom})` }} />}
                  <button type="button" data-movable-frame className={styles.frameOverlay} aria-label={effectiveTool === 'edit' ? `Pick an element on ${name}` : tool === 'comment' ? `Annotate ${name}` : `Select ${name} frame`} aria-pressed={effectiveTool === 'select' ? active : undefined}
                    onPointerDown={event => {
                      if (effectiveTool !== 'comment' || event.button !== 0) return;
                      event.stopPropagation();
                      const rect = event.currentTarget.getBoundingClientRect();
                      const sx = (event.clientX - rect.left) / zoom;
                      const sy = (event.clientY - rect.top) / zoom;
                      annDragRef.current = { screen: key, startX: sx, startY: sy, curX: sx, curY: sy, dragged: false };
                    }}
                    onPointerMove={event => {
                      const frame = frameRefs.current[key];
                      if (effectiveTool === 'edit' && frame) {
                        const bounds = frame.getBoundingClientRect();
                        onVisualHover(frame, (event.clientX - bounds.left) / zoom, (event.clientY - bounds.top) / zoom);
                        return;
                      }
                      if (effectiveTool === 'comment' && frame) {
                        const rect = event.currentTarget.getBoundingClientRect();
                        const lx = (event.clientX - rect.left) / zoom;
                        const ly = (event.clientY - rect.top) / zoom;
                        const dragState = annDragRef.current;
                        if (dragState && dragState.screen === key) {
                          dragState.curX = lx;
                          dragState.curY = ly;
                          if (Math.hypot((lx - dragState.startX) * zoom, (ly - dragState.startY) * zoom) >= 8) {
                            dragState.dragged = true;
                            setAnnHover(null);
                            setAnnMarquee({
                              screen: key,
                              x: Math.min(dragState.startX, lx) * zoom,
                              y: Math.min(dragState.startY, ly) * zoom,
                              width: Math.abs(lx - dragState.startX) * zoom,
                              height: Math.abs(ly - dragState.startY) * zoom,
                            });
                          }
                          return;
                        }
                        const doc = frame.contentDocument;
                        const el = doc?.elementFromPoint(lx, ly);
                        if (doc && el && el !== doc.documentElement && el !== doc.body) {
                          const er = el.getBoundingClientRect();
                          setAnnHover({
                            screen: key,
                            x: er.left * zoom,
                            y: er.top * zoom,
                            width: er.width * zoom,
                            height: er.height * zoom,
                            label: `${describeElementSmart(el)} · ${Math.round(er.width)}×${Math.round(er.height)}`,
                          });
                        } else {
                          setAnnHover(null);
                        }
                      }
                    }}
                    onPointerUp={event => {
                      const dragState = annDragRef.current;
                      if (!dragState || dragState.screen !== key) return;
                      annDragRef.current = null;
                      setAnnMarquee(null);
                      if (!dragState.dragged) return;
                      event.stopPropagation();
                      suppressClick.current = true;
                      const left = Math.min(dragState.startX, dragState.curX);
                      const top = Math.min(dragState.startY, dragState.curY);
                      const width = Math.abs(dragState.curX - dragState.startX);
                      const height = Math.abs(dragState.curY - dragState.startY);
                      if (width < 10 || height < 10) return;
                      const frame = frameRefs.current[key];
                      const doc = frame?.contentDocument;
                      const containedElements = doc ? extractElementsInArea(doc, { left, top, width, height }) : [];
                      const rect = event.currentTarget.getBoundingClientRect();
                      const filePath = screenFile(key);
                      const pinX = left + width;
                      const pinY = top;
                      beginDraft(
                        {
                          kind: 'comment',
                          screen: key,
                          point: { x: pinX, y: pinY },
                          viewport: { x: Math.min(1, Math.max(0, pinX / w)), y: Math.min(1, Math.max(0, pinY / h)) },
                          annotationMode: 'area',
                          areaRect: { x: left / w, y: top / h, width: width / w, height: height / h },
                          annotationTarget: {
                            filePath,
                            elementLabel: containedElements.length > 0 ? `Area (${containedElements.length} el)` : `Area ${Math.round(width)}×${Math.round(height)}`,
                            cssSelector: `area(${Math.round(left)},${Math.round(top)},${Math.round(width)}×${Math.round(height)})`,
                            tailwindClasses: [],
                            ...(containedElements.length > 0 ? { containedElements } : {}),
                            computedStyles: { fontSize: '', color: '', backgroundColor: '', padding: '', margin: '', display: '' },
                            boundingBox: { x: Math.round(left), y: Math.round(top), width: Math.round(width), height: Math.round(height) },
                            viewport: { width: w, height: h, route: `/${key}` },
                          },
                        },
                        rect.left + pinX * zoom,
                        rect.top + pinY * zoom,
                      );
                    }}
                    onPointerLeave={() => {
                      const frame = frameRefs.current[key];
                      if (effectiveTool === 'edit' && frame) onVisualHover(frame, -1, -1);
                      if (effectiveTool === 'comment') setAnnHover((cur) => (cur?.screen === key ? null : cur));
                    }}
                    onClick={event => {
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
                      markFrame(event, key);
                    }} onDoubleClick={() => { if (effectiveTool === 'select') onPreview(key); }} />
                  {pins.map(pin => {
                    const anchor = board.pinAnchors[pin.id];
                    if (anchor ? 'point' in anchor : pin.canvasPoint) return null;
                    const frameAnchor = anchor && 'screen' in anchor ? anchor : null;
                    if ((frameAnchor?.screen ?? pin.screen) !== key) return null;
                    const viewport = frameAnchor?.viewport ?? pin.viewport ?? { x: pin.x / w, y: pin.y / h };
                    return pinButton(pin, { left: `${Math.min(viewport.x, 1) * 100}%`, top: `${Math.min(viewport.y, 1) * 100}%` });
                  })}
                  {annHover?.screen === key && (
                    <div className={styles.annHoverBox} style={{ left: annHover.x, top: annHover.y, width: annHover.width, height: annHover.height }}>
                      <span className={styles.annHoverLabel}>{annHover.label}</span>
                    </div>
                  )}
                  {annMarquee?.screen === key && (
                    <div className={styles.annMarquee} style={{ left: annMarquee.x, top: annMarquee.y, width: annMarquee.width, height: annMarquee.height }} />
                  )}
                  {annotations.map((item, idx) => {
                    if (item.target.filePath !== screenFile(key)) return null;
                    const isActive = item.id === activeAnnotationId;
                    return (
                      <div key={item.id}>
                        {item.mode === 'area' && item.areaRect && (
                          <div className={styles.annSavedArea} style={{ left: `${item.areaRect.x * 100}%`, top: `${item.areaRect.y * 100}%`, width: `${item.areaRect.width * 100}%`, height: `${item.areaRect.height * 100}%` }} />
                        )}
                        <button
                          type="button"
                          data-canvas-control
                          className={styles.annPin}
                          data-mode={item.mode}
                          data-status={item.status}
                          data-active={isActive ? 'true' : undefined}
                          style={{ left: `${Math.min(item.pin.x, 1) * 100}%`, top: `${Math.min(item.pin.y, 1) * 100}%` }}
                          aria-label={`UI Annotation #${idx + 1}: ${item.note}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectAnnotation?.(isActive ? null : item.id);
                            onCommentTool();
                          }}
                        >
                          {item.status === 'resolved' ? <Check size={12} strokeWidth={2.5} /> : idx + 1}
                          <span className={styles.annPinHint}>{item.target.elementLabel || item.target.cssSelector}: {item.note}</span>
                        </button>
                      </div>
                    );
                  })}
                  {draft?.kind === 'comment' && draft.viewport && draft.screen === key && <span className={styles.annPin} data-mode={draft.annotationMode ?? 'element'} style={{ left: `${draft.viewport.x * 100}%`, top: `${draft.viewport.y * 100}%`, pointerEvents: 'none' }}>{annotations.length + 1}</span>}
                  {active && <span aria-hidden className={styles.handles}><i /><i /><i /><i /></span>}
                </div>
                <div className={styles.frameMeta}>{label}<span>{w} × {h}</span></div>
              </article>;
            })}
          </div>
          {pins.map(pin => {
            const anchor = board.pinAnchors[pin.id];
            const point = anchor ? ('point' in anchor ? anchor.point : undefined) : pin.canvasPoint;
            return point ? pinButton(pin, { left: point.x * zoom, top: point.y * zoom }) : null;
          })}
          {draft?.kind === 'comment' && !draft.viewport && <span className={styles.annPin} style={{ left: draft.point.x * zoom, top: draft.point.y * zoom, pointerEvents: 'none' }}>{annotations.length + 1}</span>}
          {board.notes.map(note => <CanvasText
            key={note.id}
            elementRef={node => { if (node) noteNodes.current.set(note.id, node); else noteNodes.current.delete(note.id); }}
            note={note}
            zoom={zoom}
            selected={note.id === activeNote}
            enabled={effectiveTool === 'select'}
            editing={note.id === editingNote}
            onSelect={() => { onClosePin(); setActiveNote(note.id); setSelected(null); setSelectedSection(null); setDeviceMenu(false); }}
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
    {activeThread && <ThreadPopup key={activeThread.id} thread={activeThread} actions={commentActions} popupRef={popupRef}
      position={popupPosition} onClose={closeThread} />}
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
      {selectedSection !== null && effectiveTool === 'select' && <div className={styles.selectedTools} aria-label="Selected section actions">
        <ToolButton label="Delete section" onClick={deleteSection}><Trash2 /></ToolButton>
      </div>}
      {selectedNote && effectiveTool === 'select' && <TextControls
        note={selectedNote}
        onChange={patch => changeNote(selectedNote.id, patch)}
        onEdit={() => setEditingNote(selectedNote.id)}
      />}
      {selectionSize && effectiveTool === 'select' && <div className={styles.selectedTools} aria-label="Selected frame actions" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDeviceMenu(false); }} onKeyDown={event => {
        if (event.key === 'Escape' && deviceMenu) { event.stopPropagation(); setDeviceMenu(false); deviceTrigger.current?.focus(); }
      }}>
        <Button ref={deviceTrigger} size="sm" variant="ghost" className={styles.deviceButton} onClick={() => setDeviceMenu(!deviceMenu)} aria-expanded={deviceMenu} aria-controls="frame-device-options" aria-label="Frame device"><selectionSize.icon size={16} />{selectionSize.label}<ChevronDown size={13} /></Button>
        <ToolButton label="Copy to Figma" onClick={openExport}><FigmaMark /></ToolButton>
        {deviceMenu && <SharedLayoutBg id="frame-device-options" className={styles.deviceMenu} label="Frame viewport options">{presets.map((preset, index) => <button key={preset.label} aria-pressed={preset === selectionSize} onClick={() => {
          if (selected && preset !== selectionSize) update(current => ({ ...current, presets: { ...current.presets, [selected]: index } }));
          setDeviceMenu(false);
          deviceTrigger.current?.focus();
        }}><preset.icon size={16} /><span>{preset.label}</span><small>{index !== 0 && `${preset.w} × ${preset.h}`}</small><span className={styles.check}>{preset === selectionSize && <Check size={15} />}</span></button>)}</SharedLayoutBg>}
      </div>}
      <div className={styles.toolbar} role="group" aria-label="Canvas tools">
        {([{ id: 'select', name: 'Select', Icon: MousePointer2 }, { id: 'pan', name: 'Pan', Icon: Hand }, { id: 'text', name: 'Text', Icon: Type }, { id: 'section', name: 'Section', Icon: Square }, { id: 'comment', name: 'Annotate', Icon: MessageSquareCode }] as const).map(({ id, name, Icon }) => <ToolButton key={id} label={name} pressed={effectiveTool === id} onClick={() => { chooseTool(id); focusCanvas(); }}><Icon /></ToolButton>)}
        <ToolButton label="Edit" pressed={effectiveTool === 'edit'} onClick={() => { onVisualTool(!visualEdit); focusCanvas(); }}><Pencil /></ToolButton>
        <span className={styles.divider} />
        <ToolButton label="Undo" disabled={!history.past.length} onClick={undo}><Undo2 /></ToolButton>
        <ToolButton label="Redo" disabled={!history.future.length} onClick={redo}><Redo2 /></ToolButton>
      </div>
      {!draft && tool === 'text' && <span className={styles.hint} role="status">Click anywhere to type text</span>}
      {!draft && tool === 'section' && <span className={styles.hint} role="status">Click or drag to create a section</span>}
      {!draft && tool === 'comment' && <span className={styles.hint} role="status">Hover any screen element to annotate · or drag an area</span>}
    </div>
    {draft && composerPosition && <form className={styles.addForm} data-kind={draft.kind} style={{ left: composerPosition.x, top: composerPosition.y }} onSubmit={event => {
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
      if (draft.kind === 'comment') {
        if (onCreateAnnotation) {
          const filePath = screenFile(draft.screen);
          const fallbackTarget: UIAnnotationTarget = draft.annotationTarget ?? {
            filePath,
            elementLabel: screenName(draft.screen),
            cssSelector: 'canvas',
            tailwindClasses: [],
            computedStyles: { fontSize: '', color: '', backgroundColor: '', padding: '', margin: '', display: '' },
            boundingBox: { x: Math.round(draft.point.x), y: Math.round(draft.point.y), width: 0, height: 0 },
            viewport: { width: size(board, draft.screen).w, height: size(board, draft.screen).h, route: `/${draft.screen}` },
          };
          onCreateAnnotation({
            mode: draft.annotationMode ?? 'element',
            note: value,
            target: fallbackTarget,
            pin: draft.viewport ?? { x: 0.5, y: 0.5 },
            areaRect: draft.areaRect,
          });
        } else {
          onComment(draft.screen, draft.point, draft.viewport, value);
        }
      }
      if (newSectionId !== null) { setSelected(null); setSelectedSection(newSectionId); }
      if (newNoteId !== null) { setActiveNote(newNoteId); setSelected(null); }
      focusCanvas();
    }}>
      {draft.kind === 'comment' && draft.annotationTarget && (
        <span className={styles.annDraftBadge} data-mode={draft.annotationMode ?? 'element'} title={draft.annotationTarget.elementLabel || draft.annotationTarget.cssSelector}>
          {draft.annotationTarget.elementLabel || draft.annotationTarget.cssSelector}
        </span>
      )}
      <input key={draft.kind} aria-label={labels[draft.kind]} placeholder={draft.kind === 'comment' ? 'Describe UI change for AI…' : labels[draft.kind]} autoFocus value={text} onChange={event => setText(event.target.value)} maxLength={240} />
      <button type="submit" aria-label={draft.kind === 'comment' ? 'Pin annotation' : undefined} disabled={!text.trim()}>{draft.kind === 'comment' ? <ArrowUp size={15} /> : 'Add'}</button>
      <ToolButton label="Cancel" onClick={() => { chooseTool('select'); focusCanvas(); }}><X /></ToolButton>
    </form>}
    <div className={styles.fullscreen}><ToolButton label="Toggle fullscreen canvas" onClick={() => {
      if (document.fullscreenElement === root.current) void document.exitFullscreen();
      else void root.current?.requestFullscreen?.().catch(() => undefined);
    }}><ExternalLink /></ToolButton></div>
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
