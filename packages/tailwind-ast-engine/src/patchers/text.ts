import type MagicString from 'magic-string';
import type * as t from '@babel/types';
import { analyzeTextEditability } from '../instrument';

function escapeJsxText(value: string): string {
  return value.replace(/[{}<>]/g, (ch) => {
    if (ch === '{') return '&#123;';
    if (ch === '}') return '&#125;';
    if (ch === '<') return '&lt;';
    return '&gt;';
  });
}

export function patchJsxText(
  ms: MagicString,
  jsxEl: t.JSXElement,
  value: string,
): { ok: boolean; error?: string; errorCode?: 'DYNAMIC_TEXT_USE_AI' } {
  const analysis = analyzeTextEditability(jsxEl);
  if (!analysis.canDirectEditText) {
    return {
      ok: false,
      error: 'Element contains dynamic expressions or nested elements; use AI Edit or UI Annotation.',
      errorCode: 'DYNAMIC_TEXT_USE_AI',
    };
  }

  const safeValue = escapeJsxText(value);
  if (analysis.textNode && analysis.textNode.start != null && analysis.textNode.end != null) {
    // Preserve leading/trailing indentation whitespace from the original JSXText node
    const raw = analysis.textNode.value;
    const leadMatch = raw.match(/^\s*/);
    const trailMatch = raw.match(/\s*$/);
    const lead = leadMatch?.[0] ?? '';
    const trail = trailMatch?.[0] ?? '';
    ms.overwrite(analysis.textNode.start, analysis.textNode.end, `${lead}${safeValue}${trail}`);
    return { ok: true };
  }

  // Empty element: <div></div> -> <div>value</div>
  if (!jsxEl.openingElement.selfClosing && jsxEl.openingElement.end != null) {
    ms.appendRight(jsxEl.openingElement.end, safeValue);
    return { ok: true };
  }

  return {
    ok: false,
    error: 'Cannot set text on a self-closing JSX element.',
    errorCode: 'DYNAMIC_TEXT_USE_AI',
  };
}
