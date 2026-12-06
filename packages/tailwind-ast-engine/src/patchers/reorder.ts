import type MagicString from 'magic-string';
import type * as t from '@babel/types';
import { parseOid } from '../instrument';
import type { ElementOid } from '../types';

/**
 * Reorders a direct JSXElement child inside its parent Flex/Grid container,
 * preserving exact source code and formatting of all siblings.
 * Adapted from Onlook (Apache-2.0) code-edit/move.ts concepts using magic-string.
 */
export function patchReorderJsxChild(
  ms: MagicString,
  source: string,
  parentEl: t.JSXElement,
  childOid: ElementOid,
  toIndex: number,
): { ok: boolean; error?: string; errorCode?: 'INVALID_REORDER' } {
  const parsedChild = parseOid(childOid);
  if (!parsedChild) {
    return { ok: false, error: `Invalid child oid: ${childOid}`, errorCode: 'INVALID_REORDER' };
  }

  const elementChildren = parentEl.children.filter(
    (c): c is t.JSXElement => c.type === 'JSXElement',
  );
  const fromIndex = elementChildren.findIndex(
    (el) =>
      el.openingElement.start === parsedChild.start &&
      el.openingElement.end === parsedChild.end,
  );

  if (fromIndex < 0) {
    return {
      ok: false,
      error: 'Target child is not a direct static JSXElement of the parent container.',
      errorCode: 'INVALID_REORDER',
    };
  }

  const clampedTo = Math.max(0, Math.min(elementChildren.length - 1, toIndex));
  if (fromIndex === clampedTo) return { ok: true };

  // Build reordered sequence of raw source slices for each direct JSXElement child,
  // then overwrite each child slot in-place to preserve surrounding whitespace & indentation cleanly.
  const slices = elementChildren.map((el) => {
    if (el.start == null || el.end == null) {
      throw new Error('Missing JSXElement bounds for reorder.');
    }
    return source.slice(el.start, el.end);
  });

  const [moved] = slices.splice(fromIndex, 1);
  if (moved === undefined) {
    return { ok: false, error: 'Could not extract moved child slice.', errorCode: 'INVALID_REORDER' };
  }
  slices.splice(clampedTo, 0, moved);

  for (let i = 0; i < elementChildren.length; i++) {
    const slot = elementChildren[i]!;
    const nextCode = slices[i]!;
    if (slot.start != null && slot.end != null && source.slice(slot.start, slot.end) !== nextCode) {
      ms.overwrite(slot.start, slot.end, nextCode);
    }
  }

  return { ok: true };
}
