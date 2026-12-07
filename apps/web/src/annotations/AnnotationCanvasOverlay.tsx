'use client';

import {
  BoxSelect,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Highlighter,
  MessageSquareCode,
  MousePointerClick,
  Pause,
  Pencil,
  Play,
  Send,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { formatAnnotationBatchMarkdown, formatAnnotationMarkdown } from './format-handoff';
import {
  describeElementSmart,
  extractElementAnnotationTarget,
  extractElementsInArea,
  extractTextSelectionTarget,
  setDocumentAnimationFreeze,
} from './freeze';
import type {
  AnnotationCaptureMode,
  AnnotationOutputDetail,
  AnnotationStatus,
  UIAnnotation,
  UIAnnotationTarget,
} from './types';
import styles from './Annotations.module.css';

interface DraftAnnotation {
  mode: AnnotationCaptureMode;
  target: UIAnnotationTarget;
  pinPx: { x: number; y: number };
  pinNorm: { x: number; y: number };
  areaRect?: { x: number; y: number; width: number; height: number };
}

const MARKER_COLORS = [
  { id: 'indigo', label: 'Indigo', hex: '#6366f1' },
  { id: 'blue', label: 'Blue', hex: '#2563eb' },
  { id: 'violet', label: 'Violet', hex: '#8b5cf6' },
  { id: 'rose', label: 'Rose', hex: '#f43f5e' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b' },
] as const;

const OUTPUT_FORMATS: readonly { id: AnnotationOutputDetail; label: string }[] = [
  { id: 'compact', label: 'Compact' },
  { id: 'standard', label: 'Standard' },
  { id: 'detailed', label: 'Detailed' },
  { id: 'forensic', label: 'Forensic' },
];

export interface AnnotationCanvasOverlayProps {
  /** Whether Agentation capture & toolbar are expanded. Defaults to true. */
  active?: boolean;
  /** Called when the user clicks the collapsed bottom-right Agentation FAB. */
  onActivate?: () => void;
  /** Resolves the live preview iframe element (works for both HTML and React+Tailwind previews). */
  getIframe: () => HTMLIFrameElement | null;
  filePath: string;
  source?: string;
  scrollTop?: number;
  annotations: readonly UIAnnotation[];
  activeId: string | null;
  captureMode: AnnotationCaptureMode;
  frozen: boolean;
  outputDetail?: AnnotationOutputDetail;
  onOutputDetailChange?: (detail: AnnotationOutputDetail) => void;
  onCaptureModeChange: (mode: AnnotationCaptureMode) => void;
  onToggleFreeze: (frozen: boolean) => void;
  onSelectAnnotation: (id: string | null) => void;
  onCreateAnnotation: (draft: {
    mode: AnnotationCaptureMode;
    note: string;
    target: UIAnnotationTarget;
    pin: { x: number; y: number };
    areaRect?: { x: number; y: number; width: number; height: number };
  }) => void;
  onUpdateNote?: (id: string, note: string) => void;
  onUpdateStatus: (id: string, status: AnnotationStatus) => void;
  onDeleteAnnotation: (id: string) => void;
  onClearAll?: () => void;
  /** Optional pre-selected element target triggered from Visual Edit header. */
  pendingDraft?: {
    target: UIAnnotationTarget;
    pinPx: { x: number; y: number };
    pinNorm: { x: number; y: number };
  } | null;
  onConsumePendingDraft?: () => void;
  onSendToAI: (annotation: UIAnnotation) => void;
  onSendBatchToAI?: (annotations: readonly UIAnnotation[]) => void;
  onClose?: () => void;
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const DRAG_THRESHOLD_PX = 8;

function ComputedStylesDrawer({
  target,
  open,
  onToggle,
}: {
  target: UIAnnotationTarget;
  open: boolean;
  onToggle: () => void;
}) {
  const cs = target.computedStyles;
  const rows: Array<[string, string]> = [
    ['display', cs.display],
    ['font-size', cs.fontSize],
    ['color', cs.color],
    ['background', cs.backgroundColor],
    ['padding', cs.padding],
    ['margin', cs.margin],
    ['size', `${Math.round(target.boundingBox.width)}×${Math.round(target.boundingBox.height)}px`],
  ].filter(([, val]) => Boolean(val && val !== 'rgba(0, 0, 0, 0)')) as Array<[string, string]>;

  return (
    <div>
      <button
        type="button"
        className={styles.computedToggle}
        aria-expanded={open}
        onClick={onToggle}
      >
        <span>Computed styles ({rows.length})</span>
        {open ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
      </button>
      {open && (
        <div className={styles.computedGrid}>
          {rows.map(([key, val]) => (
            <div key={key} style={{ display: 'contents' }}>
              <span className={styles.computedKey}>{key}</span>
              <span className={styles.computedVal} title={val}>{val}</span>
            </div>
          ))}
          {target.tailwindClasses.length > 0 && (
            <div style={{ display: 'contents' }}>
              <span className={styles.computedKey}>classes</span>
              <span className={styles.computedVal} title={target.tailwindClasses.join(' ')}>
                {target.tailwindClasses.join(' ')}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AnnotationCanvasOverlay({
  active = true,
  onActivate,
  getIframe,
  filePath,
  source,
  scrollTop = 0,
  annotations,
  activeId,
  captureMode,
  frozen,
  outputDetail: controlledDetail,
  onOutputDetailChange,
  onCaptureModeChange,
  onToggleFreeze,
  onSelectAnnotation,
  onCreateAnnotation,
  onUpdateNote,
  onUpdateStatus,
  onDeleteAnnotation,
  onClearAll,
  pendingDraft,
  onConsumePendingDraft,
  onSendToAI,
  onSendBatchToAI,
  onClose,
}: AnnotationCanvasOverlayProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pointerOriginRef = useRef<{ x: number; y: number; clientX: number; clientY: number; dragged: boolean } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0, documentHeight: 0 });
  const [hoverBox, setHoverBox] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
    label: string;
  } | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);
  const [dragHitCount, setDragHitCount] = useState(0);
  const [draft, setDraft] = useState<DraftAnnotation | null>(null);
  const [note, setNote] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedBatch, setCopiedBatch] = useState(false);
  const [markersHidden, setMarkersHidden] = useState(false);
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);
  const [computedOpen, setComputedOpen] = useState(false);
  const [editingActive, setEditingActive] = useState(false);
  const [editNote, setEditNote] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [localDetail, setLocalDetail] = useState<AnnotationOutputDetail>('standard');
  const [markerColor, setMarkerColor] = useState<string>(MARKER_COLORS[0].hex);

  const outputDetail = controlledDetail ?? localDetail;
  const setOutputDetail = (next: AnnotationOutputDetail) => {
    setLocalDetail(next);
    onOutputDetailChange?.(next);
  };

  useLayoutEffect(() => {
    const surface = rootRef.current;
    if (!surface) return;
    const measure = () => {
      const iframe = getIframe();
      const width = surface.clientWidth;
      const height = surface.clientHeight;
      const docHeight = Math.max(
        height,
        iframe?.contentDocument?.documentElement?.scrollHeight ?? height,
      );
      setSize((cur) =>
        cur.width === width && cur.height === height && cur.documentHeight === docHeight
          ? cur
          : { width, height, documentHeight: docHeight },
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(surface);
    measure();
    return () => observer.disconnect();
  }, [getIframe]);

  // Apply Animation Freeze directly to same-origin iframe document whenever `frozen` changes
  useEffect(() => {
    const doc = getIframe()?.contentDocument;
    if (doc) {
      setDocumentAnimationFreeze(doc, active && frozen);
    }
  }, [getIframe, active, frozen]);

  // Hydrate draft composer when triggered externally (e.g., from Right Inspector header)
  useEffect(() => {
    if (!pendingDraft) return;
    onSelectAnnotation(null);
    setDraft({
      mode: 'element',
      target: pendingDraft.target,
      pinPx: pendingDraft.pinPx,
      pinNorm: pendingDraft.pinNorm,
    });
    setNote('');
    setComputedOpen(false);
    onConsumePendingDraft?.();
  }, [pendingDraft, onConsumePendingDraft, onSelectAnnotation]);

  // Reset inline edit state when switching active annotation
  useEffect(() => {
    setEditingActive(false);
    setComputedOpen(false);
  }, [activeId]);

  const makeViewport = useCallback(
    () => ({
      width: Math.round(size.width || getIframe()?.clientWidth || 1280),
      height: Math.round(size.height || getIframe()?.clientHeight || 720),
      route: filePath,
    }),
    [size.width, size.height, getIframe, filePath],
  );

  // Listen for native text highlight inside the preview iframe when captureMode === 'text'
  useEffect(() => {
    if (!active || captureMode !== 'text') return;
    const iframe = getIframe();
    const doc = iframe?.contentDocument;
    if (!iframe || !doc) return;

    const handleMouseUp = () => {
      const target = extractTextSelectionTarget(doc, {
        filePath,
        source,
        viewport: makeViewport(),
      });
      if (!target) return;
      const w = Math.max(1, size.width);
      const docH = Math.max(1, size.documentHeight || size.height);
      const pinX = clamp(target.boundingBox.x + target.boundingBox.width, 14, Math.max(14, w - 14));
      const pinY = target.boundingBox.y + scrollTop;
      setDraft({
        mode: 'text',
        target,
        pinPx: { x: pinX, y: pinY },
        pinNorm: { x: clamp(pinX / w, 0, 1), y: clamp(pinY / docH, 0, 1) },
      });
      setNote('');
      setComputedOpen(false);
      onSelectAnnotation(null);
    };

    doc.addEventListener('mouseup', handleMouseUp);
    return () => {
      doc.removeEventListener('mouseup', handleMouseUp);
    };
  }, [active, captureMode, getIframe, filePath, source, makeViewport, size.width, size.height, size.documentHeight, scrollTop, onSelectAnnotation]);

  const handleCopyAll = useCallback(async () => {
    if (annotations.length === 0) return;
    const md = formatAnnotationBatchMarkdown(annotations, { detail: outputDetail });
    try {
      await navigator.clipboard.writeText(md);
      setCopiedBatch(true);
      window.setTimeout(() => setCopiedBatch(false), 1600);
    } catch {
      // Ignore clipboard failures in headless/restricted environments
    }
  }, [annotations, outputDetail]);

  // Agentation single-key keyboard shortcuts while active
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const targetEl = event.target as HTMLElement | null;
      const inEditable = Boolean(targetEl?.closest('input, textarea, select, [contenteditable]'));
      if (event.key === 'Escape') {
        if (draft) {
          event.preventDefault();
          setDraft(null);
          setNote('');
          return;
        }
        if (settingsOpen) {
          event.preventDefault();
          setSettingsOpen(false);
          return;
        }
        if (activeId) {
          event.preventDefault();
          onSelectAnnotation(null);
          return;
        }
        if (!inEditable && onClose) {
          event.preventDefault();
          onClose();
        }
        return;
      }
      if (inEditable) return;
      const key = event.key.toLowerCase();
      if (key === 'p') {
        event.preventDefault();
        onToggleFreeze(!frozen);
      } else if (key === 'h') {
        event.preventDefault();
        setMarkersHidden((v) => !v);
      } else if (key === 'c') {
        event.preventDefault();
        void handleCopyAll();
      } else if (key === 's') {
        event.preventDefault();
        setSettingsOpen((v) => !v);
      } else if (key === 't') {
        event.preventDefault();
        onCaptureModeChange(captureMode === 'text' ? 'element' : 'text');
      } else if (key === 'x' && onClearAll && annotations.length > 0) {
        event.preventDefault();
        onClearAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    active,
    activeId,
    annotations.length,
    captureMode,
    draft,
    frozen,
    handleCopyAll,
    onCaptureModeChange,
    onClearAll,
    onClose,
    onSelectAnnotation,
    onToggleFreeze,
    settingsOpen,
  ]);

  const placePopover = (anchorX: number, anchorY: number) => {
    const popW = Math.min(312, Math.max(220, size.width - 24));
    const popH = 225;
    const left = clamp(
      anchorX + 18 + popW <= size.width - 12 ? anchorX + 18 : anchorX - popW - 18,
      12,
      Math.max(12, size.width - popW - 12),
    );
    const visY = anchorY - scrollTop;
    const top = clamp(
      visY - 24,
      12,
      Math.max(12, size.height - popH - 68),
    );
    return { left, top };
  };

  const inspectElementAt = (clientX: number, clientY: number) => {
    const iframe = getIframe();
    const doc = iframe?.contentDocument;
    if (!iframe || !doc) return null;
    const iframeRect = iframe.getBoundingClientRect();
    const x = clientX - iframeRect.left;
    const y = clientY - iframeRect.top;
    const el = doc.elementFromPoint(x, y);
    if (!el || el === doc.documentElement || el === doc.body) return null;
    return { doc, el, iframeRect };
  };

  const pinElementAt = (x: number, y: number, clientX: number, clientY: number) => {
    const absY = y + scrollTop;
    const inspected = inspectElementAt(clientX, clientY);
    let target: UIAnnotationTarget;

    if (inspected) {
      target = extractElementAnnotationTarget(inspected.doc, inspected.el, {
        filePath,
        source,
        viewport: makeViewport(),
      });
    } else {
      target = {
        filePath,
        elementLabel: 'canvas',
        cssSelector: 'canvas',
        tailwindClasses: [],
        computedStyles: { fontSize: '', color: '', backgroundColor: '', padding: '', margin: '', display: '' },
        boundingBox: { x: Math.round(x), y: Math.round(y), width: 0, height: 0 },
        viewport: makeViewport(),
      };
    }

    setHoverBox(null);
    onSelectAnnotation(null);
    setSettingsOpen(false);
    setNote('');
    setComputedOpen(false);
    setDraft({
      mode: 'element',
      target,
      pinPx: { x, y: absY },
      pinNorm: {
        x: clamp(x / Math.max(1, size.width), 0, 1),
        y: clamp(absY / Math.max(1, size.documentHeight || size.height), 0, 1),
      },
    });
  };

  const handleSurfacePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (captureMode === 'text' || event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const pt = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    pointerOriginRef.current = {
      x: pt.x,
      y: pt.y,
      clientX: event.clientX,
      clientY: event.clientY,
      dragged: false,
    };
    setSettingsOpen(false);
    if (captureMode === 'area') {
      setDragStart(pt);
      setDragCurrent(pt);
      setDragHitCount(0);
      setDraft(null);
      onSelectAnnotation(null);
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // jsdom does not implement pointer capture
    }
  };

  const handleSurfacePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const pt = {
      x: clamp(event.clientX - rect.left, 0, rect.width),
      y: clamp(event.clientY - rect.top, 0, rect.height),
    };

    const origin = pointerOriginRef.current;
    if (origin) {
      const dist = Math.hypot(pt.x - origin.x, pt.y - origin.y);
      if (captureMode === 'area' || dist >= DRAG_THRESHOLD_PX) {
        if (!origin.dragged) {
          origin.dragged = true;
          setHoverBox(null);
          setDraft(null);
          onSelectAnnotation(null);
          setDragStart({ x: origin.x, y: origin.y });
        }
        setDragCurrent(pt);
        const doc = getIframe()?.contentDocument;
        if (doc) {
          const left = Math.min(origin.x, pt.x);
          const top = Math.min(origin.y, pt.y);
          const width = Math.abs(pt.x - origin.x);
          const height = Math.abs(pt.y - origin.y);
          setDragHitCount(extractElementsInArea(doc, { left, top, width, height }).length);
        }
      }
      return;
    }

    if (captureMode !== 'element') return;
    const inspected = inspectElementAt(event.clientX, event.clientY);
    if (!inspected) {
      setHoverBox(null);
      return;
    }
    const elRect = inspected.el.getBoundingClientRect();
    const smartLabel = describeElementSmart(inspected.el);
    setHoverBox({
      x: elRect.left,
      y: elRect.top,
      width: elRect.width,
      height: elRect.height,
      label: `${smartLabel} · ${Math.round(elRect.width)}×${Math.round(elRect.height)}`,
    });
  };

  const handleSurfacePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const origin = pointerOriginRef.current;
    pointerOriginRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore in jsdom
    }

    if (!origin) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const endPt = {
      x: clamp(event.clientX - rect.left, 0, rect.width),
      y: clamp(event.clientY - rect.top, 0, rect.height),
    };

    const isAreaDrag = origin.dragged || captureMode === 'area';
    if (isAreaDrag) {
      const start = dragStart ?? { x: origin.x, y: origin.y };
      const left = Math.min(start.x, endPt.x);
      const top = Math.min(start.y, endPt.y);
      const width = Math.abs(endPt.x - start.x);
      const height = Math.abs(endPt.y - start.y);
      setDragStart(null);
      setDragCurrent(null);
      setDragHitCount(0);

      if (width < 10 || height < 10) {
        if (captureMode === 'element') {
          pinElementAt(endPt.x, endPt.y, event.clientX, event.clientY);
        }
        return;
      }

      const w = Math.max(1, size.width);
      const docH = Math.max(1, size.documentHeight || size.height);
      const absTop = top + scrollTop;
      const pinX = left + width;
      const pinY = absTop;
      const doc = getIframe()?.contentDocument;
      const containedElements = doc
        ? extractElementsInArea(doc, { left, top, width, height })
        : [];

      setNote('');
      setComputedOpen(false);
      setDraft({
        mode: 'area',
        target: {
          filePath,
          elementLabel:
            containedElements.length > 0
              ? `Area (${containedElements.length} ${containedElements.length === 1 ? 'element' : 'elements'})`
              : `Area ${Math.round(width)}×${Math.round(height)}`,
          cssSelector: `area(${Math.round(left)},${Math.round(top)},${Math.round(width)}×${Math.round(height)})`,
          tailwindClasses: [],
          ...(containedElements.length > 0 ? { containedElements } : {}),
          computedStyles: { fontSize: '', color: '', backgroundColor: '', padding: '', margin: '', display: '' },
          boundingBox: {
            x: Math.round(left),
            y: Math.round(top),
            width: Math.round(width),
            height: Math.round(height),
          },
          viewport: makeViewport(),
        },
        pinPx: { x: pinX, y: pinY },
        pinNorm: { x: clamp(pinX / w, 0, 1), y: clamp(pinY / docH, 0, 1) },
        areaRect: {
          x: clamp(left / w, 0, 1),
          y: clamp(absTop / docH, 0, 1),
          width: clamp(width / w, 0, 1),
          height: clamp(height / docH, 0, 1),
        },
      });
      return;
    }

    pinElementAt(endPt.x, endPt.y, event.clientX, event.clientY);
  };

  const openCount = annotations.filter((item) => item.status !== 'resolved').length;
  const openAnnotations = annotations.filter((item) => item.status === 'open');
  const activeAnnotation = annotations.find((item) => item.id === activeId) ?? null;
  const activeIndex = activeAnnotation ? annotations.findIndex((item) => item.id === activeAnnotation.id) + 1 : 0;
  const hoveredAnnotation = hoveredPinId && hoveredPinId !== activeId
    ? annotations.find((item) => item.id === hoveredPinId) ?? null
    : null;

  const marquee =
    dragStart && dragCurrent
      ? {
          left: Math.min(dragStart.x, dragCurrent.x),
          top: Math.min(dragStart.y, dragCurrent.y),
          width: Math.abs(dragCurrent.x - dragStart.x),
          height: Math.abs(dragCurrent.y - dragStart.y),
        }
      : null;

  const hintText =
    captureMode === 'element'
      ? 'Click any element to annotate · or drag across an area'
      : captureMode === 'area'
        ? 'Drag across any region to annotate layout or multiple elements'
        : 'Highlight any text in the preview to annotate copy';

  const rootStyle = { '--ann-marker-color': markerColor } as CSSProperties;

  return (
    <div ref={rootRef} className={styles.overlayRoot} style={rootStyle} aria-label="UI Annotation canvas">
      {/* Mode-aware capture surface (only intercepts pointer events while active) */}
      {active && (
        <div
          className={styles.captureLayer}
          data-mode={captureMode}
          data-testid="annotation-capture-layer"
          onPointerDown={handleSurfacePointerDown}
          onPointerMove={handleSurfacePointerMove}
          onPointerUp={handleSurfacePointerUp}
          onPointerLeave={() => {
            if (!pointerOriginRef.current) setHoverBox(null);
          }}
          onWheel={(event) => {
            if (captureMode === 'text') return;
            if (!event.ctrlKey && !event.metaKey) {
              const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
              getIframe()?.contentWindow?.scrollBy(event.deltaX * unit, event.deltaY * unit);
            }
          }}
        />
      )}

      {/* Element hover box with smart semantic label */}
      {active && captureMode === 'element' && hoverBox && !marquee && (
        <div
          className={styles.hoverHighlight}
          style={{
            left: hoverBox.x,
            top: hoverBox.y,
            width: hoverBox.width,
            height: hoverBox.height,
          }}
        >
          <span className={styles.hoverLabel}>{hoverBox.label}</span>
        </div>
      )}

      {/* Live Green Area / Multi-select Marquee (Agentation style) */}
      {active && marquee && marquee.width > 2 && marquee.height > 2 && (
        <div
          className={styles.marqueeBox}
          style={{
            left: marquee.left,
            top: marquee.top,
            width: marquee.width,
            height: marquee.height,
          }}
        >
          <span className={styles.marqueeDims}>
            {dragHitCount > 0 ? `${dragHitCount} el · ` : ''}
            {Math.round(marquee.width)} × {Math.round(marquee.height)}
          </span>
        </div>
      )}

      {/* Saved Area outlines & Numbered Pins */}
      {!markersHidden &&
        annotations.map((item, idx) => {
          const w = Math.max(1, size.width);
          const docH = Math.max(1, size.documentHeight || size.height);
          const px = item.pin.x * w;
          const py = item.pin.y * docH - scrollTop;
          const isActive = item.id === activeId;
          const num = idx + 1;

          return (
            <div key={item.id}>
              {item.mode === 'area' && item.areaRect && (
                <div
                  className={styles.savedAreaBox}
                  data-status={item.status}
                  data-active={isActive ? 'true' : undefined}
                  style={{
                    left: item.areaRect.x * w,
                    top: item.areaRect.y * docH - scrollTop,
                    width: item.areaRect.width * w,
                    height: item.areaRect.height * docH,
                  }}
                />
              )}
              <button
                type="button"
                className={styles.pin}
                data-mode={item.mode}
                data-status={item.status}
                data-active={isActive ? 'true' : undefined}
                style={{ left: px, top: py }}
                aria-label={`UI Annotation #${num}: ${item.note}`}
                aria-expanded={isActive}
                onMouseEnter={() => setHoveredPinId(item.id)}
                onMouseLeave={() => setHoveredPinId((cur) => (cur === item.id ? null : cur))}
                onClick={(event) => {
                  event.stopPropagation();
                  setDraft(null);
                  setSettingsOpen(false);
                  if (!active) onActivate?.();
                  onSelectAnnotation(isActive ? null : item.id);
                }}
              >
                {item.status === 'resolved' ? <Check size={12} strokeWidth={2.5} aria-hidden="true" /> : num}
              </button>
              {hoveredAnnotation?.id === item.id && (
                <div className={styles.pinTooltip} style={{ left: px, top: py }}>
                  <span className={styles.pinTooltipTitle} data-mode={item.mode}>
                    #{num} · {item.target.elementLabel || item.target.cssSelector}
                  </span>
                  <span className={styles.pinTooltipNote}>{item.note}</span>
                </div>
              )}
            </div>
          );
        })}

      {/* Active Pin Detail / Inline Edit Popover */}
      {!markersHidden && activeAnnotation && !draft && (() => {
        const w = Math.max(1, size.width);
        const docH = Math.max(1, size.documentHeight || size.height);
        const pos = placePopover(activeAnnotation.pin.x * w, activeAnnotation.pin.y * docH);
        const isCopied = copiedId === activeAnnotation.id;

        return (
          <section
            className={styles.popover}
            aria-label={`UI Annotation #${activeIndex}`}
            style={{ left: pos.left, top: pos.top }}
          >
            <div className={styles.popoverHeader}>
              <div className={styles.popoverMeta}>
                <span className={styles.modePill} data-mode={activeAnnotation.mode}>
                  {activeAnnotation.mode}
                </span>
                <span
                  className={styles.targetTag}
                  title={activeAnnotation.target.elementLabel || activeAnnotation.target.cssSelector}
                >
                  {activeAnnotation.target.elementLabel || activeAnnotation.target.cssSelector}
                </span>
              </div>
              <button
                type="button"
                className={styles.iconBtn}
                aria-label="Close annotation popover"
                onClick={() => onSelectAnnotation(null)}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
            {activeAnnotation.target.selectedText && (
              <div className={styles.quoteSnippet}>“{activeAnnotation.target.selectedText}”</div>
            )}
            {activeAnnotation.target.containedElements && activeAnnotation.target.containedElements.length > 0 && (
              <div className={styles.areaElementsList}>
                {activeAnnotation.target.containedElements.slice(0, 5).map((label) => (
                  <span key={label} className={styles.areaElementChip}>{label}</span>
                ))}
              </div>
            )}
            <div className={styles.popoverBody}>
              {editingActive && onUpdateNote ? (
                <form
                  className={styles.popoverForm}
                  style={{ padding: 0 }}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const trimmed = editNote.trim();
                    if (!trimmed) return;
                    onUpdateNote(activeAnnotation.id, trimmed);
                    setEditingActive(false);
                  }}
                >
                  <textarea
                    autoFocus
                    className={styles.popoverTextarea}
                    aria-label="Edit annotation note"
                    value={editNote}
                    onChange={(event) => setEditNote(event.target.value)}
                    onKeyDown={(event) => {
                      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && editNote.trim()) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <div className={styles.popoverActions}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => setEditingActive(false)}
                    >
                      Cancel
                    </button>
                    <button type="submit" className={styles.primaryBtn} disabled={!editNote.trim()}>
                      Save
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <p className={styles.popoverNote}>{activeAnnotation.note}</p>
                  <ComputedStylesDrawer
                    target={activeAnnotation.target}
                    open={computedOpen}
                    onToggle={() => setComputedOpen((v) => !v)}
                  />
                  <div className={styles.popoverActions}>
                    {onUpdateNote && (
                      <button
                        type="button"
                        className={styles.iconBtn}
                        title="Edit note"
                        aria-label="Edit annotation note"
                        onClick={() => {
                          setEditNote(activeAnnotation.note);
                          setEditingActive(true);
                        }}
                      >
                        <Pencil size={12} aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.iconBtn}
                      title="Copy Markdown for Agent"
                      aria-label="Copy annotation Markdown"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(
                            formatAnnotationMarkdown(activeAnnotation, activeIndex, outputDetail),
                          );
                          setCopiedId(activeAnnotation.id);
                          window.setTimeout(() => setCopiedId((cur) => (cur === activeAnnotation.id ? null : cur)), 1500);
                        } catch {
                          // Ignore clipboard errors in headless environments
                        }
                      }}
                    >
                      {isCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      title={activeAnnotation.status === 'resolved' ? 'Reopen' : 'Mark resolved'}
                      aria-label={activeAnnotation.status === 'resolved' ? 'Reopen annotation' : 'Resolve annotation'}
                      onClick={() =>
                        onUpdateStatus(
                          activeAnnotation.id,
                          activeAnnotation.status === 'resolved' ? 'open' : 'resolved',
                        )
                      }
                    >
                      <Check size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                      title="Delete annotation"
                      aria-label="Delete annotation"
                      onClick={() => onDeleteAnnotation(activeAnnotation.id)}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      onClick={() => onSendToAI(activeAnnotation)}
                    >
                      <Send size={12} aria-hidden="true" />
                      <span>Send to AI</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>
        );
      })()}

      {/* New Draft Composer Popover */}
      {active && draft && (() => {
        const pos = placePopover(draft.pinPx.x, draft.pinPx.y);
        return (
          <>
            <span
              className={`${styles.pin} ${styles.pinDraft}`}
              data-mode={draft.mode}
              style={{ left: draft.pinPx.x, top: draft.pinPx.y - scrollTop }}
              aria-hidden="true"
            >
              {annotations.length + 1}
            </span>
            <section
              className={styles.popover}
              aria-label="New UI annotation"
              style={{ left: pos.left, top: pos.top }}
            >
              <div className={styles.popoverHeader}>
                <div className={styles.popoverMeta}>
                  <span className={styles.modePill} data-mode={draft.mode}>{draft.mode}</span>
                  <span
                    className={styles.targetTag}
                    title={draft.target.elementLabel || draft.target.cssSelector}
                  >
                    {draft.target.elementLabel ||
                      (draft.target.oid
                        ? `${draft.target.filePath}${draft.target.lineRange ? `:${draft.target.lineRange[0]}` : ''}`
                        : draft.target.cssSelector)}
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.iconBtn}
                  aria-label="Cancel annotation"
                  onClick={() => {
                    setDraft(null);
                    setNote('');
                  }}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
              {draft.target.selectedText && (
                <div className={styles.quoteSnippet}>“{draft.target.selectedText}”</div>
              )}
              {draft.target.containedElements && draft.target.containedElements.length > 0 && (
                <div className={styles.areaElementsList}>
                  {draft.target.containedElements.slice(0, 5).map((label) => (
                    <span key={label} className={styles.areaElementChip}>{label}</span>
                  ))}
                </div>
              )}
              <form
                className={styles.popoverForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  const trimmed = note.trim();
                  if (!trimmed) return;
                  onCreateAnnotation({
                    mode: draft.mode,
                    note: trimmed,
                    target: draft.target,
                    pin: draft.pinNorm,
                    areaRect: draft.areaRect,
                  });
                  setDraft(null);
                  setNote('');
                }}
              >
                <textarea
                  autoFocus
                  className={styles.popoverTextarea}
                  aria-label="Annotation note"
                  placeholder="What should change? (⌘↵ to add)"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && note.trim()) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <ComputedStylesDrawer
                  target={draft.target}
                  open={computedOpen}
                  onToggle={() => setComputedOpen((v) => !v)}
                />
                <div className={styles.popoverActions}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => {
                      setDraft(null);
                      setNote('');
                    }}
                  >
                    Cancel
                  </button>
                  <button type="submit" className={styles.primaryBtn} disabled={!note.trim()}>
                    Pin annotation
                  </button>
                </div>
              </form>
            </section>
          </>
        );
      })()}

      {/* Settings Popover above bottom-right pill */}
      {active && settingsOpen && (
        <div className={styles.settingsPopover} role="dialog" aria-label="Agentation settings">
          <div className={styles.settingsSection}>
            <span className={styles.settingsLabel}>Output detail</span>
            <div className={styles.formatGrid}>
              {OUTPUT_FORMATS.map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  className={styles.formatBtn}
                  aria-pressed={outputDetail === fmt.id}
                  onClick={() => setOutputDetail(fmt.id)}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.settingsSection}>
            <span className={styles.settingsLabel}>Marker color</span>
            <div className={styles.colorSwatches}>
              {MARKER_COLORS.map((swatch) => (
                <button
                  key={swatch.id}
                  type="button"
                  className={styles.colorSwatch}
                  aria-label={`Marker color ${swatch.label}`}
                  aria-pressed={markerColor === swatch.hex}
                  style={{ background: swatch.hex }}
                  onClick={() => setMarkerColor(swatch.hex)}
                />
              ))}
            </div>
          </div>
          <div className={styles.shortcutLegend}>
            <span><kbd>P</kbd> Pause</span>
            <span><kbd>H</kbd> Markers</span>
            <span><kbd>C</kbd> Copy</span>
            <span><kbd>T</kbd> Text</span>
            <span><kbd>X</kbd> Clear</span>
            <span><kbd>Esc</kbd> Close</span>
          </div>
        </div>
      )}

      {/* Collapsed Bottom-Right Agentation FAB vs Expanded Bottom-Right Pill Toolbar */}
      {!active ? (
        <button
          type="button"
          className={styles.fab}
          aria-label="Open Agentation UI Annotations"
          title="Annotate UI (⌘⇧F)"
          onClick={() => onActivate?.()}
        >
          <MessageSquareCode size={15} aria-hidden="true" />
          <span>Annotate</span>
          {openCount > 0 && <span className={styles.fabCount}>{openCount}</span>}
        </button>
      ) : (
        <>
          {!draft && !activeAnnotation && !settingsOpen && (
            <div className={styles.dockHint}>{hintText}</div>
          )}
          <div className={styles.dockBottomRight} role="toolbar" aria-label="UI Annotation capture modes">
            <button
              type="button"
              className={styles.dockIconBtn}
              aria-pressed={captureMode === 'element'}
              title="Click element or drag area"
              onClick={() => {
                setDraft(null);
                onCaptureModeChange('element');
              }}
            >
              <MousePointerClick size={14} aria-hidden="true" />
              <span>Element</span>
            </button>
            <button
              type="button"
              className={styles.dockIconBtn}
              aria-pressed={captureMode === 'area'}
              title="Drag to annotate an area or multiple elements"
              onClick={() => {
                setDraft(null);
                setHoverBox(null);
                onCaptureModeChange('area');
              }}
            >
              <BoxSelect size={14} aria-hidden="true" />
              <span>Area</span>
            </button>
            <button
              type="button"
              className={styles.dockIconBtn}
              aria-pressed={captureMode === 'text'}
              title="Highlight text inside preview (T)"
              onClick={() => {
                setDraft(null);
                setHoverBox(null);
                onCaptureModeChange('text');
              }}
            >
              <Highlighter size={14} aria-hidden="true" />
              <span>Text</span>
            </button>

            <span className={styles.dockDivider} aria-hidden="true" />

            <button
              type="button"
              className={`${styles.dockIconBtn} ${styles.dockIconBtnFreeze}`}
              aria-pressed={frozen}
              aria-label={frozen ? 'Resume animations' : 'Freeze animations'}
              title={frozen ? 'Resume animations (P)' : 'Pause / Freeze animations (P)'}
              onClick={() => onToggleFreeze(!frozen)}
            >
              {frozen ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
              <span>{frozen ? 'Frozen' : 'Freeze'}</span>
            </button>

            <button
              type="button"
              className={styles.dockIconBtn}
              aria-pressed={markersHidden}
              aria-label={markersHidden ? 'Show annotation markers' : 'Hide annotation markers'}
              title={markersHidden ? 'Show markers (H)' : 'Hide markers (H)'}
              onClick={() => setMarkersHidden((v) => !v)}
            >
              {markersHidden ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
            </button>

            <button
              type="button"
              className={`${styles.dockIconBtn} ${copiedBatch ? styles.dockIconBtnSuccess : ''}`}
              disabled={annotations.length === 0}
              aria-label="Copy annotations as Markdown"
              title={`Copy ${outputDetail} Markdown for Agent (C)`}
              onClick={() => void handleCopyAll()}
            >
              {copiedBatch ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            </button>

            {onSendBatchToAI && openAnnotations.length > 0 && (
              <button
                type="button"
                className={`${styles.dockIconBtn} ${styles.dockIconBtnPrimary}`}
                aria-label={`Send ${openAnnotations.length} annotations to AI`}
                title="Send open annotations to AI Chat"
                onClick={() => onSendBatchToAI(openAnnotations)}
              >
                <Send size={13} aria-hidden="true" />
                <span>{openAnnotations.length}</span>
              </button>
            )}

            {onClearAll && annotations.length > 0 && (
              <button
                type="button"
                className={styles.dockIconBtn}
                aria-label="Clear all annotations"
                title="Clear all annotations on screen (X)"
                onClick={onClearAll}
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className={styles.dockIconBtn}
              aria-pressed={settingsOpen}
              aria-label="Annotation settings"
              title="Output format & marker settings (S)"
              onClick={() => setSettingsOpen((v) => !v)}
            >
              <Settings2 size={14} aria-hidden="true" />
            </button>

            {onClose && (
              <>
                <span className={styles.dockDivider} aria-hidden="true" />
                <button
                  type="button"
                  className={styles.dockIconBtn}
                  aria-label="Exit UI annotation mode"
                  title="Collapse Agentation (Esc)"
                  onClick={onClose}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
