'use client';

import { useRef, useState } from 'react';
import styles from './screens-board.module.css';

export function CanvasName({ name, kind, selected, editable, onSelect, onRename }: {
  name: string;
  kind: 'frame' | 'section';
  selected: boolean;
  editable: boolean;
  onSelect: () => void;
  onRename: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const ending = useRef(false);
  const restoreFocus = useRef(false);
  const downPoint = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);

  function finish(save: boolean, focus: boolean) {
    if (ending.current) return;
    ending.current = true;
    const value = draft?.trim();
    if (save && value && value !== name) onRename(value);
    restoreFocus.current = focus;
    setDraft(null);
  }

  function start() {
    if (!editable) return;
    ending.current = false;
    setDraft(name);
  }

  return draft === null ? (
    <button
      type="button"
      data-canvas-name
      data-movable-frame={kind === 'frame' || undefined}
      ref={node => {
        if (node && restoreFocus.current) {
          restoreFocus.current = false;
          node.focus({ preventScroll: true });
        }
      }}
      className={styles.frameTitle}
      aria-label={`${kind === 'frame' ? 'Frame' : 'Section'} name: ${name}`}
      aria-pressed={selected}
      title={editable ? `${name} — click when selected or double-click to rename` : name}
      onPointerDown={event => {
        downPoint.current = { x: event.clientX, y: event.clientY };
        dragged.current = false;
      }}
      onPointerMove={event => {
        if (!downPoint.current) return;
        if (Math.hypot(event.clientX - downPoint.current.x, event.clientY - downPoint.current.y) >= 4) {
          dragged.current = true;
        }
      }}
      onPointerUp={() => { downPoint.current = null; }}
      onClick={event => {
        event.stopPropagation();
        if (dragged.current) {
          dragged.current = false;
          return;
        }
        if (kind === 'section' && selected && editable && event.detail === 1) {
          start();
          return;
        }
        onSelect();
      }}
      onDoubleClick={event => {
        event.stopPropagation();
        start();
      }}
      onKeyDown={event => {
        if (event.key === 'F2' || (event.key === 'Enter' && selected)) {
          event.preventDefault();
          event.stopPropagation();
          start();
        }
      }}
    >{name}</button>
  ) : (
    <input
      aria-label={`Rename ${kind}`}
      className={kind === 'section' ? styles.sectionNameInput : styles.nameInput}
      value={draft}
      size={Math.max(4, Math.min(draft.length + 1, 32))}
      maxLength={120}
      autoFocus
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onFocus={event => event.currentTarget.select()}
      onChange={event => setDraft(event.target.value)}
      onBlur={() => finish(true, false)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(event.key === 'Enter', true);
        }
      }}
    />
  );
}
