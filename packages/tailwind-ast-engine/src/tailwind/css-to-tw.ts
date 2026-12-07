import type { CustomThemeTokens } from '../types';
import {
  ALIGN_ITEMS_TO_TW,
  BORDER_STYLE_TO_TW,
  DISPLAY_TO_TW,
  FLEX_DIR_TO_TW,
  FLEX_WRAP_TO_TW,
  FONT_SIZE_PX_TO_TOKEN,
  FONT_WEIGHT_TO_TOKEN,
  JUSTIFY_TO_TW,
  NAMED_COLOR_TO_TOKEN,
  OVERFLOW_TO_TW,
  RADIUS_PX_TO_TOKEN,
  SPACING_PX_TO_TOKEN,
  TEXT_ALIGN_TO_TW,
  normalizeHexColor,
} from './scale-v4';

export interface TailwindStyleDelta {
  add: string[];
  removePatterns: RegExp[];
}

const POSITION_TO_TW: Record<string, string> = {
  static: 'static',
  relative: 'relative',
  absolute: 'absolute',
  fixed: 'fixed',
  sticky: 'sticky',
};

const ALIGN_SELF_TO_TW: Record<string, string> = {
  auto: 'self-auto',
  'flex-start': 'self-start',
  start: 'self-start',
  'flex-end': 'self-end',
  end: 'self-end',
  center: 'self-center',
  stretch: 'self-stretch',
  baseline: 'self-baseline',
};

const SEMANTIC_COLOR_TOKEN_RE =
  /^(background|foreground|card|card-foreground|popover|popover-foreground|primary|primary-foreground|secondary|secondary-foreground|muted|muted-foreground|accent|accent-foreground|destructive|destructive-foreground|border|input|ring|chart-[1-5]|sidebar(?:-[a-z]+)?|surface|brand)(\/\d{1,3})?$/;

function sanitizeArbitrary(val: string): string {
  return val.trim().replace(/\s+/g, '_');
}

function spacingUtility(prefix: string, raw: string, theme?: CustomThemeTokens): string {
  const v = raw.trim().toLowerCase();
  if (v === 'auto') return `${prefix}-auto`;
  const custom = theme?.spacing?.[v];
  if (custom) return `${prefix}-${custom}`;
  const scale = SPACING_PX_TO_TOKEN[v];
  if (scale !== undefined) return `${prefix}-${scale}`;
  return `${prefix}-[${sanitizeArbitrary(raw)}]`;
}

function sizeUtility(prefix: 'w' | 'h' | 'min-w' | 'max-w' | 'min-h' | 'max-h', raw: string, theme?: CustomThemeTokens): string {
  const v = raw.trim().toLowerCase();
  if (v === 'auto') return `${prefix}-auto`;
  if (v === '100%') return `${prefix}-full`;
  if (v === 'fit-content' || v === 'hug') return `${prefix}-fit`;
  if (v === 'min-content') return `${prefix}-min`;
  if (v === 'max-content') return `${prefix}-max`;
  if (v === '100dvh' && (prefix === 'h' || prefix === 'min-h')) return `${prefix}-dvh`;
  return spacingUtility(prefix, raw, theme);
}

function colorUtility(prefix: 'text' | 'bg' | 'border', raw: string, theme?: CustomThemeTokens): string {
  const trimmed = raw.trim();
  const varMatch = trimmed.match(/^var\(\s*--(?:color-)?([a-z0-9-]+)\s*\)$/i);
  if (varMatch?.[1]) {
    return `${prefix}-${varMatch[1].toLowerCase()}`;
  }
  const normalized = normalizeHexColor(trimmed);
  const customToken = theme?.colors?.[normalized];
  if (customToken) return `${prefix}-${customToken}`;
  const named = NAMED_COLOR_TO_TOKEN[normalized];
  if (named) return `${prefix}-${named}`;
  // Allow Tailwind color tokens like "slate-900", "blue-600/90", or semantic theme tokens like "primary", "muted-foreground/80"
  if (/^[a-z]+-\d{2,3}(\/\d{1,3})?$/.test(normalized) || SEMANTIC_COLOR_TOKEN_RE.test(normalized)) {
    return `${prefix}-${normalized}`;
  }
  if (theme?.colors) {
    const knownTokens = new Set(Object.values(theme.colors));
    const baseToken = normalized.split('/')[0] ?? normalized;
    if (knownTokens.has(baseToken)) {
      return `${prefix}-${normalized}`;
    }
  }
  return `${prefix}-[${sanitizeArbitrary(normalized)}]`;
}

function fontFamilyUtility(raw: string): string {
  const trimmed = raw.trim();
  const low = trimmed.toLowerCase();
  if (low === 'sans' || low === 'sans-serif' || low === 'system-ui' || low === 'var(--font-sans)') {
    return 'font-sans';
  }
  if (low === 'serif' || low === 'var(--font-serif)') {
    return 'font-serif';
  }
  if (low === 'mono' || low === 'monospace' || low === 'var(--font-mono)') {
    return 'font-mono';
  }
  const cleaned = trimmed.replace(/\s*,\s*/g, ',');
  return `font-[${sanitizeArbitrary(cleaned)}]`;
}

function radiusUtility(prefix: string, raw: string, theme?: CustomThemeTokens): string {
  const v = raw.trim().toLowerCase();
  const custom = theme?.radius?.[v];
  if (custom) return `${prefix}-${custom}`;
  const scale = RADIUS_PX_TO_TOKEN[v];
  if (scale !== undefined) return `${prefix}-${scale}`;
  return `${prefix}-[${sanitizeArbitrary(raw)}]`;
}

function borderWidthUtility(prefix: string, raw: string): string {
  const v = raw.trim().toLowerCase();
  if (v === '0' || v === '0px') return `${prefix}-0`;
  if (v === '1px') return prefix;
  if (v === '2px' || v === '4px' || v === '8px') return `${prefix}-${v.slice(0, -2)}`;
  return `${prefix}-[${sanitizeArbitrary(raw)}]`;
}

function opacityUtility(raw: string): string {
  const v = raw.trim();
  const num = v.endsWith('%') ? Number(v.slice(0, -1)) : Number(v) * 100;
  if (Number.isFinite(num)) {
    const rounded = Math.round(num);
    if (rounded >= 0 && rounded <= 100 && rounded % 5 === 0) {
      return `opacity-${rounded}`;
    }
  }
  return `opacity-[${sanitizeArbitrary(v)}]`;
}

const REMOVAL_REGEX_BY_PROP: Record<string, RegExp> = {
  position: /^(static|relative|absolute|fixed|sticky)$/,
  display: /^(block|inline-block|inline|flex|inline-flex|grid|inline-grid|hidden)$/,
  flexDirection: /^flex-(row|row-reverse|col|col-reverse)$/,
  flexWrap: /^flex-(wrap|wrap-reverse|nowrap)$/,
  justifyContent: /^justify-/,
  alignItems: /^items-/,
  alignSelf: /^self-(auto|start|end|center|stretch|baseline)$/,
  gap: /^gap-(?!x-|y-)/,
  rowGap: /^gap-y-/,
  columnGap: /^gap-x-/,
  gridTemplateColumns: /^grid-cols-/,
  padding: /^p-/,
  paddingX: /^px-/,
  paddingY: /^py-/,
  paddingTop: /^pt-/,
  paddingRight: /^pr-/,
  paddingBottom: /^pb-/,
  paddingLeft: /^pl-/,
  margin: /^m-/,
  marginX: /^mx-/,
  marginY: /^my-/,
  marginTop: /^mt-/,
  marginRight: /^mr-/,
  marginBottom: /^mb-/,
  marginLeft: /^ml-/,
  width: /^w-/,
  height: /^h-/,
  minWidth: /^min-w-/,
  maxWidth: /^max-w-/,
  minHeight: /^min-h-/,
  maxHeight: /^max-h-/,
  overflow: /^overflow-/,
  fontFamily: /^font-(sans|serif|mono|\[[^\d].*\])$/,
  fontSize: /^text-(xs|sm|base|lg|xl|[2-9]xl|\[[\d.]+(?:px|rem|em)\])$/,
  fontWeight: /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[\d+\])$/,
  lineHeight: /^leading-/,
  letterSpacing: /^tracking-/,
  textAlign: /^text-(left|center|right|justify|start|end)$/,
  fontStyle: /^(italic|not-italic)$/,
  textDecorationLine: /^(underline|overline|line-through|no-underline)$/,
  color: /^text-(?!xs$|sm$|base$|lg$|xl$|[2-9]xl$|left$|center$|right$|justify$|start$|end$|wrap$|nowrap$|balance$|pretty$|\[[\d.]+(?:px|rem|em)\]$)/,
  backgroundColor: /^bg-/,
  opacity: /^opacity-/,
  borderWidth: /^border($|-0$|-2$|-4$|-8$|-\[\d)/,
  borderTopWidth: /^border-t($|-0$|-2$|-4$|-8$|-\[\d)/,
  borderRightWidth: /^border-r($|-0$|-2$|-4$|-8$|-\[\d)/,
  borderBottomWidth: /^border-b($|-0$|-2$|-4$|-8$|-\[\d)/,
  borderLeftWidth: /^border-l($|-0$|-2$|-4$|-8$|-\[\d)/,
  borderStyle: /^border-(solid|dashed|dotted|double|none)$/,
  borderColor: /^border-(?!solid$|dashed$|dotted$|double$|none$|0$|2$|4$|8$|[trblxy](?:$|-)|\[\d)/,
  borderRadius: /^rounded($|-none$|-xs$|-sm$|-md$|-lg$|-xl$|-2xl$|-3xl$|-full$|-\[)/,
  borderTopLeftRadius: /^rounded-tl-/,
  borderTopRightRadius: /^rounded-tr-/,
  borderBottomRightRadius: /^rounded-br-/,
  borderBottomLeftRadius: /^rounded-bl-/,
  boxShadow: /^shadow($|-)/,
};

function normalizeCssPropKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed.includes('-')) return trimmed;
  return trimmed.toLowerCase().replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

/**
 * Converts a batch of CSS/Inspector style property edits (camelCase or kebab-case)
 * into Tailwind v4 utility classes plus removal regexes for cleared (`null` / `""`) properties.
 */
export function cssStylesToTailwindDelta(
  styles: Record<string, string | null>,
  theme?: CustomThemeTokens,
): TailwindStyleDelta {
  const add: string[] = [];
  const removePatterns: RegExp[] = [];

  for (const [rawKey, rawValue] of Object.entries(styles)) {
    const key = normalizeCssPropKey(rawKey);
    if (rawValue === null || rawValue.trim() === '') {
      const rx = REMOVAL_REGEX_BY_PROP[key];
      if (rx) removePatterns.push(rx);
      continue;
    }

    const val = rawValue.trim();
    const low = val.toLowerCase();

    switch (key) {
      case 'position':
        if (POSITION_TO_TW[low]) add.push(POSITION_TO_TW[low]);
        break;
      case 'display':
        if (DISPLAY_TO_TW[low]) add.push(DISPLAY_TO_TW[low]);
        break;
      case 'flexDirection':
        if (FLEX_DIR_TO_TW[low]) add.push(FLEX_DIR_TO_TW[low]);
        break;
      case 'flexWrap':
        if (FLEX_WRAP_TO_TW[low]) add.push(FLEX_WRAP_TO_TW[low]);
        break;
      case 'justifyContent':
        if (JUSTIFY_TO_TW[low]) add.push(JUSTIFY_TO_TW[low]);
        break;
      case 'alignItems':
        if (ALIGN_ITEMS_TO_TW[low]) add.push(ALIGN_ITEMS_TO_TW[low]);
        break;
      case 'alignSelf':
        if (ALIGN_SELF_TO_TW[low]) add.push(ALIGN_SELF_TO_TW[low]);
        break;
      case 'gap':
        add.push(spacingUtility('gap', val, theme));
        break;
      case 'rowGap':
        add.push(spacingUtility('gap-y', val, theme));
        break;
      case 'columnGap':
        add.push(spacingUtility('gap-x', val, theme));
        break;
      case 'gridTemplateColumns': {
        const rep = low.match(/^repeat\(\s*(\d+)\s*,\s*minmax\(0,\s*1fr\)\)$/) ?? low.match(/^(\d+)$/);
        if (rep?.[1]) add.push(`grid-cols-${rep[1]}`);
        else add.push(`grid-cols-[${sanitizeArbitrary(val)}]`);
        break;
      }
      case 'padding':
        add.push(spacingUtility('p', val, theme));
        break;
      case 'paddingX':
        add.push(spacingUtility('px', val, theme));
        break;
      case 'paddingY':
        add.push(spacingUtility('py', val, theme));
        break;
      case 'paddingTop':
        add.push(spacingUtility('pt', val, theme));
        break;
      case 'paddingRight':
        add.push(spacingUtility('pr', val, theme));
        break;
      case 'paddingBottom':
        add.push(spacingUtility('pb', val, theme));
        break;
      case 'paddingLeft':
        add.push(spacingUtility('pl', val, theme));
        break;
      case 'margin':
        add.push(spacingUtility('m', val, theme));
        break;
      case 'marginX':
        add.push(spacingUtility('mx', val, theme));
        break;
      case 'marginY':
        add.push(spacingUtility('my', val, theme));
        break;
      case 'marginTop':
        add.push(spacingUtility('mt', val, theme));
        break;
      case 'marginRight':
        add.push(spacingUtility('mr', val, theme));
        break;
      case 'marginBottom':
        add.push(spacingUtility('mb', val, theme));
        break;
      case 'marginLeft':
        add.push(spacingUtility('ml', val, theme));
        break;
      case 'width':
        add.push(sizeUtility('w', val, theme));
        break;
      case 'height':
        add.push(sizeUtility('h', val, theme));
        break;
      case 'minWidth':
        add.push(sizeUtility('min-w', val, theme));
        break;
      case 'maxWidth':
        add.push(sizeUtility('max-w', val, theme));
        break;
      case 'minHeight':
        add.push(sizeUtility('min-h', val, theme));
        break;
      case 'maxHeight':
        add.push(sizeUtility('max-h', val, theme));
        break;
      case 'overflow':
        if (OVERFLOW_TO_TW[low]) add.push(OVERFLOW_TO_TW[low]);
        break;
      case 'fontFamily':
        add.push(fontFamilyUtility(val));
        break;
      case 'fontSize': {
        const tok = FONT_SIZE_PX_TO_TOKEN[low];
        add.push(tok ? `text-${tok}` : `text-[${sanitizeArbitrary(val)}]`);
        break;
      }
      case 'fontWeight': {
        const tok = FONT_WEIGHT_TO_TOKEN[low];
        add.push(tok ? `font-${tok}` : `font-[${sanitizeArbitrary(val)}]`);
        break;
      }
      case 'lineHeight': {
        const named: Record<string, string> = {
          '1': 'none',
          '1.25': 'tight',
          '1.375': 'snug',
          '1.5': 'normal',
          '1.625': 'relaxed',
          '2': 'loose',
        };
        add.push(named[low] ? `leading-${named[low]}` : `leading-[${sanitizeArbitrary(val)}]`);
        break;
      }
      case 'letterSpacing':
        add.push(`tracking-[${sanitizeArbitrary(val)}]`);
        break;
      case 'textAlign':
        if (TEXT_ALIGN_TO_TW[low]) add.push(TEXT_ALIGN_TO_TW[low]);
        break;
      case 'fontStyle':
        if (low === 'italic') add.push('italic');
        else if (low === 'normal') add.push('not-italic');
        break;
      case 'textDecorationLine':
        if (low === 'underline') add.push('underline');
        else if (low === 'line-through') add.push('line-through');
        else if (low === 'none') add.push('no-underline');
        break;
      case 'color':
        add.push(colorUtility('text', val, theme));
        break;
      case 'backgroundColor':
        add.push(colorUtility('bg', val, theme));
        break;
      case 'opacity':
        add.push(opacityUtility(val));
        break;
      case 'borderWidth':
        add.push(borderWidthUtility('border', val));
        break;
      case 'borderTopWidth':
        add.push(borderWidthUtility('border-t', val));
        break;
      case 'borderRightWidth':
        add.push(borderWidthUtility('border-r', val));
        break;
      case 'borderBottomWidth':
        add.push(borderWidthUtility('border-b', val));
        break;
      case 'borderLeftWidth':
        add.push(borderWidthUtility('border-l', val));
        break;
      case 'borderStyle':
        if (BORDER_STYLE_TO_TW[low]) add.push(BORDER_STYLE_TO_TW[low]);
        break;
      case 'borderColor':
        add.push(colorUtility('border', val, theme));
        break;
      case 'borderRadius':
        add.push(radiusUtility('rounded', val, theme));
        break;
      case 'borderTopLeftRadius':
        add.push(radiusUtility('rounded-tl', val, theme));
        break;
      case 'borderTopRightRadius':
        add.push(radiusUtility('rounded-tr', val, theme));
        break;
      case 'borderBottomRightRadius':
        add.push(radiusUtility('rounded-br', val, theme));
        break;
      case 'borderBottomLeftRadius':
        add.push(radiusUtility('rounded-bl', val, theme));
        break;
      case 'boxShadow':
        if (low === 'none') add.push('shadow-none');
        else if (/^shadow(-2xs|-xs|-sm|-md|-lg|-xl|-2xl)?$/.test(low)) add.push(low);
        else add.push(`shadow-[${sanitizeArbitrary(val)}]`);
        break;
      default:
        break;
    }
  }

  return { add, removePatterns };
}
