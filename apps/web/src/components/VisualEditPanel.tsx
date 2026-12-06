import type { CustomThemeTokens, DynamicNodeInfo, ElementOid } from '@open-design/tailwind-ast-engine';
import type { HandleValues, GesturePhase } from '../edit-mode/canvas-handles';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  detectProjectSourceKind,
  inspectReactTailwindTarget,
  parseOid,
} from '../edit-mode/react-tailwind-adapter';
import { inspectVisualEditSource } from '../edit-mode/source-patches';
import {
  buildVisualEditSource, isVisualEditAttribute, visualEditCssName, visualEditValueError,
  type VisualEditChange, type VisualEditKey,
} from '../edit-mode/visual-edit';
import type { ManualEditTarget } from '../edit-mode/types';
import { AlignEndHorizontal, AlignEndVertical, AlignCenterHorizontal, AlignCenterVertical,
  AlignStartHorizontal, AlignStartVertical, ArrowDown, ArrowRight, FlipHorizontal2, FlipVertical2, Grid2X2, Layers2 } from 'lucide-react';
import { Icon } from './Icon';
import styles from './VisualEditPanel.module.css';

export interface VisualEditControls {
  leave: () => Promise<boolean>;
  save: () => void;
  undo: (redo: boolean) => void;
  escape: () => void;
  gesture: (id: string, phase: GesturePhase, values: HandleValues) => void;
  inlineText?: (id: string, value: string) => void;
}

type Edits = Record<string, VisualEditChange>;
type InvalidInputs = Record<string, { value: string; error: string }>;
type Field = { key: VisualEditKey; label: string; shortLabel?: string; unit?: 'px' | 'deg'; options?: readonly (readonly [string, string])[] };
const changeId = (target: ManualEditTarget['id'], key: VisualEditKey) => JSON.stringify([target, key]);

const typography: Field[] = [
  { key: 'fontFamily', label: 'Font family' },
  { key: 'fontSize', label: 'Font size', unit: 'px' },
  { key: 'fontWeight', label: 'Weight' },
  { key: 'lineHeight', label: 'Line height' },
  { key: 'letterSpacing', label: 'Letter spacing', unit: 'px' },
  { key: 'fontStyle', label: 'Style', options: [['normal', 'Normal'], ['italic', 'Italic']] },
  { key: 'textDecorationLine', label: 'Decoration', options: [['none', 'None'], ['underline', 'Underline'], ['line-through', 'Strikethrough']] },
  { key: 'textAlign', label: 'Text align', options: [['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['justify', 'Justify']] },
];
const sides = ['Top', 'Right', 'Bottom', 'Left'] as const;
const format = (value: string) => value || 'Default';
const alignment = [['start', 'Start'], ['center', 'Center'], ['end', 'End']] as const;
const distribution: Array<[string, string]> = [
  ['space-between', 'Space between'], ['space-around', 'Space around'], ['space-evenly', 'Space evenly'],
];
const alignmentOptions: NonNullable<Field['options']> = [...alignment, ['stretch', 'Stretch'], ['baseline', 'Baseline']];
const corners = [
  { key: 'borderTopLeftRadius', label: 'Top left', unit: 'px' },
  { key: 'borderTopRightRadius', label: 'Top right', unit: 'px' },
  { key: 'borderBottomRightRadius', label: 'Bottom right', unit: 'px' },
  { key: 'borderBottomLeftRadius', label: 'Bottom left', unit: 'px' },
] satisfies Field[];

function normalizeAlignment(value: string, fallback = 'start') {
  return !value || value === 'normal' || value === 'auto' ? fallback : value.replace(/^(flex|flow)-/, '');
}

export function VisualEditPanel({
  source, fileName, target, ancestry, candidates, busy, readOnly, error, previewError,
  preview, persist, pick, onClose, register, openAI, history, onClearSelection, uploadImage, onEditableTarget,
  onOidRemap, themeTokens,
}: {
  onEditableTarget?: (id: string | null) => void;
  onOidRemap?: (remap: Record<ElementOid, ElementOid>) => void;
  themeTokens?: CustomThemeTokens;
  source: string | null;
  fileName: string;
  target: ManualEditTarget | null;
  ancestry: ManualEditTarget[];
  candidates: ManualEditTarget[];
  busy: boolean;
  readOnly: boolean;
  error: string | null;
  previewError: string;
  preview: (changes: VisualEditChange[]) => void;
  persist: (base: string, next: string) => Promise<boolean>;
  pick: (id: string, hover?: boolean) => void;
  onClose: () => void;
  register: (controls: VisualEditControls | null) => void;
  openAI?: (prompt: string) => void;
  history: { undo: boolean; redo: boolean; run: (redo: boolean) => void };
  onClearSelection: () => void;
  uploadImage?: (file: File) => Promise<string | null>;
}) {
  const [edits, setEdits] = useState<Edits>({});
  const [live, setLive] = useState<{id:string; values:HandleValues} | null>(null);
  const [invalid, setInvalid] = useState<InvalidInputs>({});
  const [base, setBase] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [status, setStatus] = useState('');
  const [localError, setLocalError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showChanges, setShowChanges] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [pending, setPending] = useState<{ resolve: (allow: boolean) => void } | null>(null);
  const actions = useRef<{ undo: Edits[]; redo: Edits[]; group?: string }>({ undo: [], redo: [] });
  const controlsRef = useRef<VisualEditControls | null>(null);
  const savingRef = useRef(false);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const targetIdRef = useRef(target?.id);
  targetIdRef.current = target?.id;
  const changes = useMemo(() => Object.values(edits), [edits]);
  const dirty = changes.length > 0 || Object.keys(invalid).length > 0;
  const conflict = dirty && base !== null && source !== base;
  const editSource = dirty ? base ?? source : source;
  const isReactTailwind = useMemo(
    () =>
      detectProjectSourceKind(fileName, source ?? undefined) === 'react-tailwind' ||
      Boolean(target?.id && parseOid(target.id)),
    [fileName, source, target?.id],
  );
  const original = useMemo(() => {
    if (!target || editSource == null) return null;
    if (isReactTailwind) return inspectReactTailwindTarget(editSource, target.id);
    return inspectVisualEditSource(editSource, target);
  }, [editSource, isReactTailwind, target?.id, target?.tagName]);
  const dynamicInfo: DynamicNodeInfo | null =
    original && 'dynamicInfo' in original ? (original.dynamicInfo as DynamicNodeInfo) : null;
  const locked = readOnly || !original || conflict || (dynamicInfo !== null && !dynamicInfo.canDirectEditStyle);
  const disabled = busy || saving || uploading || compare;
  const blocked = disabled || conflict || Boolean(previewError) || Object.keys(invalid).length > 0;
  const editableId = locked || disabled || previewError ? null : target?.id ?? null;
  useEffect(() => {
    onEditableTarget?.(editableId);
    return () => onEditableTarget?.(null);
  }, [editableId, onEditableTarget]);
  const previewRef = useRef(preview);
  previewRef.current = preview;

  useEffect(() => {
    previewRef.current(compare || conflict ? [] : changes);
  }, [changes, compare, conflict]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    setPickerOpen(false);
    actions.current.group = undefined;
  }, [target?.id]);
  useEffect(() => {
    register({
      leave: () => controlsRef.current?.leave() ?? Promise.resolve(true),
      save: () => controlsRef.current?.save(),
      undo: (redo) => controlsRef.current?.undo(redo),
      escape: () => controlsRef.current?.escape(),
      gesture: (id, phase, values) => controlsRef.current?.gesture(id, phase, values),
      inlineText: (id, value) => controlsRef.current?.inlineText?.(id, value),
    });
    return () => register(null);
  }, [register]);

  function commit(next: Edits, group?: string) {
    if (group === undefined || group !== actions.current.group) {
      actions.current.undo.push(edits);
      if (actions.current.undo.length > 100) actions.current.undo.shift();
    }
    actions.current.group = group;
    actions.current.redo = [];
    setEdits(next);
    if (!dirty) setBase(source);
    setStatus('');
    setLocalError('');
  }

  function values(field: Field) {
    const key = field.key;
    const id = target ? changeId(target.id, key) : '';
    const computed = target?.computedSummary as Partial<Record<VisualEditKey, string>> | undefined;
    const before = key === 'text' ? original?.text ?? ''
      : isVisualEditAttribute(key) ? original?.attributes[key] ?? ''
      : original?.styles[visualEditCssName(key)] ?? '';
    const rendered = computed?.[key] ?? target?.styles[key as keyof ManualEditTarget['styles']] ?? '';
    const liveValue = live && live.id === target?.id ? live.values[key as keyof HandleValues] : undefined;
    return { id, before, rendered, value: liveValue !== undefined ? liveValue + 'px' : invalid[id]?.value ?? edits[id]?.value ?? before };
  }

  function update(fields: Field[], raw: string, clear = false) {
    updateFields(fields.map((field) => ({ field, raw })), clear);
  }

  function updateFields(entries: Array<{ field: Field; raw: string }>, clear = false) {
    if (!target || !original || locked || disabled) return;
    const next = { ...edits };
    const errors = { ...invalid };
    for (const { field, raw } of entries) {
      const value = field.unit && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw.trim())
        ? raw.trim() + field.unit : isVisualEditAttribute(field.key) && !raw.trim() ? '' : raw;
      const { id, before } = values(field);
      const error = !clear && !value && field.unit ? 'Enter a value or clear the override.' : visualEditValueError(field.key, value);
      if (error) errors[id] = { value: raw, error };
      else {
        delete errors[id];
        if (value === before) delete next[id];
        else next[id] = {
          target: { id: target.id, tagName: target.tagName, label: target.label },
          key: field.key, before, value,
          ...(field.key === 'text' && original.textPath ? { textPath: original.textPath } : {}),
        };
      }
    }
    setInvalid(errors);
    if (entries.every(({ field }) => !errors[values(field).id])) {
      commit(next, entries.length === 1 ? changeId(target.id, entries[0]!.field.key) : undefined);
    } else if (!dirty) setBase(source);
  }

  function discard() {
    preview([]);
    setEdits({});
    setInvalid({});
    setCompare(false);
    setBase(null);
    setLocalError('');
    setStatus('');
    setShowChanges(false);
    actions.current = { undo: [], redo: [] };
  }

  async function save(): Promise<boolean> {
    if (!dirty) return true;
    if (readOnly || busy || savingRef.current || uploading || conflict || previewError || Object.keys(invalid).length || base === null) return false;
    const result = buildVisualEditSource(base, changes, {
      fileName,
      ...(themeTokens ? { theme: themeTokens } : {}),
    });
    if (!result.ok) {
      setLocalError(result.error);
      return false;
    }
    savingRef.current = true;
    setSaving(true);
    setLocalError('');
    try {
      if (!(await persist(base, result.source))) return false;
      if (result.oidRemap && onOidRemap) onOidRemap(result.oidRemap);
      discard();
      setStatus('Saved');
      return true;
    } catch {
      setLocalError('Could not save changes. Your draft is still here.');
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function leave(): Promise<boolean> {
    if (savingRef.current || busy || uploading || pending) return Promise.resolve(false);
    if (!dirty) { discard(); return Promise.resolve(true); }
    return new Promise((resolve) => setPending({ resolve }));
  }

  function undo(redo: boolean) {
    if (disabled || readOnly || conflict) return;
    if (Object.keys(invalid).length) { setInvalid({}); return; }
    const stack = redo ? actions.current.redo : actions.current.undo;
    const next = stack.pop();
    if (!next) {
      if (!dirty) history.run(redo);
      return;
    }
    (redo ? actions.current.undo : actions.current.redo).push(edits);
    actions.current.group = undefined;
    setEdits(next);
  }

  function escape() {
    if (pending) { pending.resolve(false); setPending(null); }
    else if (pickerOpen) {
      setPickerOpen(false);
      pick('', true);
      pickerButton.current?.focus();
    } else if (dirty) onClose();
    else onClearSelection();
  }

  controlsRef.current = { leave, save: () => void save(), undo, escape, inlineText(id, value) {
    if (!target || target.id !== id || locked || disabled) return;
    update([{ key: 'text', label: 'Text' }], value);
  }, gesture(id, phase, values) {
    if (phase === 'cancel') { setLive(null); return; }
    if (target?.id !== id || locked || disabled || !values || typeof values !== 'object') return;
    const entries = Object.entries(values);
    if (!entries.length || !entries.every(([key, value]) =>
      ['width','height','paddingLeft','paddingRight','paddingTop','paddingBottom','rowGap','columnGap'].includes(key)
      && Number.isFinite(value) && value >= 0)) return;
    if (phase === 'preview') { setLive({id,values}); return; }
    setLive(null);
    if (phase === 'commit') {
      actions.current.group = undefined;
      updateFields(entries.map(([key,value]) => ({field:{key:key as VisualEditKey,label:key},raw:value+'px'})));
      actions.current.group = undefined;
    }
  } };

  function askAI(field?: string, customPrompt?: string) {
    if (!target || !openAI) return;
    const path = [...ancestry, target].map((item) => item.tagName + (
      item.attributes.id ? '#' + item.attributes.id : ''
    )).join(' > ');
    const promptBody = customPrompt?.trim()
      ? customPrompt.trim()
      : '';
    openAI(`Edit ${field ?? 'the selected element'} in ${fileName}.\nTarget: ${target.label} (${path}; id ${target.id}).\n`
      + `Keep unrelated elements and flow interactions intact. Explain affected files and instances before broad changes.\n\nRequested change: ${promptBody}`);
  }

  function startScrub(field: Field, event: React.PointerEvent<HTMLSpanElement>) {
    if (!field.unit || locked || disabled || event.button !== 0) return;
    const { value, rendered } = values(field);
    const raw = value || rendered;
    const numeric = raw.match(/^(-?\d+(?:\.\d+)?)(px|deg)?$/);
    const startVal = numeric ? Number(numeric[1]) : 0;
    const startX = event.clientX;
    const allowNeg = /^(margin|left|top|letterSpacing|rotate)/.test(field.key);
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const el = event.currentTarget;
    const onMove = (e: PointerEvent) => {
      const step = e.shiftKey ? 10 : 1;
      const delta = Math.round((e.clientX - startX) / 2) * step;
      const next = allowNeg ? startVal + delta : Math.max(0, startVal + delta);
      update([field], String(next));
    };
    const onEnd = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onEnd);
      el.removeEventListener('pointercancel', onEnd);
      actions.current.group = undefined;
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onEnd);
    el.addEventListener('pointercancel', onEnd);
  }

  function fieldRow(field: Field, compact = false) {
    const { id, before, rendered, value } = values(field);
    const changed = edits[id] !== undefined;
    const fallback = original ? rendered : rendered || (field.key === 'text' ? target?.text : '');
    const isColor = ['color', 'backgroundColor', 'borderColor'].includes(field.key);
    const colors = isColor ? Object.entries(target?.colorTokens ?? {}) : [];
    const colorToken = value.match(/^var\((--[\w-]+)\)$/)?.[1];
    const swatchValue = /^#[0-9a-f]{6}$/i.test(value || fallback || '') ? value || fallback : '#000000';
    const options = field.options;
    const onChange = (value: string) => update([field], value);
    const inactive = locked || disabled;
    return <div className={compact ? `${styles.field} ${styles.compactField}` : styles.field} key={field.key}>
      <label>
        <span
          aria-hidden={field.shortLabel ? true : undefined}
          className={field.unit && !inactive ? styles.scrubLabel : undefined}
          title={field.unit && !inactive ? 'Drag horizontally to adjust value (Shift for 10×)' : undefined}
          onPointerDown={field.unit ? (e) => startScrub(field, e) : undefined}
        >
          {field.shortLabel ?? field.label}
        </span>
        <span className={styles.control} data-changed={changed || undefined}>
          {isColor && <input type="color" aria-label={`Pick ${field.label}`} disabled={inactive}
            value={swatchValue} style={{ background: value || fallback || 'transparent' }}
            onChange={(event) => onChange(event.target.value)} />}
          {options ? <select value={value} disabled={inactive} onChange={(event) => onChange(event.target.value)}>
            <option value="">Default{fallback ? ` · ${fallback}` : ''}</option>
            {value && !options.some(([key]) => key === value) && <option>{value}</option>}
            {options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select> : field.key === 'text' ? <textarea rows={2} value={value} disabled={inactive}
            placeholder={fallback} onChange={(event) => onChange(event.target.value)} />
            : <input value={value} disabled={inactive} aria-label={field.shortLabel ? field.label : undefined}
              placeholder={fallback || (field.unit ? `Default · ${field.unit}` : 'Default')}
              aria-invalid={Boolean(invalid[id]) || undefined} onChange={(event) => onChange(event.target.value)}
              onKeyDown={event => {
                if (!field.unit || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
                const raw = value || rendered;
                const numeric = raw.match(/^(-?\d+(?:\.\d+)?)(px|deg)?$/);
                if (!numeric && !(field.unit === 'deg' && raw === 'none')) return;
                event.preventDefault();
                const next = Number(numeric?.[1] ?? 0) + (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1);
                onChange(String(/^(margin|left|top|letterSpacing|rotate)/.test(field.key) ? next : Math.max(0, next)));
              }} />}
        </span>
      </label>
      {colors.length > 0 && <select aria-label={`${field.label} token`} disabled={inactive}
        value={colorToken && colors.some(([name]) => name === colorToken) ? colorToken : ''}
        onChange={(event) => { if (event.target.value) onChange(`var(${event.target.value})`); }}>
        <option value="" disabled>Use a color token</option>
        {colors.map(([name, color]) => <option key={name} value={name}>{name} · {color}</option>)}
      </select>}
      {invalid[id] && <small role="alert" className={styles.error}>{invalid[id].error}</small>}
      {before.startsWith('var(') && <small className={styles.hint}>Token {before}{rendered ? ` · ${rendered}` : ''}{changed && !value.startsWith('var(') ? ' · Local override in draft' : ''}</small>}
      {before && !changed && !inactive && field.key !== 'text' && !isVisualEditAttribute(field.key)
        && <button className={styles.clear} onClick={() => update([field], '', true)} title="Restore the inherited or default value">Clear override</button>}
    </div>;
  }

  function group(title: string, children: ReactNode) {
    return <details className={styles.group} key={title} open>
      <summary>{title}</summary>
      <div className={styles.groupBody}>{children}</div>
    </details>;
  }

  function spacing(label: string, prefix: 'padding' | 'margin' | 'border') {
    const fields: Field[] = sides.map((side) => ({
      key: prefix === 'border' ? `border${side}Width` : `${prefix}${side}`,
      label: `${label} ${side.toLowerCase()}`, unit: 'px',
    }));
    return <div className={styles.spacing}>
      {[[0, 2, 'Vertical'], [3, 1, 'Horizontal']].map(([a, b, axis]) => {
        const pair = [fields[Number(a)]!, fields[Number(b)]!];
        const [one, two] = pair.map(values);
        const same = (one!.value || one!.rendered) === (two!.value || two!.rendered);
        return <label key={axis}>{label} {String(axis).toLowerCase()}
          <input aria-label={`${label} ${axis}`} disabled={locked || disabled}
            value={same ? one!.value : ''} placeholder={same ? one!.value || two!.value || one!.rendered || 'Default' : 'Mixed'}
            onChange={(event) => update(pair, event.target.value)} />
        </label>;
      })}
      <details><summary>Individual sides</summary>{fields.map(field => fieldRow(field))}</details>
    </div>;
  }

  const hasText = !!target && (original?.text != null || target.kind === 'text' || /^(h[1-6]|button|a|p)$/.test(target.tagName));
  const current = (key: VisualEditKey) => {
    const { value, rendered } = values({ key, label: key });
    return value || rendered;
  };
  const display = current('display');
  const flex = /^(inline-)?flex$/.test(display);
  const grid = /^(inline-)?grid$/.test(display);
  const direction = current('flexDirection') || 'row';
  const vertical = direction.startsWith('column');
  const reversed = direction.endsWith('-reverse');
  const horizontalAlign: VisualEditKey = grid ? 'justifyItems' : vertical ? 'alignItems' : 'justifyContent';
  const verticalAlign: VisualEditKey = grid || !vertical ? 'alignItems' : 'justifyContent';
  const horizontalValue = normalizeAlignment(current(horizontalAlign), horizontalAlign === 'justifyContent' ? 'start' : 'stretch');
  const verticalValue = normalizeAlignment(current(verticalAlign), verticalAlign === 'justifyContent' ? 'start' : 'stretch');
  const cornerValues = corners.map(values);
  const radiusValues = cornerValues.map(({ value, rendered }) => value || rendered);
  const equalRadius = radiusValues.every(value => value === radiusValues[0]);
  const parentLayout = /flex|grid/.test(target?.parentDisplay ?? '');
  const position = current('position') || target?.computedSummary?.position || 'static';
  const positioned = /^(absolute|relative|fixed)$/.test(position);
  const canAlign = position === 'absolute' && target?.alignmentFrame;
  const scaleText = current('scale');
  const scaleParts = /^(none|)$/.test(scaleText) ? [1] : scaleText.trim().split(/\s+/).map(part =>
    part.endsWith('%') ? Number(part.slice(0, -1)) / 100 : Number(part));
  const canFlip = scaleParts.length <= 2 && scaleParts.every(Number.isFinite);
  const [scaleX = 1, scaleY = scaleX] = scaleParts;

  function alignInParent(axis: 'x' | 'y', index: number) {
    if (!canAlign) return;
    const horizontal = axis === 'x';
    const offset = horizontal ? 'left' : 'top';
    const opposite = horizontal ? 'right' : 'bottom';
    const dimension = horizontal ? 'width' : 'height';
    const distance = horizontal ? canAlign.width - canAlign.outerWidth : canAlign.height - canAlign.outerHeight;
    const rendered = values({ key: dimension, label: dimension }).rendered;
    if (!Number.isFinite(distance) || !/^\d+(?:\.\d+)?px$/.test(rendered)) return;
    // Free the opposing anchor without shrinking an element stretched by two insets.
    updateFields([
      { field: { key: offset, label: axis.toUpperCase() }, raw: Math.round(distance * index / 2) + 'px' },
      { field: { key: opposite, label: opposite }, raw: 'auto' },
      { field: { key: dimension, label: dimension }, raw: rendered },
    ]);
  }
  const layoutContainer = target && !['img', 'input', 'textarea', 'select', 'canvas', 'svg'].includes(target.tagName);
  const border = target ? values({ key: 'borderStyle', label: 'Style' }) : null;
  const hasBorder = border && (border.value || border.rendered) && (border.value || border.rendered) !== 'none';
  const picks = [...new Map([...(target ? [target] : []), ...candidates, ...ancestry.slice().reverse()]
    .filter((item) => !item.isHidden).map((item) => [item.id, item])).values()];

  return <aside className={styles.panel} aria-label="Visual Edit" data-element-selected={Boolean(target)} onBlurCapture={() => { actions.current.group = undefined; }}
    onKeyDown={(event) => {
      if (event.key === 'Escape') { event.stopPropagation(); escape(); }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void save(); }
    }}>
    <header className={styles.header} onBlur={event => {
      if (pickerOpen && !event.currentTarget.contains(event.relatedTarget)) {
        pick('', true);
        setPickerOpen(false);
      }
    }}>
      <strong>Visual Edit</strong>
      <div className={styles.headerActions}>
        {readOnly && <small>Read only</small>}
        {target && <button type="button" ref={pickerButton} aria-expanded={pickerOpen}
          aria-label="Choose element" title="Choose element (Shift-click on the canvas to select the parent)"
          onClick={() => setPickerOpen(!pickerOpen)}><Layers2 size={16} /></button>}
        <button type="button" title="Close Visual Edit" aria-label="Close Visual Edit" onClick={onClose}><Icon name="close" size={16} /></button>
      </div>
      {target && pickerOpen && <div className={styles.picker} aria-label="Element list" onMouseLeave={() => pick('', true)}>
        {picks.map(item => <button type="button" key={item.id} onMouseEnter={() => pick(item.id, true)} onFocus={() => pick(item.id, true)}
          onClick={() => { setPickerOpen(false); pick(item.id); pickerButton.current?.focus(); }}>
          <code>{item.tagName}</code><span>{item.label}</span>{item.id === target.id && <Icon name="check" size={13} />}
        </button>)}
      </div>}
    </header>
    {target && (
      <nav className={styles.breadcrumb} aria-label="Element hierarchy" onMouseLeave={() => pick('', true)}>
        {[...ancestry, target].map((item, idx, arr) => {
          const isCurrent = idx === arr.length - 1;
          return (
            <span key={item.id} className={styles.breadcrumbItem}>
              {idx > 0 && <span className={styles.breadcrumbSep} aria-hidden="true">›</span>}
              <button
                type="button"
                className={styles.breadcrumbBtn}
                aria-current={isCurrent ? 'location' : undefined}
                title={item.label}
                onMouseEnter={() => pick(item.id, true)}
                onFocus={() => pick(item.id, true)}
                onClick={() => pick(item.id)}
              >
                {item.tagName}
              </button>
            </span>
          );
        })}
      </nav>
    )}
    {target && openAI && !readOnly && (
      <form
        className={styles.promptBar}
        onSubmit={(e) => {
          e.preventDefault();
          if (!aiPrompt.trim()) return;
          askAI(`<${target.tagName}>`, aiPrompt);
          setAiPrompt('');
        }}
      >
        <input
          type="text"
          className={styles.promptInput}
          aria-label={`Ask AI to edit ${target.tagName}`}
          placeholder={`Prompt AI to edit <${target.tagName}>…`}
          value={aiPrompt}
          disabled={saving || uploading}
          onChange={(e) => setAiPrompt(e.target.value)}
        />
        <button type="submit" className={styles.promptSend} disabled={!aiPrompt.trim() || saving || uploading}>
          Ask AI
        </button>
      </form>
    )}
    <div className={styles.body}>
      {!target && <div className={styles.empty}><Icon name="pencil" size={22} /><strong>Select an element to edit</strong><p>Click on the screen. Cmd+Click deep-selects; Shift+Click selects parent; double-click text to edit.</p></div>}
      {target && <>
        {!original && <div className={styles.message}>This element has no unique {isReactTailwind ? 'JSX' : 'HTML'} source. You can inspect it or ask the agent to edit it.</div>}
        {dynamicInfo && (dynamicInfo.inMapLoop || !dynamicInfo.canDirectEditStyle) && (
          <div className={styles.message}>
            <span>{dynamicInfo.reason ?? 'Dynamic element — use AI Edit for complex expressions.'}</span>
            {openAI && !readOnly && <button type="button" onClick={() => void askAI('this dynamic element')}>Edit with AI</button>}
          </div>
        )}
        {hasText ? group('Content', original?.text == null ? <div className={styles.message}>
          <span>{target.text || 'The text is generated or contains nested content.'}</span>
          {openAI && !readOnly && <button onClick={() => void askAI('the label')}>Edit text with AI</button>}
        </div> : fieldRow({ key: 'text', label: 'Text' })) : null}
        {target.tagName === 'a' && group('Link', fieldRow({ key: 'href', label: 'Destination' }))}
        {['input', 'textarea'].includes(target.tagName) && group('Content', fieldRow({ key: 'placeholder', label: 'Placeholder' }))}
        {target.tagName === 'img' && group('Image', <>
          {fieldRow({ key: 'src', label: 'Image URL' })}
          {fieldRow({ key: 'alt', label: 'Alt text' })}
          {uploadImage && <label className={styles.upload}>{uploading ? 'Uploading…' : 'Replace image'}
            <input type="file" accept="image/*" disabled={locked || disabled} onChange={async (event) => {
              const image = event.target.files?.[0];
              event.target.value = '';
              if (!image) return;
              const id = target.id;
              setUploading(true);
              try {
                const url = await uploadImage(image);
                if (!url) setLocalError('Could not upload the image. Try again.');
                else if (targetIdRef.current === id) update([{ key: 'src', label: 'Image URL' }], url);
              } catch {
                setLocalError('Could not upload the image. Try again.');
              } finally { setUploading(false); }
            }} />
          </label>}
        </>)}
        {group('Position', <>
          {canAlign && <div className={styles.positionTools}>
            {([
              { axis: 'x', icons: [AlignStartVertical, AlignCenterVertical, AlignEndVertical], labels: ['left', 'horizontal center', 'right'] },
              { axis: 'y', icons: [AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal], labels: ['top', 'vertical center', 'bottom'] },
            ] as const).map(({ axis, icons, labels }) => <div key={axis} className={styles.icons} role="group"
              aria-label={axis === 'x' ? 'Horizontal position alignment' : 'Vertical position alignment'}>
              {icons.map((Glyph, index) => <button type="button" key={labels[index]} title={`Align ${labels[index]} in parent · preserve current size`}
                aria-label={`Align ${labels[index]} in parent`} disabled={locked || disabled}
                onClick={() => alignInParent(axis, index)}><Glyph size={15} /></button>)}
            </div>)}
          </div>}
          <div className={styles.pair}>
            {positioned ? <>
              {fieldRow({ key: 'left', label: 'X', unit: 'px' }, true)}
              {fieldRow({ key: 'top', label: 'Y', unit: 'px' }, true)}
            </> : <>
              <label className={styles.readout}>X<input readOnly value={Math.round(target.layoutPosition?.x ?? target.rect.x)} title="Position follows the page layout" /></label>
              <label className={styles.readout}>Y<input readOnly value={Math.round(target.layoutPosition?.y ?? target.rect.y)} title="Position follows the page layout" /></label>
            </>}
          </div>
          <div className={styles.pair}>
            {fieldRow({ key: 'rotate', label: 'Rotation', unit: 'deg' }, true)}
            <div className={styles.icons} role="group" aria-label="Flip element">
              <button type="button" title="Flip horizontally" aria-label="Flip horizontally" aria-pressed={scaleX < 0}
                disabled={locked || disabled || !canFlip}
                onClick={() => update([{ key: 'scale', label: 'Scale' }], `${-scaleX} ${scaleY}`)}><FlipHorizontal2 size={15} /></button>
              <button type="button" title="Flip vertically" aria-label="Flip vertically" aria-pressed={scaleY < 0}
                disabled={locked || disabled || !canFlip}
                onClick={() => update([{ key: 'scale', label: 'Scale' }], `${scaleX} ${-scaleY}`)}><FlipVertical2 size={15} /></button>
            </div>
          </div>
          <details><summary>Positioning</summary>
            {fieldRow({ key: 'position', label: 'Mode', options: [['static', 'In flow'], ['relative', 'Relative'], ['absolute', 'Absolute'], ['fixed', 'Fixed'], ['sticky', 'Sticky']] })}
          </details>
        </>)}
        {group('Layout', <>
          <div className={styles.pair}>
          {(['width', 'height'] as const).map((key) => {
            const field: Field = { key, label: key === 'width' ? 'Width' : 'Height', shortLabel: key === 'width' ? 'W' : 'H', unit: 'px' };
            const size = values(field).value;
            const fill = key === 'width' && target.parentDisplay === 'block';
            const mode = size === 'fit-content' ? 'hug' : size === '100%' ? 'fill' : /^\d+(\.\d+)?px$/.test(size) ? 'fixed' : 'source';
            return <div key={key} className={styles.size}>
              {fieldRow(field, true)}
              <select aria-label={`${field.label} sizing mode`} disabled={locked || disabled}
                value={mode} onChange={(event) => {
                  const next = event.target.value;
                  update([field], ({ source: '', fixed: `${target.rect[key]}px`, hug: 'fit-content', fill: '100%' })[next] ?? '', next === 'source');
                }}>
                <option value="source">Source</option><option value="fixed">Fixed</option>
                <option value="hug" disabled={!layoutContainer}>Hug</option>
                <option value="fill" disabled={!fill}>Fill parent</option>
              </select>
            </div>;
          })}
          </div>
          <label className={styles.clip}>
            <input type="checkbox" checked={current('overflow') === 'hidden' || current('overflow') === 'clip'}
              disabled={locked || disabled} onChange={event => update([{ key: 'overflow', label: 'Overflow' }], event.target.checked ? 'hidden' : 'visible')} />
            Clip content
          </label>
          <details><summary>Size and overflow options</summary>
            <small className={styles.hint}>Rendered size {target.rect.width} × {target.rect.height} px</small>
            {fieldRow({ key: 'minWidth', label: 'Min width', unit: 'px' })}
            {fieldRow({ key: 'maxWidth', label: 'Max width', unit: 'px' })}
            {fieldRow({ key: 'minHeight', label: 'Min height', unit: 'px' })}
            {fieldRow({ key: 'maxHeight', label: 'Max height', unit: 'px' })}
            {fieldRow({ key: 'overflow', label: 'Overflow', options: [['visible', 'Visible'], ['hidden', 'Clip content'], ['auto', 'Scroll if needed']] })}
          </details>
          {parentLayout && fieldRow({ key: 'alignSelf', label: 'Align self', options: [['auto', 'From parent'], ...alignmentOptions] })}
          {/grid/.test(target.parentDisplay ?? '') && fieldRow({ key: 'justifySelf', label: 'Justify self', options: [['auto', 'From parent'], ...alignmentOptions] })}
          {layoutContainer && <div className={styles.autoLayout}>
          {flex || grid ? <>
            <span className={styles.subheading}>Auto layout</span>
            <div className={styles.layoutModes} role="group" aria-label="Layout direction">
              {([['row', 'Horizontal', ArrowRight], ['column', 'Vertical', ArrowDown], ['grid', 'Grid', Grid2X2]] as const).map(([mode, label, Glyph]) =>
                <button type="button" key={mode} title={label} aria-label={label} disabled={locked || disabled}
                  aria-pressed={mode === 'grid' ? grid : flex && direction.startsWith(mode)}
                  onClick={() => {
                    if (mode === 'grid') {
                      if (grid) return;
                      updateFields([
                        { field: { key: 'display', label: 'Display' }, raw: 'grid' },
                        { field: { key: 'gridTemplateColumns', label: 'Columns' }, raw: 'repeat(2, minmax(0, 1fr))' },
                      ]);
                    } else {
                      if (flex && direction === mode) return;
                      updateFields([
                        ...(!flex ? [{ field: { key: 'display', label: 'Display' } as Field, raw: 'flex' }] : []),
                        { field: { key: 'flexDirection', label: 'Direction' }, raw: mode },
                      ]);
                    }
                  }}><Glyph size={15} /><span>{label}</span></button>)}
            </div>
            <div className={styles.alignmentRow}>
              <span>{grid ? 'Cell alignment' : 'Alignment'}</span>
              <div className={styles.alignment} role="group" aria-label={grid ? 'Cell alignment' : 'Content alignment'}>
                {alignment.flatMap(([y, yLabel]) => alignment.map(([x, xLabel]) => {
                  const flip = (value: string, axis: VisualEditKey) => reversed && axis === 'justifyContent'
                    ? value === 'start' ? 'end' : value === 'end' ? 'start' : value : value;
                  const horizontal = flip(x, horizontalAlign);
                  const vertical = flip(y, verticalAlign);
                  const label = `${yLabel === 'Start' ? 'Top' : yLabel === 'End' ? 'Bottom' : 'Middle'} ${xLabel === 'Start' ? 'left' : xLabel === 'End' ? 'right' : 'center'}`;
                  return <button type="button" key={label} title={label} aria-label={label} disabled={locked || disabled}
                    aria-pressed={horizontal === horizontalValue && vertical === verticalValue}
                    onClick={() => updateFields([
                      { field: { key: horizontalAlign, label: 'Horizontal alignment' }, raw: horizontalAlign === 'justifyContent' && flex ? 'flex-' + horizontal : horizontal },
                      { field: { key: verticalAlign, label: 'Vertical alignment' }, raw: verticalAlign === 'justifyContent' && flex ? 'flex-' + vertical : vertical },
                    ].map(entry => ({ ...entry, raw: entry.raw === 'flex-center' ? 'center' : entry.raw })))}><span /></button>;
                }))}
              </div>
            </div>

            {(grid || vertical || current('flexWrap') !== 'nowrap') && fieldRow({ key: 'rowGap', label: 'Row gap', unit: 'px' })}
            {(grid || !vertical || current('flexWrap') !== 'nowrap') && fieldRow({ key: 'columnGap', label: 'Column gap', unit: 'px' })}
            <details><summary>{flex ? 'Distribution and wrapping' : 'Grid tracks and placement'}</summary>
            {flex ? <>
              {fieldRow({ key: 'justifyContent', label: 'Distribution', options: [...alignment, ...distribution] })}
              {fieldRow({ key: 'alignItems', label: 'Cross axis', options: alignmentOptions })}
              {fieldRow({ key: 'flexWrap', label: 'Wrap', options: [['nowrap', 'No wrap'], ['wrap', 'Wrap'], ['wrap-reverse', 'Reverse wrap']] })}
            </> : <>
              {fieldRow({ key: 'gridTemplateColumns', label: 'Columns' })}
              {fieldRow({ key: 'gridTemplateRows', label: 'Rows' })}
              {fieldRow({ key: 'gridAutoFlow', label: 'Placement', options: [['row', 'By row'], ['column', 'By column'], ['row dense', 'Fill row gaps'], ['column dense', 'Fill column gaps']] })}
            </>}
            </details>
            <button type="button" className={styles.sectionAction} disabled={locked || disabled}
              onClick={() => update([{ key: 'display', label: 'Display' }], display.startsWith('inline-') ? 'inline-block' : 'block')}>Remove auto layout</button>
          </> : <button type="button" className={styles.sectionAction} disabled={locked || disabled || !/^(block|inline-block|flow-root)$/.test(display)}
            onClick={() => updateFields([
              { field: { key: 'display', label: 'Display' }, raw: display === 'inline-block' ? 'inline-flex' : 'flex' },
              { field: { key: 'flexDirection', label: 'Direction' }, raw: 'column' },
            ])}>+ Add auto layout</button>}
          </div>}
        </>)}
        {group('Spacing', <>{spacing('Padding', 'padding')}{spacing('Margin', 'margin')}</>)}
        {group('Appearance', <>
          <div className={styles.pair}>
            {fieldRow({ key: 'opacity', label: 'Opacity' }, true)}
            <label className={styles.radius}>Radius
              <input aria-label="Radius" disabled={locked || disabled}
                value={equalRadius ? cornerValues[0]?.value : ''}
                placeholder={equalRadius ? radiusValues[0] || '0px' : 'Mixed'}
                onChange={event => update(corners, event.target.value)} />
            </label>
          </div>
          <details><summary>Individual corners</summary>{corners.map(field => fieldRow(field))}</details>
        </>)}
        {group('Fill', <>
          {fieldRow({ key: 'backgroundColor', label: 'Fill' })}
          {hasText && fieldRow({ key: 'color', label: 'Text color' })}
        </>)}
        {group('Stroke', <>
          {hasBorder || border?.value === 'none' ? <>
            {fieldRow({ key: 'borderStyle', label: 'Border style', options: [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted'], ['none', 'None']] })}
            {fieldRow({ key: 'borderColor', label: 'Border color' })}
            {spacing('Border width', 'border')}
            {hasBorder && <button disabled={locked || disabled} onClick={() => update([{ key: 'borderStyle', label: 'Border style' }], 'none')}>Remove border</button>}
          </> : <button disabled={locked || disabled} onClick={() => update([{ key: 'borderStyle', label: 'Border style' }], 'solid')}>+ Add border</button>}
        </>)}
        {group('Effects', fieldRow({ key: 'boxShadow', label: 'Shadow' }))}
        {hasText && group('Typography', typography.map(field => fieldRow(field)))}
        {openAI && !readOnly && <button className={styles.ai} disabled={saving || uploading} onClick={() => void askAI()}>Edit with AI</button>}
      </>}
    </div>
    <footer className={styles.footer}>
      {(conflict || localError || previewError || error) && <div className={styles.errorWrap} role="alert">
        <p className={styles.error}>
          {conflict ? 'The file changed outside this edit. Rebase your draft onto the latest file or discard.' : localError || previewError || error}
        </p>
        {conflict && source !== null && (
          <button type="button" className={styles.rebaseBtn} onClick={() => setBase(source)}>
            Rebase draft
          </button>
        )}
      </div>}
      {showChanges && dirty && <div className={styles.changes}>
        {changes.map((change) => <div key={changeId(change.target.id, change.key)}>
          <button onClick={() => pick(change.target.id)}>{change.target.label}</button>
          <small>{change.key}: {format(change.before)} → {format(change.value)}</small>
          <button disabled={saving} aria-label={`Revert ${change.key} on ${change.target.label}`} onClick={() => {
            const id = changeId(change.target.id, change.key);
            const next = { ...edits }; delete next[id]; commit(next);
            setInvalid((current) => { const next = { ...current }; delete next[id]; return next; });
          }}>Revert</button>
        </div>)}
      </div>}
      <div className={styles.status}>
        {dirty ? <button onClick={() => setShowChanges(!showChanges)} aria-expanded={showChanges}>
          {new Set(changes.map((change) => change.target.id)).size} edited · Review changes
        </button> : <span role="status">{status || 'No unsaved changes'}</span>}
        {dirty && <button onClick={() => setCompare(!compare)}>{compare ? 'Show draft' : 'Show saved'}</button>}
      </div>
      <div className={styles.actions}>
        <button aria-label="Undo visual edit" disabled={disabled || (!actions.current.undo.length && !history.undo && !Object.keys(invalid).length)} onClick={() => undo(false)}><Icon name="undo" size={15} /></button>
        <button aria-label="Redo visual edit" disabled={disabled || (!actions.current.redo.length && !history.redo)} onClick={() => undo(true)}><Icon name="redo" size={15} /></button>
        <span />
        <button disabled={!dirty || saving || busy} onClick={discard}>Discard</button>
        <button className={styles.primary} disabled={!dirty || blocked || readOnly} onClick={() => void save()}>{saving || busy ? 'Saving…' : 'Save'}</button>
      </div>
    </footer>
    {pending && <div className={styles.backdrop}><div role="dialog" aria-modal="true" aria-label="Unsaved visual edits" className={styles.dialog}>
      <strong>Unsaved visual edits</strong><p>Save this draft before leaving Visual Edit?</p>
      <div className={styles.actions}>
        <button autoFocus onClick={() => { pending.resolve(false); setPending(null); }}>Stay</button>
        <button disabled={saving} onClick={() => { discard(); pending.resolve(true); setPending(null); }}>Discard</button>
        <button className={styles.primary} disabled={blocked || readOnly} onClick={async () => {
          if (await save()) { pending.resolve(true); setPending(null); }
        }}>Save</button>
      </div>
    </div></div>}
  </aside>;
}
