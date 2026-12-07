import { useMemo, useState } from 'react';
import { ArrowDownIcon as ArrowDown } from '@phosphor-icons/react/dist/ssr/ArrowDown';
import { ArrowUpIcon as ArrowUp } from '@phosphor-icons/react/dist/ssr/ArrowUp';
import { CubeIcon as Box } from '@phosphor-icons/react/dist/ssr/Cube';
import { CaretDownIcon as ChevronDown } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CaretRightIcon as ChevronRight } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { DiamondIcon as Component } from '@phosphor-icons/react/dist/ssr/Diamond';
import { EyeIcon as Eye } from '@phosphor-icons/react/dist/ssr/Eye';
import { EyeSlashIcon as EyeOff } from '@phosphor-icons/react/dist/ssr/EyeSlash';
import { FrameCornersIcon as Frame } from '@phosphor-icons/react/dist/ssr/FrameCorners';
import { ImageIcon as ImageIcon } from '@phosphor-icons/react/dist/ssr/Image';
import { LinkSimpleIcon as Link2 } from '@phosphor-icons/react/dist/ssr/LinkSimple';
import { ListIcon as List } from '@phosphor-icons/react/dist/ssr/List';
import { CursorClickIcon as MousePointerClick } from '@phosphor-icons/react/dist/ssr/CursorClick';
import { MagnifyingGlassIcon as Search } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { TextboxIcon as TextCursorInput } from '@phosphor-icons/react/dist/ssr/Textbox';
import { TrashIcon as Trash2 } from '@phosphor-icons/react/dist/ssr/Trash';
import { TextTIcon as Type } from '@phosphor-icons/react/dist/ssr/TextT';
import { XIcon as X } from '@phosphor-icons/react/dist/ssr/X';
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

type LayerGlyphKind = 'component' | 'frame' | 'text' | 'image' | 'link' | 'button' | 'input' | 'list' | 'box';

function classifyLayer(tagName: string, hasChildren: boolean): LayerGlyphKind {
  if (/^[A-Z]/.test(tagName)) return 'component';
  const low = tagName.toLowerCase();
  if (low === 'a') return 'link';
  if (low === 'button') return 'button';
  if (['img', 'figure', 'svg', 'picture', 'video', 'canvas'].includes(low)) return 'image';
  if (['input', 'textarea', 'select'].includes(low)) return 'input';
  if (['ul', 'ol', 'li', 'menu'].includes(low)) return 'list';
  if (['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'label', 'strong', 'em', 'small', 'figcaption', 'code', 'blockquote'].includes(low)) {
    return 'text';
  }
  if (['main', 'section', 'header', 'footer', 'nav', 'article', 'aside', 'form'].includes(low) || hasChildren) {
    return 'frame';
  }
  return 'box';
}

function LayerGlyph({ kind }: { kind: LayerGlyphKind }) {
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
      const isAncestor = ancestorIds.has(node.id);
      const isCollapsed = !query.trim() && !isAncestor && Boolean(collapsed[node.id]);
      const rawExtra = node.label.startsWith(`${node.tagName} `)
        ? node.label.slice(node.tagName.length + 1)
        : node.label !== node.tagName
          ? node.label
          : '';
      const extraLabel = rawExtra.replace(/^"(.*)"$/, '$1');
      const glyphKind = classifyLayer(node.tagName, hasChildren);
      const canMoveUp = !readOnly && Boolean(onReorder) && idx > 0;
      const canMoveDown = !readOnly && Boolean(onReorder) && idx < nodes.length - 1;

      return (
        <li key={node.id} className={styles.treeItem}>
          <div
            className={styles.row}
            data-selected={isSelected ? 'true' : undefined}
            data-ancestor={isAncestor ? 'true' : undefined}
            data-hidden={node.isHidden ? 'true' : undefined}
            data-kind={glyphKind}
            style={{ paddingInlineStart: `${depth * 14 + 4}px` }}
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
                  <ChevronRight size={11} aria-hidden="true" />
                ) : (
                  <ChevronDown size={11} aria-hidden="true" />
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
              <span className={styles.glyph} data-kind={glyphKind}>
                <LayerGlyph kind={glyphKind} />
              </span>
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
                      <ArrowUp size={11} aria-hidden="true" />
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
                      <ArrowDown size={11} aria-hidden="true" />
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
                      <EyeOff size={11} aria-hidden="true" />
                    ) : (
                      <Eye size={11} aria-hidden="true" />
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
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                )}
              </span>
            )}
          </div>

          {hasChildren && !isCollapsed && (
            <ul
              className={styles.nestedList}
              style={{ ['--guide-x' as string]: `${depth * 14 + 12}px` }}
            >
              {renderNodes(node.children, depth + 1)}
            </ul>
          )}
        </li>
      );
    });
  }

  return (
    <div className={styles.root} onMouseLeave={() => onHover(null)}>
      <div className={styles.searchWrap}>
        <div className={styles.searchField}>
          <Search size={12} className={styles.searchIcon} aria-hidden="true" />
          <input
            type="search"
            className={styles.searchInput}
            aria-label="Filter layers"
            placeholder="Search layers…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className={styles.searchClear}
              aria-label="Clear filter"
              onClick={() => setQuery('')}
            >
              <X size={11} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={styles.empty}>
          {query.trim()
            ? `No layers match "${query.trim()}".`
            : 'Select a screen in Visual Edit to inspect and reorder layers.'}
        </div>
      ) : (
        <ul className={styles.treeList} role="tree" aria-label="Screen layers">
          {renderNodes(filtered, 0)}
        </ul>
      )}
    </div>
  );
}
