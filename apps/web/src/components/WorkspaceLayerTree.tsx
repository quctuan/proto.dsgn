import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Eye, EyeOff, Trash2 } from 'lucide-react';
import styles from './WorkspaceLayerTree.module.css';

export interface VisualLayerNode {
  id: string;
  tagName: string;
  label: string;
  isHidden?: boolean;
  isContainer?: boolean;
  children: VisualLayerNode[];
}

export interface WorkspaceLayerTreeProps {
  tree: readonly VisualLayerNode[];
  selectedId: string | null;
  readOnly?: boolean;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onReorder?: (id: string, direction: 'up' | 'down') => void;
  onToggleVisibility?: (id: string, nextHidden: boolean) => void;
  onDelete?: (id: string) => void;
}

function collectAncestorIds(nodes: readonly VisualLayerNode[], targetId: string | null): Set<string> {
  const result = new Set<string>();
  if (!targetId) return result;

  function walk(list: readonly VisualLayerNode[], trail: string[]): boolean {
    for (const node of list) {
      if (node.id === targetId) {
        for (const id of trail) result.add(id);
        return true;
      }
      if (walk(node.children, [...trail, node.id])) return true;
    }
    return false;
  }

  walk(nodes, []);
  return result;
}

function filterLayers(nodes: readonly VisualLayerNode[], query: string): VisualLayerNode[] {
  if (!query) return [...nodes];
  const low = query.toLowerCase();
  const out: VisualLayerNode[] = [];
  for (const node of nodes) {
    const matchedChildren = filterLayers(node.children, query);
    const selfMatch =
      node.tagName.toLowerCase().includes(low) ||
      node.label.toLowerCase().includes(low) ||
      node.id.toLowerCase().includes(low);
    if (selfMatch || matchedChildren.length > 0) {
      out.push({ ...node, children: matchedChildren });
    }
  }
  return out;
}

export function WorkspaceLayerTree({
  tree,
  selectedId,
  readOnly = false,
  onSelect,
  onHover,
  onReorder,
  onToggleVisibility,
  onDelete,
}: WorkspaceLayerTreeProps) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const ancestorIds = useMemo(() => collectAncestorIds(tree, selectedId), [tree, selectedId]);
  const filtered = useMemo(() => filterLayers(tree, query.trim()), [tree, query]);

  function toggleCollapse(id: string) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function renderNodes(nodes: readonly VisualLayerNode[], depth: number) {
    return nodes.map((node, idx) => {
      const hasChildren = node.children.length > 0;
      const isSelected = node.id === selectedId;
      const isCollapsed = !query.trim() && !ancestorIds.has(node.id) && Boolean(collapsed[node.id]);
      const extraLabel = node.label.startsWith(`${node.tagName} `)
        ? node.label.slice(node.tagName.length + 1)
        : node.label !== node.tagName
          ? node.label
          : '';
      const canMoveUp = !readOnly && Boolean(onReorder) && idx > 0;
      const canMoveDown = !readOnly && Boolean(onReorder) && idx < nodes.length - 1;

      return (
        <li key={node.id}>
          <div
            className={styles.row}
            data-selected={isSelected ? 'true' : undefined}
            data-hidden={node.isHidden ? 'true' : undefined}
            style={{ paddingInlineStart: `${depth * 12 + 4}px` }}
            onMouseEnter={() => onHover(node.id)}
            onMouseLeave={() => onHover(null)}
          >
            {hasChildren ? (
              <button
                type="button"
                className={styles.toggle}
                aria-expanded={!isCollapsed}
                aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${node.tagName}`}
                onClick={() => toggleCollapse(node.id)}
              >
                {isCollapsed ? (
                  <ChevronRight size={12} aria-hidden="true" />
                ) : (
                  <ChevronDown size={12} aria-hidden="true" />
                )}
              </button>
            ) : (
              <span className={styles.spacer} aria-hidden="true" />
            )}

            <button
              type="button"
              className={styles.labelBtn}
              aria-current={isSelected ? 'true' : undefined}
              title={node.label}
              onClick={() => onSelect(node.id)}
            >
              <span className={styles.tag}>{node.tagName}</span>
              {extraLabel && <span className={styles.text}>{extraLabel}</span>}
            </button>

            {!readOnly && (
              <span className={styles.actions}>
                {onReorder && (
                  <>
                    <button
                      type="button"
                      className={styles.actionBtn}
                      disabled={!canMoveUp}
                      aria-label={`Move ${node.tagName} up`}
                      title="Move up"
                      onClick={(e) => {
                        e.stopPropagation();
                        onReorder(node.id, 'up');
                      }}
                    >
                      <ArrowUp size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={styles.actionBtn}
                      disabled={!canMoveDown}
                      aria-label={`Move ${node.tagName} down`}
                      title="Move down"
                      onClick={(e) => {
                        e.stopPropagation();
                        onReorder(node.id, 'down');
                      }}
                    >
                      <ArrowDown size={12} aria-hidden="true" />
                    </button>
                  </>
                )}
                {onToggleVisibility && (
                  <button
                    type="button"
                    className={styles.actionBtn}
                    aria-label={`${node.isHidden ? 'Show' : 'Hide'} ${node.tagName}`}
                    title={node.isHidden ? 'Show layer' : 'Hide layer'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleVisibility(node.id, !node.isHidden);
                    }}
                  >
                    {node.isHidden ? (
                      <EyeOff size={12} aria-hidden="true" />
                    ) : (
                      <Eye size={12} aria-hidden="true" />
                    )}
                  </button>
                )}
                {onDelete && (
                  <button
                    type="button"
                    className={styles.actionBtn}
                    aria-label={`Delete ${node.tagName}`}
                    title="Delete layer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(node.id);
                    }}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                )}
              </span>
            )}
          </div>

          {hasChildren && !isCollapsed && (
            <ul className={styles.nestedList}>{renderNodes(node.children, depth + 1)}</ul>
          )}
        </li>
      );
    });
  }

  return (
    <div className={styles.root} onMouseLeave={() => onHover(null)}>
      <div className={styles.searchWrap}>
        <input
          type="search"
          className={styles.searchInput}
          aria-label="Filter layers"
          placeholder="Filter layers…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <div className={styles.empty}>
          {query.trim()
            ? `No layers match "${query.trim()}".`
            : 'Select a screen in Edit mode (E) to inspect and reorder layers.'}
        </div>
      ) : (
        <ul className={styles.treeList} role="tree" aria-label="Screen layers">
          {renderNodes(filtered, 0)}
        </ul>
      )}
    </div>
  );
}
