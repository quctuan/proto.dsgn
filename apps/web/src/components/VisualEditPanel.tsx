import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { inspectVisualEditSource } from '../edit-mode/source-patches';
import {
  buildVisualEditSource, isVisualEditAttribute, visualEditCssName, visualEditValueError,
  type VisualEditChange, type VisualEditKey,
} from '../edit-mode/visual-edit';
import type { ManualEditTarget } from '../edit-mode/types';
import { Icon } from './Icon';
import styles from './VisualEditPanel.module.css';

export interface VisualEditControls {
  leave: () => Promise<boolean>;
  save: () => void;
  undo: (redo: boolean) => void;
  escape: () => void;
  resize: (id: string, width: number, height: number) => void;
}

type Edits = Record<string, VisualEditChange>;
type InvalidInputs = Record<string, { value: string; error: string }>;
type Field = { key: VisualEditKey; label: string; unit?: 'px'; options?: Array<[string, string]> };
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
const movement = (label: string) => [['flex-start', 'Start'], ['center', 'Center'], ['flex-end', 'End'], ...(
  label === 'Main axis' ? [['space-between', 'Space between']] : [['stretch', 'Stretch']]
)] as Array<[string, string]>;

export function VisualEditPanel({
  source, fileName, target, ancestry, candidates, busy, readOnly, error, previewError,
  preview, persist, pick, onClose, register, openAI, history, onClearSelection, uploadImage,
}: {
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
  const [invalid, setInvalid] = useState<InvalidInputs>({});
  const [base, setBase] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [status, setStatus] = useState('');
  const [localError, setLocalError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showChanges, setShowChanges] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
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
  const original = useMemo(() => target && editSource != null ? inspectVisualEditSource(editSource, target) : null,
    [editSource, target?.id, target?.tagName]);
  const locked = readOnly || !original || conflict;
  const disabled = busy || saving || uploading || compare;
  const blocked = disabled || conflict || Boolean(previewError) || Object.keys(invalid).length > 0;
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
      resize: (id, width, height) => controlsRef.current?.resize(id, width, height),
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
    return { id, before, rendered, value: invalid[id]?.value ?? edits[id]?.value ?? before };
  }

  function update(fields: Field[], raw: string, clear = false) {
    updateFields(fields.map((field) => ({ field, raw })), clear);
  }

  function updateFields(entries: Array<{ field: Field; raw: string }>, clear = false) {
    if (!target || !original || locked || disabled) return;
    const next = { ...edits };
    const errors = { ...invalid };
    for (const { field, raw } of entries) {
      const value = field.unit === 'px' && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw.trim())
        ? raw.trim() + 'px' : isVisualEditAttribute(field.key) && !raw.trim() ? '' : raw;
      const { id, before } = values(field);
      const error = !clear && !value && field.unit === 'px' ? 'Enter a value or clear the override.' : visualEditValueError(field.key, value);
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
    const result = buildVisualEditSource(base, changes);
    if (!result.ok) {
      setLocalError(result.error);
      return false;
    }
    savingRef.current = true;
    setSaving(true);
    setLocalError('');
    try {
      if (!(await persist(base, result.source))) return false;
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

  controlsRef.current = { leave, save: () => void save(), undo, escape, resize(id, width, height) {
    if (target?.id !== id || !Number.isFinite(width) || !Number.isFinite(height)) return;
    updateFields([
      { field: { key: 'width', label: 'Width', unit: 'px' }, raw: `${Math.max(1, width)}px` },
      { field: { key: 'height', label: 'Height', unit: 'px' }, raw: `${Math.max(1, height)}px` },
    ]);
  } };

  function askAI(field?: string) {
    if (!target || !openAI) return;
    const path = [...ancestry, target].map((item) => item.tagName + (
      item.attributes.id ? '#' + item.attributes.id : ''
    )).join(' > ');
    openAI(`Edit ${field ?? 'the selected element'} in ${fileName}.\nTarget: ${target.label} (${path}; id ${target.id}).\n`
      + 'Keep unrelated elements and flow interactions intact. Explain affected files and instances before broad changes.\n\nRequested change: ');
  }

  function fieldRow(field: Field) {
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
    return <div className={styles.field} key={field.key}>
      <label>
        <span>{field.label}</span>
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
            : <input value={value} disabled={inactive}
              placeholder={fallback || (field.unit === 'px' ? 'Default · px' : 'Default')}
              aria-invalid={Boolean(invalid[id]) || undefined} onChange={(event) => onChange(event.target.value)} />}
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
        const same = one!.value === two!.value && one!.rendered === two!.rendered;
        return <label key={axis}>{label} {String(axis).toLowerCase()}
          <input aria-label={`${label} ${axis}`} disabled={locked || disabled}
            value={same ? one!.value : ''} placeholder={same ? one!.rendered || 'Default' : 'Mixed'}
            onChange={(event) => update(pair, event.target.value)} />
        </label>;
      })}
      <details><summary>Individual sides</summary>{fields.map(fieldRow)}</details>
    </div>;
  }

  const hasText = !!target && (original?.text != null || target.kind === 'text' || /^(h[1-6]|button|a|p)$/.test(target.tagName));
  const display = target ? values({ key: 'display', label: 'Display' }).value || target.computedSummary?.display : '';
  const flex = /^(inline-)?flex$/.test(display ?? '');
  const position = target?.computedSummary?.position;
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
    <header className={styles.header}>
      <div><strong>Visual Edit</strong><small>{fileName}</small></div>
      <button title="Close Visual Edit" aria-label="Close Visual Edit" onClick={onClose}><Icon name="close" size={16} /></button>
    </header>
    {target && <div className={styles.selection}>
      <div className={styles.targetLine}>
        <button type="button" ref={pickerButton} aria-expanded={pickerOpen} onClick={() => setPickerOpen(!pickerOpen)}>
          <code>{target.tagName}</code><Icon name="chevron-down" size={12} />
        </button>
        <strong title={target.label}>{target.label}</strong>
      </div>
      <nav className={styles.breadcrumb} aria-label="Element hierarchy">
        {ancestry.map((item) => <button key={item.id} onClick={() => pick(item.id)} title={item.label}>{item.tagName} ›</button>)}
        <span aria-current="true">{target.tagName}</span>
      </nav>
      {pickerOpen && <div className={styles.picker} aria-label="Choose element" onMouseLeave={() => pick('', true)}>
        {picks.map((item) => <button key={item.id} onMouseEnter={() => pick(item.id, true)} onFocus={() => pick(item.id, true)}
          onClick={() => { setPickerOpen(false); pick(item.id); pickerButton.current?.focus(); }}>
          <code>{item.tagName}</code><span>{item.label}</span>{item.id === target.id && <Icon name="check" size={13} />}
        </button>)}
      </div>}
      <small>{readOnly ? 'Inspect only' : 'This element · All breakpoints'}</small>
    </div>}
    <div className={styles.body}>
      {!target && <div className={styles.empty}><Icon name="pencil" size={22} /><strong>Select an element to edit</strong><p>Click on the screen. Shift-click to select its parent.</p></div>}
      {target && <>
        {!original && <div className={styles.message}>This element has no unique HTML source. You can inspect it or ask the agent to edit it.</div>}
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
        {hasText && group('Typography', typography.map(fieldRow))}
        {group('Appearance', <>
          {hasText && fieldRow({ key: 'color', label: 'Text color' })}
          {fieldRow({ key: 'backgroundColor', label: 'Fill' })}
          {fieldRow({ key: 'opacity', label: 'Opacity' })}
        </>)}
        {group('Border', <>
          {fieldRow({ key: 'borderRadius', label: 'Radius', unit: 'px' })}
          {hasBorder || border?.value === 'none' ? <>
            {fieldRow({ key: 'borderStyle', label: 'Border style', options: [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted'], ['none', 'None']] })}
            {fieldRow({ key: 'borderColor', label: 'Border color' })}
            {spacing('Border width', 'border')}
            {hasBorder && <button disabled={locked || disabled} onClick={() => update([{ key: 'borderStyle', label: 'Border style' }], 'none')}>Remove border</button>}
          </> : <button disabled={locked || disabled} onClick={() => update([{ key: 'borderStyle', label: 'Border style' }], 'solid')}>+ Add border</button>}
        </>)}
        {group('Layout', <>
          <small className={styles.hint}>Rendered size {target.rect.width} × {target.rect.height} px</small>
          {position === 'absolute' && <>
            {fieldRow({ key: 'left', label: 'Left', unit: 'px' })}
            {fieldRow({ key: 'top', label: 'Top', unit: 'px' })}
          </>}
          {(['width', 'height'] as const).map((key) => {
            const field: Field = { key, label: key === 'width' ? 'Width' : 'Height', unit: 'px' };
            const size = values(field).value;
            const fill = key === 'width' && target.parentDisplay === 'block';
            const mode = size === 'fit-content' ? 'hug' : size === '100%' ? 'fill' : /^\d+(\.\d+)?px$/.test(size) ? 'fixed' : 'source';
            return <div key={key} className={styles.size}>
              {fieldRow(field)}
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
          {flex ? <>
            {fieldRow({ key: 'flexDirection', label: 'Direction', options: [['row', 'Row'], ['column', 'Column'], ['row-reverse', 'Row reverse'], ['column-reverse', 'Column reverse']] })}
            {fieldRow({ key: 'justifyContent', label: 'Main axis', options: movement('Main axis') })}
            {fieldRow({ key: 'alignItems', label: 'Cross axis', options: movement('Cross axis') })}
            {fieldRow({ key: 'gap', label: 'Gap', unit: 'px' })}
            {edits[changeId(target.id, 'display')]?.value === 'flex' && <button disabled={locked || disabled}
              onClick={() => update([{ key: 'display', label: 'Display' }], original?.styles.display ?? '')}>Remove draft auto layout</button>}
          </> : layoutContainer && display === 'block' && <button disabled={locked || disabled}
            onClick={() => update([{ key: 'display', label: 'Display' }], 'flex')}>+ Add auto layout</button>}
          {spacing('Padding', 'padding')}
          {spacing('Margin', 'margin')}
        </>)}
        {openAI && !readOnly && <button className={styles.ai} disabled={saving || uploading} onClick={() => void askAI()}>Edit with AI</button>}
      </>}
    </div>
    <footer className={styles.footer}>
      {(conflict || localError || previewError || error) && <p className={styles.error} role="alert">
        {conflict ? 'The file changed outside this edit. Review or discard your draft before editing the latest file.' : localError || previewError || error}
      </p>}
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
