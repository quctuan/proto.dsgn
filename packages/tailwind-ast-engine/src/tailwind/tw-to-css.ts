import {
  FONT_SIZE_PX_TO_TOKEN,
  FONT_WEIGHT_TO_TOKEN,
  RADIUS_PX_TO_TOKEN,
  SPACING_PX_TO_TOKEN,
} from './scale-v4';

const TOKEN_TO_SPACING_PX = Object.fromEntries(
  Object.entries(SPACING_PX_TO_TOKEN).map(([px, tok]) => [tok, px]),
);
const TOKEN_TO_FONT_SIZE_PX = Object.fromEntries(
  Object.entries(FONT_SIZE_PX_TO_TOKEN).map(([px, tok]) => [tok, px]),
);
const TOKEN_TO_FONT_WEIGHT = Object.fromEntries(
  Object.entries(FONT_WEIGHT_TO_TOKEN)
    .filter(([k]) => /^\d+$/.test(k))
    .map(([w, tok]) => [tok, w]),
);
const TOKEN_TO_RADIUS_PX = Object.fromEntries(
  Object.entries(RADIUS_PX_TO_TOKEN).map(([px, tok]) => [tok, px]),
);

function decodeArbitrary(token: string): string | null {
  const m = token.match(/^\[(.+)\]$/);
  return m?.[1] ? m[1].replace(/_/g, ' ') : null;
}

function resolveSpacing(val: string): string {
  const arb = decodeArbitrary(val);
  if (arb) return arb;
  if (val === 'auto') return 'auto';
  if (val === 'full') return '100%';
  if (val === 'fit') return 'fit-content';
  return TOKEN_TO_SPACING_PX[val] ?? val;
}

function decodeColor(token: string): string {
  const arb = decodeArbitrary(token);
  if (arb) return arb;
  if (token === 'white') return '#ffffff';
  if (token === 'black') return '#000000';
  return token;
}

/**
 * Extracts structured CSS/Inspector values from a list of Tailwind utility classes
 * so the Right Inspector can display direct authored values cleanly.
 */
export function tailwindClassesToStyleMap(classes: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};

  for (const cls of classes) {
    // Skip responsive/state variants for base property display
    if (cls.includes(':')) continue;

    if (cls === 'static' || cls === 'relative' || cls === 'absolute' || cls === 'fixed' || cls === 'sticky') {
      out.position = cls;
      continue;
    }

    if (cls === 'flex' || cls === 'inline-flex' || cls === 'grid' || cls === 'block' || cls === 'inline-block' || cls === 'inline') {
      out.display = cls;
      continue;
    }
    if (cls === 'hidden') {
      out.display = 'none';
      continue;
    }
    if (cls === 'flex-row') { out.flexDirection = 'row'; continue; }
    if (cls === 'flex-col') { out.flexDirection = 'column'; continue; }
    if (cls === 'flex-row-reverse') { out.flexDirection = 'row-reverse'; continue; }
    if (cls === 'flex-col-reverse') { out.flexDirection = 'column-reverse'; continue; }
    if (cls === 'flex-wrap') { out.flexWrap = 'wrap'; continue; }
    if (cls === 'flex-nowrap') { out.flexWrap = 'nowrap'; continue; }

    if (cls.startsWith('justify-')) {
      const v = cls.slice('justify-'.length);
      const map: Record<string, string> = {
        start: 'flex-start',
        center: 'center',
        end: 'flex-end',
        between: 'space-between',
        around: 'space-around',
        evenly: 'space-evenly',
      };
      if (map[v]) out.justifyContent = map[v];
      continue;
    }
    if (cls.startsWith('items-')) {
      const v = cls.slice('items-'.length);
      const map: Record<string, string> = {
        start: 'flex-start',
        center: 'center',
        end: 'flex-end',
        stretch: 'stretch',
        baseline: 'baseline',
      };
      if (map[v]) out.alignItems = map[v];
      continue;
    }
    if (cls.startsWith('self-')) {
      const v = cls.slice('self-'.length);
      const map: Record<string, string> = {
        auto: 'auto',
        start: 'flex-start',
        center: 'center',
        end: 'flex-end',
        stretch: 'stretch',
        baseline: 'baseline',
      };
      if (map[v]) out.alignSelf = map[v];
      continue;
    }

    if (cls.startsWith('gap-x-')) { out.columnGap = resolveSpacing(cls.slice(6)); continue; }
    if (cls.startsWith('gap-y-')) { out.rowGap = resolveSpacing(cls.slice(6)); continue; }
    if (cls.startsWith('gap-')) { out.gap = resolveSpacing(cls.slice(4)); continue; }

    if (cls.startsWith('p-')) { out.padding = resolveSpacing(cls.slice(2)); continue; }
    if (cls.startsWith('px-')) {
      const v = resolveSpacing(cls.slice(3));
      out.paddingLeft = v;
      out.paddingRight = v;
      continue;
    }
    if (cls.startsWith('py-')) {
      const v = resolveSpacing(cls.slice(3));
      out.paddingTop = v;
      out.paddingBottom = v;
      continue;
    }
    if (cls.startsWith('pt-')) { out.paddingTop = resolveSpacing(cls.slice(3)); continue; }
    if (cls.startsWith('pr-')) { out.paddingRight = resolveSpacing(cls.slice(3)); continue; }
    if (cls.startsWith('pb-')) { out.paddingBottom = resolveSpacing(cls.slice(3)); continue; }
    if (cls.startsWith('pl-')) { out.paddingLeft = resolveSpacing(cls.slice(3)); continue; }

    if (cls.startsWith('m-')) { out.margin = resolveSpacing(cls.slice(2)); continue; }
    if (cls.startsWith('mx-')) {
      const v = resolveSpacing(cls.slice(3));
      out.marginLeft = v;
      out.marginRight = v;
      continue;
    }
    if (cls.startsWith('my-')) {
      const v = resolveSpacing(cls.slice(3));
      out.marginTop = v;
      out.marginBottom = v;
      continue;
    }
    if (cls.startsWith('mt-')) { out.marginTop = resolveSpacing(cls.slice(3)); continue; }
    if (cls.startsWith('mr-')) { out.marginRight = resolveSpacing(cls.slice(3)); continue; }
    if (cls.startsWith('mb-')) { out.marginBottom = resolveSpacing(cls.slice(3)); continue; }
    if (cls.startsWith('ml-')) { out.marginLeft = resolveSpacing(cls.slice(3)); continue; }

    if (cls.startsWith('w-')) { out.width = resolveSpacing(cls.slice(2)); continue; }
    if (cls.startsWith('h-')) { out.height = resolveSpacing(cls.slice(2)); continue; }
    if (cls.startsWith('rounded-')) {
      const rest = cls.slice('rounded-'.length);
      const arb = decodeArbitrary(rest);
      out.borderRadius = arb ?? TOKEN_TO_RADIUS_PX[rest] ?? rest;
      continue;
    }
    if (cls === 'rounded') { out.borderRadius = '4px'; continue; }

    if (cls.startsWith('text-')) {
      const rest = cls.slice(5);
      if (['wrap', 'nowrap', 'balance', 'pretty'].includes(rest)) continue;
      if (['left', 'center', 'right', 'justify', 'start', 'end'].includes(rest)) {
        out.textAlign = rest;
      } else if (TOKEN_TO_FONT_SIZE_PX[rest]) {
        out.fontSize = TOKEN_TO_FONT_SIZE_PX[rest];
      } else {
        const arb = decodeArbitrary(rest);
        if (arb && /^[\d.]+(?:px|rem|em)$/.test(arb)) out.fontSize = arb;
        else out.color = decodeColor(rest);
      }
      continue;
    }
    if (cls.startsWith('font-')) {
      const rest = cls.slice(5);
      if (TOKEN_TO_FONT_WEIGHT[rest]) {
        out.fontWeight = TOKEN_TO_FONT_WEIGHT[rest];
      } else if (rest === 'sans' || rest === 'serif' || rest === 'mono') {
        out.fontFamily = rest === 'mono' ? 'monospace' : rest === 'serif' ? 'serif' : 'sans-serif';
      } else {
        const arb = decodeArbitrary(rest);
        if (arb && !/^\d+$/.test(arb)) out.fontFamily = arb;
      }
      continue;
    }
    if (cls.startsWith('bg-')) {
      const rest = cls.slice(3);
      out.backgroundColor = decodeColor(rest);
      continue;
    }
    if (cls === 'border') { out.borderWidth = '1px'; continue; }
    if (cls === 'border-0') { out.borderWidth = '0px'; continue; }
    if (cls === 'border-2') { out.borderWidth = '2px'; continue; }
    if (cls === 'border-4') { out.borderWidth = '4px'; continue; }
    if (cls === 'border-8') { out.borderWidth = '8px'; continue; }
    if (cls === 'italic') { out.fontStyle = 'italic'; continue; }
    if (cls === 'not-italic') { out.fontStyle = 'normal'; continue; }
    if (cls === 'underline' || cls === 'line-through') { out.textDecorationLine = cls; continue; }
  }

  return out;
}
