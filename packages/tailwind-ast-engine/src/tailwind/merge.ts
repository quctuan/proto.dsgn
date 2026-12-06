import { twMerge } from 'tailwind-merge';
import type { TailwindStyleDelta } from './css-to-tw';

/**
 * Applies removals and additions to an existing space-separated class list,
 * using tailwind-merge to eliminate conflicting utility classes cleanly.
 */
export function mergeTailwindClasses(
  existingClassString: string,
  delta: { add?: readonly string[]; remove?: readonly string[]; removePatterns?: readonly RegExp[] },
): string {
  const existingTokens = existingClassString
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const removeSet = new Set(delta.remove ?? []);
  const removePatterns = delta.removePatterns ?? [];

  const filtered = existingTokens.filter((tok) => {
    if (removeSet.has(tok)) return false;
    for (const rx of removePatterns) {
      if (rx.test(tok)) return false;
    }
    return true;
  });

  const additions = (delta.add ?? []).filter(Boolean);
  return twMerge(...filtered, ...additions);
}

export function mergeStyleDelta(existingClassString: string, delta: TailwindStyleDelta): string {
  return mergeTailwindClasses(existingClassString, {
    add: delta.add,
    removePatterns: delta.removePatterns,
  });
}
