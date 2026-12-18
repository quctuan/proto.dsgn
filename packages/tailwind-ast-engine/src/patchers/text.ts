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

function surroundingWhitespace(node: t.JSXText | undefined): { lead: string; trail: string } {
  if (!node) return { lead: '', trail: '' };
  return {
    lead: node.value.match(/^\s*/)?.[0] ?? '',
    trail: node.value.match(/\s*$/)?.[0] ?? '',
  };
}

/**
 * Writes `value` as the element's text. Strategy by shape (see
 * `analyzeTextEditability`): replace the sole text fragment (static node or
 * expression container, wherever it sits in the subtree) so surrounding
 * markup like an icon sibling survives; otherwise replace the element's
 * whole children range with plain text (mixed static/dynamic fragments or
 * inline-only markup flattened by the user's explicit edit).
 */
export function patchJsxText(
  ms: MagicString,
  jsxEl: t.JSXElement,
  value: string,
): { ok: boolean; error?: string; errorCode?: 'DYNAMIC_TEXT_USE_AI' } {
  const analysis = analyzeTextEditability(jsxEl);
  if (!analysis.canDirectEditText) {
    return {
      ok: false,
      error: 'Element contains nested block content; select the text element inside it to edit its text.',
      errorCode: 'DYNAMIC_TEXT_USE_AI',
    };
  }

  const safeValue = escapeJsxText(value);

  // Sole static text fragment: overwrite just that node, preserving the
  // leading/trailing indentation whitespace from the original JSXText.
  if (analysis.textNode && analysis.textNode.start != null && analysis.textNode.end != null) {
    const { lead, trail } = surroundingWhitespace(analysis.textNode);
    ms.overwrite(analysis.textNode.start, analysis.textNode.end, `${lead}${safeValue}${trail}`);
    return { ok: true };
  }

  // Sole expression fragment (`<div>{order.id}</div>`, possibly nested):
  // replace the whole container — braces included — with static text.
  if (analysis.expressionNode && analysis.expressionNode.start != null && analysis.expressionNode.end != null) {
    ms.overwrite(analysis.expressionNode.start, analysis.expressionNode.end, safeValue);
    return { ok: true };
  }

  // Empty element: <div></div> -> <div>value</div>
  if (analysis.slots.length === 0) {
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

  // Flatten: replace the entire children range with the edited plain text.
  const first = jsxEl.children[0];
  const last = jsxEl.children[jsxEl.children.length - 1];
  if (!first || !last || first.start == null || last.end == null) {
    return {
      ok: false,
      error: 'Cannot rewrite this element\'s text content.',
      errorCode: 'DYNAMIC_TEXT_USE_AI',
    };
  }
  const lead = first.type === 'JSXText' ? surroundingWhitespace(first).lead : '';
  const trail = last.type === 'JSXText' ? surroundingWhitespace(last).trail : '';
  ms.overwrite(first.start, last.end, `${lead}${safeValue}${trail}`);
  return { ok: true };
}
