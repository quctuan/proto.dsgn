'use client';

import { ArrowUpIcon as ArrowUp } from '@phosphor-icons/react/dist/ssr/ArrowUp';
import { ChatCircleIcon as MessageCircle } from '@phosphor-icons/react/dist/ssr/ChatCircle';
import { XIcon as X } from '@phosphor-icons/react/dist/ssr/X';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { CommentAvatar, ThreadPopup, type CommentActions, type CommentThread } from './comment-thread';
import styles from './screens-board.module.css';

type Point = { x: number; y: number };
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const nudge: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function PreviewComments({ frame, threads, activeId, scrollTop, placing, onCancelPlace, onOpen, onPost, onMove, actions }: {
  frame: RefObject<HTMLIFrameElement>;
  threads: CommentThread[];
  activeId: number | null;
  scrollTop: number;
  placing: boolean;
  onCancelPlace: () => void;
  onOpen: (id: number | null) => void;
  onPost: (position: Point, viewport: Point, text: string) => void;
  onMove: (id: number, viewport: Point) => void;
  actions: CommentActions;
}) {
  const root = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLElement>(null);
  const gesture = useRef<{ start: Point; anchor: Point; moved: boolean } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0, documentHeight: 0 });
  const [draft, setDraft] = useState<Point | null>(null);
  const [text, setText] = useState('');
  const [moving, setMoving] = useState<{ id: number; point: Point } | null>(null);
  const [threadSize, setThreadSize] = useState({ width: 326, height: 210 });
  const active = !moving && threads.find(item => item.id === activeId);

  useLayoutEffect(() => {
    const surface = root.current;
    const preview = frame.current;
    if (!surface || !preview) return;
    const observer = new ResizeObserver(measure);
    let body = preview.contentDocument?.body;
    function measure() {
      if (!surface || !preview) return;
      const width = surface.clientWidth;
      const height = surface.clientHeight;
      const documentHeight = Math.max(height, preview.contentDocument?.documentElement.scrollHeight ?? 0);
      setSize(current => current.width === width && current.height === height && current.documentHeight === documentHeight
        ? current : { width, height, documentHeight });
    }
    function loaded() {
      if (body) observer.unobserve(body);
      body = preview?.contentDocument?.body;
      if (body) observer.observe(body);
      measure();
    }
    observer.observe(surface);
    if (body) observer.observe(body);
    measure();
    preview.addEventListener('load', loaded);
    return () => { observer.disconnect(); preview.removeEventListener('load', loaded); };
  }, [frame]);

  useLayoutEffect(() => {
    const card = popup.current;
    if (!card) return;
    const measure = () => setThreadSize({ width: card.offsetWidth, height: card.offsetHeight });
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(card);
    return () => observer.disconnect();
  }, [active && active.id]);

  function position(thread: CommentThread): Point {
    return thread.viewport ? { x: thread.viewport.x * size.width, y: thread.viewport.y * size.documentHeight } : thread;
  }

  function relative(point: Point): Point {
    return { x: clamp(point.x / Math.max(1, size.width), 0, 1), y: clamp(point.y / Math.max(1, size.documentHeight), 0, 1) };
  }

  function place(point: Point, width: number, height: number) {
    const y = point.y - scrollTop;
    return {
      x: clamp(point.x + 12 + width > size.width ? point.x - width - 12 : point.x + 12, 8, size.width - width - 8),
      y: clamp(y + 10, 8, size.height - height - 8),
    };
  }

  const draftSize = Math.min(280, Math.max(0, size.width - 16));
  const draftPosition = draft && place(draft, draftSize, 52);
  return <div ref={root} className={styles.previewComments} onKeyDown={event => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    if (!draft && !active && !placing) return;
    event.preventDefault();
    event.stopPropagation();
    setDraft(null);
    onCancelPlace();
    onOpen(null);
  }}>
    {placing && <button type="button" className={styles.commentPlacement} aria-label="Place a comment in Preview"
      onWheel={event => {
        if (!event.ctrlKey && !event.metaKey) {
          const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
          frame.current?.contentWindow?.scrollBy(event.deltaX * unit, event.deltaY * unit);
        }
      }}
      onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        const x = event.detail ? event.clientX - rect.left : rect.width / 2;
        const y = event.detail ? event.clientY - rect.top : rect.height / 2;
        onOpen(null);
        setText('');
        setDraft({ x, y: y + scrollTop });
      }} />}
    {threads.map(thread => {
      const anchor = position(thread);
      const point = moving?.id === thread.id ? moving.point : anchor;
      return <button type="button" key={thread.id} className={styles.pin}
        style={{ left: point.x, top: point.y - scrollTop }} aria-label={'Open comment: ' + thread.body}
        aria-expanded={thread.id === activeId} data-moving={moving?.id === thread.id}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          gesture.current = { start: { x: event.clientX, y: event.clientY }, anchor, moved: false };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const drag = gesture.current;
          if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const dx = event.clientX - drag.start.x, dy = event.clientY - drag.start.y;
          if (!drag.moved && Math.hypot(dx, dy) < 4) return;
          if (!drag.moved) { onOpen(null); setDraft(null); }
          drag.moved = true;
          setMoving({ id: thread.id, point: {
            x: clamp(drag.anchor.x + dx, 0, size.width),
            y: clamp(drag.anchor.y + dy, scrollTop, scrollTop + size.height),
          } });
        }}
        onPointerUp={event => {
          const drag = gesture.current;
          if (!drag?.moved) return;
          onMove(thread.id, relative({
            x: drag.anchor.x + event.clientX - drag.start.x,
            y: clamp(drag.anchor.y + event.clientY - drag.start.y, scrollTop, scrollTop + size.height),
          }));
          setMoving(null);
        }}
        onPointerCancel={() => { gesture.current = null; setMoving(null); }}
        onLostPointerCapture={() => setMoving(null)}
        onKeyDown={event => {
          const offset = nudge[event.key];
          if (!offset || event.metaKey || event.ctrlKey || event.altKey) return;
          event.preventDefault();
          const step = event.shiftKey ? 10 : 1;
          onMove(thread.id, relative({ x: anchor.x + offset[0] * step, y: anchor.y + offset[1] * step }));
        }}
        onClick={event => {
          const dragged = gesture.current?.moved;
          gesture.current = null;
          if (dragged && event.detail) return;
          setDraft(null);
          onOpen(thread.id === activeId ? null : thread.id);
        }}>
        <CommentAvatar /><span className={styles.pinHint}><strong>{thread.body}</strong></span>
      </button>;
    })}
    {active && <ThreadPopup key={active.id} thread={active} actions={actions} popupRef={popup}
      position={place(position(active), threadSize.width, threadSize.height)} onClose={() => onOpen(null)} />}
    {placing && draft && draftPosition && <>
      <span className={styles.pin} data-draft style={{ left: draft.x, top: draft.y - scrollTop }}><MessageCircle size={13} /></span>
      <form className={styles.addForm} data-kind="comment" style={{ left: draftPosition.x, top: draftPosition.y, width: draftSize }}
        onSubmit={event => {
          event.preventDefault();
          if (!text.trim()) return;
          onPost(draft, relative(draft), text.trim());
          setDraft(null);
          setText('');
        }}>
        <input autoFocus aria-label="New comment" placeholder="Add a comment…" maxLength={240} value={text} onChange={event => setText(event.target.value)} />
        <button type="submit" aria-label="Post comment" disabled={!text.trim()}><ArrowUp size={15} /></button>
        <button type="button" aria-label="Cancel comment" onClick={() => { setDraft(null); onCancelPlace(); }}><X size={16} /></button>
      </form>
    </>}
  </div>;
}
