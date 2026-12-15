import type { AstPatchResult, CustomThemeTokens, ElementOid } from '@open-design/tailwind-ast-engine';
import {
  buildReactTailwindEditSource,
  detectProjectSourceKind,
  parseOid,
} from './react-tailwind-adapter';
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
  const cssSupports = typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
    ? CSS.supports(visualEditCssName(key), value)
    : true;
  if (/[;{}]|url\s*\(/i.test(value) || !cssSupports) {
    return 'Enter a valid CSS value for this property.';
  }
  return null;
}

export type BuildVisualEditSourceOptions = {
  fileName?: string;
  theme?: CustomThemeTokens;
};

export type BuildVisualEditSourceResult =
  | {
      ok: true;
      source: string;
      oidRemap?: Record<ElementOid, ElementOid>;
      appliedClasses?: string[];
    }
  | {
      ok: false;
      error: string;
      errorCode?: AstPatchResult['errorCode'];
    };

export function buildVisualEditSource(
  source: string,
  changes: readonly VisualEditChange[],
  options?: BuildVisualEditSourceOptions,
): BuildVisualEditSourceResult {
  const isReactTailwind =
    detectProjectSourceKind(options?.fileName, source) === 'react-tailwind' ||
    (changes.length > 0 && Boolean(parseOid(changes[0]!.target.id)));

  if (isReactTailwind) {
    for (const change of changes) {
      const error = visualEditValueError(change.key, change.value);
      if (error) return { ok: false, error };
    }
    const result = buildReactTailwindEditSource(source, changes, options?.theme);
    if (!result.ok) {
      return {
        ok: false,
        error: result.error ?? 'Could not apply the React + Tailwind edit.',
        ...(result.errorCode ? { errorCode: result.errorCode } : {}),
      };
    }
    return {
      ok: true,
      source: result.source,
      oidRemap: result.oidRemap,
      ...(result.appliedClasses ? { appliedClasses: result.appliedClasses } : {}),
    };
  }

  let draft = source;
  for (const change of changes) {
    const { target, key, value, before } = change;
    const original = inspectVisualEditSource(source, target);
    // Runtime-rendered elements have no static source node; their edits
    // persist through the runtime-override layer in applyManualEditPatch.
    if (!original && !target.id.startsWith('runtime-')) {
      return { ok: false, error: 'The selected element no longer maps to a unique source element.' };
    }
    const error = visualEditValueError(key, value);
    if (error) return { ok: false, error };
    // Text content is patched separately from the link URL to preserve labels
    // with icons and to avoid one patch overwriting another field in the batch.
    const patch = key === 'text'
      ? { id: target.id, kind: 'set-text' as const, value }
      : isVisualEditAttribute(key)
        ? { id: target.id, kind: 'set-attributes' as const, attributes: { [key]: value } }
        : { id: target.id, kind: 'set-style' as const, styles: { [key]: value } };
    if (key === 'text' && original && original.text !== before) {
      return { ok: false, error: 'This text no longer matches the editable source.' };
    }
    const result = applyManualEditPatch(draft, patch);
    if (!result.ok) return { ok: false, error: result.error ?? 'Could not apply the edit.' };
    draft = result.source;
  }
  return { ok: true, source: draft };
}
