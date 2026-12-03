import { applyManualEditPatch, inspectVisualEditSource } from './source-patches';
import type { ManualEditStyles, ManualEditTarget } from './types';

export type VisualEditKey = keyof ManualEditStyles | 'fontStyle' | 'textDecorationLine'
  | 'left' | 'top' | 'text' | 'href' | 'src' | 'alt' | 'placeholder';
export type VisualEditChange = {
  target: Pick<ManualEditTarget, 'id' | 'tagName' | 'label'>;
  key: VisualEditKey;
  before: string;
  value: string;
  /** Source text node address relative to the editable element. */
  textPath?: number[];
};

export const visualEditAttributeKeys = ['href', 'src', 'alt', 'placeholder'] as const;
type EditableAttribute = typeof visualEditAttributeKeys[number];

export function isVisualEditAttribute(key: VisualEditKey): key is EditableAttribute {
  return visualEditAttributeKeys.some((attribute) => attribute === key);
}

export function visualEditCssName(key: string): string {
  return key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
}

export function visualEditValueError(key: VisualEditKey, value: string): string | null {
  if (key === 'href' || key === 'src') {
    if (!value.trim()) return key === 'src' ? 'Enter an image path or URL.' : null;
    try {
      const { protocol } = new URL(value, 'https://preview.invalid/');
      const allowed = key === 'href'
        ? ['http:', 'https:', 'mailto:', 'tel:']
        : ['http:', 'https:'];
      if (!allowed.includes(protocol)) return 'Use a relative path or a supported URL.';
    } catch {
      return 'Enter a valid URL.';
    }
  }
  if (key === 'text' || isVisualEditAttribute(key) || value === '') return null;
  if (/^(padding|gap|rowGap|columnGap|border.*Width|border.*Radius|fontSize|width|height|minWidth|minHeight|maxWidth|maxHeight)/.test(key)
    && /^\s*-\s*(?:\d|\.)/.test(value)) return 'Enter zero or a positive value.';
  if (key === 'opacity' && !value.startsWith('var(')) {
    const fraction = value.endsWith('%') ? Number(value.slice(0, -1)) / 100 : Number(value);
    if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) return 'Enter a value from 0 to 1.';
  }
  if (/[;{}]|url\s*\(/i.test(value) || !CSS.supports(visualEditCssName(key), value)) {
    return 'Enter a valid CSS value for this property.';
  }
  return null;
}

export function buildVisualEditSource(source: string, changes: readonly VisualEditChange[]) {
  let draft = source;
  for (const change of changes) {
    const { target, key, value, before } = change;
    const original = inspectVisualEditSource(source, target);
    if (!original) return { ok: false as const, error: 'The selected element no longer maps to a unique source element.' };
    const error = visualEditValueError(key, value);
    if (error) return { ok: false as const, error };
    // Text content is patched separately from the link URL to preserve labels
    // with icons and to avoid one patch overwriting another field in the batch.
    const patch = key === 'text'
      ? { id: target.id, kind: 'set-text' as const, value }
      : isVisualEditAttribute(key)
        ? { id: target.id, kind: 'set-attributes' as const, attributes: { [key]: value } }
        : { id: target.id, kind: 'set-style' as const, styles: { [key]: value } };
    if (key === 'text' && original.text !== before) {
      return { ok: false as const, error: 'This text no longer matches the editable source.' };
    }
    const result = applyManualEditPatch(draft, patch);
    if (!result.ok) return { ok: false as const, error: result.error ?? 'Could not apply the edit.' };
    draft = result.source;
  }
  return { ok: true as const, source: draft };
}
