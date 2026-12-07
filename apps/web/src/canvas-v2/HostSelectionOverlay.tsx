import { useEffect, useRef, useState } from 'react';
import { ArrowDownIcon as ArrowDown } from '@phosphor-icons/react/dist/ssr/ArrowDown';
import { ArrowUpIcon as ArrowUp } from '@phosphor-icons/react/dist/ssr/ArrowUp';
import { DotsSixVerticalIcon as GripVertical } from '@phosphor-icons/react/dist/ssr/DotsSixVertical';
import type { ElementOid } from '@open-design/tailwind-ast-engine';
import {
  computeReorderDropTarget,
  computeSpacingGuides,
  isReorderableParent,
  snapPxToTailwindScale,
  type ReorderDropTarget,
} from './geometry';
import type { ParentLayoutInfo, RectBox } from './protocol';
import styles from './CanvasV2.module.css';

type ResizeDir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

const RESIZE_HANDLES: ReadonlyArray<{
  dir: ResizeDir;
  label: string;
  cursor: string;
  style: React.CSSProperties;
}> = [
  { dir: 'nw', label: 'Resize top left', cursor: 'nwse-resize', style: { top: -5, left: -5 } },
  { dir: 'n', label: 'Resize top', cursor: 'ns-resize', style: { top: -5, left: 'calc(50% - 4.5px)' } },
  { dir: 'ne', label: 'Resize top right', cursor: 'nesw-resize', style: { top: -5, right: -5 } },
  { dir: 'e', label: 'Resize right', cursor: 'ew-resize', style: { top: 'calc(50% - 4.5px)', right: -5 } },
  { dir: 'se', label: 'Resize bottom right', cursor: 'nwse-resize', style: { bottom: -5, right: -5 } },
  { dir: 's', label: 'Resize bottom', cursor: 'ns-resize', style: { bottom: -5, left: 'calc(50% - 4.5px)' } },
  { dir: 'sw', label: 'Resize bottom left', cursor: 'nesw-resize', style: { bottom: -5, left: -5 } },
  { dir: 'w', label: 'Resize left', cursor: 'ew-resize', style: { top: 'calc(50% - 4.5px)', left: -5 } },
];

export interface HostSelectionOverlayProps {
  selectedOid: ElementOid | null;
  selectedTagName: string | null;
  selectedDynamicFlags: readonly string[];
  selectedRect: RectBox | null;
  hoverOid: ElementOid | null;
  hoverTagName: string | null;
  hoverRect: RectBox | null;
  parentInfo: ParentLayoutInfo | null;
  altPressed: boolean;
  zoom?: number;
  onResizePreview: (oid: ElementOid, dims: { width?: string; height?: string }) => void;
  onResizeCommit: (oid: ElementOid, dims: { width?: string; height?: string }) => void;
  onResizeCancel: (oid: ElementOid) => void;
  onReorderCommit: (parentOid: ElementOid, childOid: ElementOid, toIndex: number) => void;
}

export function HostSelectionOverlay({
  selectedOid,
  selectedTagName,
  selectedDynamicFlags,
  selectedRect,
  hoverOid,
  hoverTagName,
  hoverRect,
  parentInfo,
  altPressed,
  zoom = 1,
  onResizePreview,
  onResizeCommit,
  onResizeCancel,
  onReorderCommit,
}: HostSelectionOverlayProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [liveDims, setLiveDims] = useState<{
    width?: number;
    height?: number;
    widthToken?: string;
    heightToken?: string;
    x: number;
    y: number;
  } | null>(null);
  const [dropTarget, setDropTarget] = useState<ReorderDropTarget | null>(null);

  const resizeStateRef = useRef<{
    oid: ElementOid;
    dir: ResizeDir;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    lastW?: number;
    lastH?: number;
  } | null>(null);

  const reorderStateRef = useRef<{
    parent: ParentLayoutInfo;
    childOid: ElementOid;
    lastTarget: ReorderDropTarget | null;
  } | null>(null);

  // Cancel active resize or reorder cleanly on Escape
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (resizeStateRef.current) {
        const oid = resizeStateRef.current.oid;
        resizeStateRef.current = null;
        setLiveDims(null);
        onResizeCancel(oid);
      }
      if (reorderStateRef.current) {
        reorderStateRef.current = null;
        setDropTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onResizeCancel]);

  const guides =
    altPressed && selectedRect && hoverRect && hoverOid && hoverOid !== selectedOid
      ? computeSpacingGuides(selectedRect, hoverRect)
      : [];

  const canReorder = Boolean(selectedOid && isReorderableParent(parentInfo));
  const currentSiblingIdx =
    canReorder && parentInfo && selectedOid
      ? parentInfo.siblings.findIndex((s) => s.oid === selectedOid)
      : -1;
  const siblingCount = parentInfo?.siblings.length ?? 0;

  function beginResize(dir: ResizeDir, event: React.PointerEvent<HTMLButtonElement>) {
    if (!selectedOid || !selectedRect) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeStateRef.current = {
      oid: selectedOid,
      dir,
      startX: event.clientX,
      startY: event.clientY,
      startW: selectedRect.width / zoom,
      startH: selectedRect.height / zoom,
    };
  }

  function moveResize(event: React.PointerEvent<HTMLButtonElement>) {
    const active = resizeStateRef.current;
    if (!active || !selectedRect) return;
    event.preventDefault();
    const dx = (event.clientX - active.startX) / zoom;
    const dy = (event.clientY - active.startY) / zoom;

    const adjustsW = active.dir.includes('e') || active.dir.includes('w');
    const adjustsH = active.dir.includes('s') || active.dir.includes('n');
    const signX = active.dir.includes('w') ? -1 : 1;
    const signY = active.dir.includes('n') ? -1 : 1;

    const patch: { width?: string; height?: string } = {};
    let nextW: number | undefined;
    let nextH: number | undefined;
    let wTok: string | undefined;
    let hTok: string | undefined;

    if (adjustsW) {
      const snapped = snapPxToTailwindScale(Math.max(16, active.startW + dx * signX), event.shiftKey);
      nextW = snapped.px;
      wTok = snapped.token;
      active.lastW = snapped.px;
      patch.width = `${snapped.px}px`;
    }
    if (adjustsH) {
      const snapped = snapPxToTailwindScale(Math.max(16, active.startH + dy * signY), event.shiftKey);
      nextH = snapped.px;
      hTok = snapped.token;
      active.lastH = snapped.px;
      patch.height = `${snapped.px}px`;
    }

    setLiveDims({
      width: nextW ?? Math.round(active.startW),
      height: nextH ?? Math.round(active.startH),
      widthToken: wTok,
      heightToken: hTok,
      x: selectedRect.x + selectedRect.width + 8,
      y: selectedRect.y + selectedRect.height + 8,
    });
    onResizePreview(active.oid, patch);
  }

  function endResize(event: React.PointerEvent<HTMLButtonElement>) {
    const active = resizeStateRef.current;
    if (!active) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    resizeStateRef.current = null;
    setLiveDims(null);

    const dims: { width?: string; height?: string } = {};
    if (active.lastW !== undefined && Math.round(active.lastW) !== Math.round(active.startW)) {
      dims.width = `${active.lastW}px`;
    }
    if (active.lastH !== undefined && Math.round(active.lastH) !== Math.round(active.startH)) {
      dims.height = `${active.lastH}px`;
    }

    if (dims.width || dims.height) {
      onResizeCommit(active.oid, dims);
    } else {
      onResizeCancel(active.oid);
    }
  }

  function beginReorder(event: React.PointerEvent<HTMLButtonElement>) {
    if (!canReorder || !parentInfo || !selectedOid) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    reorderStateRef.current = {
      parent: parentInfo,
      childOid: selectedOid,
      lastTarget: null,
    };
  }

  function moveReorder(event: React.PointerEvent<HTMLButtonElement>) {
    const active = reorderStateRef.current;
    const overlayEl = overlayRef.current;
    if (!active || !overlayEl) return;
    event.preventDefault();
    const bounds = overlayEl.getBoundingClientRect();
    const pointer = {
      x: (event.clientX - bounds.left) / zoom,
      y: (event.clientY - bounds.top) / zoom,
    };
    const next = computeReorderDropTarget(pointer, active.parent, active.childOid);
    active.lastTarget = next;
    setDropTarget(next);
  }

  function endReorder(event: React.PointerEvent<HTMLButtonElement>) {
    const active = reorderStateRef.current;
    if (!active) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const finalTarget = active.lastTarget;
    reorderStateRef.current = null;
    setDropTarget(null);

    if (finalTarget) {
      const fromIdx = active.parent.siblings.findIndex((s) => s.oid === active.childOid);
      if (fromIdx !== -1 && finalTarget.toIndex !== fromIdx) {
        onReorderCommit(active.parent.oid, active.childOid, finalTarget.toIndex);
      }
    }
  }

  const dynamicLabel = selectedDynamicFlags.includes('map')
    ? 'Loop (.map)'
    : selectedDynamicFlags.includes('expr')
      ? 'Dynamic'
      : selectedDynamicFlags.includes('partial')
        ? 'Partial Dynamic'
        : null;

  return (
    <div
      ref={overlayRef}
      className={styles.overlayRoot}
      data-testid="host-selection-overlay"
    >
      {/* Hover outline */}
      {hoverRect && hoverOid && hoverOid !== selectedOid && (
        <div
          className={styles.hoverBox}
          data-testid="overlay-hover-box"
          style={{
            left: hoverRect.x,
            top: hoverRect.y,
            width: hoverRect.width,
            height: hoverRect.height,
          }}
        >
          {hoverTagName && <span className={styles.hoverTag}>{hoverTagName}</span>}
        </div>
      )}

      {/* Selected bounding box + toolbar + 8 resize handles */}
      {selectedRect && selectedOid && (
        <div
          className={styles.selectedBox}
          data-testid="overlay-selected-box"
          style={{
            left: selectedRect.x,
            top: selectedRect.y,
            width: selectedRect.width,
            height: selectedRect.height,
          }}
        >
          <div
            className={`${styles.selectedToolbar} ${selectedRect.y < 32 ? styles.selectedToolbarBelow : ''}`}
            data-testid="overlay-selected-toolbar"
          >
            {canReorder && (
              <button
                type="button"
                className={`${styles.toolbarBtn} ${styles.dragHandle}`}
                aria-label="Drag to reorder element"
                title="Drag to reorder inside container"
                onPointerDown={beginReorder}
                onPointerMove={moveReorder}
                onPointerUp={endReorder}
                onPointerCancel={endReorder}
              >
                <GripVertical size={12} aria-hidden="true" />
              </button>
            )}
            <span>{selectedTagName ?? 'element'}</span>
            <span className={styles.dims}>
              {Math.round(selectedRect.width / zoom)} × {Math.round(selectedRect.height / zoom)}
            </span>
            {dynamicLabel && (
              <span className={styles.dynamicBadge} data-testid="overlay-dynamic-badge">
                {dynamicLabel}
              </span>
            )}
            {canReorder && parentInfo && currentSiblingIdx > 0 && (
              <button
                type="button"
                className={styles.toolbarBtn}
                aria-label="Move element earlier"
                title="Move earlier in parent"
                onClick={() => onReorderCommit(parentInfo.oid, selectedOid, currentSiblingIdx - 1)}
              >
                <ArrowUp size={12} aria-hidden="true" />
              </button>
            )}
            {canReorder && parentInfo && currentSiblingIdx >= 0 && currentSiblingIdx < siblingCount - 1 && (
              <button
                type="button"
                className={styles.toolbarBtn}
                aria-label="Move element later"
                title="Move later in parent"
                onClick={() => onReorderCommit(parentInfo.oid, selectedOid, currentSiblingIdx + 1)}
              >
                <ArrowDown size={12} aria-hidden="true" />
              </button>
            )}
          </div>

          {RESIZE_HANDLES.map((handle) => (
            <button
              key={handle.dir}
              type="button"
              className={styles.resizeHandle}
              aria-label={handle.label}
              data-resize-dir={handle.dir}
              style={{ ...handle.style, cursor: handle.cursor }}
              onPointerDown={(e) => beginResize(handle.dir, e)}
              onPointerMove={moveResize}
              onPointerUp={endResize}
              onPointerCancel={endResize}
            />
          ))}
        </div>
      )}

      {/* Alt+Hover Figma distance guides */}
      {guides.map((guide) => {
        const isHoriz = guide.orientation === 'horizontal';
        const labelX = isHoriz ? guide.x + guide.length / 2 : guide.x;
        const labelY = isHoriz ? guide.y : guide.y + guide.length / 2;
        return (
          <div key={guide.id} data-testid="overlay-spacing-guide">
            <div
              className={styles.guideLine}
              style={
                isHoriz
                  ? { left: guide.x, top: guide.y, width: guide.length, height: 1 }
                  : { left: guide.x, top: guide.y, width: 1, height: guide.length }
              }
            />
            <span className={styles.guideLabel} style={{ left: labelX, top: labelY }}>
              {guide.distancePx}px
            </span>
          </div>
        );
      })}

      {/* Flex/Grid reorder DropLine */}
      {dropTarget && (
        <div
          data-testid="overlay-drop-line"
          className={`${styles.dropLine} ${
            dropTarget.dropLine.width >= dropTarget.dropLine.height
              ? styles.dropLineHorizontal
              : styles.dropLineVertical
          }`}
          style={{
            left: dropTarget.dropLine.x * zoom,
            top: dropTarget.dropLine.y * zoom,
            width: Math.max(2, dropTarget.dropLine.width * zoom),
            height: Math.max(2, dropTarget.dropLine.height * zoom),
          }}
        />
      )}

      {/* Live W x H pill while resizing */}
      {liveDims && (
        <div
          className={styles.livePill}
          data-testid="overlay-live-dims"
          style={{ left: liveDims.x, top: liveDims.y }}
        >
          {liveDims.width} × {liveDims.height}
          {liveDims.widthToken ? ` · w-${liveDims.widthToken}` : ''}
          {liveDims.heightToken ? ` · h-${liveDims.heightToken}` : ''}
        </div>
      )}
    </div>
  );
}
