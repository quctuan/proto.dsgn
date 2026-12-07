import { describe, expect, it } from 'vitest';
import {
  computeReorderDropTarget,
  computeSpacingGuides,
  isReorderableParent,
  snapPxToTailwindScale,
  toHostRect,
} from '../../src/canvas-v2/geometry';
import type { ParentLayoutInfo } from '../../src/canvas-v2/protocol';

describe('Canvas v2 geometry & math', () => {
  it('maps iframe DOM rects into host overlay coordinates at zoom 0.5, 1, and 1.5', () => {
    const dom = { x: 20, y: 40, width: 100, height: 60 };
    expect(toHostRect(dom, { x: 10, y: 15 }, 1)).toEqual({ x: 30, y: 55, width: 100, height: 60 });
    expect(toHostRect(dom, { x: 10, y: 15 }, 0.5)).toEqual({ x: 20, y: 35, width: 50, height: 30 });
    expect(toHostRect(dom, { x: 10, y: 15 }, 1.5)).toEqual({ x: 40, y: 75, width: 150, height: 90 });
  });

  it('falls back to zoom=1 when given non-positive or non-finite zoom values', () => {
    const dom = { x: 10, y: 20, width: 80, height: 40 };
    expect(toHostRect(dom, { x: 5, y: 5 }, 0)).toEqual({ x: 15, y: 25, width: 80, height: 40 });
    expect(toHostRect(dom, { x: 5, y: 5 }, Number.NaN)).toEqual({ x: 15, y: 25, width: 80, height: 40 });
  });

  it('computes all 4 padding distance guides for nested parent-child containment', () => {
    const parent = { x: 100, y: 100, width: 300, height: 200 };
    const child = { x: 124, y: 116, width: 252, height: 160 };
    const guides = computeSpacingGuides(child, parent);

    expect(guides).toHaveLength(4);
    expect(guides.find((g) => g.id === 'nested-top')?.distancePx).toBe(16);
    expect(guides.find((g) => g.id === 'nested-bottom')?.distancePx).toBe(24);
    expect(guides.find((g) => g.id === 'nested-left')?.distancePx).toBe(24);
    expect(guides.find((g) => g.id === 'nested-right')?.distancePx).toBe(24);
  });

  it('computes symmetric nested guides when selected parent contains hovered child', () => {
    const parent = { x: 0, y: 0, width: 400, height: 300 };
    const child = { x: 32, y: 20, width: 320, height: 240 };
    const guides = computeSpacingGuides(parent, child);

    expect(guides).toHaveLength(4);
    expect(guides.find((g) => g.id === 'nested-top')?.distancePx).toBe(20);
    expect(guides.find((g) => g.id === 'nested-bottom')?.distancePx).toBe(40);
    expect(guides.find((g) => g.id === 'nested-left')?.distancePx).toBe(32);
    expect(guides.find((g) => g.id === 'nested-right')?.distancePx).toBe(48);
  });

  it('computes horizontal and vertical gap guides for separated siblings', () => {
    const leftCard = { x: 0, y: 0, width: 120, height: 80 };
    const rightCard = { x: 136, y: 0, width: 120, height: 80 };
    const guides = computeSpacingGuides(leftCard, rightCard);

    expect(guides).toHaveLength(1);
    expect(guides[0]).toMatchObject({
      id: 'gap-right',
      orientation: 'horizontal',
      x: 120,
      y: 40,
      length: 16,
      distancePx: 16,
    });
  });

  it('computes left and top gap guides when target sits above-left of selected', () => {
    const selected = { x: 200, y: 150, width: 100, height: 60 };
    const target = { x: 50, y: 40, width: 110, height: 70 };
    const guides = computeSpacingGuides(selected, target);

    expect(guides.map((g) => [g.id, g.distancePx])).toEqual([
      ['gap-left', 40],
      ['gap-top', 40],
    ]);
  });

  it('computes both horizontal and vertical gap guides for diagonally separated elements', () => {
    const topLeft = { x: 0, y: 0, width: 100, height: 50 };
    const bottomRight = { x: 120, y: 90, width: 100, height: 50 };
    const guides = computeSpacingGuides(topLeft, bottomRight);

    expect(guides.map((g) => [g.id, g.distancePx])).toEqual([
      ['gap-right', 20],
      ['gap-bottom', 40],
    ]);
  });

  it('returns zero guides for identical overlapping rectangles', () => {
    const box = { x: 40, y: 40, width: 120, height: 80 };
    expect(computeSpacingGuides(box, box)).toEqual([]);
  });

  it('snaps resize pixels to nearest Tailwind v4 scale token when Shift is held', () => {
    expect(snapPxToTailwindScale(15, true)).toEqual({ px: 16, token: '4' });
    expect(snapPxToTailwindScale(23, true)).toEqual({ px: 24, token: '6' });
    expect(snapPxToTailwindScale(125, true)).toEqual({ px: 128, token: '32' });
    expect(snapPxToTailwindScale(405, true)).toEqual({ px: 400 });
  });

  it('keeps exact pixels when Shift is not held while still identifying exact scale tokens', () => {
    expect(snapPxToTailwindScale(13, false)).toEqual({ px: 13 });
    expect(snapPxToTailwindScale(16, false)).toEqual({ px: 16, token: '4' });
  });

  it('identifies reorderable flex and grid parents with >= 2 siblings', () => {
    const flexParent: ParentLayoutInfo = {
      oid: 'src/App.tsx:0:20',
      display: 'flex',
      flexDirection: 'row',
      rect: { x: 0, y: 0, width: 300, height: 60 },
      siblings: [
        { oid: 'src/App.tsx:21:30', rect: { x: 0, y: 0, width: 90, height: 60 } },
        { oid: 'src/App.tsx:31:40', rect: { x: 100, y: 0, width: 90, height: 60 } },
      ],
    };
    expect(isReorderableParent(flexParent)).toBe(true);
    expect(isReorderableParent({ ...flexParent, display: 'inline-grid' })).toBe(true);
    expect(isReorderableParent({ ...flexParent, display: 'block' })).toBe(false);
    expect(isReorderableParent({ ...flexParent, siblings: [flexParent.siblings[0]!] })).toBe(false);
    expect(isReorderableParent(null)).toBe(false);
  });

  it('computes Flex row DropLine and target index cleanly', () => {
    const parent: ParentLayoutInfo = {
      oid: 'src/App.tsx:0:20',
      display: 'flex',
      flexDirection: 'row',
      rect: { x: 0, y: 0, width: 320, height: 60 },
      siblings: [
        { oid: 'a', rect: { x: 0, y: 0, width: 100, height: 60 } },
        { oid: 'b', rect: { x: 110, y: 0, width: 100, height: 60 } },
        { oid: 'c', rect: { x: 220, y: 0, width: 100, height: 60 } },
      ],
    };

    // Drag item 'c' before item 'a'
    const beforeA = computeReorderDropTarget({ x: 20, y: 30 }, parent, 'c');
    expect(beforeA?.toIndex).toBe(0);
    expect(beforeA?.dropLine.height).toBe(60);
    expect(beforeA?.dropLine.width).toBe(2);

    // Drag item 'a' after item 'c'
    const afterC = computeReorderDropTarget({ x: 310, y: 30 }, parent, 'a');
    expect(afterC?.toIndex).toBe(2);
  });

  it('computes Flex column DropLine horizontally between stacked rows', () => {
    const parent: ParentLayoutInfo = {
      oid: 'src/App.tsx:0:20',
      display: 'flex',
      flexDirection: 'column',
      rect: { x: 0, y: 0, width: 200, height: 300 },
      siblings: [
        { oid: 'row1', rect: { x: 0, y: 0, width: 200, height: 80 } },
        { oid: 'row2', rect: { x: 0, y: 90, width: 200, height: 80 } },
        { oid: 'row3', rect: { x: 0, y: 180, width: 200, height: 80 } },
      ],
    };

    const res = computeReorderDropTarget({ x: 100, y: 20 }, parent, 'row3');
    expect(res?.toIndex).toBe(0);
    expect(res?.dropLine.width).toBe(200);
    expect(res?.dropLine.height).toBe(2);
  });

  it('computes Grid drop target based on nearest cell center and rejects unknown dragged OID', () => {
    const gridParent: ParentLayoutInfo = {
      oid: 'src/App.tsx:0:20',
      display: 'grid',
      flexDirection: 'row',
      rect: { x: 0, y: 0, width: 220, height: 220 },
      siblings: [
        { oid: 'g0', rect: { x: 0, y: 0, width: 100, height: 100 } },
        { oid: 'g1', rect: { x: 110, y: 0, width: 100, height: 100 } },
        { oid: 'g2', rect: { x: 0, y: 110, width: 100, height: 100 } },
        { oid: 'g3', rect: { x: 110, y: 110, width: 100, height: 100 } },
      ],
    };

    const target = computeReorderDropTarget({ x: 12, y: 150 }, gridParent, 'g0');
    expect(target?.toIndex).toBe(1);
    expect(computeReorderDropTarget({ x: 12, y: 150 }, gridParent, 'missing')).toBeNull();
  });
});
