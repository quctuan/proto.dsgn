import { describe, expect, it } from 'vitest';
import { listJsxTree } from '@open-design/tailwind-ast-engine';
import type { HitStackItem } from '../../src/canvas-v2/protocol';
import {
  findAncestryInTree,
  resolveNestedSelection,
} from '../../src/canvas-v2/useCanvasSelection';

const STACK: HitStackItem[] = [
  { oid: 'src/App.tsx:200:220', tagName: 'span', dynamicFlags: [], rect: { x: 20, y: 20, width: 60, height: 20 }, isTextLeaf: true },
  { oid: 'src/App.tsx:150:190', tagName: 'button', dynamicFlags: [], rect: { x: 12, y: 12, width: 90, height: 36 }, isTextLeaf: false },
  { oid: 'src/App.tsx:80:120', tagName: 'header', dynamicFlags: [], rect: { x: 0, y: 0, width: 600, height: 80 }, isTextLeaf: false },
  { oid: 'src/App.tsx:10:50', tagName: 'main', dynamicFlags: [], rect: { x: 0, y: 0, width: 800, height: 600 }, isTextLeaf: false },
];

const NO_MODS = { metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

describe('Smart Nested Selection Resolver', () => {
  it('selects top-level semantic block below root on first single click', () => {
    const res = resolveNestedSelection({
      stack: STACK,
      currentOid: null,
      modifiers: NO_MODS,
      detail: 1,
    });
    expect(res).toEqual({ nextOid: 'src/App.tsx:80:120', startInlineText: false });
  });

  it('drills one level down on contextual single click inside an already-selected container', () => {
    const res = resolveNestedSelection({
      stack: STACK,
      currentOid: 'src/App.tsx:80:120', // header selected
      modifiers: NO_MODS,
      detail: 1,
    });
    expect(res).toEqual({ nextOid: 'src/App.tsx:150:190', startInlineText: false });
  });

  it('keeps leaf selected on repeated single click directly on the selected leaf', () => {
    const res = resolveNestedSelection({
      stack: STACK,
      currentOid: 'src/App.tsx:200:220',
      modifiers: NO_MODS,
      detail: 1,
    });
    expect(res).toEqual({ nextOid: 'src/App.tsx:200:220', startInlineText: false });
  });

  it('deep-selects straight to the innermost leaf on Cmd+Click or Ctrl+Click', () => {
    const cmdRes = resolveNestedSelection({
      stack: STACK,
      currentOid: null,
      modifiers: { ...NO_MODS, metaKey: true },
      detail: 1,
    });
    const ctrlRes = resolveNestedSelection({
      stack: STACK,
      currentOid: 'src/App.tsx:80:120',
      modifiers: { ...NO_MODS, ctrlKey: true },
      detail: 1,
    });
    expect(cmdRes).toEqual({ nextOid: 'src/App.tsx:200:220', startInlineText: false });
    expect(ctrlRes).toEqual({ nextOid: 'src/App.tsx:200:220', startInlineText: false });
  });

  it('walks up to parent element on Shift+Click', () => {
    const res = resolveNestedSelection({
      stack: STACK,
      currentOid: 'src/App.tsx:150:190', // button
      modifiers: { ...NO_MODS, shiftKey: true },
      detail: 1,
    });
    expect(res).toEqual({ nextOid: 'src/App.tsx:80:120', startInlineText: false });
  });

  it('switches to top-level block of new subtree when clicking outside currently selected branch', () => {
    const otherStack: HitStackItem[] = [
      { oid: 'src/App.tsx:410:430', tagName: 'p', dynamicFlags: [], rect: { x: 20, y: 200, width: 200, height: 24 }, isTextLeaf: true },
      { oid: 'src/App.tsx:350:400', tagName: 'footer', dynamicFlags: [], rect: { x: 0, y: 180, width: 600, height: 60 }, isTextLeaf: false },
      { oid: 'src/App.tsx:10:50', tagName: 'main', dynamicFlags: [], rect: { x: 0, y: 0, width: 800, height: 600 }, isTextLeaf: false },
    ];
    const res = resolveNestedSelection({
      stack: otherStack,
      currentOid: 'src/App.tsx:150:190', // button in header (not in otherStack)
      modifiers: NO_MODS,
      detail: 1,
    });
    expect(res).toEqual({ nextOid: 'src/App.tsx:350:400', startInlineText: false });
  });

  it('drills down one level on double-click of a parent container', () => {
    const res = resolveNestedSelection({
      stack: STACK,
      currentOid: 'src/App.tsx:150:190', // button
      modifiers: NO_MODS,
      detail: 2,
    });
    expect(res).toEqual({ nextOid: 'src/App.tsx:200:220', startInlineText: false });
  });

  it('triggers inline text edit on double-click of an editable text leaf', () => {
    const res = resolveNestedSelection({
      stack: STACK,
      currentOid: 'src/App.tsx:200:220', // span leaf
      modifiers: NO_MODS,
      detail: 2,
      canDirectEditText: () => true,
    });
    expect(res).toEqual({ nextOid: 'src/App.tsx:200:220', startInlineText: true });
  });

  it('does NOT trigger inline text edit when dynamic text guard returns false', () => {
    const res = resolveNestedSelection({
      stack: STACK,
      currentOid: 'src/App.tsx:200:220',
      modifiers: NO_MODS,
      detail: 2,
      canDirectEditText: () => false,
    });
    expect(res).toEqual({ nextOid: 'src/App.tsx:200:220', startInlineText: false });
  });

  it('returns null selection on empty stack click', () => {
    const res = resolveNestedSelection({
      stack: [],
      currentOid: 'src/App.tsx:80:120',
      modifiers: NO_MODS,
      detail: 1,
    });
    expect(res).toEqual({ nextOid: null, startInlineText: false });
  });

  it('computes full root-to-target ancestry trail in a real JSX Layer Tree', () => {
    const src = `export default function App() {
  return (
    <main>
      <header>
        <button>Save</button>
      </header>
    </main>
  );
}`;
    const tree = listJsxTree(src, 'src/App.tsx');
    const buttonOid = tree[0]!.children[0]!.children[0]!.oid;
    const ancestry = findAncestryInTree(tree, buttonOid);
    expect(ancestry.map((n) => n.tagName)).toEqual(['main', 'header', 'button']);
    expect(findAncestryInTree(tree, null)).toEqual([]);
  });
});
