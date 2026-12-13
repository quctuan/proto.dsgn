'use client';

import { CursorIcon } from '@phosphor-icons/react/dist/ssr/Cursor';
import { ScanIcon } from '@phosphor-icons/react/dist/ssr/Scan';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { ChatTextIcon } from '@phosphor-icons/react/dist/ssr/ChatText';
import { PlusCircleIcon } from '@phosphor-icons/react/dist/ssr/PlusCircle';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { useState } from 'react';
import styles from './preview-modes.module.css';

const modes = [
  ['Interact', CursorIcon], ['Inspect', ScanIcon],
  ['Edit', PencilSimpleIcon], ['Annotation', ChatTextIcon],
] as const;
export type PreviewMode = typeof modes[number][0];

export function PreviewModes({ current, count, onChange }: {
  current: PreviewMode;
  count: number;
  onChange: (mode: PreviewMode) => void;
}) {
  return <div className={styles.modes} role="group" aria-label="Preview mode">
    {modes.map(([name, Icon]) => <button type="button" key={name} aria-pressed={current === name}
      aria-label={name} title={name === 'Edit' ? 'Visual Edit (E)' : name === 'Annotation' ? 'Annotation (⌘⇧F)' : name}
      onClick={() => onChange(name)}>
      <Icon size={16} aria-hidden="true" />
      {current === name && <span>{name}</span>}
      {name === 'Annotation' && count > 0 && <b>{count > 99 ? '99+' : count}</b>}
    </button>)}
  </div>;
}

export function InspectBar({ tag, x, y, onAdd, onEdit, onDismiss }: {
  tag: string;
  x: number;
  y: number;
  onAdd: (text: string) => void;
  onEdit: () => void;
  onDismiss: () => void;
}) {
  const [value, setValue] = useState('');
  return <form className={styles.inspect} aria-label="Inspect element"
    style={{ left: 'clamp(8px, ' + (x - 170) + 'px, 100% - min(348px, 100% - 8px))', top: 'clamp(8px, ' + (y + 8) + 'px, 100% - 54px)' }}
    onSubmit={event => { event.preventDefault(); onAdd(value.trim()); }}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onDismiss(); }
    }}>
    <span>{tag}</span>
    <input autoFocus data-focus-surface="parent" aria-label="Ask for a change" placeholder="Ask for a change…" value={value} onChange={event => setValue(event.target.value)} />
    <button type="submit" aria-label="Add element to prompt" title="Add element to prompt">
      {value.trim() ? <ArrowRightIcon size={17} /> : <PlusCircleIcon size={17} />}
    </button>
    <button type="button" aria-label="Edit visually" title="Edit visually (E)" onClick={onEdit}><PencilSimpleIcon size={16} aria-hidden="true" /></button>
  </form>;
}
