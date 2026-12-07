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

  it('maps 4-side padding, margin, and border computed styles accurately without collapsing sides', () => {
    const src = `export default function Card() {
  return <div className="pt-4 pr-6 pb-2 pl-8 mt-1 mb-3 border border-solid">Box</div>;
}`;
    const tree = listJsxTree(src, 'src/Card.tsx');
    const divOid = tree[0]!.oid;

    const target = jsxNodeToManualEditTarget(src, divOid, {
      display: 'block',
      paddingTop: '16px',
      paddingRight: '24px',
      paddingBottom: '8px',
      paddingLeft: '32px',
      marginTop: '4px',
      marginRight: '0px',
      marginBottom: '12px',
      marginLeft: '0px',
      borderTopWidth: '1px',
      borderRightWidth: '2px',
      borderBottomWidth: '1px',
      borderLeftWidth: '2px',
      borderStyle: 'solid',
      borderColor: 'rgb(229, 231, 235)',
      minHeight: '120px',
    });

    expect(target).not.toBeNull();
    expect(target?.styles.paddingTop).toBe('16px');
    expect(target?.styles.paddingRight).toBe('24px');
    expect(target?.styles.paddingBottom).toBe('8px');
    expect(target?.styles.paddingLeft).toBe('32px');
    expect(target?.styles.padding).toBe('16px 24px 8px 32px');

    expect(target?.styles.marginTop).toBe('4px');
    expect(target?.styles.marginRight).toBe('0px');
    expect(target?.styles.marginBottom).toBe('12px');
    expect(target?.styles.marginLeft).toBe('0px');
    expect(target?.styles.margin).toBe('4px 0px 12px');

    expect(target?.styles.borderTopWidth).toBe('1px');
    expect(target?.styles.borderRightWidth).toBe('2px');
    expect(target?.styles.borderBottomWidth).toBe('1px');
    expect(target?.styles.borderLeftWidth).toBe('2px');
    expect(target?.styles.borderStyle).toBe('solid');
    expect(target?.styles.minHeight).toBe('120px');
  });
});
