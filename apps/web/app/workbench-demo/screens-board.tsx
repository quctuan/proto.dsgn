'use client';

import { Check, ChevronDown, CircleCheck, Copy, ExternalLink, Folder, Hand, Layers, MessageCircle, Minus, Monitor, MousePointer2, Plus, Redo2, RotateCw, ScanLine, Smartphone, Square, Tablet, Type, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import { renderScreen, screenNames, type Files, type Screen } from './fixture';
import { Button } from './arc/button';
import { CanvasText, TextControls, type CanvasNote } from './canvas-text';
import { FigmaMark } from './figma-mark';
import { prepareFigmaFrame } from './figma-export';
import { SharedLayoutBg } from './shared-layout-bg';
import styles from './screens-board.module.css';

const screens = ['home', 'guide'] as const;
const presets = [
  { label: 'Responsive', w: 900, h: 600, icon: Monitor },
  { label: 'Tablet', w: 768, h: 1024, icon: Tablet },
  { label: 'iPad 13″', w: 1024, h: 1366, icon: Tablet },
  { label: 'iPad 11″', w: 834, h: 1210, icon: Tablet },
  { label: 'Mobile', w: 375, h: 667, icon: Smartphone },
  { label: 'iPhone 16', w: 393, h: 852, icon: Smartphone },
  { label: 'iPhone 17 / 17 Pro', w: 402, h: 874, icon: Smartphone },
  { label: 'Android Compact', w: 412, h: 917, icon: Smartphone },
] as const;

type Tool = 'select' | 'pan' | 'text' | 'section' | 'comment';
type Point = { x: number; y: number };
type Box = Point & { width: number; height: number };
type Pin = Point & { id: number; screen: Screen; body: string; viewport?: Point };
type Draft = { kind: 'text'; point: Point } | { kind: 'section'; box: Box } | { kind: 'comment'; screen: Screen; point: Point; viewport: Point };
type Board = { presets: Record<Screen, number>; notes: CanvasNote[]; sections: (Box & { name: string })[] };
const sectionBox = (start: Point, end: Point): Box => ({
  x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
  width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y),
});
const shortcuts: Record<string, string> = { Select: 'V', Pan: 'H / Space', Text: 'T', Section: 'S', Comment: 'C' };
const initialBoard: Board = { presets: { home: 0, guide: 0 }, notes: [], sections: [] };
const size = (board: Board, key: Screen) => presets[board.presets[key]] ?? presets[0];
const clamp = (value: number) => Math.min(2, Math.max(.04, value));

type Props = {
  files: Files;
  revision: number;
  screen: Screen;
  onSelect: (screen: Screen) => void;
  onPreview: (screen: Screen) => void;
  onComment: (screen: Screen, point: Point, viewport: Point, text: string) => void;
  pins: Pin[];
  activePin: number | null;
  onOpenPin: (id: number) => void;
};

function ToolButton({ label, children, pressed, disabled, onClick }: { label: string; children: ReactNode; pressed?: boolean; disabled?: boolean; onClick: () => void }) {
  return <Button type="button" size="sm" variant="ghost" className={styles.tool} aria-label={label} title={shortcuts[label] ? `${label} (${shortcuts[label]})` : label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>{children}</Button>;
}

export function ScreensBoard({ files, revision, screen, onSelect, onPreview, onComment, pins, activePin, onOpenPin }: Props) {
  const [history, setHistory] = useState({ past: [] as Board[], board: initialBoard, future: [] as Board[] });
  const { board } = history;
  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<Screen | null>(screen);
  const [activeNote, setActiveNote] = useState<number | null>(null);
  const [editingNote, setEditingNote] = useState<number | null>(null);
  const nextNoteId = useRef(1);
  const [layers, setLayers] = useState(false);
  const [deviceMenu, setDeviceMenu] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [manualZoom, setManualZoom] = useState<number | null>(null);
  const [bounds, setBounds] = useState({ w: 820, h: 560 });
  const [refresh, setRefresh] = useState({ home: 0, guide: 0 });
  const [heldSpace, setHeldSpace] = useState(false);
  const [draggingPan, setDraggingPan] = useState(false);
  const [sketch, setSketch] = useState<Box | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [composerPosition, setComposerPosition] = useState<Point | null>(null);
  const [text, setText] = useState('');
  const [exporting, setExporting] = useState<Screen | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [copied, setCopied] = useState(false);
  const [exportStatus, setExportStatus] = useState<'preparing' | 'ready' | 'failed'>('preparing');
  const exportRequest = useRef<ReturnType<typeof prepareFigmaFrame> | null>(null);
  const copying = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const frameRefs = useRef<Partial<Record<Screen, HTMLIFrameElement | null>>>({});
  const deviceTrigger = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ start: Point; pan: Point } | { start: Point; section: true } | null>(null);
  const suppressClick = useRef(false);
  const effectiveTool = heldSpace || draggingPan ? 'pan' : tool;
  const focusCanvas = () => canvas.current?.focus({ preventScroll: true });
  const rowWidth = screens.reduce((total, key) => total + size(board, key).w, 0);
  const maxHeight = Math.max(...screens.map(key => size(board, key).h));
  const fit = clamp(Math.min((bounds.w - 110) / rowWidth, (bounds.h - 181) / maxHeight, .62));
  const zoom = manualZoom ?? fit;

  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0 && entry.contentRect.height > 0) {
        setBounds({ w: node.clientWidth, h: node.clientHeight });
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        setManualZoom(previous => clamp((previous ?? fit) * Math.exp(-event.deltaY * .006)));
      } else {
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.h : 1;
        setPan(previous => ({ x: previous.x - event.deltaX * unit, y: previous.y - event.deltaY * unit }));
      }
    }
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [fit, bounds.h]);

  useEffect(() => {
    function release() { setHeldSpace(false); }
    function press(event: KeyboardEvent) {
      if (event.code !== 'Space' || !(root.current?.contains(document.activeElement) || canvas.current?.matches(':hover'))) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, dialog, summary') || target.matches('button:focus-visible, a:focus-visible'))) return;
      event.preventDefault();
      setHeldSpace(true);
    }
    function keyup(event: KeyboardEvent) { if (event.code === 'Space') release(); }
    window.addEventListener('keydown', press);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
    return () => {
      window.removeEventListener('keydown', press);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
    };
  }, []);

  function worldPoint(event: { clientX: number; clientY: number }): Point {
    const rect = group.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom };
  }

  function beginDraft(next: Draft, clientX: number, clientY: number) {
    const rect = canvas.current!.getBoundingClientRect();
    setText('');
    setDraft(next);
    setComposerPosition({
      x: Math.max(8, Math.min(clientX - rect.left + 10, rect.width - 294)),
      y: Math.max(8, Math.min(clientY - rect.top + 12, rect.height - 72)),
    });
  }

  function markFrame(event: React.MouseEvent<HTMLButtonElement>, key: Screen) {
    if (effectiveTool !== 'comment') return;
    const rect = event.currentTarget.getBoundingClientRect();
    const viewport = event.detail
      ? { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
      : { x: .5, y: .5 };
    const { w, h } = size(board, key);
    beginDraft({ kind: 'comment', screen: key, point: { x: viewport.x * w, y: viewport.y * h }, viewport },
      rect.left + viewport.x * rect.width, rect.top + viewport.y * rect.height);
  }

  function fitBoard() {
    setManualZoom(null);
    setPan({ x: 0, y: 0 });

  }

  function update(edit: (current: Board) => Board) {
    setHistory(current => ({ past: [...current.past, current.board], board: edit(current.board), future: [] }));
  }

  function undo() {
    setHistory(current => {
      const previous = current.past.at(-1);
      return previous ? { board: previous, past: current.past.slice(0, -1), future: [current.board, ...current.future] } : current;
    });
  }

  function redo() {
    setHistory(current => {
      const [next, ...future] = current.future;
      return next ? { board: next, past: [...current.past, current.board], future } : current;
    });
  }

  function chooseTool(next: Tool) {
    setTool(next);
    setActiveNote(null);
    setEditingNote(null);
    setText('');
    setDraft(null);
    setSketch(null);
    setDeviceMenu(false);
  }

  function selectFrame(key: Screen) {
    setSelected(key);
    setActiveNote(null);
    setEditingNote(null);
    onSelect(key);
    setDeviceMenu(false);
  }

  function changeNote(id: number, patch: Partial<CanvasNote>) {
    update(current => ({ ...current, notes: current.notes.map(note => note.id === id ? { ...note, ...patch } : note) }));
  }

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function prepareExport(key: Screen) {
    const frame = frameRefs.current[key];
    const { w, h } = size(board, key);
    setCopyStatus('');
    setCopied(false);
    setExportStatus('preparing');
    const request = frame
      ? prepareFigmaFrame(frame, { revision, name: screenNames[key], width: w, height: h })
      : Promise.reject(new Error('Screen is still loading.'));
    exportRequest.current = request;
    void request.then(() => {
      if (exportRequest.current === request) setExportStatus('ready');
    }, () => {
      if (exportRequest.current === request) {
        setExportStatus('failed');
        setCopyStatus('Could not prepare this screen. Try again.');
      }
    });
  }

  function openExport() {
    if (!selected) return;
    setExporting(selected);
    dialog.current?.showModal();
    prepareExport(selected);
  }

  async function copyFrame() {
    if (!exporting || !exportRequest.current || copying.current || copied) return;
    if (exportStatus === 'failed') {
      prepareExport(exporting);
      return;
    }
    const request = exportRequest.current;
    copying.current = true;
    try {
      // Defer the HTML blob, not the write, to retain browser click activation.
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': request })]);
      if (exportRequest.current === request) {
        setCopyStatus('');
        setCopied(true);
      }
    } catch {
      if (exportRequest.current === request) setCopyStatus('Could not copy. Check clipboard permissions and try again.');
    } finally {
      copying.current = false;
    }
  }

  const selectedNote = board.notes.find(note => note.id === activeNote);
  const selectionSize = selected ? size(board, selected) : null;
  const labels = { text: 'Note text', section: 'Section name', comment: 'Comment' };
  function handleCanvasClick(event: React.MouseEvent<HTMLDivElement>) {
    if (suppressClick.current || effectiveTool === 'pan' || event.target instanceof Element && event.target.closest('button, form, textarea')) return;
    focusCanvas();
    if (effectiveTool === 'text') {
      beginDraft({ kind: 'text', point: worldPoint(event) }, event.clientX, event.clientY);
    } else if (effectiveTool === 'select') {
      setSelected(null);
      setActiveNote(null);
      setEditingNote(null);
      setDeviceMenu(false);
    }
  }

  function finishDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture) return;
    if ('section' in gesture) {
      const box = sectionBox(gesture.start, worldPoint(event));
      if (box.width * zoom >= 12 && box.height * zoom >= 12) {
        beginDraft({ kind: 'section', box }, event.clientX, event.clientY);
      }
    }
    drag.current = null;
    setSketch(null);
    setDraggingPan(false);
  }

  return <div ref={root} className={styles.root} onKeyDown={event => {
    if (event.key === 'Escape' && draft) {
      event.preventDefault();
      chooseTool('select');
      focusCanvas();
      return;
    }
    if ((event.target as HTMLElement).closest('input, textarea, dialog, select, [contenteditable]')) return;
    if (event.key === 'Escape') chooseTool('select');
    const key = event.key.toLowerCase();
    if (!event.metaKey && !event.ctrlKey && !event.altKey) {
      const tools: Partial<Record<string, Tool>> = { v: 'select', h: 'pan', t: 'text', s: 'section', c: 'comment' };
      const next = tools[key];
      if (next) chooseTool(next);
    }
    if (event.code === 'Digit1' && event.shiftKey) { event.preventDefault(); fitBoard(); }
    if ((event.metaKey || event.ctrlKey) && key === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    }
  }}>
    <div className={styles.canvas} ref={canvas} data-tool={effectiveTool} data-dragging={draggingPan} tabIndex={0} aria-label="Screens canvas"
      onKeyDown={event => {
        if (event.target !== event.currentTarget || event.key !== 'Enter') return;
        const rect = canvas.current!.getBoundingClientRect();
        const clientX = rect.left + rect.width / 2;
        const clientY = rect.top + rect.height / 2;
        const point = worldPoint({ clientX, clientY });
        if (tool === 'text') beginDraft({ kind: 'text', point }, clientX, clientY);
        if (tool === 'section') beginDraft({ kind: 'section', box: { ...point, width: 320 / zoom, height: 160 / zoom } }, clientX, clientY);
      }}
      onClick={handleCanvasClick}
      onPointerDown={event => {
        suppressClick.current = false;
        if (event.button !== 0 || (event.target as Element).closest('form, [data-canvas-control]') || (effectiveTool !== 'pan' && effectiveTool !== 'section')) return;
        event.preventDefault();
        focusCanvas();
        suppressClick.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = effectiveTool === 'pan'
          ? { start: { x: event.clientX, y: event.clientY }, pan }
          : { start: worldPoint(event), section: true };
        if (effectiveTool === 'pan') setDraggingPan(true);
      }}
      onPointerMove={event => {
        const gesture = drag.current;
        if (!gesture) return;
        if ('section' in gesture) setSketch(sectionBox(gesture.start, worldPoint(event)));
        else setPan({ x: gesture.pan.x + event.clientX - gesture.start.x, y: gesture.pan.y + event.clientY - gesture.start.y });
      }}
      onPointerUp={finishDrag}
      onLostPointerCapture={() => { drag.current = null; setSketch(null); setDraggingPan(false); }}>
      <div className={styles.world}>
        <div ref={group} className={styles.group} aria-label="Field guide flow" style={{ translate: `${pan.x}px ${pan.y}px` }}>
          {[...board.sections, ...(draft?.kind === 'section' ? [{ ...draft.box, name: '' }] : []), ...(sketch ? [{ ...sketch, name: '' }] : [])].map((section, index) => (
            <div className={styles.sectionBox} key={index} style={{ left: section.x * zoom, top: section.y * zoom, width: section.width * zoom, height: section.height * zoom }}>
              {section.name && <span>{section.name}</span>}
            </div>
          ))}
          <div className={styles.groupTitle}><Folder size={14} /> Field guide <span>2 screens</span></div>
          <div className={styles.frames}>
            {screens.map(key => {
              const { w, h, label } = size(board, key);
              const active = selected === key;
              return <article key={key} className={styles.frame} style={{ width: w * zoom }} data-selected={active}>
                <header className={styles.frameHeader}>
                  <button className={styles.frameTitle} onClick={() => selectFrame(key)} aria-pressed={active}>{screenNames[key]}</button>
                  <div className={styles.frameActions} data-canvas-control>
                    <ToolButton label={`Refresh ${screenNames[key]}`} onClick={() => setRefresh(previous => ({ ...previous, [key]: previous[key] + 1 }))}><RotateCw /></ToolButton>
                  </div>
                </header>
                <div className={styles.frameBody} style={{ height: h * zoom }}>
                  <iframe key={refresh[key]} title={screenNames[key]} ref={node => { frameRefs.current[key] = node; }} tabIndex={-1} sandbox="allow-same-origin" srcDoc={renderScreen(files, key)} style={{ width: w, height: h, transform: `scale(${zoom})` }} />
                  <button type="button" className={styles.frameOverlay} aria-label={tool === 'comment' ? `Comment on ${screenNames[key]}` : `Select ${screenNames[key]} frame`} aria-pressed={tool === 'select' ? active : undefined}
                    onClick={event => {
                      if ((suppressClick.current && event.detail > 0) || effectiveTool === 'pan') return;
                      if (effectiveTool === 'text') {
                        const rect = event.currentTarget.getBoundingClientRect();
                        const location = event.detail ? event : { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
                        beginDraft({ kind: 'text', point: worldPoint(location) }, location.clientX, location.clientY);
                        return;
                      }
                      selectFrame(key);
                      markFrame(event, key);
                    }} onDoubleClick={() => { if (effectiveTool === 'select') onPreview(key); }} />
                  {pins.filter(pin => pin.screen === key).map(pin => <button key={pin.id} type="button" data-canvas-control className={styles.pin} aria-pressed={activePin === pin.id}
                    style={{ left: `${(pin.viewport?.x ?? Math.min(pin.x / w, 1)) * 100}%`, top: `${(pin.viewport?.y ?? Math.min(pin.y / h, 1)) * 100}%` }}
                    aria-label={`Open comment: ${pin.body}`} title={pin.body} onClick={() => { selectFrame(key); onOpenPin(pin.id); }}><MessageCircle size={13} /></button>)}
                  {draft?.kind === 'comment' && draft.screen === key && <span className={styles.pin} data-draft style={{ left: `${draft.viewport.x * 100}%`, top: `${draft.viewport.y * 100}%` }}><MessageCircle size={13} /></span>}
                  {active && <span aria-hidden className={styles.handles}><i /><i /><i /><i /></span>}
                </div>
                <div className={styles.frameMeta}>{label}<span>{w} × {h}</span></div>
              </article>;
            })}
          </div>
          {board.notes.map(note => <CanvasText
            key={note.id}
            note={note}
            zoom={zoom}
            selected={note.id === activeNote}
            enabled={effectiveTool === 'select'}
            editing={note.id === editingNote}
            onSelect={() => { setActiveNote(note.id); setSelected(null); setDeviceMenu(false); }}
            onEdit={() => setEditingNote(note.id)}
            onEditEnd={() => setEditingNote(null)}
            onChange={patch => changeNote(note.id, patch)}
          />)}
        </div>
      </div>
    </div>
    <div className={styles.layersDock}>
      <ToolButton label="Toggle layers" pressed={layers} onClick={() => setLayers(!layers)}><Layers /></ToolButton>
      {layers && <aside className={styles.layers} aria-label="Layers"><strong>Layers</strong><div><Folder size={14} /> Field guide</div>{screens.map(key => <button key={key} aria-current={key === selected} onClick={() => { chooseTool('select'); selectFrame(key); }}><Square size={13} />{screenNames[key]}</button>)}</aside>}
    </div>
    <div className={styles.bottom}>
      {selectedNote && effectiveTool === 'select' && <TextControls
        note={selectedNote}
        onChange={patch => changeNote(selectedNote.id, patch)}
        onEdit={() => setEditingNote(selectedNote.id)}
      />}
      {selectionSize && effectiveTool === 'select' && <div className={styles.selectedTools} aria-label="Selected frame actions" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDeviceMenu(false); }} onKeyDown={event => {
        if (event.key === 'Escape' && deviceMenu) { event.stopPropagation(); setDeviceMenu(false); deviceTrigger.current?.focus(); }
      }}>
        <Button ref={deviceTrigger} size="sm" variant="ghost" className={styles.deviceButton} onClick={() => setDeviceMenu(!deviceMenu)} aria-expanded={deviceMenu} aria-controls="frame-device-options" aria-label="Frame device"><selectionSize.icon size={16} />{selectionSize.label}<ChevronDown size={13} /></Button>
        <ToolButton label="Copy to Figma" onClick={openExport}><FigmaMark /></ToolButton>
        {deviceMenu && <SharedLayoutBg id="frame-device-options" className={styles.deviceMenu} label="Frame viewport options">{presets.map((preset, index) => <button key={preset.label} aria-pressed={preset === selectionSize} onClick={() => {
          if (selected && preset !== selectionSize) update(current => ({ ...current, presets: { ...current.presets, [selected]: index } }));
          setDeviceMenu(false);
          deviceTrigger.current?.focus();
        }}><preset.icon size={16} /><span>{preset.label}</span><small>{index !== 0 && `${preset.w} × ${preset.h}`}</small><span className={styles.check}>{preset === selectionSize && <Check size={15} />}</span></button>)}</SharedLayoutBg>}
      </div>}
      <div className={styles.toolbar} role="group" aria-label="Canvas tools">
        {([{ id: 'select', name: 'Select', Icon: MousePointer2 }, { id: 'pan', name: 'Pan', Icon: Hand }, { id: 'text', name: 'Text', Icon: Type }, { id: 'section', name: 'Section', Icon: Square }, { id: 'comment', name: 'Comment', Icon: MessageCircle }] as const).map(({ id, name, Icon }) => <ToolButton key={id} label={name} pressed={effectiveTool === id} onClick={() => { chooseTool(id); focusCanvas(); }}><Icon /></ToolButton>)}
        <span className={styles.divider} />
        <ToolButton label="Undo" disabled={!history.past.length} onClick={undo}><Undo2 /></ToolButton>
        <ToolButton label="Redo" disabled={!history.future.length} onClick={redo}><Redo2 /></ToolButton>
      </div>
      {!draft && tool === 'text' && <span className={styles.hint} role="status">Click to add text</span>}
      {!draft && tool === 'section' && <span className={styles.hint} role="status">Drag to draw a section</span>}
      {!draft && tool === 'comment' && <span className={styles.hint} role="status">Click on a screen to leave a comment</span>}
    </div>
    {draft && composerPosition && <form className={styles.addForm} style={{ left: composerPosition.x, top: composerPosition.y }} onSubmit={event => {
      event.preventDefault();
      const value = text.trim();
      if (!value) return;
      let newNoteId: number | null = null;
      if (draft.kind === 'text') {
        const note: CanvasNote = { ...draft.point, id: nextNoteId.current++, text: value, size: 32, bold: false, italic: false, align: 'left' };
        newNoteId = note.id;
        update(current => ({ ...current, notes: [...current.notes, note] }));
      }
      if (draft.kind === 'section') update(current => ({ ...current, sections: [...current.sections, { ...draft.box, name: value }] }));
      if (draft.kind === 'comment') onComment(draft.screen, draft.point, draft.viewport, value);
      chooseTool('select');
      if (newNoteId !== null) { setActiveNote(newNoteId); setSelected(null); }
      focusCanvas();
    }}>
      <input key={draft.kind} aria-label={labels[draft.kind]} placeholder={labels[draft.kind]} autoFocus value={text} onChange={event => setText(event.target.value)} maxLength={240} />
      <button type="submit" disabled={!text.trim()}>{draft.kind === 'comment' ? 'Post' : 'Add'}</button>
      <ToolButton label="Cancel" onClick={() => { chooseTool('select'); focusCanvas(); }}><X /></ToolButton>
    </form>}
    <div className={styles.fullscreen}><ToolButton label="Toggle fullscreen canvas" onClick={() => {
      if (document.fullscreenElement === root.current) void document.exitFullscreen();
      else void root.current?.requestFullscreen?.().catch(() => undefined);
    }}><ExternalLink /></ToolButton></div>
    <div className={styles.zoom} role="group" aria-label="Zoom controls">
      <ToolButton label="Zoom out" onClick={() => setManualZoom(clamp(zoom / 1.2))}><Minus /></ToolButton><details className={styles.zoomPicker}><summary aria-label="Zoom options">{Math.round(zoom * 100)}%</summary><div>
        <button onClick={event => { fitBoard(); event.currentTarget.closest('details')?.removeAttribute('open'); }}>Fit screens</button>
        <button onClick={event => { setManualZoom(1); event.currentTarget.closest('details')?.removeAttribute('open'); }}>100%</button>
      </div></details>
      <ToolButton label="Zoom in" onClick={() => setManualZoom(clamp(zoom * 1.2))}><Plus /></ToolButton>
      <ToolButton label="Fit screens" onClick={fitBoard}><ScanLine /></ToolButton>
    </div>
    <dialog ref={dialog} className={styles.exportDialog} aria-labelledby="atlas-export-title" onClose={() => { exportRequest.current = null; setCopied(false); }}>
      <header><FigmaMark size={19} /><h2 id="atlas-export-title">Export to Figma</h2><form method="dialog"><button aria-label="Close export"><X size={17} /></button></form></header>
      <ol>
        <li><span className={styles.exportStep}>1</span><div><strong>Copy design data</strong><p>{exporting ? screenNames[exporting] : ''} · Editable layers</p></div><Button type="button" size="sm" className={styles.exportAction} data-copied={copied} aria-label={copied ? 'Copied!' : exportStatus === 'failed' ? 'Retry' : 'Copy'} aria-disabled={copied || undefined} onClick={() => void copyFrame()}>
          {copied ? <><CircleCheck size={15} /> Copied!</> : <><Copy size={14} />{exportStatus === 'failed' ? 'Retry' : 'Copy'}</>}
        </Button></li>
        <li><span className={styles.exportStep}>2</span><div><strong>Paste in Figma</strong><p>Press ⌘V or Ctrl+V in a design file.</p></div><a href="https://www.figma.com/files" target="_blank" rel="noreferrer">Open Figma <ExternalLink size={13} /></a></li>
      </ol>
      <span className={styles.copyAnnouncement} role="status">{copied ? 'Copied editable layers. Paste in Figma.' : ''}</span>
      <p role="status">{copyStatus || (exportStatus === 'preparing' ? 'Preparing layers…' : '')}</p>
    </dialog>
  </div>;
}
