import { useCallback, useState } from 'react';
import type { ElementOid, JsxTreeNode } from '@open-design/tailwind-ast-engine';
import type { ClickModifiers, HitStackItem } from './protocol';

export interface SelectionResolution {
  nextOid: ElementOid | null;
  startInlineText: boolean;
}

/**
 * Pure Figma-style nested selection resolver for an iframe `elementsFromPoint` hit stack.
 * `stack[0]` is the deepest element under the pointer; `stack[stack.length - 1]` is the outermost.
 */
export function resolveNestedSelection(params: {
  stack: readonly HitStackItem[];
  currentOid: ElementOid | null;
  modifiers: ClickModifiers;
  detail: number;
  canDirectEditText?: (oid: ElementOid) => boolean;
}): SelectionResolution {
  const { stack, currentOid, modifiers, detail, canDirectEditText } = params;
  if (stack.length === 0) {
    return { nextOid: null, startInlineText: false };
  }

  const deepest = stack[0]!;

  // 1. Cmd/Ctrl + Click -> Deep Select straight to the innermost leaf
  if (modifiers.metaKey || modifiers.ctrlKey) {
    return { nextOid: deepest.oid, startInlineText: false };
  }

  // 2. Shift + Click -> Select nearest parent of currently selected element
  if (modifiers.shiftKey) {
    if (currentOid) {
      const idx = stack.findIndex((item) => item.oid === currentOid);
      if (idx >= 0 && idx + 1 < stack.length) {
        return { nextOid: stack[idx + 1]!.oid, startInlineText: false };
      }
    }
    return { nextOid: stack[Math.min(1, stack.length - 1)]!.oid, startInlineText: false };
  }

  // 3. Double Click -> Drill down 1 level or start inline text edit on leaf
  if (detail >= 2) {
    if (currentOid) {
      const idx = stack.findIndex((item) => item.oid === currentOid);
      if (idx > 0) {
        const child = stack[idx - 1]!;
        return { nextOid: child.oid, startInlineText: false };
      }
      if (idx === 0) {
        const editable = deepest.isTextLeaf && (canDirectEditText ? canDirectEditText(deepest.oid) : true);
        return { nextOid: deepest.oid, startInlineText: editable };
      }
    }
    const editable = deepest.isTextLeaf && (canDirectEditText ? canDirectEditText(deepest.oid) : true);
    return { nextOid: deepest.oid, startInlineText: editable };
  }

  // 4. Single Click (Contextual Figma-like drill)
  if (currentOid) {
    const currentIdx = stack.findIndex((item) => item.oid === currentOid);
    if (currentIdx === 0) {
      // Clicked directly on already-selected leaf
      return { nextOid: currentOid, startInlineText: false };
    }
    if (currentIdx > 0) {
      // Clicked inside the currently selected container -> select its direct child under pointer
      return { nextOid: stack[currentIdx - 1]!.oid, startInlineText: false };
    }
  }

  // Otherwise pick the highest meaningful child under the root frame (or deepest if flat)
  if (stack.length >= 2) {
    // stack[stack.length - 1] is usually the outermost page <main>/<section> root;
    // selecting stack[stack.length - 2] picks the immediate top-level block cleanly.
    return { nextOid: stack[stack.length - 2]!.oid, startInlineText: false };
  }

  return { nextOid: deepest.oid, startInlineText: false };
}

/**
 * Finds the ancestry path (root -> target) of `oid` inside a JSX Layer Tree.
 */
export function findAncestryInTree(
  nodes: readonly JsxTreeNode[],
  targetOid: ElementOid | null,
): JsxTreeNode[] {
  if (!targetOid) return [];

  function walk(list: readonly JsxTreeNode[], trail: JsxTreeNode[]): JsxTreeNode[] | null {
    for (const node of list) {
      const nextTrail = [...trail, node];
      if (node.oid === targetOid) return nextTrail;
      const found = walk(node.children, nextTrail);
      if (found) return found;
    }
    return null;
  }

  return walk(nodes, []) ?? [];
}

export function useCanvasSelection() {
  const [selectedOid, setSelectedOid] = useState<ElementOid | null>(null);
  const [hoverOid, setHoverOid] = useState<ElementOid | null>(null);
  const [altPressed, setAltPressed] = useState(false);
  const [lastHitStack, setLastHitStack] = useState<HitStackItem[]>([]);

  const applyOidRemap = useCallback((remap: Record<ElementOid, ElementOid>) => {
    setSelectedOid((prev) => (prev && remap[prev] ? remap[prev]! : prev));
    setHoverOid((prev) => (prev && remap[prev] ? remap[prev]! : prev));
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedOid(null);
  }, []);

  return {
    selectedOid,
    setSelectedOid,
    hoverOid,
    setHoverOid,
    altPressed,
    setAltPressed,
    lastHitStack,
    setLastHitStack,
    applyOidRemap,
    clearSelection,
  };
}
