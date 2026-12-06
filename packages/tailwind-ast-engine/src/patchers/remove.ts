import type MagicString from 'magic-string';
import type * as t from '@babel/types';

export function patchRemoveJsxNode(
  ms: MagicString,
  source: string,
  jsxEl: t.JSXElement,
): { ok: boolean; error?: string } {
  if (jsxEl.start == null || jsxEl.end == null) {
    return { ok: false, error: 'Missing JSXElement byte range.' };
  }

  let start = jsxEl.start;
  let end = jsxEl.end;

  // Clean up leading indentation on the same line and trailing newline if the element sits on its own line
  const lineStart = source.lastIndexOf('\n', start - 1);
  if (lineStart >= 0 && /^[ \t]*$/.test(source.slice(lineStart + 1, start))) {
    start = lineStart + 1;
    if (source[end] === '\n') end += 1;
    else if (source[end] === '\r' && source[end + 1] === '\n') end += 2;
  }

  ms.remove(start, end);
  return { ok: true };
}
