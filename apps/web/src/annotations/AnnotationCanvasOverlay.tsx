'use client';

import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CopyIcon as Copy } from '@phosphor-icons/react/dist/ssr/Copy';
import { EyeIcon as Eye } from '@phosphor-icons/react/dist/ssr/Eye';
import { EyeSlashIcon as EyeOff } from '@phosphor-icons/react/dist/ssr/EyeSlash';
import { ChatTextIcon as MessageSquareCode } from '@phosphor-icons/react/dist/ssr/ChatText';
import { PauseIcon as Pause } from '@phosphor-icons/react/dist/ssr/Pause';
import { PencilSimpleIcon as Pencil } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { PlayIcon as Play } from '@phosphor-icons/react/dist/ssr/Play';
import { PaperPlaneTiltIcon as Send } from '@phosphor-icons/react/dist/ssr/PaperPlaneTilt';
import { SlidersHorizontalIcon as Settings2 } from '@phosphor-icons/react/dist/ssr/SlidersHorizontal';
import { TextTIcon } from '@phosphor-icons/react/dist/ssr/TextT';
import { TrashIcon as Trash2 } from '@phosphor-icons/react/dist/ssr/Trash';
import { XIcon as X } from '@phosphor-icons/react/dist/ssr/X';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { AnnotationComposer } from './AnnotationComposer';
import { AnnotationCopyButton } from './AnnotationCopyButton';
import { formatAnnotationMarkdown } from './format-handoff';
import {
  describeElementSmart,
  extractElementAnnotationTarget,
  extractElementsInArea,
  extractTextAnnotationTarget,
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

const OUTPUT_FORMATS = {
  compact: { label: 'Compact', description: 'The note, the target element, and its file.' },
  standard: { label: 'Standard', description: 'Adds selectors, classes, computed styles, and viewport size.' },
  detailed: { label: 'Detailed', description: 'Also includes the target’s exact position and dimensions.' },
} satisfies Record<Exclude<AnnotationOutputDetail, 'forensic'>, { label: string; description: string }>;

const OUTPUT_LEVELS = ['compact', 'standard', 'detailed'] as const;

export interface AnnotationCanvasOverlayProps {
  /** Whether Agentation capture & toolbar are expanded. Defaults to true. */
  active?: boolean;
  /** Called when the user clicks the collapsed bottom-right Agentation FAB. */
  onActivate?: () => void;
  /** Resolves the live preview iframe element (works for both HTML and React+Tailwind previews). */
  getIframe: () => HTMLIFrameElement | null;
  filePath: string;
  source?: string;
  canSelectText?: boolean;
  scrollTop?: number;
  annotations: readonly UIAnnotation[];
  activeId: string | null;
  frozen: boolean;
  outputDetail?: AnnotationOutputDetail;
  onOutputDetailChange?: (detail: AnnotationOutputDetail) => void;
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
  onClose?: () => void;
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const DRAG_THRESHOLD_PX = 8;

export function AnnotationCanvasOverlay({
  active = true,
  onActivate,
  getIframe,
  filePath,
  source,
  canSelectText = true,
  scrollTop = 0,
  annotations: projectAnnotations,
  activeId,
  frozen,
  outputDetail: controlledDetail,
  onOutputDetailChange,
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
  onClose,
}: AnnotationCanvasOverlayProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const captureRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLButtonElement>(null);
  const activateRef = useRef<HTMLButtonElement>(null);
  const wasActive = useRef(active);
  const pointerOriginRef = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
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
  const [selectingText, setSelectingText] = useState(false);
  const [textStatus, setTextStatus] = useState('');
  const [draft, setDraft] = useState<DraftAnnotation | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [markersHidden, setMarkersHidden] = useState(false);
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);
  const [editingActive, setEditingActive] = useState(false);
  const [editNote, setEditNote] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [localDetail, setLocalDetail] = useState<AnnotationOutputDetail>('standard');
  const [markerColor, setMarkerColor] = useState<string>(MARKER_COLORS[0].hex);
  const screenItems = useMemo(() => projectAnnotations
    .map((item, index) => ({ item, number: index + 1 }))
    .filter(({ item }) => item.target.filePath === filePath), [projectAnnotations, filePath]);
  const annotations = useMemo(() => screenItems.map(({ item }) => item), [screenItems]);

  const detail = controlledDetail ?? localDetail;
  const outputDetail = detail === 'forensic' ? 'detailed' : detail;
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

  useEffect(() => {
    if (active === wasActive.current) return;
    wasActive.current = active;
    if (active) {
      if (!pendingDraft) captureRef.current?.focus({ preventScroll: true });
      return;
    }
    setSelectingText(false);
    setTextStatus('');
    pointerOriginRef.current = null;
    setDraft(null);
    setHoverBox(null);
    setDragStart(null);
    setDragCurrent(null);
    setSettingsOpen(false);
    setMarkersHidden(false);
    if (document.activeElement === document.body) activateRef.current?.focus({ preventScroll: true });
  }, [active, pendingDraft]);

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
    onConsumePendingDraft?.();
  }, [pendingDraft, onConsumePendingDraft, onSelectAnnotation]);

  // Reset inline edit state when switching active annotation
  useEffect(() => {
    setEditingActive(false);
  }, [activeId]);

  const makeViewport = useCallback(
    () => ({
      width: Math.round(size.width || getIframe()?.clientWidth || 1280),
      height: Math.round(size.height || getIframe()?.clientHeight || 720),
      route: filePath,
    }),
    [size.width, size.height, getIframe, filePath],
  );

  const closeDraft = () => {
    setDraft(null);
    captureRef.current?.focus({ preventScroll: true });
  };

  const requestClear = useCallback(() => {
    if (onClearAll && annotations.length > 0 && window.confirm('Clear every annotation on this screen?')) {
      onClearAll();
    }
  }, [annotations.length, onClearAll]);

  // Agentation single-key keyboard shortcuts while active
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const targetEl = event.target as HTMLElement | null;
      if (!rootRef.current?.contains(targetEl)) return;
      const inEditable = Boolean(targetEl?.closest('input, textarea, select, [contenteditable]'));
      if (event.key === 'Escape') {
        if (draft) {
          event.preventDefault();
          closeDraft();
          return;
        }
        if (selectingText) {
          event.preventDefault();
          setSelectingText(false);
          setTextStatus('');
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
      if (inEditable || draft) return;
      const key = event.key.toLowerCase();
      if (key === 'p') {
        event.preventDefault();
        onToggleFreeze(!frozen);
      } else if (key === 'h') {
        event.preventDefault();
        setMarkersHidden((v) => !v);
      } else if (key === 'c') {
        event.preventDefault();
        copyRef.current?.click();
      } else if (key === 's') {
        event.preventDefault();
        setSettingsOpen((v) => !v);
      } else if (key === 'x' && onClearAll && annotations.length > 0) {
        event.preventDefault();
        requestClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    active,
    activeId,
    annotations.length,
    draft,
    frozen,
    requestClear,
    onClearAll,
    onClose,
    onSelectAnnotation,
    onToggleFreeze,
    settingsOpen,
    selectingText,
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

  function captureSelectedText() {
    if (!selectingText) {
      setSettingsOpen(false);
      setHoverBox(null);
      setSelectingText(true);
      setTextStatus('Select text in the preview, then choose Add note.');
      return;
    }
    const iframe = getIframe();
    const doc = iframe?.contentDocument;
    const target = doc && extractTextAnnotationTarget(doc, { filePath, source, viewport: makeViewport() });
    if (!target) {
      setTextStatus('Select a passage in the preview before adding a note.');
      return;
    }
    const { x, y, width, height } = target.boundingBox;
    const pinX = clamp(x + width, 0, size.width);
    const pinY = clamp(y + height, 0, size.height) + (iframe?.contentWindow?.scrollY ?? 0);
    doc.getSelection()?.removeAllRanges();
    setSelectingText(false);
    setTextStatus('');
    onSelectAnnotation(null);
    setDraft({
      mode: 'text', target, pinPx: { x: pinX, y: pinY },
      pinNorm: { x: pinX / Math.max(1, size.width), y: pinY / Math.max(1, size.documentHeight) },
    });
  }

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
    if (draft || event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const pt = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    pointerOriginRef.current = {
      x: pt.x,
      y: pt.y,
      dragged: false,
    };
    setSettingsOpen(false);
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
      const width = Math.abs(pt.x - origin.x);
      const height = Math.abs(pt.y - origin.y);
      if (origin.dragged || (width >= DRAG_THRESHOLD_PX && height >= DRAG_THRESHOLD_PX)) {
        if (!origin.dragged) {
          origin.dragged = true;
          setHoverBox(null);
          setDraft(null);
          onSelectAnnotation(null);
          setDragStart({ x: origin.x, y: origin.y });
        }
        setDragCurrent(pt);

      }
      return;
    }

    if (draft) return;
    const inspected = inspectElementAt(event.clientX, event.clientY);
    if (!inspected) {
      setHoverBox(null);
      return;
    }
    const elRect = inspected.el.getBoundingClientRect();
    setHoverBox({
      x: elRect.left,
      y: elRect.top,
      width: elRect.width,
      height: elRect.height,
      label: describeElementSmart(inspected.el),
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

    const left = Math.min(origin.x, endPt.x);
    const top = Math.min(origin.y, endPt.y);
    const width = Math.abs(endPt.x - origin.x);
    const height = Math.abs(endPt.y - origin.y);
    setDragStart(null);
    setDragCurrent(null);

    if (width >= DRAG_THRESHOLD_PX && height >= DRAG_THRESHOLD_PX) {
      const w = Math.max(1, size.width);
      const docH = Math.max(1, size.documentHeight || size.height);
      const absTop = top + scrollTop;
      const pinX = left + width;
      const pinY = absTop;
      const doc = getIframe()?.contentDocument;
      const containedElements = doc
        ? extractElementsInArea(doc, { left, top, width, height })
        : [];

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

  const cancelCapture = () => {
    pointerOriginRef.current = null;
    setDragStart(null);
    setDragCurrent(null);
    setHoverBox(null);
  };

  const openCount = annotations.filter((item) => item.status !== 'resolved').length;
  const selectedItem = screenItems.find(({ item }) => item.id === activeId);
  const activeAnnotation = selectedItem?.item ?? null;
  const activeIndex = selectedItem?.number ?? 0;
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

  const rootStyle = { '--ann-marker-color': markerColor } as CSSProperties;

  return (
    <div ref={rootRef} className={styles.overlayRoot} style={rootStyle} aria-label="UI Annotation canvas">
      {/* Mode-aware capture surface (only intercepts pointer events while active) */}
      {active && !selectingText && (
        <div
          ref={captureRef}
          className={styles.captureLayer}
          tabIndex={0}
          role="button"
          aria-label="Annotate center of preview"
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            if (draft) return;
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            pinElementAt(rect.width / 2, rect.height / 2, rect.left + rect.width / 2, rect.top + rect.height / 2);
          }}
          onPointerCancel={cancelCapture}
          onLostPointerCapture={() => { if (pointerOriginRef.current) cancelCapture(); }}
          data-testid="annotation-capture-layer"
          onPointerDown={handleSurfacePointerDown}
          onPointerMove={handleSurfacePointerMove}
          onPointerUp={handleSurfacePointerUp}
          onPointerLeave={() => {
            if (!pointerOriginRef.current) setHoverBox(null);
          }}
          onWheel={(event) => {
            if (!event.ctrlKey && !event.metaKey) {
              const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
              getIframe()?.contentWindow?.scrollBy(event.deltaX * unit, event.deltaY * unit);
            }
          }}
        />
      )}

      {/* Element hover box with smart semantic label */}
      {active && !draft && hoverBox && !marquee && (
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
        />
      )}

      {/* Saved Area outlines & Numbered Pins */}
      {active && !markersHidden &&
        screenItems.map(({ item, number: num }) => {
          const w = Math.max(1, size.width);
          const docH = Math.max(1, size.documentHeight || size.height);
          const px = item.pin.x * w;
          const py = item.pin.y * docH - scrollTop;
          const isActive = item.id === activeId;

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
                  onSelectAnnotation(isActive ? null : item.id);
                }}
              >
                {item.status === 'resolved' ? <Check size={12} strokeWidth={2.5} aria-hidden="true" /> : num}
              </button>
              {hoveredAnnotation?.id === item.id && (
                <div className={styles.pinTooltip} style={{ left: px, top: py }}>
                  <span className={styles.pinTooltipTitle} data-mode={item.mode}>
                    Annotation {num}
                  </span>
                  <span className={styles.pinTooltipNote}>{item.note}</span>
                </div>
              )}
            </div>
          );
        })}

      {/* Active Pin Detail / Inline Edit Popover */}
      {active && !markersHidden && activeAnnotation && !draft && (() => {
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
              <strong>Annotation {activeIndex}</strong>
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

      {active && draft && (
        <>
          {draft.areaRect && (
            <div
              className={styles.savedAreaBox}
              aria-hidden="true"
              style={{
                left: draft.areaRect.x * size.width,
                top: draft.areaRect.y * size.documentHeight - scrollTop,
                width: draft.areaRect.width * size.width,
                height: draft.areaRect.height * size.documentHeight,
              }}
            />
          )}
          <span
            className={`${styles.pin} ${styles.pinDraft}`}
            data-mode={draft.mode}
            style={{ left: draft.pinPx.x, top: draft.pinPx.y - scrollTop }}
            aria-hidden="true"
          >
            {projectAnnotations.length + 1}
          </span>
          <AnnotationComposer
            anchor={{ x: draft.pinPx.x, y: draft.pinPx.y - scrollTop }}
            onCancel={closeDraft}
            onAdd={(note) => {
              onCreateAnnotation({
                mode: draft.mode,
                note,
                target: draft.target,
                pin: draft.pinNorm,
                areaRect: draft.areaRect,
              });
              setMarkersHidden(false);
              closeDraft();
            }}
          />
        </>
      )}

      {/* Settings Popover above bottom-right pill */}
      {active && settingsOpen && (
        <div className={styles.settingsPopover} role="dialog" aria-label="Annotation settings">
          <div className={styles.settingsSection}>
            <span className={styles.settingsLabel}>Markdown detail</span>
            <p className={styles.settingsHint}>Choose how much context to include when you copy annotations or send them to AI.</p>
            <div className={styles.formatGrid} role="group" aria-label="Markdown detail">
              {OUTPUT_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  className={styles.formatBtn}
                  aria-pressed={outputDetail === level}
                  title={OUTPUT_FORMATS[level].description}
                  onClick={() => setOutputDetail(level)}
                >
                  {OUTPUT_FORMATS[level].label}
                </button>
              ))}
            </div>
            <p className={styles.settingsHint} role="status">{OUTPUT_FORMATS[outputDetail].description}</p>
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
            <span><kbd>X</kbd> Clear</span>
            <span><kbd>Esc</kbd> Close</span>
          </div>
        </div>
      )}

      {/* Collapsed Bottom-Right Agentation FAB vs Expanded Bottom-Right Pill Toolbar */}
      {!active ? (
        <button
          ref={activateRef}
          type="button"
          className={styles.fab}
          aria-label="Annotation"
          title="Annotation (⌘⇧F)"
          onClick={() => onActivate?.()}
        >
          <MessageSquareCode size={15} aria-hidden="true" />
          <span>Annotation</span>
          {openCount > 0 && <span className={styles.fabCount}>{openCount}</span>}
        </button>
      ) : (
        <div className={styles.dockBottomRight} role="group" aria-label="Annotation tools">
          {selectingText && <span className={styles.textCaptureHint} role="status">{textStatus}</span>}
          {canSelectText && <button type="button" className={`${styles.dockIconBtn} ${styles.textCaptureAction}`} disabled={!!draft}
            aria-label={selectingText ? 'Add note to selected text' : 'Select text to annotate'}
            aria-pressed={selectingText} title={selectingText ? 'Add note' : 'Select text to annotate'}
            onPointerDown={event => { if (selectingText) event.preventDefault(); }}
            onClick={captureSelectedText}>
            <TextTIcon size={15} aria-hidden="true" />{selectingText && <span>Add note</span>}
          </button>}
          <button
            type="button"
            className={`${styles.dockIconBtn} ${styles.dockIconBtnFreeze}`}
            aria-pressed={frozen}
            aria-label={frozen ? 'Resume animations' : 'Freeze animations'}
            title={frozen ? 'Resume animations (P)' : 'Pause / Freeze animations (P)'}
            onClick={() => onToggleFreeze(!frozen)}
          >
            {frozen ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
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

          <AnnotationCopyButton ref={copyRef} annotations={annotations} detail={outputDetail} />

          <button
            type="button"
            className={styles.dockIconBtn}
            disabled={!onClearAll || annotations.length === 0}
            aria-label="Clear all annotations"
            title="Clear all annotations on screen"
            onClick={requestClear}
          >
            <Trash2 size={15} aria-hidden="true" />
          </button>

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
      )}
    </div>
  );
}
