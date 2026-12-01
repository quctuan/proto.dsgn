'use client';

// Adapted from beUI File Tree (MIT). See LICENSE.beui.
import { ChevronRight, Folder, MessageCircle, Square, Type } from 'lucide-react';
import { useRef, useState } from 'react';
import styles from './screens-board.module.css';

export type Layer = {
  id: string;
  name: string;
  kind: 'section' | 'frame' | 'note' | 'comment';
  children?: Layer[];
  select: () => void;
};

const icons = { section: Folder, frame: Square, note: Type, comment: MessageCircle };

function flattenItems(items: Layer[], collapsed: Set<string>, depth = 1, parentId?: string): { item: Layer; depth: number; parentId?: string }[] {
  return items.flatMap(item => [
    { item, depth, parentId },
    ...(!collapsed.has(item.id) && item.children ? flattenItems(item.children, collapsed, depth + 1, item.id) : []),
  ]);
}

export function CanvasLayerTree({ items, selected }: { items: Layer[]; selected: string | null }) {
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [focused, setFocused] = useState<string | null>(null);
  const nodes = useRef(new Map<string, HTMLButtonElement>());
  const rows = flattenItems(items, collapsed);
  const focusId = rows.some(({ item }) => item.id === focused) ? focused : rows.find(({ item }) => item.id === selected)?.item.id ?? rows[0]?.item.id;

  function toggle(id: string) {
    setCollapsed(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  return <div role="tree" aria-label="Canvas layers" className={styles.layerTree}>
    {rows.map(({ item, depth, parentId }, index) => {
      const Icon = icons[item.kind];
      const hasChildren = !!item.children?.length;
      const expanded = hasChildren && !collapsed.has(item.id);
      return <button type="button" role="treeitem" key={item.id} className={styles.layerRow}
        ref={node => { if (node) nodes.current.set(item.id, node); else nodes.current.delete(item.id); }}
        aria-level={depth} aria-expanded={hasChildren ? expanded : undefined} aria-selected={selected === item.id}
        tabIndex={focusId === item.id ? 0 : -1} style={{ paddingInlineStart: 6 + (depth - 1) * 13 }}
        onFocus={() => setFocused(item.id)} onClick={item.select}
        onKeyDown={event => {
          let next: string | undefined;
          switch (event.key) {
            case 'ArrowUp': next = rows[index - 1]?.item.id; break;
            case 'ArrowDown': next = rows[index + 1]?.item.id; break;
            case 'Home': next = rows[0]?.item.id; break;
            case 'End': next = rows.at(-1)?.item.id; break;
            case 'ArrowRight':
              if (hasChildren && !expanded) toggle(item.id);
              else if (expanded) next = rows[index + 1]?.item.id;
              break;
            case 'ArrowLeft':
              if (expanded) toggle(item.id); else next = parentId;
              break;
            default: return;
          }
          event.preventDefault();
          if (next) nodes.current.get(next)?.focus();
        }}>
        <span className={styles.layerCaret} data-expanded={expanded} aria-hidden="true"
          onClick={hasChildren ? event => { event.stopPropagation(); toggle(item.id); } : undefined}>
          {hasChildren && <ChevronRight size={12} />}
        </span>
        <Icon size={14} aria-hidden="true" /><span className={styles.layerName}>{item.name}</span>
      </button>;
    })}
  </div>;
}
