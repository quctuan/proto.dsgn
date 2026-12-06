import type MagicString from 'magic-string';
import type * as t from '@babel/types';
import { classifyClassNameAttr } from '../instrument';
import { CN_HELPER_NAMES, getClassNameAttribute } from '../parse';
import { cssStylesToTailwindDelta } from '../tailwind/css-to-tw';
import { mergeStyleDelta, mergeTailwindClasses } from '../tailwind/merge';
import type { CustomThemeTokens } from '../types';

export interface StylePatchOutcome {
  ok: boolean;
  appliedClasses?: string[];
  error?: string;
  errorCode?: 'DYNAMIC_CLASS_USE_AI';
}

function patchClassAttribute(
  ms: MagicString,
  opening: t.JSXOpeningElement,
  computeNext: (existing: string) => string,
): StylePatchOutcome {
  const attr = getClassNameAttribute(opening);
  const kind = classifyClassNameAttr(attr);

  if (kind === 'dynamic-expr') {
    return {
      ok: false,
      error: 'Dynamic className expression cannot be patched directly. Use AI Edit or UI Annotation.',
      errorCode: 'DYNAMIC_CLASS_USE_AI',
    };
  }

  if (kind === 'missing') {
    const next = computeNext('');
    if (!next) return { ok: true, appliedClasses: [] };
    if (opening.name.end == null) {
      return { ok: false, error: 'Missing JSX tag name bounds.' };
    }
    ms.appendLeft(opening.name.end, ` className=${JSON.stringify(next)}`);
    return { ok: true, appliedClasses: next.split(/\s+/).filter(Boolean) };
  }

  if (!attr || !attr.value || attr.start == null || attr.end == null) {
    return { ok: false, error: 'Malformed className attribute.' };
  }

  if (attr.value.type === 'StringLiteral' && attr.value.start != null && attr.value.end != null) {
    const next = computeNext(attr.value.value);
    if (!next) {
      // Remove empty className attribute cleanly (including leading space if present)
      ms.remove(attr.start, attr.end);
      return { ok: true, appliedClasses: [] };
    }
    ms.overwrite(attr.value.start, attr.value.end, JSON.stringify(next));
    return { ok: true, appliedClasses: next.split(/\s+/).filter(Boolean) };
  }

  if (attr.value.type === 'JSXExpressionContainer') {
    const expr = attr.value.expression;
    if (expr.type === 'StringLiteral' && expr.start != null && expr.end != null) {
      const next = computeNext(expr.value);
      ms.overwrite(expr.start, expr.end, JSON.stringify(next));
      return { ok: true, appliedClasses: next.split(/\s+/).filter(Boolean) };
    }

    if (
      expr.type === 'CallExpression' &&
      expr.callee.type === 'Identifier' &&
      CN_HELPER_NAMES.has(expr.callee.name)
    ) {
      const first = expr.arguments[0];
      if (first && first.type === 'StringLiteral' && first.start != null && first.end != null) {
        const next = computeNext(first.value);
        ms.overwrite(first.start, first.end, JSON.stringify(next));
        return { ok: true, appliedClasses: next.split(/\s+/).filter(Boolean) };
      }
      // cn(cond && "...") -> prepend a static base string literal as arg0
      if (first && first.start != null) {
        const next = computeNext('');
        if (next) ms.appendLeft(first.start, `${JSON.stringify(next)}, `);
        return { ok: true, appliedClasses: next.split(/\s+/).filter(Boolean) };
      }
      // Empty cn() -> insert arg0
      if (expr.end != null) {
        const next = computeNext('');
        if (next) ms.appendLeft(expr.end - 1, JSON.stringify(next));
        return { ok: true, appliedClasses: next.split(/\s+/).filter(Boolean) };
      }
    }

    if (expr.type === 'TemplateLiteral' && expr.quasis[0]) {
      const q0 = expr.quasis[0];
      if (q0.start != null && q0.end != null) {
        const hadTrailingSpace = /\s$/.test(q0.value.raw);
        const next = computeNext(q0.value.raw);
        const suffix = expr.expressions.length > 0 && (hadTrailingSpace || next.length > 0) ? ' ' : '';
        ms.overwrite(q0.start, q0.end, next + suffix);
        return { ok: true, appliedClasses: next.split(/\s+/).filter(Boolean) };
      }
    }
  }

  return {
    ok: false,
    error: 'Unsupported className AST shape. Use AI Edit or UI Annotation.',
    errorCode: 'DYNAMIC_CLASS_USE_AI',
  };
}

export function patchTailwindStyles(
  ms: MagicString,
  opening: t.JSXOpeningElement,
  styles: Record<string, string | null>,
  theme?: CustomThemeTokens,
): StylePatchOutcome {
  const delta = cssStylesToTailwindDelta(styles, theme);
  return patchClassAttribute(ms, opening, (existing) => mergeStyleDelta(existing, delta));
}

export function patchRawClasses(
  ms: MagicString,
  opening: t.JSXOpeningElement,
  add?: readonly string[],
  remove?: readonly string[],
): StylePatchOutcome {
  return patchClassAttribute(ms, opening, (existing) =>
    mergeTailwindClasses(existing, { add, remove }),
  );
}
