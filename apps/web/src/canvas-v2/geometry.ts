import type { ParentLayoutInfo, RectBox } from './protocol';

/**
 * Pure geometry helpers for Host Selection Overlay:
 * - iframe -> host coordinate mapping
 * - Alt/Option + Hover spacing measurement lines (nested parent-child & sibling pairs)
 * - Shift-snap to Tailwind v4 spacing/sizing scale
 * - Flex/Grid drag-reorder drop target & DropLine geometry
 *
 * Spacing band & DropLine math adapted in part from Onlook (Apache-2.0).
 */

export interface SpacingGuide {
  id: string;
  orientation: 'horizontal' | 'vertical';
  x: number;
  y: number;
  length: number;
  distancePx: number;
}

export interface ReorderDropTarget {
  toIndex: number;
  dropLine: RectBox;
}

const TAILWIND_SNAP_SCALE_PX: ReadonlyArray<{ px: number; token: string }> = [
  { px: 0, token: '0' },
  { px: 4, token: '1' },
  { px: 8, token: '2' },
  { px: 12, token: '3' },
  { px: 16, token: '4' },
  { px: 20, token: '5' },
  { px: 24, token: '6' },
  { px: 28, token: '7' },
  { px: 32, token: '8' },
  { px: 36, token: '9' },
  { px: 40, token: '10' },
  { px: 44, token: '11' },
  { px: 48, token: '12' },
  { px: 56, token: '14' },
  { px: 64, token: '16' },
  { px: 80, token: '20' },
  { px: 96, token: '24' },
  { px: 112, token: '28' },
  { px: 128, token: '32' },
  { px: 144, token: '36' },
  { px: 160, token: '40' },
  { px: 176, token: '44' },
  { px: 192, token: '48' },
  { px: 208, token: '52' },
  { px: 224, token: '56' },
  { px: 240, token: '60' },
  { px: 256, token: '64' },
  { px: 288, token: '72' },
  { px: 320, token: '80' },
  { px: 384, token: '96' },
];

export function toHostRect(
  domRect: RectBox,
  iframeOrigin: { x: number; y: number },
  zoom = 1,
): RectBox {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return {
    x: iframeOrigin.x + domRect.x * safeZoom,
    y: iframeOrigin.y + domRect.y * safeZoom,
    width: domRect.width * safeZoom,
    height: domRect.height * safeZoom,
  };
}

export function snapPxToTailwindScale(
  px: number,
  shiftPressed: boolean,
): { px: number; token?: string } {
  const clamped = Math.max(0, Math.round(px));
  if (!shiftPressed) {
    const exact = TAILWIND_SNAP_SCALE_PX.find((item) => item.px === clamped);
    return exact ? { px: exact.px, token: exact.token } : { px: clamped };
  }

  let best = TAILWIND_SNAP_SCALE_PX[0]!;
  let bestDist = Math.abs(clamped - best.px);
  for (const item of TAILWIND_SNAP_SCALE_PX) {
    const dist = Math.abs(clamped - item.px);
    if (dist < bestDist) {
      best = item;
      bestDist = dist;
    }
  }
  // Beyond 384px, snap to nearest 16px increment when Shift is held
  if (clamped > 384) {
    return { px: Math.round(clamped / 16) * 16 };
  }
  return { px: best.px, token: best.token };
}

function rectContains(outer: RectBox, inner: RectBox): boolean {
  return (
    inner.x >= outer.x - 0.5 &&
    inner.y >= outer.y - 0.5 &&
    inner.x + inner.width <= outer.x + outer.width + 0.5 &&
    inner.y + inner.height <= outer.y + outer.height + 0.5
  );
}

/**
 * Computes Figma-style Alt+Hover distance guides between a selected element and
 * a hovered element (handling both nested parent-child containment and separated siblings).
 */
export function computeSpacingGuides(
  selected: RectBox,
  target: RectBox,
): SpacingGuide[] {
  const guides: SpacingGuide[] = [];

  const selRight = selected.x + selected.width;
  const selBottom = selected.y + selected.height;
  const selMidX = selected.x + selected.width / 2;
  const selMidY = selected.y + selected.height / 2;

  const tgtRight = target.x + target.width;
  const tgtBottom = target.y + target.height;

  // Case 1: Nested containment (either selected inside target, or target inside selected)
  if (rectContains(target, selected) || rectContains(selected, target)) {
    const outer = rectContains(target, selected) ? target : selected;
    const inner = rectContains(target, selected) ? selected : target;
    const innerMidX = inner.x + inner.width / 2;
    const innerMidY = inner.y + inner.height / 2;

    const topDist = Math.round(inner.y - outer.y);
    const bottomDist = Math.round(outer.y + outer.height - (inner.y + inner.height));
    const leftDist = Math.round(inner.x - outer.x);
    const rightDist = Math.round(outer.x + outer.width - (inner.x + inner.width));

    if (topDist > 0) {
      guides.push({
        id: 'nested-top',
        orientation: 'vertical',
        x: innerMidX,
        y: outer.y,
        length: inner.y - outer.y,
        distancePx: topDist,
      });
    }
    if (bottomDist > 0) {
      guides.push({
        id: 'nested-bottom',
        orientation: 'vertical',
        x: innerMidX,
        y: inner.y + inner.height,
        length: outer.y + outer.height - (inner.y + inner.height),
        distancePx: bottomDist,
      });
    }
    if (leftDist > 0) {
      guides.push({
        id: 'nested-left',
        orientation: 'horizontal',
        x: outer.x,
        y: innerMidY,
        length: inner.x - outer.x,
        distancePx: leftDist,
      });
    }
    if (rightDist > 0) {
      guides.push({
        id: 'nested-right',
        orientation: 'horizontal',
        x: inner.x + inner.width,
        y: innerMidY,
        length: outer.x + outer.width - (inner.x + inner.width),
        distancePx: rightDist,
      });
    }
    return guides;
  }

  // Case 2: Separated elements (horizontal and/or vertical gap)
  if (tgtRight <= selected.x) {
    const dist = Math.round(selected.x - tgtRight);
    if (dist > 0) {
      guides.push({
        id: 'gap-left',
        orientation: 'horizontal',
        x: tgtRight,
        y: selMidY,
        length: selected.x - tgtRight,
        distancePx: dist,
      });
    }
  } else if (selRight <= target.x) {
    const dist = Math.round(target.x - selRight);
    if (dist > 0) {
      guides.push({
        id: 'gap-right',
        orientation: 'horizontal',
        x: selRight,
        y: selMidY,
        length: target.x - selRight,
        distancePx: dist,
      });
    }
  }

  if (tgtBottom <= selected.y) {
    const dist = Math.round(selected.y - tgtBottom);
    if (dist > 0) {
      guides.push({
        id: 'gap-top',
        orientation: 'vertical',
        x: selMidX,
        y: tgtBottom,
        length: selected.y - tgtBottom,
        distancePx: dist,
      });
    }
  } else if (selBottom <= target.y) {
    const dist = Math.round(target.y - selBottom);
    if (dist > 0) {
      guides.push({
        id: 'gap-bottom',
        orientation: 'vertical',
        x: selMidX,
        y: selBottom,
        length: target.y - selBottom,
        distancePx: dist,
      });
    }
  }

  return guides;
}

/**
 * Checks whether a parent container supports visual drag-reorder (Flex or Grid with >= 2 siblings).
 */
export function isReorderableParent(parent: ParentLayoutInfo | null): boolean {
  if (!parent || parent.siblings.length < 2) return false;
  return /^(inline-)?(flex|grid)$/.test(parent.display);
}

/**
 * Calculates the target child index and visual DropLine rect when dragging a child
 * inside a Flex (row/column) or Grid parent container.
 */
export function computeReorderDropTarget(
  pointer: { x: number; y: number },
  parent: ParentLayoutInfo,
  draggedOid: string,
): ReorderDropTarget | null {
  if (!isReorderableParent(parent)) return null;
  const siblings = parent.siblings;
  const fromIndex = siblings.findIndex((s) => s.oid === draggedOid);
  if (fromIndex === -1) return null;

  const isGrid = /^(inline-)?grid$/.test(parent.display);
  const isHorizontalFlex =
    !isGrid && !parent.flexDirection.startsWith('column');

  if (isGrid) {
    let closestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < siblings.length; i++) {
      const r = siblings[i]!.rect;
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      const d = Math.hypot(pointer.x - cx, pointer.y - cy);
      if (d < bestDist) {
        bestDist = d;
        closestIdx = i;
      }
    }
    const targetRect = siblings[closestIdx]!.rect;
    const before = pointer.x < targetRect.x + targetRect.width / 2;
    const rawIndex = before ? closestIdx : closestIdx + 1;
    const clampedTo = Math.max(0, Math.min(siblings.length - 1, rawIndex > fromIndex ? rawIndex - 1 : rawIndex));
    return {
      toIndex: clampedTo,
      dropLine: {
        x: before ? targetRect.x - 1 : targetRect.x + targetRect.width - 1,
        y: targetRect.y,
        width: 2,
        height: targetRect.height,
      },
    };
  }

  if (isHorizontalFlex) {
    let insertionSlot = siblings.length;
    for (let i = 0; i < siblings.length; i++) {
      const r = siblings[i]!.rect;
      if (pointer.x < r.x + r.width / 2) {
        insertionSlot = i;
        break;
      }
    }
    const toIndex = Math.max(
      0,
      Math.min(siblings.length - 1, insertionSlot > fromIndex ? insertionSlot - 1 : insertionSlot),
    );
    const lineX =
      insertionSlot < siblings.length
        ? siblings[insertionSlot]!.rect.x - 1
        : siblings[siblings.length - 1]!.rect.x + siblings[siblings.length - 1]!.rect.width - 1;
    const refRect = siblings[Math.min(insertionSlot, siblings.length - 1)]!.rect;
    return {
      toIndex,
      dropLine: {
        x: lineX,
        y: refRect.y,
        width: 2,
        height: refRect.height,
      },
    };
  }

  // Vertical flex-col
  let insertionSlot = siblings.length;
  for (let i = 0; i < siblings.length; i++) {
    const r = siblings[i]!.rect;
    if (pointer.y < r.y + r.height / 2) {
      insertionSlot = i;
      break;
    }
  }
  const toIndex = Math.max(
    0,
    Math.min(siblings.length - 1, insertionSlot > fromIndex ? insertionSlot - 1 : insertionSlot),
  );
  const lineY =
    insertionSlot < siblings.length
      ? siblings[insertionSlot]!.rect.y - 1
      : siblings[siblings.length - 1]!.rect.y + siblings[siblings.length - 1]!.rect.height - 1;
  const refRect = siblings[Math.min(insertionSlot, siblings.length - 1)]!.rect;
  return {
    toIndex,
    dropLine: {
      x: refRect.x,
      y: lineY,
      width: refRect.width,
      height: 2,
    },
  };
}
