import { TextAlignCenterIcon as AlignCenter } from '@phosphor-icons/react/dist/ssr/TextAlignCenter';
import { TextAlignLeftIcon as AlignLeft } from '@phosphor-icons/react/dist/ssr/TextAlignLeft';
import { TextAlignRightIcon as AlignRight } from '@phosphor-icons/react/dist/ssr/TextAlignRight';
import { TextBIcon as Bold } from '@phosphor-icons/react/dist/ssr/TextB';
import { TextItalicIcon as Italic } from '@phosphor-icons/react/dist/ssr/TextItalic';
import { MinusIcon as Minus } from '@phosphor-icons/react/dist/ssr/Minus';
import { PencilSimpleIcon as Pencil } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { PlusIcon as Plus } from '@phosphor-icons/react/dist/ssr/Plus';
import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import styles from './screens-board.module.css';

export type CanvasNote = {
  id: number;
  x: number;
  y: number;
  text: string;
  size: number;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
};

type NoteProps = {
  note: CanvasNote;
  elementRef?: (node: HTMLDivElement | null) => void;
  zoom: number;
  selected: boolean;
  enabled: boolean;
  editing: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onEditEnd: () => void;
  onChange: (patch: Partial<CanvasNote>) => void;
  onDelete?: () => void;
};

export function CanvasText({ note, elementRef, zoom, selected, enabled, editing, onSelect, onEdit, onEditEnd, onChange, onDelete }: NoteProps) {
  const origin = useRef<{ x: number; y: number } | null>(null);
  const editEnded = useRef(false);
  const restoreFocus = useRef(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const style: CSSProperties = {
    left: note.x * zoom,
    top: note.y * zoom,
    translate: `${offset.x}px ${offset.y}px`,
    fontSize: note.size * zoom,
    fontWeight: note.bold ? 700 : 400,
    fontStyle: note.italic ? 'italic' : 'normal',
    textAlign: note.align,
  };

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    if (!origin.current) return;
    const x = event.clientX - origin.current.x;
    const y = event.clientY - origin.current.y;
    origin.current = null;
    setOffset({ x: 0, y: 0 });
    if (Math.hypot(x, y) >= 3) onChange({ x: note.x + x / zoom, y: note.y + y / zoom });
  }

  function commitText(value: string, refocus: boolean) {
    if (editEnded.current) return;
    editEnded.current = true;
    const text = value.trim();
    if (!text) {
      onEditEnd();
      onDelete?.();
      return;
    }
    if (text !== note.text) onChange({ text });
    restoreFocus.current = refocus;
    onEditEnd();
  }

  return (
    <div ref={elementRef} className={styles.note} style={style} data-selected={selected} data-enabled={enabled} data-editing={editing}>
      {editing ? (
        <textarea
          autoFocus
          onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
          onFocus={event => {
            editEnded.current = false;
            event.currentTarget.select();
          }}
          aria-label="Edit canvas text"
          defaultValue={note.text}
          maxLength={240}
          rows={1}
          onBlur={event => commitText(event.currentTarget.value, false)}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              editEnded.current = true;
              restoreFocus.current = true;
              onEditEnd();
            } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              commitText(event.currentTarget.value, true);
            }
          }}
        />
      ) : (
        <button
          type="button"
          ref={node => {
            if (node && restoreFocus.current) {
              restoreFocus.current = false;
              node.focus({ preventScroll: true });
            }
          }}
          tabIndex={enabled ? 0 : -1}
          aria-label={`Canvas text: ${note.text}`}
          aria-pressed={selected}
          onPointerDown={event => {
            if (!enabled || event.button !== 0) return;
            onSelect();
            origin.current = { x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            if (!origin.current) return;
            setOffset({ x: event.clientX - origin.current.x, y: event.clientY - origin.current.y });
          }}
          onPointerUp={endDrag}
          onLostPointerCapture={() => { origin.current = null; setOffset({ x: 0, y: 0 }); }}
          onClick={event => {
            event.stopPropagation();
            onSelect();
            if (event.detail === 0) onEdit();
          }}
          onDoubleClick={event => {
            event.stopPropagation();
            onEdit();
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === 'F2') {
              event.preventDefault();
              onEdit();
              return;
            }
            const directions: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
            const delta = directions[event.key];
            if (!delta) return;
            event.preventDefault();
            onSelect();
            const step = event.shiftKey ? 10 : 1;
            onChange({ x: note.x + delta[0] * step, y: note.y + delta[1] * step });
          }}
        >{note.text}</button>
      )}
    </div>
  );
}

export function TextControls({ note, onChange, onEdit }: {
  note: CanvasNote;
  elementRef?: (node: HTMLDivElement | null) => void;
  onChange: (patch: Partial<CanvasNote>) => void;
  onEdit: () => void;
}) {
  function changeSize(value: number) {
    const size = Math.max(8, Math.min(256, Math.round(value)));
    if (Number.isFinite(size) && size !== note.size) onChange({ size });
  }

  return (
    <div className={styles.textControls} role="group" aria-label="Text formatting">
      <button type="button" aria-label="Decrease text size" disabled={note.size <= 8} onClick={() => changeSize(note.size - 2)}><Minus /></button>
      <input
        key={note.size}
        type="number"
        aria-label="Text size"
        min={8}
        max={256}
        defaultValue={note.size}
        onBlur={event => {
          const input = event.currentTarget;
          changeSize(input.valueAsNumber);
          input.value = String(note.size);
        }}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      />
      <button type="button" aria-label="Increase text size" disabled={note.size >= 256} onClick={() => changeSize(note.size + 2)}><Plus /></button>
      <span className={styles.divider} />
      <button type="button" aria-label="Bold" aria-pressed={note.bold} onClick={() => onChange({ bold: !note.bold })}><Bold /></button>
      <button type="button" aria-label="Italic" aria-pressed={note.italic} onClick={() => onChange({ italic: !note.italic })}><Italic /></button>
      <span className={styles.divider} />
      {([{ align: 'left', Icon: AlignLeft }, { align: 'center', Icon: AlignCenter }, { align: 'right', Icon: AlignRight }] as const).map(({ align, Icon }) => (
        <button key={align} type="button" aria-label={`Align ${align}`} aria-pressed={note.align === align} onClick={() => { if (note.align !== align) onChange({ align }); }}><Icon /></button>
      ))}
      <span className={styles.divider} />
      <button type="button" aria-label="Edit text" onClick={onEdit}><Pencil /></button>
    </div>
  );
}
