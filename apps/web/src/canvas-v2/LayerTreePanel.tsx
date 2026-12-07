import { useMemo, useState } from 'react';
import { CubeIcon as Box } from '@phosphor-icons/react/dist/ssr/Cube';
import { CaretDownIcon as ChevronDown } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CaretRightIcon as ChevronRight } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { DiamondIcon as Component } from '@phosphor-icons/react/dist/ssr/Diamond';
import { FrameCornersIcon as Frame } from '@phosphor-icons/react/dist/ssr/FrameCorners';
import { ImageIcon as ImageIcon } from '@phosphor-icons/react/dist/ssr/Image';
import { LinkSimpleIcon as Link2 } from '@phosphor-icons/react/dist/ssr/LinkSimple';
import { ListIcon as List } from '@phosphor-icons/react/dist/ssr/List';
import { CursorClickIcon as MousePointerClick } from '@phosphor-icons/react/dist/ssr/CursorClick';
import { MagnifyingGlassIcon as Search } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { TextboxIcon as TextCursorInput } from '@phosphor-icons/react/dist/ssr/Textbox';
import { TextTIcon as Type } from '@phosphor-icons/react/dist/ssr/TextT';
import { XIcon as X } from '@phosphor-icons/react/dist/ssr/X';
import type { ElementOid, JsxTreeNode } from '@open-design/tailwind-ast-engine';
import { findAncestryInTree } from './useCanvasSelection';
import styles from './CanvasV2.module.css';

export interface LayerTreePanelProps {
  tree: readonly JsxTreeNode[];
  selectedOid: ElementOid | null;
  hoverOid: ElementOid | null;
  onSelect: (oid: ElementOid) => void;
  onHover: (oid: ElementOid | null) => void;
}

type NodeKind = 'component' | 'frame' | 'text' | 'image' | 'link' | 'button' | 'input' | 'list' | 'box';

function classifyNode(tagName: string, hasChildren: boolean): NodeKind {
  if (/^[A-Z]/.test(tagName)) return 'component';
  const low = tagName.toLowerCase();
  if (low === 'a') return 'link';
  if (low === 'button') return 'button';
  if (['img', 'figure', 'svg', 'picture', 'video', 'canvas'].includes(low)) return 'image';
  if (['input', 'textarea', 'select'].includes(low)) return 'input';
  if (['ul', 'ol', 'li', 'menu'].includes(low)) return 'list';
  if (['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'label', 'strong', 'em', 'small', 'figcaption', 'code'].includes(low)) {
    return 'text';
  }
  if (['main', 'section', 'header', 'footer', 'nav', 'article', 'aside', 'form'].includes(low) || hasChildren) {
    return 'frame';
  }
  return 'box';
}

function NodeGlyph({ kind }: { kind: NodeKind }) {
  const props = { size: 12, strokeWidth: 1.75, 'aria-hidden': true as const };
  switch (kind) {
    case 'component':
      return <Component {...props} />;
    case 'frame':
      return <Frame {...props} />;
    case 'text':
      return <Type {...props} />;
    case 'image':
      return <ImageIcon {...props} />;
    case 'link':
      return <Link2 {...props} />;
    case 'button':
      return <MousePointerClick {...props} />;
    case 'input':
      return <TextCursorInput {...props} />;
    case 'list':
      return <List {...props} />;
    default:
      return <Box {...props} />;
  }
}

function countNodes(nodes: readonly JsxTreeNode[]): number {
  let total = 0;
  for (const node of nodes) {
    total += 1 + countNodes(node.children);
  }
  return total;
}

function filterTree(nodes: readonly JsxTreeNode[], query: string): JsxTreeNode[] {
  if (!query) return [...nodes];
  const low = query.toLowerCase();
  const out: JsxTreeNode[] = [];
  for (const node of nodes) {
    const matchedChildren = filterTree(node.children, query);
    const selfMatch =
      node.tagName.toLowerCase().includes(low) ||
      node.label.toLowerCase().includes(low);
    if (selfMatch || matchedChildren.length > 0) {
      out.push({ ...node, children: matchedChildren });
    }
  }
  return out;
}

export function LayerTreePanel({
  tree,
  selectedOid,
  hoverOid,
  onSelect,
  onHover,
}: LayerTreePanelProps) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const totalCount = useMemo(() => countNodes(tree), [tree]);
  const filtered = useMemo(() => filterTree(tree, query.trim()), [tree, query]);

  const selectedAncestorSet = useMemo(() => {
    const ancestry = findAncestryInTree(tree, selectedOid);
    return new Set(ancestry.map((n) => n.oid));
  }, [tree, selectedOid]);

  function toggleCollapse(oid: string) {
    setCollapsed((prev) => ({ ...prev, [oid]: !prev[oid] }));
  }

  function renderNode(node: JsxTreeNode, depth: number) {
    const hasChildren = node.children.length > 0;
    const isSelected = node.oid === selectedOid;
    const isHovered = node.oid === hoverOid;
    // Always keep ancestors of the selected node expanded
    const isCollapsed = !query.trim() && !selectedAncestorSet.has(node.oid) && Boolean(collapsed[node.oid]);
    const textPreview = node.label.startsWith(`${node.tagName} `)
      ? node.label.slice(node.tagName.length + 1).replace(/^"(.*)"$/, '$1')
      : '';
    const kind = classifyNode(node.tagName, hasChildren);
    const dynBadge = node.dynamicInfo.inMapLoop
      ? 'Loop'
      : node.dynamicInfo.classAttrKind === 'dynamic-expr'
        ? 'Dyn'
        : null;

    return (
      <li key={node.oid} className={styles.layerItem}>
        <div
          className={styles.layerRow}
          data-selected={isSelected ? 'true' : undefined}
          data-hovered={isHovered ? 'true' : undefined}
          data-kind={kind}
          style={{ paddingInlineStart: `${depth * 14 + 4}px` }}
          onMouseEnter={() => onHover(node.oid)}
          onMouseLeave={() => onHover(null)}
        >
          {hasChildren ? (
            <button
              type="button"
              className={styles.layerToggle}
              aria-expanded={!isCollapsed}
              aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${node.tagName}`}
              onClick={() => toggleCollapse(node.oid)}
            >
              {isCollapsed ? (
                <ChevronRight size={11} aria-hidden="true" />
              ) : (
                <ChevronDown size={11} aria-hidden="true" />
              )}
            </button>
          ) : (
            <span className={styles.layerSpacer} aria-hidden="true" />
          )}

          <button
            type="button"
            className={styles.layerBtn}
            aria-current={isSelected ? 'true' : undefined}
            onClick={() => onSelect(node.oid)}
          >
            <span className={styles.layerGlyph} data-kind={kind}>
              <NodeGlyph kind={kind} />
            </span>
            <span className={styles.layerTag}>{node.tagName}</span>
            {textPreview && <span className={styles.layerText}>{textPreview}</span>}
            {dynBadge && <span className={styles.dynamicBadge}>{dynBadge}</span>}
          </button>
        </div>

        {hasChildren && !isCollapsed && (
          <ul
            className={styles.layerNestedList}
            style={{ ['--guide-x' as string]: `${depth * 14 + 12}px` }}
          >
            {node.children.map((child) => renderNode(child, depth + 1))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <aside className={styles.layerPanel} aria-label="Layer tree">
      <div className={styles.layerHeader}>
        <h2 className={styles.layerTitle}>Layers</h2>
        <span className={styles.layerCount}>{totalCount}</span>
      </div>
      <div className={styles.layerSearchWrap}>
        <label htmlFor="canvas-v2-layer-search" className="sr-only">
          Filter layers
        </label>
        <div className={styles.layerSearchField}>
          <Search size={12} className={styles.layerSearchIcon} aria-hidden="true" />
          <input
            id="canvas-v2-layer-search"
            type="search"
            className={styles.layerSearch}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search layers…"
          />
          {query && (
            <button
              type="button"
              className={styles.layerSearchClear}
              aria-label="Clear filter"
              onClick={() => setQuery('')}
            >
              <X size={11} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={styles.layerEmpty}>
          {query.trim()
            ? `No layers match "${query.trim()}".`
            : 'No JSX layers found in this screen.'}
        </div>
      ) : (
        <ul className={styles.layerList} role="tree" aria-label="JSX element hierarchy">
          {filtered.map((node) => renderNode(node, 0))}
        </ul>
      )}
    </aside>
  );
}
