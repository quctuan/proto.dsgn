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
      title={name}
      onClick={onSelect}
      onDoubleClick={start}
      onKeyDown={event => {
        if (event.key === 'F2') {
          event.preventDefault();
          start();
        }
      }}
    >{name}</button>
  ) : (
    <input
      aria-label={`Rename ${kind}`}
      className={styles.nameInput}
      value={draft}
      maxLength={120}
      autoFocus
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
