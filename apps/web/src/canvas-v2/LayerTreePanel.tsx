import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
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
      ? node.label.slice(node.tagName.length + 1)
      : '';
    const dynBadge = node.dynamicInfo.inMapLoop
      ? 'Loop'
      : node.dynamicInfo.classAttrKind === 'dynamic-expr'
        ? 'Dyn'
        : null;

    return (
      <li key={node.oid}>
        <div
          className={styles.layerRow}
          data-selected={isSelected ? 'true' : undefined}
          data-hovered={isHovered ? 'true' : undefined}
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
                <ChevronRight size={13} aria-hidden="true" />
              ) : (
                <ChevronDown size={13} aria-hidden="true" />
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
            <span className={styles.layerTag}>{node.tagName}</span>
            {textPreview && <span className={styles.layerText}>{textPreview}</span>}
            {dynBadge && <span className={styles.dynamicBadge}>{dynBadge}</span>}
          </button>
        </div>

        {hasChildren && !isCollapsed && (
          <ul className={styles.layerList} style={{ padding: 0, overflow: 'visible' }}>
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
        <input
          id="canvas-v2-layer-search"
          type="search"
          className={styles.layerSearch}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by tag or text…"
        />
      </div>

      {filtered.length === 0 ? (
        <div className={styles.layerEmpty}>
          {query.trim()
            ? `No layers match "${query.trim()}".`
            : 'No JSX layers found in this screen.'}
        </div>
      ) : (
        <ul className={styles.layerList} role="tree" aria-label="JSX element hierarchy">
          {filtered.map((root) => renderNode(root, 0))}
        </ul>
      )}
    </aside>
  );
}
