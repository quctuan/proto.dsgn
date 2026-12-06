import { describe, expect, it } from 'vitest';
import { listJsxTree } from '@open-design/tailwind-ast-engine';
import {
  findOidByStructuralPath,
  findParentOidAndIndex,
  isReactScreenFile,
  jsxNodeToManualEditTarget,
  jsxTreeToVisualLayers,
} from '../../app/_workbench/react-screen-bridge';
import { STARTER_APP_TSX } from '../../src/canvas-v2/starter-template';

describe('Workbench React + shadcn/ui screen bridge', () => {
  it('identifies editable React screen files while skipping entrypoints and internal ui library files', () => {
    expect(isReactScreenFile('src/App.tsx')).toBe(true);
    expect(isReactScreenFile('src/screens/Pricing.tsx')).toBe(true);
    expect(isReactScreenFile('src/main.tsx')).toBe(false);
    expect(isReactScreenFile('src/index.tsx')).toBe(false);
    expect(isReactScreenFile('src/components/ui/button.tsx')).toBe(false);
    expect(isReactScreenFile('index.html')).toBe(false);
  });

  it('builds WorkspaceLayerTree nodes and ManualEditTarget from shadcn/ui starter TSX', () => {
    const tree = listJsxTree(STARTER_APP_TSX, 'src/App.tsx');
    expect(tree.length).toBeGreaterThan(0);

    const layers = jsxTreeToVisualLayers(tree);
    expect(layers[0]?.tagName).toBe('main');
    expect(layers[0]?.children.length).toBeGreaterThan(0);

    // Find a shadcn/ui <Button> node inside the starter template
    function findTag(nodes: typeof tree, tag: string): (typeof tree)[number] | null {
      for (const n of nodes) {
        if (n.tagName === tag) return n;
        const hit = findTag(n.children, tag);
        if (hit) return hit;
      }
      return null;
    }

    const buttonNode = findTag(tree, 'Button');
    expect(buttonNode).not.toBeNull();

    const target = jsxNodeToManualEditTarget(STARTER_APP_TSX, buttonNode!.oid, {
      display: 'inline-flex',
      fontSize: '14px',
      color: 'rgb(255, 255, 255)',
    });
    expect(target).not.toBeNull();
    expect(target?.tagName).toBe('Button');
    expect(target?.styles.fontSize).toBe('14px');

    expect(findOidByStructuralPath(tree, buttonNode!.structuralPath)).toBe(buttonNode!.oid);
    const parentInfo = findParentOidAndIndex(tree, buttonNode!.oid);
    expect(parentInfo).not.toBeNull();
    expect(parentInfo!.siblingCount).toBeGreaterThanOrEqual(2);
  });
});
