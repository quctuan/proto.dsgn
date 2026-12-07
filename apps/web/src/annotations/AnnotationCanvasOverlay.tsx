'use client';

import {
  BoxSelect,
  Check,
  Copy,
  Highlighter,
  MousePointerClick,
  Pause,
  Play,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatAnnotationMarkdown } from './format-handoff';
import {
  extractElementAnnotationTarget,
  extractTextSelectionTarget,
  setDocumentAnimationFreeze,
} from './freeze';
import type { AnnotationCaptureMode, AnnotationStatus, UIAnnotation, UIAnnotationTarget } from './types';
import styles from './Annotations.module.css';

interface DraftAnnotation {
  mode: AnnotationCaptureMode;
  target: UIAnnotationTarget;
  pinPx: { x: number; y: number };
  pinNorm: { x: number; y: number };
  areaRect?: { x: number; y: number; width: number; height: number };
}

export interface AnnotationCanvasOverlayProps {
  /** Resolves the live preview iframe element (works for both HTML and React+Tailwind previews). */
  getIframe: () => HTMLIFrameElement | null;
  filePath: string;
  source?: string;
  scrollTop?: number;
  annotations: readonly UIAnnotation[];
  activeId: string | null;
  captureMode: AnnotationCaptureMode;
  frozen: boolean;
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
  onUpdateStatus: (id: string, status: AnnotationStatus) => void;
  onDeleteAnnotation: (id: string) => void;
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

export function AnnotationCanvasOverlay({
  getIframe,
  filePath,
  source,
  scrollTop = 0,
  annotations,
  activeId,
  captureMode,
  frozen,
  onCaptureModeChange,
  onToggleFreeze,
  onSelectAnnotation,
  onCreateAnnotation,
  onUpdateStatus,
  onDeleteAnnotation,
  pendingDraft,
  onConsumePendingDraft,
  onSendToAI,
  onClose,
}: AnnotationCanvasOverlayProps) {
  const rootRef = useRef<HTMLDivElement>(null);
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
  const [draft, setDraft] = useState<DraftAnnotation | null>(null);
  const [note, setNote] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
      setDocumentAnimationFreeze(doc, frozen);
    }
  }, [getIframe, frozen]);

  // Hydrate draft composer when triggered externally (e.g., from Right Inspector header)
  useEffect(() => {
    if (!pendingDraft) return;
    onSelectAnnotation(null);
    setDraft({
      mode: "element",
      target: pendingDraft.target,
      pinPx: pendingDraft.pinPx,
      pinNorm: pendingDraft.pinNorm,
    });
    setNote("");
    onConsumePendingDraft?.();
  }, [pendingDraft, onConsumePendingDraft, onSelectAnnotation]);

  const makeViewport = useCallback(
    () => ({
      width: Math.max(1, size.width || getIframe()?.clientWidth || 1280),
      height: Math.max(1, size.height || getIframe()?.clientHeight || 800),
      route: filePath,
    }),
    [size.width, size.height, getIframe, filePath],
  );

  // Text Highlight capture mode: listen for mouseup selection inside the preview iframe
  useEffect(() => {
    if (captureMode !== 'text') return;
    const iframe = getIframe();
    const doc = iframe?.contentDocument;
    if (!doc) return;

    const handleMouseUp = () => {
      const target = extractTextSelectionTarget(doc, {
        filePath,
        source,
        viewport: makeViewport(),
      });
      if (!target) return;
      const pinX = clamp(target.boundingBox.x + target.boundingBox.width, 16, Math.max(16, size.width - 16));
      const pinY = clamp(target.boundingBox.y, 16, Math.max(16, size.height - 16));
      const absY = pinY + scrollTop;
      setDraft({
        mode: 'text',
        target,
        pinPx: { x: pinX, y: absY },
        pinNorm: {
          x: clamp(pinX / Math.max(1, size.width), 0, 1),
          y: clamp(absY / Math.max(1, size.documentHeight || size.height), 0, 1),
        },
      });
      setNote('');
      onSelectAnnotation(null);
    };

    doc.addEventListener('mouseup', handleMouseUp);
    return () => doc.removeEventListener('mouseup', handleMouseUp);
  }, [captureMode, getIframe, filePath, source, makeViewport, size.width, size.height, size.documentHeight, scrollTop, onSelectAnnotation]);

  // Escape dismisses draft composer or active pin
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (draft) {
        event.preventDefault();
        setDraft(null);
        setNote('');
      } else if (activeId) {
        event.preventDefault();
        onSelectAnnotation(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draft, activeId, onSelectAnnotation]);

  const placePopover = (anchorX: number, anchorY: number) => {
    const popW = Math.min(312, Math.max(220, size.width - 24));
    const popH = 190;
    const viewY = anchorY - scrollTop;
    const left = clamp(
      anchorX + 18 + popW > size.width ? anchorX - popW - 18 : anchorX + 18,
      12,
      Math.max(12, size.width - popW - 12),
    );
    const top = clamp(viewY - 24, 12, Math.max(12, size.height - popH - 64));
    return { left, top };
  };

  const handleElementPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (captureMode !== 'element') return;
    const iframe = getIframe();
    const doc = iframe?.contentDocument;
    if (!iframe || !doc) return;
    const rect = iframe.getBoundingClientRect();
    const cx = event.clientX - rect.left;
    const cy = event.clientY - rect.top;
    const el = doc.elementFromPoint(cx, cy);
    if (!el || el === doc.documentElement || el === doc.body) {
      setHoverBox(null);
      return;
    }
    const elRect = el.getBoundingClientRect();
    const oid = el.closest('[data-oid]')?.getAttribute('data-oid');
    setHoverBox({
      x: elRect.left,
      y: elRect.top,
      width: elRect.width,
      height: elRect.height,
      label: oid ? `<${el.tagName.toLowerCase()}> · ${oid.split(':').slice(-2).join(':')}` : `<${el.tagName.toLowerCase()}>`,
    });
  };

  const handleElementClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (captureMode !== 'element') return;
    const overlayRect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - overlayRect.left;
    const y = event.clientY - overlayRect.top;
    const absY = y + scrollTop;

    const iframe = getIframe();
    const doc = iframe?.contentDocument;
    let target: UIAnnotationTarget;
    if (iframe && doc) {
      const iframeRect = iframe.getBoundingClientRect();
      const el = doc.elementFromPoint(event.clientX - iframeRect.left, event.clientY - iframeRect.top);
      if (el && el !== doc.documentElement) {
        target = extractElementAnnotationTarget(doc, el, {
          filePath,
          source,
          viewport: makeViewport(),
        });
      } else {
        target = {
          filePath,
          cssSelector: 'body',
          tailwindClasses: [],
          computedStyles: { fontSize: '', color: '', backgroundColor: '', padding: '', margin: '', display: '' },
          boundingBox: { x: Math.round(x), y: Math.round(y), width: 0, height: 0 },
          viewport: makeViewport(),
        };
      }
    } else {
      target = {
        filePath,
        cssSelector: 'canvas',
        tailwindClasses: [],
        computedStyles: { fontSize: '', color: '', backgroundColor: '', padding: '', margin: '', display: '' },
        boundingBox: { x: Math.round(x), y: Math.round(y), width: 0, height: 0 },
        viewport: makeViewport(),
      };
    }

    setHoverBox(null);
    onSelectAnnotation(null);
    setNote('');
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

  const handleAreaPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (captureMode !== 'area' || event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const pt = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    setDragStart(pt);
    setDragCurrent(pt);
    setDraft(null);
    onSelectAnnotation(null);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleAreaPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (captureMode !== 'area' || !dragStart) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setDragCurrent({
      x: clamp(event.clientX - rect.left, 0, rect.width),
      y: clamp(event.clientY - rect.top, 0, rect.height),
    });
  };

  const handleAreaPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (captureMode !== 'area' || !dragStart || !dragCurrent) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const left = Math.min(dragStart.x, dragCurrent.x);
    const top = Math.min(dragStart.y, dragCurrent.y);
    const width = Math.abs(dragCurrent.x - dragStart.x);
    const height = Math.abs(dragCurrent.y - dragStart.y);
    setDragStart(null);
    setDragCurrent(null);

    if (width < 10 || height < 10) return;

    const w = Math.max(1, size.width);
    const docH = Math.max(1, size.documentHeight || size.height);
    const absTop = top + scrollTop;
    const pinX = left + width;
    const pinY = absTop;

    setNote('');
    setDraft({
      mode: 'area',
      target: {
        filePath,
        cssSelector: `area(${Math.round(left)},${Math.round(top)},${Math.round(width)}×${Math.round(height)})`,
        tailwindClasses: [],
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
  };

  const activeAnnotation = annotations.find((item) => item.id === activeId) ?? null;
  const activeIndex = activeAnnotation ? annotations.findIndex((item) => item.id === activeAnnotation.id) + 1 : 0;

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
      ? 'Click any element to pin a UI annotation'
      : captureMode === 'area'
        ? 'Drag across any region to annotate spacing or layout'
        : 'Highlight any text in the preview to annotate copy';

  return (
    <div ref={rootRef} className={styles.overlayRoot} aria-label="UI Annotation canvas">
      {/* Mode-aware capture surface */}
      <div
        className={styles.captureLayer}
        data-mode={captureMode}
        data-testid="annotation-capture-layer"
        onPointerMove={captureMode === 'element' ? handleElementPointerMove : handleAreaPointerMove}
        onPointerLeave={() => setHoverBox(null)}
        onClick={captureMode === 'element' ? handleElementClick : undefined}
        onPointerDown={captureMode === 'area' ? handleAreaPointerDown : undefined}
        onPointerUp={captureMode === 'area' ? handleAreaPointerUp : undefined}
        onWheel={(event) => {
          if (captureMode === 'text') return;
          if (!event.ctrlKey && !event.metaKey) {
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
            getIframe()?.contentWindow?.scrollBy(event.deltaX * unit, event.deltaY * unit);
          }
        }}
      />

      {/* Element hover box */}
      {captureMode === 'element' && hoverBox && (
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

      {/* Live Area Drag marquee */}
      {marquee && marquee.width > 2 && marquee.height > 2 && (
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
            {Math.round(marquee.width)} × {Math.round(marquee.height)}
          </span>
        </div>
      )}

      {/* Saved Area outlines & Numbered Pins */}
      {annotations.map((item, idx) => {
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
              data-status={item.status}
              data-active={isActive ? 'true' : undefined}
              style={{ left: px, top: py }}
              aria-label={`UI Annotation #${num}: ${item.note}`}
              aria-expanded={isActive}
              onClick={(event) => {
                event.stopPropagation();
                setDraft(null);
                onSelectAnnotation(isActive ? null : item.id);
              }}
            >
              {item.status === 'resolved' ? <Check size={12} strokeWidth={2.5} aria-hidden="true" /> : num}
            </button>
          </div>
        );
      })}

      {/* Active Pin Detail Popover */}
      {activeAnnotation && !draft && (() => {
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
                <span className={styles.modePill}>{activeAnnotation.mode}</span>
                <span className={styles.targetTag} title={activeAnnotation.target.cssSelector}>
                  {activeAnnotation.target.cssSelector}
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
            <div className={styles.popoverBody}>
              <p className={styles.popoverNote}>{activeAnnotation.note}</p>
              <div className={styles.popoverActions}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  title="Copy Markdown for Agent"
                  aria-label="Copy annotation Markdown"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        formatAnnotationMarkdown(activeAnnotation, activeIndex),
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
            </div>
          </section>
        );
      })()}

      {/* New Draft Composer Popover */}
      {draft && (() => {
        const pos = placePopover(draft.pinPx.x, draft.pinPx.y);
        return (
          <>
            <span
              className={`${styles.pin} ${styles.pinDraft}`}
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
                  <span className={styles.modePill}>{draft.mode}</span>
                  <span className={styles.targetTag} title={draft.target.cssSelector}>
                    {draft.target.oid
                      ? `${draft.target.filePath}${draft.target.lineRange ? `:${draft.target.lineRange[0]}` : ''}`
                      : draft.target.cssSelector}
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
                  placeholder="Describe the exact UI change for the AI agent…"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && note.trim()) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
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

      {/* Capture mode guidance pill */}
      {!draft && !activeAnnotation && <div className={styles.dockHint}>{hintText}</div>}

      {/* Floating Agentation Capture Mode Dock */}
      <div className={styles.dock} role="toolbar" aria-label="UI Annotation capture modes">
        <button
          type="button"
          className={styles.dockBtn}
          aria-pressed={captureMode === 'element'}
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
          className={styles.dockBtn}
          aria-pressed={captureMode === 'area'}
          onClick={() => {
            setDraft(null);
            onCaptureModeChange('area');
          }}
        >
          <BoxSelect size={14} aria-hidden="true" />
          <span>Area</span>
        </button>
        <button
          type="button"
          className={styles.dockBtn}
          aria-pressed={captureMode === 'text'}
          onClick={() => {
            setDraft(null);
            onCaptureModeChange('text');
          }}
        >
          <Highlighter size={14} aria-hidden="true" />
          <span>Text</span>
        </button>
        <span className={styles.dockDivider} aria-hidden="true" />
        <button
          type="button"
          className={`${styles.dockBtn} ${styles.dockBtnFreeze}`}
          aria-pressed={frozen}
          aria-label={frozen ? 'Unfreeze animations' : 'Freeze animations'}
          onClick={() => onToggleFreeze(!frozen)}
        >
          {frozen ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
          <span>{frozen ? 'Frozen' : 'Freeze'}</span>
        </button>
        {onClose && (
          <>
            <span className={styles.dockDivider} aria-hidden="true" />
            <button
              type="button"
              className={styles.dockBtn}
              aria-label="Exit annotation mode"
              onClick={onClose}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
