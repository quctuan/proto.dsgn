import { formatElementScopedPrompt, type ElementContextPayload } from '@open-design/contracts';
import type { CustomThemeTokens, DynamicNodeInfo, ElementOid } from '@open-design/tailwind-ast-engine';
import type { HandleValues, GesturePhase } from '../edit-mode/canvas-handles';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  DEFAULT_PROJECT_FONT,
  ensureGoogleFontLoaded,
  extractPrimaryFontName,
  formatFontFamilyCss,
  GOOGLE_FONTS_CATALOG,
} from '../edit-mode/google-fonts';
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
import { TextAlignCenterIcon as AlignCenter } from '@phosphor-icons/react/dist/ssr/TextAlignCenter';
import { AlignCenterHorizontalSimpleIcon as AlignCenterHorizontal } from '@phosphor-icons/react/dist/ssr/AlignCenterHorizontalSimple';
import { AlignCenterVerticalSimpleIcon as AlignCenterVertical } from '@phosphor-icons/react/dist/ssr/AlignCenterVerticalSimple';
import { AlignBottomSimpleIcon as AlignEndHorizontal } from '@phosphor-icons/react/dist/ssr/AlignBottomSimple';
import { AlignRightSimpleIcon as AlignEndVertical } from '@phosphor-icons/react/dist/ssr/AlignRightSimple';
import { TextAlignJustifyIcon as AlignJustify } from '@phosphor-icons/react/dist/ssr/TextAlignJustify';
import { TextAlignLeftIcon as AlignLeft } from '@phosphor-icons/react/dist/ssr/TextAlignLeft';
import { TextAlignRightIcon as AlignRight } from '@phosphor-icons/react/dist/ssr/TextAlignRight';
import { AlignTopSimpleIcon as AlignStartHorizontal } from '@phosphor-icons/react/dist/ssr/AlignTopSimple';
import { AlignLeftSimpleIcon as AlignStartVertical } from '@phosphor-icons/react/dist/ssr/AlignLeftSimple';
import { ArrowDownIcon as ArrowDown } from '@phosphor-icons/react/dist/ssr/ArrowDown';
import { ArrowRightIcon as ArrowRight } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { CaretDownIcon as ChevronDown } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { EyeIcon as Eye } from '@phosphor-icons/react/dist/ssr/Eye';
import { EyeSlashIcon as EyeOff } from '@phosphor-icons/react/dist/ssr/EyeSlash';
import { FlipHorizontalIcon as FlipHorizontal2 } from '@phosphor-icons/react/dist/ssr/FlipHorizontal';
import { FlipVerticalIcon as FlipVertical2 } from '@phosphor-icons/react/dist/ssr/FlipVertical';
import { GridFourIcon as Grid2X2 } from '@phosphor-icons/react/dist/ssr/GridFour';
import { TextItalicIcon as Italic } from '@phosphor-icons/react/dist/ssr/TextItalic';
import { StackSimpleIcon as Layers2 } from '@phosphor-icons/react/dist/ssr/StackSimple';
import { SquaresFourIcon as LayoutGrid } from '@phosphor-icons/react/dist/ssr/SquaresFour';
import { ArrowsOutSimpleIcon as Maximize2 } from '@phosphor-icons/react/dist/ssr/ArrowsOutSimple';
import { ChatCircleDotsIcon as MessageSquarePlus } from '@phosphor-icons/react/dist/ssr/ChatCircleDots';
import { MinusIcon as Minus } from '@phosphor-icons/react/dist/ssr/Minus';
import { PlusIcon as Plus } from '@phosphor-icons/react/dist/ssr/Plus';
import { ArrowClockwiseIcon as RotateCw } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { ScanIcon as Scan } from '@phosphor-icons/react/dist/ssr/Scan';
import { SparkleIcon as Sparkles } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { SquareSplitHorizontalIcon as SplitSquareHorizontal } from '@phosphor-icons/react/dist/ssr/SquareSplitHorizontal';
import { SquareIcon as Square } from '@phosphor-icons/react/dist/ssr/Square';
import { TextStrikethroughIcon as Strikethrough } from '@phosphor-icons/react/dist/ssr/TextStrikethrough';
import { TextUnderlineIcon as Underline } from '@phosphor-icons/react/dist/ssr/TextUnderline';
import { TextAlignLeftIcon as WrapText } from '@phosphor-icons/react/dist/ssr/TextAlignLeft';
import { Icon } from './Icon';
import { RadialColorPicker } from './RadialColorPicker';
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
type Field = {
  key: VisualEditKey;
  label: string;
  unit?: 'px' | 'deg';
  options?: readonly (readonly [string, string])[];
};

const changeId = (target: ManualEditTarget['id'], key: VisualEditKey) => JSON.stringify([target, key]);
const format = (value: string) => value || 'Default';
const alignment = [['start', 'Start'], ['center', 'Center'], ['end', 'End']] as const;
const distribution: Array<[string, string]> = [
  ['space-between', 'Space between'],
  ['space-around', 'Space around'],
  ['space-evenly', 'Space evenly'],
];
const alignmentOptions: NonNullable<Field['options']> = [...alignment, ['stretch', 'Stretch'], ['baseline', 'Baseline']];
const corners: Field[] = [
  { key: 'borderTopLeftRadius', label: 'Top left radius', unit: 'px' },
  { key: 'borderTopRightRadius', label: 'Top right radius', unit: 'px' },
  { key: 'borderBottomRightRadius', label: 'Bottom right radius', unit: 'px' },
  { key: 'borderBottomLeftRadius', label: 'Bottom left radius', unit: 'px' },
];
const paddingSides: Field[] = [
  { key: 'paddingTop', label: 'Padding top', unit: 'px' },
  { key: 'paddingRight', label: 'Padding right', unit: 'px' },
  { key: 'paddingBottom', label: 'Padding bottom', unit: 'px' },
  { key: 'paddingLeft', label: 'Padding left', unit: 'px' },
];
const marginSides: Field[] = [
  { key: 'marginTop', label: 'Margin top', unit: 'px' },
  { key: 'marginRight', label: 'Margin right', unit: 'px' },
  { key: 'marginBottom', label: 'Margin bottom', unit: 'px' },
  { key: 'marginLeft', label: 'Margin left', unit: 'px' },
];
const fontWeightOptions: ReadonlyArray<readonly [string, string]> = [
  ['300', 'Light'],
  ['400', 'Regular'],
  ['500', 'Medium'],
  ['600', 'Semibold'],
  ['700', 'Bold'],
  ['800', 'Extrabold'],
];
const shadowPresets: ReadonlyArray<readonly [string, string]> = [
  ['0 1px 2px rgba(0,0,0,0.08)', 'Subtle'],
  ['0 4px 12px rgba(0,0,0,0.12)', 'Medium'],
  ['0 12px 32px rgba(0,0,0,0.18)', 'Elevated'],
];

function normalizeAlignment(value: string, fallback = 'start') {
  return !value || value === 'normal' || value === 'auto' ? fallback : value.replace(/^(flex|flow)-/, '');
}

function stripUnit(raw: string): string {
  const m = raw.trim().match(/^(-?\d+(?:\.\d+)?)(px|deg)$/);
  return m ? m[1]! : raw;
}

export function VisualEditPanel({
  source, fileName, target, ancestry, candidates, busy, readOnly, error, previewError,
  preview, persist, pick, onClose, register, openAI, history, onClearSelection, uploadImage, onEditableTarget,
  onOidRemap, themeTokens, onAnnotateTarget, showCloseButton = true,
}: {
  onEditableTarget?: (id: string | null) => void;
  onAnnotateTarget?: (target: ManualEditTarget) => void;
  onOidRemap?: (remap: Record<ElementOid, ElementOid>) => void;
  themeTokens?: CustomThemeTokens;
  showCloseButton?: boolean;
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
  const [live, setLive] = useState<{ id: string; values: HandleValues } | null>(null);
  const [invalid, setInvalid] = useState<InvalidInputs>({});
  const [base, setBase] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [status, setStatus] = useState('');
  const [localError, setLocalError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showChanges, setShowChanges] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [showCorners, setShowCorners] = useState(false);
  const [showIndividualPadding, setShowIndividualPadding] = useState(false);
  const [showMargin, setShowMargin] = useState(false);
  const [showIndividualMargin, setShowIndividualMargin] = useState(false);
  const [showIndividualBorder, setShowIndividualBorder] = useState(false);
  const promptInputRef = useRef<HTMLInputElement>(null);
  const [showConstraints, setShowConstraints] = useState(false);
  const [showPosMode, setShowPosMode] = useState(false);
  const [fontPickerOpen, setFontPickerOpen] = useState(false);
  const [fontSearch, setFontSearch] = useState('');
  const [openColorKey, setOpenColorKey] = useState<VisualEditKey | null>(null);
  const colorSwatchRefs = useRef<Partial<Record<VisualEditKey, HTMLButtonElement | null>>>({});
  const [pending, setPending] = useState<{ resolve: (allow: boolean) => void } | null>(null);

  // Load default Google Font (Inter) in host document for UI & font preview
  useEffect(() => {
    if (typeof document !== 'undefined') {
      ensureGoogleFontLoaded(document, DEFAULT_PROJECT_FONT);
    }
  }, []);

  const actions = useRef<{ undo: Edits[]; redo: Edits[]; group?: string }>({ undo: [], redo: [] });
  const controlsRef = useRef<VisualEditControls | null>(null);
  const savingRef = useRef(false);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const fontPickerRef = useRef<HTMLDivElement>(null);
  const targetIdRef = useRef(target?.id);
  targetIdRef.current = target?.id;

  useEffect(() => {
    if (!fontPickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (fontPickerRef.current?.contains(event.target as Node)) return;
      setFontPickerOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setFontPickerOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [fontPickerOpen]);

  const isReactTailwind = useMemo(
    () =>
      detectProjectSourceKind(fileName, source ?? undefined) === 'react-tailwind' ||
      Boolean(target?.id && parseOid(target.id)),
    [fileName, source, target?.id],
  );
  const changes = useMemo(() => Object.values(edits), [edits]);
  const dirty = changes.length > 0 || Object.keys(invalid).length > 0;
  const conflict = !isReactTailwind && dirty && base !== null && source !== base;
  const editSource = isReactTailwind ? source : dirty ? base ?? source : source;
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
  const inactive = locked || disabled;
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
    setFontPickerOpen(false);
    setOpenColorKey(null);
    actions.current.group = undefined;
  }, [target?.id]);

  // Cmd+K / Ctrl+K opens & focuses the Element-Scoped AI Prompt bar when an element is selected
  useEffect(() => {
    if (!target || !openAI || readOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      event.stopPropagation();
      setPromptOpen((open) => {
        const next = !open;
        if (next) {
          window.requestAnimationFrame(() => promptInputRef.current?.focus());
        }
        return next;
      });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [target, openAI, readOnly]);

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
    return {
      id,
      before,
      rendered,
      value: liveValue !== undefined ? liveValue + 'px' : invalid[id]?.value ?? edits[id]?.value ?? before,
    };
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
      const error = !clear && !value && field.unit ? 'Enter a value or clear.' : visualEditValueError(field.key, value);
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

  const saveRef = useRef<() => Promise<boolean>>(() => Promise.resolve(true));

  async function save(): Promise<boolean> {
    if (!dirty) return true;
    const commitBase = isReactTailwind ? source : base;
    if (readOnly || busy || savingRef.current || uploading || conflict || previewError || Object.keys(invalid).length || commitBase === null) return false;
    const result = buildVisualEditSource(commitBase, changes, {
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
      if (!(await persist(commitBase, result.source))) return false;
      if (result.oidRemap && onOidRemap) onOidRemap(result.oidRemap);
      discard();
      setStatus(isReactTailwind ? 'Auto-saved' : 'Saved');
      return true;
    } catch {
      setLocalError('Could not save changes. Your draft is still here.');
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  saveRef.current = save;

  // React+Tailwind AST engine auto-commits changes cleanly after idle/blur
  // (pausing while scrubbing or dragging color pickers so preview stays 60fps).
  useEffect(() => {
    if (!isReactTailwind) return;
    if (!dirty || blocked || readOnly || live || openColorKey || savingRef.current) return;
    const timer = window.setTimeout(() => {
      void saveRef.current();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [isReactTailwind, dirty, blocked, readOnly, live, openColorKey, edits]);

  // If an external edit (AI Agent or direct canvas gesture) updates a React+Tailwind file,
  // rebase instead of locking the inspector panel.
  useEffect(() => {
    if (!isReactTailwind || savingRef.current) return;
    if (base !== null && source !== base && dirty) {
      setEdits({});
      setInvalid({});
      setBase(source);
      setLocalError('');
    }
  }, [isReactTailwind, source, base, dirty]);

  function leave(): Promise<boolean> {
    if (savingRef.current || busy || uploading || pending) return Promise.resolve(false);
    if (!dirty) { discard(); return Promise.resolve(true); }
    if (isReactTailwind && !blocked && !readOnly) return save();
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

  controlsRef.current = {
    leave,
    save: () => void save(),
    undo,
    escape,
    inlineText(id, value) {
      if (!target || target.id !== id || locked || disabled) return;
      update([{ key: 'text', label: 'Text' }], value);
    },
    gesture(id, phase, values) {
      if (phase === 'cancel') { setLive(null); return; }
      if (target?.id !== id || locked || disabled || !values || typeof values !== 'object') return;
      const entries = Object.entries(values);
      if (!entries.length || !entries.every(([key, value]) =>
        ['width', 'height', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'rowGap', 'columnGap'].includes(key)
        && Number.isFinite(value) && value >= 0)) return;
      if (phase === 'preview') { setLive({ id, values }); return; }
      setLive(null);
      if (phase === 'commit') {
        actions.current.group = undefined;
        updateFields(entries.map(([key, value]) => ({ field: { key: key as VisualEditKey, label: key }, raw: value + 'px' })));
        actions.current.group = undefined;
      }
    },
  };

  function askAI(field?: string, customPrompt?: string) {
    if (!target || !openAI) return;
    const cssSelector = [...ancestry, target].map((item) => item.tagName + (
      item.attributes.id ? '#' + item.attributes.id : ''
    )).join(' > ');
    const classStr = original?.attributes?.class ?? target.attributes?.class ?? target.className ?? '';
    const dynamicFlags: string[] = [];
    if (dynamicInfo?.inMapLoop) dynamicFlags.push('in-map-loop');
    if (dynamicInfo && !dynamicInfo.canDirectEditStyle) dynamicFlags.push('dynamic-class-expr');
    const ctx: ElementContextPayload = {
      filePath: fileName,
      ...(parseOid(target.id) ? { oid: target.id } : {}),
      tagName: target.tagName,
      cssSelector,
      tailwindClasses: classStr.split(/\s+/).filter(Boolean),
      ...(original?.text != null ? { textPreview: original.text } : target.text ? { textPreview: target.text } : {}),
      boundingBox: {
        x: Math.round(target.rect.x),
        y: Math.round(target.rect.y),
        width: Math.round(target.rect.width),
        height: Math.round(target.rect.height),
      },
      ...(dynamicFlags.length > 0 ? { dynamicFlags } : {}),
    };
    const instruction = customPrompt?.trim()
      ? customPrompt.trim()
      : `Edit ${field ?? 'the selected element'} while keeping unrelated elements and flow interactions intact.`;
    openAI(formatElementScopedPrompt(instruction, ctx));
  }

  function startScrub(fields: Field[], event: React.PointerEvent<HTMLSpanElement>) {
    const primary = fields[0];
    if (!primary?.unit || inactive || event.button !== 0) return;
    const { value, rendered } = values(primary);
    const raw = value || rendered;
    const numeric = raw.match(/^(-?\d+(?:\.\d+)?)(px|deg)?$/);
    const startVal = numeric ? Number(numeric[1]) : 0;
    const startX = event.clientX;
    const allowNeg = /^(margin|left|top|letterSpacing|rotate)/.test(primary.key);
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const el = event.currentTarget;
    const onMove = (e: PointerEvent) => {
      const step = e.shiftKey ? 10 : 1;
      const delta = Math.round((e.clientX - startX) / 2) * step;
      const next = allowNeg ? startVal + delta : Math.max(0, startVal + delta);
      update(fields, String(next));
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

  /** Figma UI3 inside-prefix numeric/text input pill */
  function figmaPill(
    field: Field,
    prefix: ReactNode,
    opts?: { unitSuffix?: string; readOnlyValue?: string; placeholder?: string },
  ) {
    const { id, rendered, value } = values(field);
    const changed = edits[id] !== undefined;
    const err = invalid[id]?.error;
    const displayVal = opts?.readOnlyValue !== undefined
      ? opts.readOnlyValue
      : field.unit
        ? stripUnit(value)
        : value;
    const placeholder = opts?.placeholder ?? (field.unit ? stripUnit(rendered || '0') : rendered || 'Auto');

    return (
      <div key={field.key}>
        <div
          className={styles.pill}
          data-changed={changed || undefined}
          data-invalid={Boolean(err) || undefined}
        >
          <span
            className={`${styles.pillPrefix} ${field.unit && !inactive && opts?.readOnlyValue === undefined ? styles.pillPrefixScrub : ''}`}
            title={field.unit && !inactive && opts?.readOnlyValue === undefined ? `${field.label} — drag horizontally to scrub (Shift 10×)` : field.label}
            onPointerDown={field.unit && opts?.readOnlyValue === undefined ? (e) => startScrub([field], e) : undefined}
          >
            {prefix}
          </span>
          <input
            className={styles.pillInput}
            aria-label={field.label}
            aria-invalid={Boolean(err) || undefined}
            readOnly={opts?.readOnlyValue !== undefined}
            disabled={inactive && opts?.readOnlyValue === undefined}
            value={displayVal}
            placeholder={placeholder}
            onChange={(e) => {
              if (opts?.readOnlyValue !== undefined) return;
              update([field], e.target.value, e.target.value === '');
            }}
            onKeyDown={(e) => {
              if (opts?.readOnlyValue !== undefined || !field.unit || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
              const raw = value || rendered;
              const numeric = raw.match(/^(-?\d+(?:\.\d+)?)(px|deg)?$/);
              if (!numeric && !(field.unit === 'deg' && raw === 'none')) return;
              e.preventDefault();
              const next = Number(numeric?.[1] ?? 0) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1);
              update([field], String(/^(margin|left|top|letterSpacing|rotate)/.test(field.key) ? next : Math.max(0, next)));
            }}
          />
          {opts?.unitSuffix && <span className={styles.pillUnit}>{opts.unitSuffix}</span>}
        </div>
        {err && <small role="alert" className={styles.fieldError}>{err}</small>}
      </div>
    );
  }

  /** Figma UI3 paired-axis pill (e.g., Padding X / Y, Corner Radius all) */
  function pairedPill(
    fields: Field[],
    label: string,
    prefix: ReactNode,
    unitSuffix?: string,
  ) {
    const vals = fields.map(values);
    const same = vals.every((v) => (v.value || v.rendered) === (vals[0]!.value || vals[0]!.rendered));
    const changed = vals.some((v) => edits[v.id] !== undefined);
    const first = vals[0]!;
    const rawDisplay = same ? stripUnit(first.value) : '';
    const placeholder = same ? stripUnit(first.rendered || '0') : 'Mixed';

    return (
      <div className={styles.pill} data-changed={changed || undefined}>
        <span
          className={`${styles.pillPrefix} ${!inactive ? styles.pillPrefixScrub : ''}`}
          title={`${label} — drag horizontally to scrub`}
          onPointerDown={(e) => startScrub(fields, e)}
        >
          {prefix}
        </span>
        <input
          className={styles.pillInput}
          aria-label={label}
          disabled={inactive}
          value={rawDisplay}
          placeholder={placeholder}
          onChange={(e) => update(fields, e.target.value, e.target.value === '')}
        />
        {unitSuffix && <span className={styles.pillUnit}>{unitSuffix}</span>}
      </div>
    );
  }

  /** Figma UI3 unified color pill with Rune Icons radial flower picker */
  function colorRow(field: Field, tagLabel?: string) {
    const { id, rendered, value } = values(field);
    const changed = edits[id] !== undefined;
    const effective = value || rendered || '';
    const isTransparent = !effective || effective === 'transparent' || effective === 'rgba(0, 0, 0, 0)';
    const colors = Object.entries(target?.colorTokens ?? {});
    const colorToken = value.match(/^var\((--[\w-]+)\)$/)?.[1];
    const isOpen = openColorKey === field.key;

    return (
      <div key={field.key} className={styles.subBlock}>
        <div className={styles.rowColorRail}>
          <div className={styles.colorPill} data-changed={changed || undefined}>
            <button
              type="button"
              ref={(el) => { colorSwatchRefs.current[field.key] = el; }}
              className={`${styles.swatch} ${isTransparent ? styles.swatchTransparent : ''}`}
              aria-label={`Pick ${field.label}`}
              aria-haspopup="dialog"
              aria-expanded={isOpen}
              data-tip={`Pick ${field.label.toLowerCase()}`}
              data-tip-align="start"
              disabled={inactive}
              onClick={() => setOpenColorKey(isOpen ? null : field.key)}
            >
              <span
                className={styles.swatchFill}
                style={{ background: isTransparent ? 'transparent' : effective }}
              />
            </button>
            {tagLabel && <span className={styles.colorTag}>{tagLabel}</span>}
            <input
              className={styles.pillInput}
              aria-label={field.label}
              disabled={inactive}
              value={value}
              placeholder={rendered || 'None'}
              onChange={(e) => update([field], e.target.value, e.target.value === '')}
            />
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={`Clear ${field.label}`}
            data-tip={`Clear ${field.label.toLowerCase()}`}
            data-tip-align="end"
            disabled={inactive || !value}
            onClick={() => update([field], '', true)}
          >
            <Minus size={13} aria-hidden="true" />
          </button>
        </div>
        {isOpen && !inactive && (
          <RadialColorPicker
            value={effective}
            anchorEl={colorSwatchRefs.current[field.key] ?? null}
            label={field.label}
            onChange={(hex) => update([field], hex)}
            onClose={() => setOpenColorKey(null)}
          />
        )}
        {colors.length > 0 && (
          <select
            className={styles.tokenSelect}
            aria-label={`${field.label} token`}
            disabled={inactive}
            value={colorToken && colors.some(([name]) => name === colorToken) ? colorToken : ''}
            onChange={(e) => { if (e.target.value) update([field], `var(${e.target.value})`); }}
          >
            <option value="" disabled>Apply design token…</option>
            {colors.map(([name, color]) => <option key={name} value={name}>{name} · {color}</option>)}
          </select>
        )}
      </div>
    );
  }

  const hasText = !!target && (original?.text != null || target.kind === 'text' || /^(h[1-6]|button|a|p|span|label)$/.test(target.tagName));
  const current = (key: VisualEditKey) => {
    const { value, rendered } = values({ key, label: key });
    return value || rendered;
  };
  const display = current('display');
  const isHidden = display === 'none';
  const flex = /^(inline-)?flex$/.test(display);
  const grid = /^(inline-)?grid$/.test(display);
  const direction = current('flexDirection') || 'row';
  const vertical = direction.startsWith('column');
  const reversed = direction.endsWith('-reverse');
  const horizontalAlign: VisualEditKey = grid ? 'justifyItems' : vertical ? 'alignItems' : 'justifyContent';
  const verticalAlign: VisualEditKey = grid || !vertical ? 'alignItems' : 'justifyContent';
  const horizontalValue = normalizeAlignment(current(horizontalAlign), horizontalAlign === 'justifyContent' ? 'start' : 'stretch');
  const verticalValue = normalizeAlignment(current(verticalAlign), verticalAlign === 'justifyContent' ? 'start' : 'stretch');
  const parentLayout = /flex|grid/.test(target?.parentDisplay ?? '');
  const position = current('position') || target?.computedSummary?.position || 'static';
  const positioned = /^(absolute|relative|fixed)$/.test(position);
  const canAlign = position === 'absolute' && target?.alignmentFrame;
  const scaleText = current('scale');
  const scaleParts = /^(none|)$/.test(scaleText) ? [1] : scaleText.trim().split(/\s+/).map((part) =>
    part.endsWith('%') ? Number(part.slice(0, -1)) / 100 : Number(part));
  const canFlip = scaleParts.length <= 2 && scaleParts.every(Number.isFinite);
  const [scaleX = 1, scaleY = scaleX] = scaleParts;
  const layoutContainer = target && !['img', 'input', 'textarea', 'select', 'canvas', 'svg'].includes(target.tagName);

  const borderStyleVal = current('borderStyle');
  const hasBorder = Boolean(borderStyleVal && borderStyleVal !== 'none');
  const shadowVal = current('boxShadow');
  const hasShadow = Boolean(shadowVal && shadowVal !== 'none');

  function alignInParent(axis: 'x' | 'y', index: number) {
    if (inactive || !target) return;
    // 1. Absolute positioned element -> align inside parent bounds via left/top
    if (canAlign) {
      const horizontal = axis === 'x';
      const offset = horizontal ? 'left' : 'top';
      const opposite = horizontal ? 'right' : 'bottom';
      const dimension = horizontal ? 'width' : 'height';
      const distance = horizontal ? canAlign.width - canAlign.outerWidth : canAlign.height - canAlign.outerHeight;
      const rendered = values({ key: dimension, label: dimension }).rendered;
      if (Number.isFinite(distance) && /^\d+(?:\.\d+)?px$/.test(rendered)) {
        updateFields([
          { field: { key: offset, label: axis.toUpperCase() }, raw: Math.round(distance * index / 2) + 'px' },
          { field: { key: opposite, label: opposite }, raw: 'auto' },
          { field: { key: dimension, label: dimension }, raw: rendered },
        ]);
        return;
      }
    }

    // 2. Flex / Grid child or standard in-flow block element
    if (axis === 'x') {
      if (/grid/.test(target.parentDisplay ?? '')) {
        const vals = ['start', 'center', 'end'] as const;
        update([{ key: 'justifySelf', label: 'Justify self' }], vals[index] ?? 'start');
        return;
      }
      const leftVal = index === 0 ? '0px' : 'auto';
      const rightVal = index === 2 ? '0px' : 'auto';
      updateFields([
        { field: { key: 'marginLeft', label: 'Margin left' }, raw: leftVal },
        { field: { key: 'marginRight', label: 'Margin right' }, raw: rightVal },
      ]);
    } else {
      if (parentLayout) {
        const vals = ['flex-start', 'center', 'flex-end'] as const;
        update([{ key: 'alignSelf', label: 'Align self' }], vals[index] ?? 'flex-start');
        return;
      }
      const topVal = index === 0 ? '0px' : 'auto';
      const botVal = index === 2 ? '0px' : 'auto';
      updateFields([
        { field: { key: 'marginTop', label: 'Margin top' }, raw: topVal },
        { field: { key: 'marginBottom', label: 'Margin bottom' }, raw: botVal },
      ]);
    }
  }

  const activeAlignX = useMemo(() => {
    if (!target) return -1;
    const ml = current('marginLeft');
    const mr = current('marginRight');
    const js = current('justifySelf');
    if (js === 'start' || js === 'flex-start') return 0;
    if (js === 'center') return 1;
    if (js === 'end' || js === 'flex-end') return 2;
    if (ml === 'auto' && mr === 'auto') return 1;
    if (ml === 'auto' && (mr === '0px' || mr === '0')) return 2;
    if ((ml === '0px' || ml === '0') && mr === 'auto') return 0;
    return -1;
  }, [edits, original, target?.id]);

  const activeAlignY = useMemo(() => {
    if (!target) return -1;
    const as = current('alignSelf');
    if (as === 'start' || as === 'flex-start') return 0;
    if (as === 'center') return 1;
    if (as === 'end' || as === 'flex-end') return 2;
    return -1;
  }, [edits, original, target?.id]);

  const filteredFonts = useMemo(() => {
    const q = fontSearch.trim().toLowerCase();
    if (!q) return GOOGLE_FONTS_CATALOG;
    return GOOGLE_FONTS_CATALOG.filter(
      (f) => f.family.toLowerCase().includes(q) || f.category.toLowerCase().includes(q),
    );
  }, [fontSearch]);

  const activeFontName = useMemo(() => {
    const f = values({ key: 'fontFamily', label: 'Font family' });
    return extractPrimaryFontName(f.value || f.rendered) || DEFAULT_PROJECT_FONT;
  }, [edits, original, target?.id]);

  const picks = [...new Map([...(target ? [target] : []), ...candidates, ...ancestry.slice().reverse()]
    .filter((item) => !item.isHidden).map((item) => [item.id, item])).values()];

  const opacityRaw = current('opacity');
  const opacityPct = opacityRaw && Number.isFinite(Number(opacityRaw))
    ? `${Math.round(Number(opacityRaw) * 100)}`
    : '100';

  return (
    <aside
      className={styles.panel}
      aria-label="Visual Edit"
      data-element-selected={Boolean(target)}
      onBlurCapture={() => { actions.current.group = undefined; }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.stopPropagation(); escape(); }
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void save(); }
      }}
    >
      {(target || showCloseButton) && <header
        className={styles.header}
        onBlur={(event) => {
          if (pickerOpen && !event.currentTarget.contains(event.relatedTarget)) {
            pick('', true);
            setPickerOpen(false);
          }
        }}
      >
        <div className={styles.headerTitle}>
          <strong>{target ? target.tagName.toUpperCase() : 'Design'}</strong>
          {target && <span className={styles.tagChip}>{Math.round(target.rect.width)} × {Math.round(target.rect.height)}</span>}
        </div>
        <div className={styles.headerActions}>
          {readOnly && <span className={styles.readOnlyTag}>Read only</span>}
          {target && openAI && !readOnly && (
            <button
              type="button"
              className={styles.iconBtn}
              aria-pressed={promptOpen}
              aria-label="Prompt AI to edit element"
              data-tip="Prompt AI (Cmd+K)"
              data-tip-pos="bottom"
              data-tip-align="end"
              onClick={() => setPromptOpen((v) => !v)}
            >
              <Sparkles size={14} aria-hidden="true" />
            </button>
          )}
          {target && onAnnotateTarget && !readOnly && (
            <button
              type="button"
              className={styles.iconBtn}
              aria-label="Create UI annotation"
              data-tip="Annotate element"
              data-tip-pos="bottom"
              data-tip-align="end"
              onClick={() => onAnnotateTarget(target)}
            >
              <MessageSquarePlus size={14} aria-hidden="true" />
            </button>
          )}
          {target && (
            <button
              type="button"
              ref={pickerButton}
              className={styles.iconBtn}
              aria-expanded={pickerOpen}
              aria-label="Choose element"
              data-tip="Layers at point"
              data-tip-pos="bottom"
              data-tip-align="end"
              onClick={() => setPickerOpen(!pickerOpen)}
            >
              <Layers2 size={14} aria-hidden="true" />
            </button>
          )}
          {showCloseButton && <button
            type="button"
            className={styles.iconBtn}
            aria-label="Close Visual Edit"
            data-tip="Close (Esc)"
            data-tip-pos="bottom"
            data-tip-align="end"
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </button>}
        </div>

        {target && pickerOpen && (
          <div className={styles.picker} aria-label="Element list" onMouseLeave={() => pick('', true)}>
            {picks.map((item) => (
              <button
                type="button"
                key={item.id}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => pick(item.id, true)}
                onFocus={() => pick(item.id, true)}
                onClick={() => { setPickerOpen(false); pick(item.id); pickerButton.current?.focus(); }}
              >
                <code>{item.tagName}</code>
                <span>{item.label}</span>
                {item.id === target.id && <Icon name="check" size={12} />}
              </button>
            ))}
          </div>
        )}
      </header>}

      {/* Compact Breadcrumb */}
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

      {/* Collapsible Inline Element AI Prompt */}
      {target && promptOpen && openAI && !readOnly && (
        <form
          className={styles.promptBar}
          onSubmit={(e) => {
            e.preventDefault();
            if (!aiPrompt.trim()) return;
            askAI(`<${target.tagName}>`, aiPrompt);
            setAiPrompt('');
            setPromptOpen(false);
          }}
        >
          <input
            ref={promptInputRef}
            type="text"
            autoFocus
            className={styles.promptInput}
            aria-label={`Ask AI to edit ${target.tagName}`}
            placeholder={`Describe change for <${target.tagName}>…`}
            value={aiPrompt}
            disabled={saving || uploading}
            onChange={(e) => setAiPrompt(e.target.value)}
          />
          <button type="submit" className={styles.promptSend} disabled={!aiPrompt.trim() || saving || uploading}>
            Run
          </button>
        </form>
      )}

      {/* Scrollable Inspector Sections (Figma UI3 Order) */}
      <div className={styles.body}>
        {!target && (
          <div className={styles.empty}>
            <Icon name="pencil" size={20} />
            <strong>Select an element to edit</strong>
            <p>Click on canvas. Cmd+Click deep-selects · Shift+Click selects parent · Double-click text to edit.</p>
          </div>
        )}

        {target && (
          <>
            {!original && (
              <div className={styles.message}>
                This element has no unique {isReactTailwind ? 'JSX' : 'HTML'} source. Inspect it or ask AI to edit it.
                {openAI && !readOnly && (
                  <button type="button" onClick={() => askAI('this element')}>Edit with AI</button>
                )}
              </div>
            )}

            {dynamicInfo && (dynamicInfo.inMapLoop || !dynamicInfo.canDirectEditStyle) && (
              <div className={styles.message}>
                <div>{dynamicInfo.reason ?? 'Dynamic element — use AI Edit for complex expressions.'}</div>
                {openAI && !readOnly && (
                  <button type="button" onClick={() => askAI('this dynamic element')}>Edit with AI</button>
                )}
              </div>
            )}

            {/* 1. POSITION (Figma UI3 exact: Always-visible 6-icon Alignment bar + X/Y + Rotation/Flip) */}
            <section className={styles.section} aria-label="Position">
              <div className={styles.sectionHead}>
                <h3 className={styles.sectionTitle}>Position</h3>
                <div className={styles.sectionHeadActions}>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    aria-pressed={showPosMode}
                    aria-label="Positioning mode"
                    data-tip={`Position: ${position}`}
                    data-tip-align="end"
                    onClick={() => setShowPosMode((v) => !v)}
                  >
                    <Scan size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className={styles.subBlock}>
                <span className={styles.subLabel}>Alignment</span>
                <div className={styles.row2}>
                  <div className={styles.segmented} role="group" aria-label="Horizontal alignment">
                    {([
                      [AlignStartVertical, 'Align left'],
                      [AlignCenterVertical, 'Align horizontal center'],
                      [AlignEndVertical, 'Align right'],
                    ] as const).map(([Glyph, lbl], idx) => (
                      <button
                        key={lbl}
                        type="button"
                        disabled={inactive}
                        aria-label={lbl}
                        aria-pressed={activeAlignX === idx}
                        data-tip={lbl}
                        onClick={() => alignInParent('x', idx)}
                      >
                        <Glyph size={14} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                  <div className={styles.segmented} role="group" aria-label="Vertical alignment">
                    {([
                      [AlignStartHorizontal, 'Align top'],
                      [AlignCenterHorizontal, 'Align vertical center'],
                      [AlignEndHorizontal, 'Align bottom'],
                    ] as const).map(([Glyph, lbl], idx) => (
                      <button
                        key={lbl}
                        type="button"
                        disabled={inactive}
                        aria-label={lbl}
                        aria-pressed={activeAlignY === idx}
                        data-tip={lbl}
                        data-tip-align={idx === 2 ? 'end' : undefined}
                        onClick={() => alignInParent('y', idx)}
                      >
                        <Glyph size={14} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className={styles.subBlock}>
                <span className={styles.subLabel}>Position</span>
                <div className={styles.row2}>
                  {positioned ? (
                    <>
                      {figmaPill({ key: 'left', label: 'X', unit: 'px' }, 'X')}
                      {figmaPill({ key: 'top', label: 'Y', unit: 'px' }, 'Y')}
                    </>
                  ) : (
                    <>
                      {figmaPill({ key: 'left', label: 'X' }, 'X', { readOnlyValue: String(Math.round(target.layoutPosition?.x ?? target.rect.x)) })}
                      {figmaPill({ key: 'top', label: 'Y' }, 'Y', { readOnlyValue: String(Math.round(target.layoutPosition?.y ?? target.rect.y)) })}
                    </>
                  )}
                </div>
              </div>

              <div className={styles.subBlock}>
                <span className={styles.subLabel}>Rotation</span>
                <div className={styles.row2}>
                  {figmaPill({ key: 'rotate', label: 'Rotation', unit: 'deg' }, '∡', { unitSuffix: '°', placeholder: '0' })}
                  <div className={styles.segmented} role="group" aria-label="Rotate and flip">
                    <button
                      type="button"
                      aria-label="Rotate 90 degrees"
                      data-tip="Rotate 90°"
                      disabled={inactive}
                      onClick={() => {
                        const raw = current('rotate');
                        const num = parseFloat(raw) || 0;
                        update([{ key: 'rotate', label: 'Rotation', unit: 'deg' }], String((num + 90) % 360));
                      }}
                    >
                      <RotateCw size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Flip horizontally"
                      data-tip="Flip horizontal"
                      aria-pressed={scaleX < 0}
                      disabled={inactive || !canFlip}
                      onClick={() => update([{ key: 'scale', label: 'Scale' }], `${-scaleX} ${scaleY}`)}
                    >
                      <FlipHorizontal2 size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Flip vertically"
                      data-tip="Flip vertical"
                      data-tip-align="end"
                      aria-pressed={scaleY < 0}
                      disabled={inactive || !canFlip}
                      onClick={() => update([{ key: 'scale', label: 'Scale' }], `${scaleX} ${-scaleY}`)}
                    >
                      <FlipVertical2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              {showPosMode && (
                <div className={styles.pill}>
                  <span className={styles.pillPrefix}>Mode</span>
                  <select
                    className={styles.pillSelect}
                    aria-label="Position mode"
                    disabled={inactive}
                    value={values({ key: 'position', label: 'Position' }).value}
                    onChange={(e) => update([{ key: 'position', label: 'Position' }], e.target.value, e.target.value === '')}
                  >
                    <option value="">Default · {position}</option>
                    <option value="static">In flow (static)</option>
                    <option value="relative">Relative</option>
                    <option value="absolute">Absolute</option>
                    <option value="fixed">Fixed</option>
                    <option value="sticky">Sticky</option>
                  </select>
                </div>
              )}
            </section>

            {/* 2. LAYOUT (Figma UI3 exact: Flow + Dimensions + Auto Layout + Padding + Clip) */}
            <section className={styles.section} aria-label="Layout">
              <div className={styles.sectionHead}>
                <h3 className={styles.sectionTitle}>Layout</h3>
                <div className={styles.sectionHeadActions}>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    aria-pressed={showMargin}
                    aria-label="Toggle margin controls"
                    data-tip="Margin"
                    data-tip-align="end"
                    onClick={() => setShowMargin((v) => !v)}
                  >
                    <Maximize2 size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {layoutContainer && (
                <div className={styles.subBlock}>
                  <span className={styles.subLabel}>Flow</span>
                  <div className={styles.segmented} role="group" aria-label="Layout flow">
                    <button
                      type="button"
                      aria-label="Freeform block layout"
                      data-tip="Freeform (Block)"
                      data-tip-align="start"
                      aria-pressed={!flex && !grid}
                      disabled={inactive}
                      onClick={() => update([{ key: 'display', label: 'Display' }], display.startsWith('inline-') ? 'inline-block' : 'block')}
                    >
                      <Square size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Vertical layout"
                      data-tip="Vertical layout"
                      aria-pressed={flex && vertical}
                      disabled={inactive}
                      onClick={() => updateFields([
                        { field: { key: 'display', label: 'Display' }, raw: 'flex' },
                        { field: { key: 'flexDirection', label: 'Direction' }, raw: 'column' },
                      ])}
                    >
                      <ArrowDown size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Horizontal layout"
                      data-tip="Horizontal layout"
                      aria-pressed={flex && !vertical}
                      disabled={inactive}
                      onClick={() => updateFields([
                        { field: { key: 'display', label: 'Display' }, raw: 'flex' },
                        { field: { key: 'flexDirection', label: 'Direction' }, raw: 'row' },
                      ])}
                    >
                      <ArrowRight size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Grid layout"
                      data-tip="Grid layout"
                      data-tip-align="end"
                      aria-pressed={grid}
                      disabled={inactive}
                      onClick={() => updateFields([
                        { field: { key: 'display', label: 'Display' }, raw: 'grid' },
                        { field: { key: 'gridTemplateColumns', label: 'Columns' }, raw: current('gridTemplateColumns') || 'repeat(2, minmax(0, 1fr))' },
                      ])}
                    >
                      <Grid2X2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              <div className={styles.subBlock}>
                <span className={styles.subLabel}>Dimensions</span>
                <div className={styles.row2Rail}>
                  {figmaPill({ key: 'width', label: 'Width', unit: 'px' }, 'W', { placeholder: String(Math.round(target.rect.width)) })}
                  {figmaPill({ key: 'height', label: 'Height', unit: 'px' }, 'H', { placeholder: String(Math.round(target.rect.height)) })}
                  <button
                    type="button"
                    className={styles.iconBtn}
                    aria-pressed={showConstraints}
                    aria-label="Size constraints and modes"
                    data-tip="Hug / Fill / Min-Max"
                    data-tip-align="end"
                    onClick={() => setShowConstraints((v) => !v)}
                  >
                    <LayoutGrid size={13} aria-hidden="true" />
                  </button>
                </div>

                {showConstraints && (
                  <div className={styles.expandedBox}>
                    <div className={styles.row2}>
                      {(['width', 'height'] as const).map((key) => {
                        const field: Field = { key, label: key === 'width' ? 'Width' : 'Height', unit: 'px' };
                        const size = values(field).value;
                        const mode = size === 'fit-content' ? 'hug' : size === '100%' ? 'fill' : /^\d+(\.\d+)?px$/.test(size) ? 'fixed' : 'source';
                        return (
                          <select
                            key={key}
                            className={styles.miniSelect}
                            aria-label={`${field.label} sizing mode`}
                            disabled={inactive}
                            value={mode}
                            onChange={(e) => {
                              const next = e.target.value;
                              update([field], ({ source: '', fixed: `${Math.round(target.rect[key])}px`, hug: 'fit-content', fill: '100%' })[next] ?? '', next === 'source');
                            }}
                          >
                            <option value="source">{key === 'width' ? 'W' : 'H'}: Auto</option>
                            <option value="fixed">{key === 'width' ? 'W' : 'H'}: Fixed</option>
                            <option value="hug" disabled={!layoutContainer}>{key === 'width' ? 'W' : 'H'}: Hug</option>
                            <option value="fill">{key === 'width' ? 'W' : 'H'}: Fill</option>
                          </select>
                        );
                      })}
                    </div>
                    <div className={styles.row2}>
                      {figmaPill({ key: 'minWidth', label: 'Min width', unit: 'px' }, 'MinW', { placeholder: '—' })}
                      {figmaPill({ key: 'maxWidth', label: 'Max width', unit: 'px' }, 'MaxW', { placeholder: '—' })}
                    </div>
                    <div className={styles.row2}>
                      {figmaPill({ key: 'minHeight', label: 'Min height', unit: 'px' }, 'MinH', { placeholder: '—' })}
                      {figmaPill({ key: 'maxHeight', label: 'Max height', unit: 'px' }, 'MaxH', { placeholder: '—' })}
                    </div>
                  </div>
                )}
              </div>

              {/* Figma Auto Layout Matrix + Gap */}
              {layoutContainer && (flex || grid) && (
                <div className={styles.subBlock}>
                  <span className={styles.subLabel}>Alignment &amp; Gap</span>
                  <div className={styles.autoLayoutGrid}>
                    <div className={styles.matrix} role="group" aria-label={grid ? 'Cell alignment' : 'Content alignment'}>
                      {alignment.flatMap(([y, yLabel]) => alignment.map(([x, xLabel]) => {
                        const flip = (val: string, axis: VisualEditKey) => reversed && axis === 'justifyContent'
                          ? val === 'start' ? 'end' : val === 'end' ? 'start' : val : val;
                        const horizontal = flip(x, horizontalAlign);
                        const vert = flip(y, verticalAlign);
                        const isSelectedCell = horizontal === horizontalValue && vert === verticalValue;
                        const label = `${yLabel === 'Start' ? 'Top' : yLabel === 'End' ? 'Bottom' : 'Middle'} ${xLabel === 'Start' ? 'left' : xLabel === 'End' ? 'right' : 'center'}`;
                        return (
                          <button
                            type="button"
                            key={label}
                            aria-label={label}
                            data-tip={label}
                            disabled={inactive}
                            aria-pressed={isSelectedCell}
                            onClick={() => updateFields([
                              { field: { key: horizontalAlign, label: 'Horizontal alignment' }, raw: horizontalAlign === 'justifyContent' && flex ? 'flex-' + horizontal : horizontal },
                              { field: { key: verticalAlign, label: 'Vertical alignment' }, raw: verticalAlign === 'justifyContent' && flex ? 'flex-' + vert : vert },
                            ].map((entry) => ({ ...entry, raw: entry.raw === 'flex-center' ? 'center' : entry.raw })))}
                          >
                            {isSelectedCell ? (
                              <span className={styles.matrixBars} aria-hidden="true">
                                <span /><span /><span />
                              </span>
                            ) : (
                              <span className={styles.matrixDot} aria-hidden="true" />
                            )}
                          </button>
                        );
                      }))}
                    </div>

                    <div className={styles.autoLayoutStack}>
                      {figmaPill(
                        { key: vertical ? 'rowGap' : 'columnGap', label: 'Gap', unit: 'px' },
                        vertical ? '↕' : '↔',
                        { placeholder: '0' },
                      )}
                      {flex ? (
                        <div className={styles.flexControlRow}>
                          <div className={styles.pill}>
                            <select
                              className={styles.pillSelect}
                              aria-label="Distribution"
                              disabled={inactive}
                              value={values({ key: 'justifyContent', label: 'Distribution' }).value}
                              onChange={(e) => update([{ key: 'justifyContent', label: 'Distribution' }], e.target.value, e.target.value === '')}
                            >
                              <option value="">Packed</option>
                              {distribution.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                            </select>
                          </div>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            aria-label="Flex wrap"
                            aria-pressed={current('flexWrap') === 'wrap'}
                            data-tip={current('flexWrap') === 'wrap' ? 'Wrap: On' : 'Wrap: Off'}
                            data-tip-align="end"
                            disabled={inactive}
                            onClick={() => update([{ key: 'flexWrap', label: 'Flex wrap' }], current('flexWrap') === 'wrap' ? 'nowrap' : 'wrap')}
                          >
                            <WrapText size={13} aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        figmaPill({ key: 'gridTemplateColumns', label: 'Grid columns' }, 'Cols', { placeholder: '2' })
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Padding (Figma 2-col H/V + Right Toggle for 4 sides) */}
              <div className={styles.subBlock}>
                <span className={styles.subLabel}>Padding</span>
                <div className={styles.row2Rail}>
                  {pairedPill([paddingSides[3]!, paddingSides[1]!], 'Horizontal padding', '↔')}
                  {pairedPill([paddingSides[0]!, paddingSides[2]!], 'Vertical padding', '↕')}
                  <button
                    type="button"
                    className={styles.iconBtn}
                    aria-pressed={showIndividualPadding}
                    aria-label="Individual padding sides"
                    data-tip="Individual padding"
                    data-tip-align="end"
                    onClick={() => setShowIndividualPadding((v) => !v)}
                  >
                    <Scan size={13} aria-hidden="true" />
                  </button>
                </div>
                {showIndividualPadding && (
                  <div className={styles.expandedBox}>
                    <div className={styles.row2}>
                      {figmaPill(paddingSides[0]!, 'T')}
                      {figmaPill(paddingSides[1]!, 'R')}
                    </div>
                    <div className={styles.row2}>
                      {figmaPill(paddingSides[2]!, 'B')}
                      {figmaPill(paddingSides[3]!, 'L')}
                    </div>
                  </div>
                )}
              </div>

              {showMargin && (
                <div className={styles.subBlock}>
                  <span className={styles.subLabel}>Margin</span>
                  <div className={styles.row2Rail}>
                    {pairedPill([marginSides[3]!, marginSides[1]!], 'Horizontal margin', '↔')}
                    {pairedPill([marginSides[0]!, marginSides[2]!], 'Vertical margin', '↕')}
                    <button
                      type="button"
                      className={styles.iconBtn}
                      aria-pressed={showIndividualMargin}
                      aria-label="Individual margin sides"
                      data-tip="Individual margin"
                      data-tip-align="end"
                      onClick={() => setShowIndividualMargin((v) => !v)}
                    >
                      <Scan size={13} aria-hidden="true" />
                    </button>
                  </div>
                  {showIndividualMargin && (
                    <div className={styles.expandedBox}>
                      <div className={styles.row2}>
                        {figmaPill(marginSides[0]!, 'T')}
                        {figmaPill(marginSides[1]!, 'R')}
                      </div>
                      <div className={styles.row2}>
                        {figmaPill(marginSides[2]!, 'B')}
                        {figmaPill(marginSides[3]!, 'L')}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {parentLayout && (
                <div className={styles.pill}>
                  <span className={styles.pillPrefix}>Self</span>
                  <select
                    className={styles.pillSelect}
                    aria-label="Align self"
                    disabled={inactive}
                    value={values({ key: 'alignSelf', label: 'Align self' }).value}
                    onChange={(e) => update([{ key: 'alignSelf', label: 'Align self' }], e.target.value, e.target.value === '')}
                  >
                    <option value="">Align self: Auto</option>
                    {alignmentOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </div>
              )}

              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={current('overflow') === 'hidden' || current('overflow') === 'clip'}
                  disabled={inactive}
                  onChange={(e) => update([{ key: 'overflow', label: 'Overflow' }], e.target.checked ? 'hidden' : 'visible')}
                />
                <span>Clip content</span>
              </label>
            </section>

            {/* 3. APPEARANCE (Figma UI3 exact: Eye toggle + Opacity + Corner radius + 4-corner expand) */}
            <section className={styles.section} aria-label="Appearance">
              <div className={styles.sectionHead}>
                <h3 className={styles.sectionTitle}>Appearance</h3>
                <div className={styles.sectionHeadActions}>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    aria-pressed={isHidden}
                    aria-label={isHidden ? 'Show element' : 'Hide element'}
                    data-tip={isHidden ? 'Show layer' : 'Hide layer'}
                    data-tip-align="end"
                    disabled={inactive}
                    onClick={() => update([{ key: 'display', label: 'Display' }], isHidden ? '' : 'none', isHidden)}
                  >
                    {isHidden ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div className={styles.row2Rail}>
                <div className={styles.subBlock}>
                  <span className={styles.subLabel}>Opacity</span>
                  <div className={styles.pill} data-changed={edits[changeId(target.id, 'opacity')] !== undefined || undefined}>
                    <span className={styles.pillPrefix} title="Opacity">◪</span>
                    <input
                      className={styles.pillInput}
                      aria-label="Opacity"
                      disabled={inactive}
                      value={values({ key: 'opacity', label: 'Opacity' }).value ? `${Math.round(Number(values({ key: 'opacity', label: 'Opacity' }).value) * 100)}` : ''}
                      placeholder={opacityPct}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        if (!raw) { update([{ key: 'opacity', label: 'Opacity' }], '', true); return; }
                        const num = Number(raw.replace('%', ''));
                        if (Number.isFinite(num)) {
                          const clamped = Math.max(0, Math.min(100, num));
                          update([{ key: 'opacity', label: 'Opacity' }], String(Number((clamped / 100).toFixed(2))));
                        }
                      }}
                    />
                    <span className={styles.pillUnit}>%</span>
                  </div>
                </div>

                <div className={styles.subBlock}>
                  <span className={styles.subLabel}>Corner radius</span>
                  {pairedPill(corners, 'Corner radius', '╭')}
                </div>

                <div className={styles.subBlock}>
                  <span className={styles.subLabel}>&nbsp;</span>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    aria-pressed={showCorners}
                    aria-label="Individual corner radii"
                    data-tip="Individual corners"
                    data-tip-align="end"
                    onClick={() => setShowCorners((v) => !v)}
                  >
                    <Scan size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {showCorners && (
                <div className={styles.expandedBox}>
                  <div className={styles.row2}>
                    {figmaPill(corners[0]!, 'TL')}
                    {figmaPill(corners[1]!, 'TR')}
                  </div>
                  <div className={styles.row2}>
                    {figmaPill(corners[3]!, 'BL')}
                    {figmaPill(corners[2]!, 'BR')}
                  </div>
                </div>
              )}
            </section>

            {/* 4. TYPOGRAPHY & CONTENT (shown cleanly when element has text) */}
            {hasText && (
              <section className={styles.section} aria-label="Typography">
                <div className={styles.sectionHead}>
                  <h3 className={styles.sectionTitle}>Typography</h3>
                </div>

                {original?.text != null ? (
                  <textarea
                    className={styles.textArea}
                    aria-label="Text content"
                    rows={2}
                    disabled={inactive}
                    data-changed={edits[changeId(target.id, 'text')] !== undefined || undefined}
                    value={values({ key: 'text', label: 'Text' }).value}
                    placeholder="Enter text…"
                    onChange={(e) => update([{ key: 'text', label: 'Text' }], e.target.value)}
                  />
                ) : (
                  <div className={styles.message}>
                    <div>{target.text || 'Dynamic or nested text content.'}</div>
                    {openAI && !readOnly && (
                      <button type="button" onClick={() => askAI('the text content')}>Edit text with AI</button>
                    )}
                  </div>
                )}

                {/* Google Fonts Searchable Picker (Default: Inter) */}
                <div ref={fontPickerRef} className={styles.fontPickerWrap}>
                  <button
                    type="button"
                    className={styles.fontTrigger}
                    aria-label="Font family"
                    aria-haspopup="listbox"
                    aria-expanded={fontPickerOpen}
                    disabled={inactive}
                    data-changed={edits[changeId(target.id, 'fontFamily')] !== undefined || undefined}
                    onClick={() => {
                      setFontPickerOpen((open) => !open);
                      setFontSearch('');
                    }}
                  >
                    <span className={styles.fontTriggerName} style={{ fontFamily: formatFontFamilyCss(activeFontName) }}>
                      {activeFontName}
                    </span>
                    <ChevronDown size={13} aria-hidden="true" />
                  </button>

                  {fontPickerOpen && (
                    <div className={styles.fontDropdown}>
                      <div className={styles.fontSearchWrap}>
                        <input
                          type="search"
                          autoFocus
                          className={styles.fontSearchInput}
                          aria-label="Search Google Fonts"
                          placeholder="Search Google Fonts…"
                          value={fontSearch}
                          onChange={(e) => setFontSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const chosen = filteredFonts[0]?.family ?? fontSearch.trim();
                              if (chosen) {
                                if (typeof document !== 'undefined') ensureGoogleFontLoaded(document, chosen);
                                update([{ key: 'fontFamily', label: 'Font family' }], formatFontFamilyCss(chosen));
                                setFontPickerOpen(false);
                              }
                            }
                          }}
                        />
                      </div>
                      <div className={styles.fontList} role="listbox" aria-label="Google Fonts">
                        {filteredFonts.map((font) => {
                          const isCurrentFont = font.family.toLowerCase() === activeFontName.toLowerCase();
                          return (
                            <button
                              key={font.family}
                              type="button"
                              role="option"
                              aria-selected={isCurrentFont}
                              className={styles.fontOption}
                              onMouseDown={(e) => e.preventDefault()}
                              onMouseEnter={() => {
                                if (typeof document !== 'undefined') ensureGoogleFontLoaded(document, font.family);
                              }}
                              onClick={() => {
                                if (typeof document !== 'undefined') ensureGoogleFontLoaded(document, font.family);
                                update([{ key: 'fontFamily', label: 'Font family' }], formatFontFamilyCss(font.family));
                                setFontPickerOpen(false);
                              }}
                            >
                              <span style={{ fontFamily: formatFontFamilyCss(font.family) }}>
                                {font.family}
                                {font.family === DEFAULT_PROJECT_FONT ? ' (Default)' : ''}
                              </span>
                              <span className={styles.fontCat}>{font.category}</span>
                            </button>
                          );
                        })}
                        {filteredFonts.length === 0 && fontSearch.trim() && (
                          <button
                            type="button"
                            className={styles.fontOption}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              const custom = fontSearch.trim();
                              if (typeof document !== 'undefined') ensureGoogleFontLoaded(document, custom);
                              update([{ key: 'fontFamily', label: 'Font family' }], formatFontFamilyCss(custom));
                              setFontPickerOpen(false);
                            }}
                          >
                            <span>Use &ldquo;{fontSearch.trim()}&rdquo; from Google Fonts</span>
                            <span className={styles.fontCat}>Custom</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className={styles.row2}>
                  <div className={styles.pill} data-changed={edits[changeId(target.id, 'fontWeight')] !== undefined || undefined}>
                    <select
                      className={styles.pillSelect}
                      aria-label="Font weight"
                      disabled={inactive}
                      value={values({ key: 'fontWeight', label: 'Weight' }).value}
                      onChange={(e) => update([{ key: 'fontWeight', label: 'Weight' }], e.target.value, e.target.value === '')}
                    >
                      <option value="">Weight · {values({ key: 'fontWeight', label: 'Weight' }).rendered || '400'}</option>
                      {fontWeightOptions.map(([val, lbl]) => <option key={val} value={val}>{lbl} ({val})</option>)}
                    </select>
                  </div>
                  {figmaPill({ key: 'fontSize', label: 'Font size', unit: 'px' }, 'Aa')}
                </div>

                <div className={styles.row2}>
                  {figmaPill({ key: 'lineHeight', label: 'Line height' }, '≡', { placeholder: 'Auto' })}
                  {figmaPill({ key: 'letterSpacing', label: 'Letter spacing', unit: 'px' }, '|A|', { placeholder: '0' })}
                </div>

                <div className={styles.row2}>
                  <div className={styles.segmented} role="group" aria-label="Text alignment">
                    {([
                      ['left', 'Align left', AlignLeft],
                      ['center', 'Align center', AlignCenter],
                      ['right', 'Align right', AlignRight],
                      ['justify', 'Justify', AlignJustify],
                    ] as const).map(([val, lbl, Glyph]) => (
                      <button
                        key={val}
                        type="button"
                        aria-label={lbl}
                        title={lbl}
                        disabled={inactive}
                        aria-pressed={current('textAlign') === val}
                        onClick={() => update([{ key: 'textAlign', label: 'Text align' }], val)}
                      >
                        <Glyph size={13} aria-hidden="true" />
                      </button>
                    ))}
                  </div>

                  <div className={styles.segmented} role="group" aria-label="Text style and decoration">
                    <button
                      type="button"
                      aria-label="Italic"
                      title="Italic"
                      disabled={inactive}
                      aria-pressed={current('fontStyle') === 'italic'}
                      onClick={() => update([{ key: 'fontStyle', label: 'Font style' }], current('fontStyle') === 'italic' ? 'normal' : 'italic')}
                    >
                      <Italic size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Underline"
                      title="Underline"
                      disabled={inactive}
                      aria-pressed={current('textDecorationLine').includes('underline')}
                      onClick={() => update([{ key: 'textDecorationLine', label: 'Decoration' }], current('textDecorationLine').includes('underline') ? 'none' : 'underline')}
                    >
                      <Underline size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Strikethrough"
                      title="Strikethrough"
                      disabled={inactive}
                      aria-pressed={current('textDecorationLine').includes('line-through')}
                      onClick={() => update([{ key: 'textDecorationLine', label: 'Decoration' }], current('textDecorationLine').includes('line-through') ? 'none' : 'line-through')}
                    >
                      <Strikethrough size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* 5. FILL (Figma UI3 exact unified swatch + hex + minus) */}
            <section className={styles.section} aria-label="Fill">
              <div className={styles.sectionHead}>
                <h3 className={styles.sectionTitle}>Fill</h3>
              </div>
              {colorRow({ key: 'backgroundColor', label: 'Background fill' }, 'BG')}
              {hasText && colorRow({ key: 'color', label: 'Text color' }, 'TXT')}
            </section>

            {/* 6. STROKE (Compact 1-line header + '+' when empty, expands when active) */}
            <section className={`${styles.section} ${!hasBorder ? styles.sectionCompact : ''}`} aria-label="Stroke">
              <div className={styles.sectionHead}>
                <h3 className={styles.sectionTitle}>Stroke</h3>
                <button
                  type="button"
                  className={styles.iconBtn}
                  aria-label={hasBorder ? 'Remove stroke' : 'Add stroke'}
                  title={hasBorder ? 'Remove stroke' : 'Add stroke'}
                  disabled={inactive}
                  onClick={() => {
                    if (hasBorder) {
                      update([{ key: 'borderStyle', label: 'Border style' }], 'none');
                    } else {
                      updateFields([
                        { field: { key: 'borderStyle', label: 'Border style' }, raw: 'solid' },
                        { field: { key: 'borderTopWidth', label: 'Border top', unit: 'px' }, raw: '1px' },
                        { field: { key: 'borderRightWidth', label: 'Border right', unit: 'px' }, raw: '1px' },
                        { field: { key: 'borderBottomWidth', label: 'Border bottom', unit: 'px' }, raw: '1px' },
                        { field: { key: 'borderLeftWidth', label: 'Border left', unit: 'px' }, raw: '1px' },
                      ]);
                    }
                  }}
                >
                  {hasBorder ? <Minus size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
                </button>
              </div>
              {hasBorder && (
                <>
                  {colorRow({ key: 'borderColor', label: 'Stroke color' })}
                  <div className={styles.row2Rail}>
                    {pairedPill(
                      [
                        { key: 'borderTopWidth', label: 'Border top', unit: 'px' },
                        { key: 'borderRightWidth', label: 'Border right', unit: 'px' },
                        { key: 'borderBottomWidth', label: 'Border bottom', unit: 'px' },
                        { key: 'borderLeftWidth', label: 'Border left', unit: 'px' },
                      ],
                      'Stroke width',
                      '═',
                    )}
                    <div className={styles.pill}>
                      <select
                        className={styles.pillSelect}
                        aria-label="Stroke style"
                        disabled={inactive}
                        value={values({ key: 'borderStyle', label: 'Border style' }).value || borderStyleVal}
                        onChange={(e) => update([{ key: 'borderStyle', label: 'Border style' }], e.target.value)}
                      >
                        <option value="solid">Solid</option>
                        <option value="dashed">Dashed</option>
                        <option value="dotted">Dotted</option>
                        <option value="none">None</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      aria-pressed={showIndividualBorder}
                      aria-label="Individual stroke widths"
                      data-tip="Individual sides"
                      data-tip-align="end"
                      onClick={() => setShowIndividualBorder((v) => !v)}
                    >
                      <Scan size={13} aria-hidden="true" />
                    </button>
                  </div>
                  {showIndividualBorder && (
                    <div className={styles.expandedBox}>
                      <div className={styles.row2}>
                        {figmaPill({ key: 'borderTopWidth', label: 'Border top', unit: 'px' }, 'T')}
                        {figmaPill({ key: 'borderRightWidth', label: 'Border right', unit: 'px' }, 'R')}
                      </div>
                      <div className={styles.row2}>
                        {figmaPill({ key: 'borderBottomWidth', label: 'Border bottom', unit: 'px' }, 'B')}
                        {figmaPill({ key: 'borderLeftWidth', label: 'Border left', unit: 'px' }, 'L')}
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* 7. EFFECTS (Compact 1-line header + '+' when empty) */}
            <section className={`${styles.section} ${!hasShadow ? styles.sectionCompact : ''}`} aria-label="Effects">
              <div className={styles.sectionHead}>
                <h3 className={styles.sectionTitle}>Effects</h3>
                <button
                  type="button"
                  className={styles.iconBtn}
                  aria-label={hasShadow ? 'Remove shadow effect' : 'Add shadow effect'}
                  title={hasShadow ? 'Remove shadow' : 'Add drop shadow'}
                  disabled={inactive}
                  onClick={() => update([{ key: 'boxShadow', label: 'Shadow' }], hasShadow ? 'none' : shadowPresets[1]![0])}
                >
                  {hasShadow ? <Minus size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
                </button>
              </div>
              {hasShadow && (
                <div className={styles.subBlock}>
                  <div className={styles.pill}>
                    <select
                      className={styles.pillSelect}
                      aria-label="Shadow preset"
                      disabled={inactive}
                      value={shadowPresets.some(([v]) => v === shadowVal) ? shadowVal : '__custom__'}
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          update([{ key: 'boxShadow', label: 'Shadow' }], e.target.value);
                        }
                      }}
                    >
                      {shadowPresets.map(([v, l]) => <option key={l} value={v}>Drop shadow · {l}</option>)}
                      <option value="__custom__">Custom shadow</option>
                    </select>
                  </div>
                  {figmaPill({ key: 'boxShadow', label: 'Box shadow' }, 'CSS')}
                </div>
              )}
            </section>

            {/* Contextual Link / Image / Input sections */}
            {target.tagName === 'a' && (
              <section className={styles.section} aria-label="Link">
                <div className={styles.sectionHead}>
                  <h3 className={styles.sectionTitle}>Link</h3>
                </div>
                {figmaPill({ key: 'href', label: 'Link URL' }, 'URL', { placeholder: 'https://…' })}
              </section>
            )}

            {['input', 'textarea'].includes(target.tagName) && (
              <section className={styles.section} aria-label="Input">
                <div className={styles.sectionHead}>
                  <h3 className={styles.sectionTitle}>Input</h3>
                </div>
                {figmaPill({ key: 'placeholder', label: 'Placeholder' }, 'Aa', { placeholder: 'Placeholder…' })}
              </section>
            )}

            {target.tagName === 'img' && (
              <section className={styles.section} aria-label="Image">
                <div className={styles.sectionHead}>
                  <h3 className={styles.sectionTitle}>Image</h3>
                </div>
                {figmaPill({ key: 'src', label: 'Image URL' }, 'SRC')}
                {figmaPill({ key: 'alt', label: 'Alt text' }, 'ALT')}
                {uploadImage && (
                  <label className={styles.uploadLabel}>
                    {uploading ? 'Uploading…' : 'Replace image'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={inactive}
                      onChange={async (event) => {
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
                      }}
                    />
                  </label>
                )}
              </section>
            )}
          </>
        )}
      </div>

      {/* Footer */}
      <footer className={styles.footer}>
        {(conflict || localError || previewError || error) && (
          <div className={styles.errorWrap} role="alert">
            <p className={styles.error}>
              {conflict
                ? 'File changed outside this edit. Rebase your draft or discard.'
                : localError || previewError || error}
            </p>
            {conflict && source !== null && (
              <button type="button" className={styles.rebaseBtn} onClick={() => setBase(source)}>
                Rebase
              </button>
            )}
          </div>
        )}

        {showChanges && dirty && (
          <div className={styles.changes}>
            {changes.map((change) => (
              <div key={changeId(change.target.id, change.key)} className={styles.changeRow}>
                <button type="button" onClick={() => pick(change.target.id)}>{change.target.label}</button>
                <small>{change.key}: {format(change.before)} → {format(change.value)}</small>
                <button
                  type="button"
                  disabled={saving}
                  aria-label={`Revert ${change.key} on ${change.target.label}`}
                  onClick={() => {
                    const id = changeId(change.target.id, change.key);
                    const next = { ...edits }; delete next[id]; commit(next);
                    setInvalid((curr) => { const n = { ...curr }; delete n[id]; return n; });
                  }}
                >
                  Revert
                </button>
              </div>
            ))}
          </div>
        )}

        <div className={styles.status}>
          {dirty ? (
            <button
              type="button"
              className={styles.reviewBtn}
              onClick={() => setShowChanges(!showChanges)}
              aria-expanded={showChanges}
            >
              <span className={styles.reviewDot} aria-hidden="true" />
              <span>{changes.length} change{changes.length === 1 ? '' : 's'} · Review</span>
              <ChevronDown size={12} aria-hidden="true" style={{ transform: showChanges ? 'rotate(180deg)' : undefined }} />
            </button>
          ) : (
            <span role="status" className={styles.statusSynced}>{status || 'Synced'}</span>
          )}
          {dirty && (
            <button
              type="button"
              className={styles.compareBtn}
              aria-pressed={compare}
              onClick={() => setCompare(!compare)}
            >
              <SplitSquareHorizontal size={12} aria-hidden="true" />
              <span>{compare ? 'Show draft' : 'Compare'}</span>
            </button>
          )}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.footerIconBtn}
            aria-label="Undo visual edit"
            title="Undo (Cmd+Z)"
            disabled={disabled || (!actions.current.undo.length && !history.undo && !Object.keys(invalid).length)}
            onClick={() => undo(false)}
          >
            <Icon name="undo" size={14} />
          </button>
          <button
            type="button"
            className={styles.footerIconBtn}
            aria-label="Redo visual edit"
            title="Redo (Cmd+Shift+Z)"
            disabled={disabled || (!actions.current.redo.length && !history.redo)}
            onClick={() => undo(true)}
          >
            <Icon name="redo" size={14} />
          </button>
          <span className={styles.actionsSpacer} />
          {isReactTailwind ? (
            <>
              <span className={styles.status} aria-live="polite">
                {saving || busy ? 'Syncing…' : dirty ? 'Pending…' : status || 'Auto-saved'}
              </span>
              {dirty && (
                <button type="button" className={styles.primaryBtn} disabled={blocked || readOnly} onClick={() => void save()}>
                  Save now
                </button>
              )}
            </>
          ) : (
            <>
              <button type="button" className={styles.secondaryBtn} disabled={!dirty || saving || busy} onClick={discard}>
                Discard
              </button>
              <button type="button" className={styles.primaryBtn} disabled={!dirty || blocked || readOnly} onClick={() => void save()}>
                {saving || busy ? 'Saving…' : 'Save'}
              </button>
            </>
          )}
        </div>
      </footer>

      {pending && (
        <div className={styles.backdrop}>
          <div role="dialog" aria-modal="true" aria-label="Unsaved visual edits" className={styles.dialog}>
            <strong>Unsaved visual edits</strong>
            <p>Save this draft before leaving Visual Edit?</p>
            <div className={styles.dialogActions}>
              <button type="button" className={styles.stayBtn} autoFocus onClick={() => { pending.resolve(false); setPending(null); }}>
                Stay
              </button>
              <div className={styles.actions}>
                <button type="button" className={styles.secondaryBtn} disabled={saving} onClick={() => { discard(); pending.resolve(true); setPending(null); }}>
                  Discard
                </button>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={blocked || readOnly}
                  onClick={async () => { if (await save()) { pending.resolve(true); setPending(null); } }}
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
