'use client';

// Adapted from beUI File Tree (MIT). See LICENSE.beui.
import { CaretRightIcon as ChevronRight } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { FolderIcon as Folder } from '@phosphor-icons/react/dist/ssr/Folder';
import { FolderOpenIcon as FolderOpen } from '@phosphor-icons/react/dist/ssr/FolderOpen';
import { FrameCornersIcon as Frame } from '@phosphor-icons/react/dist/ssr/FrameCorners';
import { ChatCircleIcon as MessageCircle } from '@phosphor-icons/react/dist/ssr/ChatCircle';
import { TextTIcon as Type } from '@phosphor-icons/react/dist/ssr/TextT';
import { useRef, useState } from 'react';
import styles from './screens-board.module.css';

export type Layer = {
  id: string;
  name: string;
  kind: 'section' | 'frame' | 'note' | 'comment';
  children?: Layer[];
  select: () => void;
};

function flattenItems(
  items: Layer[],
  collapsed: Set<string>,
  depth = 1,
  parentId?: string,
): { item: Layer; depth: number; parentId?: string }[] {
  return items.flatMap((item) => [
    { item, depth, parentId },
    ...(!collapsed.has(item.id) && item.children
      ? flattenItems(item.children, collapsed, depth + 1, item.id)
      : []),
  ]);
}

export function CanvasLayerTree({ items, selected }: { items: Layer[]; selected: string | null }) {
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [focused, setFocused] = useState<string | null>(null);
  const nodes = useRef(new Map<string, HTMLButtonElement>());
  const rows = flattenItems(items, collapsed);
  const focusId = rows.some(({ item }) => item.id === focused)
    ? focused
    : rows.find(({ item }) => item.id === selected)?.item.id ?? rows[0]?.item.id;

  function toggle(id: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div role="tree" aria-label="Canvas layers" className={styles.layerTree}>
      {rows.map(({ item, depth, parentId }, index) => {
        const hasChildren = !!item.children?.length;
        const expanded = hasChildren && !collapsed.has(item.id);
        const isSelected = selected === item.id;
        const Icon =
          item.kind === 'section'
            ? expanded
              ? FolderOpen
              : Folder
            : item.kind === 'frame'
              ? Frame
              : item.kind === 'note'
                ? Type
                : MessageCircle;

        return (
          <button
            type="button"
            role="treeitem"
            key={item.id}
            className={styles.layerRow}
            data-kind={item.kind}
            ref={(node) => {
              if (node) nodes.current.set(item.id, node);
              else nodes.current.delete(item.id);
            }}
            aria-level={depth}
            aria-expanded={hasChildren ? expanded : undefined}
            aria-selected={isSelected}
            tabIndex={focusId === item.id ? 0 : -1}
            style={{ paddingInlineStart: 6 + (depth - 1) * 16 }}
            onFocus={() => setFocused(item.id)}
            onClick={item.select}
            onKeyDown={(event) => {
              let next: string | undefined;
              switch (event.key) {
                case 'ArrowUp':
                  next = rows[index - 1]?.item.id;
                  break;
                case 'ArrowDown':
                  next = rows[index + 1]?.item.id;
                  break;
                case 'Home':
                  next = rows[0]?.item.id;
                  break;
                case 'End':
                  next = rows.at(-1)?.item.id;
                  break;
                case 'ArrowRight':
                  if (hasChildren && !expanded) toggle(item.id);
                  else if (expanded) next = rows[index + 1]?.item.id;
                  break;
                case 'ArrowLeft':
                  if (expanded) toggle(item.id);
                  else next = parentId;
                  break;
                default:
                  return;
              }
              event.preventDefault();
              if (next) nodes.current.get(next)?.focus();
            }}
          >
            {depth > 1 && <span className={styles.layerGuide} aria-hidden="true" />}
            <span
              className={styles.layerCaret}
              data-expanded={expanded}
              aria-hidden="true"
              onClick={
                hasChildren
                  ? (event) => {
                      event.stopPropagation();
                      toggle(item.id);
                    }
                  : undefined
              }
            >
              {hasChildren && <ChevronRight size={11} />}
            </span>
            <span className={styles.layerGlyph} data-kind={item.kind} aria-hidden="true">
              <Icon size={13} />
            </span>
            <span className={styles.layerName}>{item.name}</span>
            {hasChildren && (
              <span className={styles.layerBadge}>{item.children!.length}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
