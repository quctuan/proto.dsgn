import type MagicString from 'magic-string';
import type * as t from '@babel/types';

export function patchJsxAttributes(
  ms: MagicString,
  opening: t.JSXOpeningElement,
  attrs: Record<string, string | null>,
): { ok: boolean; error?: string } {
  const existing = new Map<string, t.JSXAttribute>();
  for (const attr of opening.attributes) {
    if (attr.type === 'JSXAttribute' && attr.name.type === 'JSXIdentifier') {
      existing.set(attr.name.name, attr);
    }
  }

  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'className' || key.startsWith('data-oid')) continue;
    const found = existing.get(key);

    if (value === null || value === '') {
      if (found && found.start != null && found.end != null) {
        ms.remove(found.start, found.end);
      }
      continue;
    }

    if (found && found.value && found.value.start != null && found.value.end != null) {
      ms.overwrite(found.value.start, found.value.end, JSON.stringify(value));
    } else if (found && found.start != null && found.end != null) {
      ms.overwrite(found.start, found.end, `${key}=${JSON.stringify(value)}`);
    } else if (opening.name.end != null) {
      ms.appendLeft(opening.name.end, ` ${key}=${JSON.stringify(value)}`);
    }
  }

  return { ok: true };
}
