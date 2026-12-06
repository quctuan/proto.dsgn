import type { CustomThemeTokens } from '../types';

/** Tailwind v4 spacing scale: px -> scale token (1 unit = 0.25rem = 4px) */
export const SPACING_PX_TO_TOKEN: Record<string, string> = {
  '0': '0',
  '0px': '0',
  '1px': 'px',
  '2px': '0.5',
  '4px': '1',
  '6px': '1.5',
  '8px': '2',
  '10px': '2.5',
  '12px': '3',
  '14px': '3.5',
  '16px': '4',
  '20px': '5',
  '24px': '6',
  '28px': '7',
  '32px': '8',
  '36px': '9',
  '40px': '10',
  '44px': '11',
  '48px': '12',
  '56px': '14',
  '64px': '16',
  '80px': '20',
  '96px': '24',
  '112px': '28',
  '128px': '32',
  '144px': '36',
  '160px': '40',
  '176px': '44',
  '192px': '48',
  '208px': '52',
  '224px': '56',
  '240px': '60',
  '256px': '64',
  '288px': '72',
  '320px': '80',
  '384px': '96',
};

export const FONT_SIZE_PX_TO_TOKEN: Record<string, string> = {
  '12px': 'xs',
  '14px': 'sm',
  '16px': 'base',
  '18px': 'lg',
  '20px': 'xl',
  '24px': '2xl',
  '30px': '3xl',
  '36px': '4xl',
  '48px': '5xl',
  '60px': '6xl',
};

export const FONT_WEIGHT_TO_TOKEN: Record<string, string> = {
  '100': 'thin',
  '200': 'extralight',
  '300': 'light',
  '400': 'normal',
  normal: 'normal',
  '500': 'medium',
  '600': 'semibold',
  '700': 'bold',
  bold: 'bold',
  '800': 'extrabold',
  '900': 'black',
};

export const RADIUS_PX_TO_TOKEN: Record<string, string> = {
  '0': 'none',
  '0px': 'none',
  '2px': 'xs',
  '4px': 'sm',
  '6px': 'md',
  '8px': 'lg',
  '12px': 'xl',
  '16px': '2xl',
  '24px': '3xl',
  '9999px': 'full',
  '50%': 'full',
};

export const NAMED_COLOR_TO_TOKEN: Record<string, string> = {
  transparent: 'transparent',
  currentcolor: 'current',
  '#ffffff': 'white',
  '#fff': 'white',
  white: 'white',
  '#000000': 'black',
  '#000': 'black',
  black: 'black',
};

export const DISPLAY_TO_TW: Record<string, string> = {
  block: 'block',
  'inline-block': 'inline-block',
  inline: 'inline',
  flex: 'flex',
  'inline-flex': 'inline-flex',
  grid: 'grid',
  'inline-grid': 'inline-grid',
  none: 'hidden',
};

export const FLEX_DIR_TO_TW: Record<string, string> = {
  row: 'flex-row',
  'row-reverse': 'flex-row-reverse',
  column: 'flex-col',
  'column-reverse': 'flex-col-reverse',
};

export const FLEX_WRAP_TO_TW: Record<string, string> = {
  wrap: 'flex-wrap',
  'wrap-reverse': 'flex-wrap-reverse',
  nowrap: 'flex-nowrap',
};

export const JUSTIFY_TO_TW: Record<string, string> = {
  'flex-start': 'justify-start',
  start: 'justify-start',
  center: 'justify-center',
  'flex-end': 'justify-end',
  end: 'justify-end',
  'space-between': 'justify-between',
  'space-around': 'justify-around',
  'space-evenly': 'justify-evenly',
  stretch: 'justify-stretch',
};

export const ALIGN_ITEMS_TO_TW: Record<string, string> = {
  'flex-start': 'items-start',
  start: 'items-start',
  center: 'items-center',
  'flex-end': 'items-end',
  end: 'items-end',
  baseline: 'items-baseline',
  stretch: 'items-stretch',
};

export const TEXT_ALIGN_TO_TW: Record<string, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
  justify: 'text-justify',
  start: 'text-start',
  end: 'text-end',
};

export const OVERFLOW_TO_TW: Record<string, string> = {
  auto: 'overflow-auto',
  hidden: 'overflow-hidden',
  clip: 'overflow-clip',
  visible: 'overflow-visible',
  scroll: 'overflow-scroll',
};

export const BORDER_STYLE_TO_TW: Record<string, string> = {
  solid: 'border-solid',
  dashed: 'border-dashed',
  dotted: 'border-dotted',
  double: 'border-double',
  none: 'border-none',
};

export function normalizeHexColor(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  const rgbMatch = trimmed.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/);
  if (rgbMatch) {
    const hex = [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
      .map((v) => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, '0'))
      .join('');
    return `#${hex}`;
  }
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed.split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return trimmed;
}

/**
 * Parses Tailwind v4 `@theme { --color-brand: #2563eb; ... }` blocks from project CSS
 * so the mapper prefers semantic project tokens over arbitrary hex values.
 */
export function extractThemeTokensFromCss(css: string): CustomThemeTokens {
  const colors: Record<string, string> = {};
  const spacing: Record<string, string> = {};
  const radius: Record<string, string> = {};

  const themeBlocks = css.matchAll(/@theme\s*\{([\s\S]*?)\}/g);
  for (const match of themeBlocks) {
    const body = match[1] ?? '';
    const decls = body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi);
    for (const d of decls) {
      const name = d[1] ?? '';
      const val = (d[2] ?? '').trim();
      if (name.startsWith('color-')) {
        colors[normalizeHexColor(val)] = name.slice('color-'.length);
      } else if (name.startsWith('spacing-')) {
        spacing[val.toLowerCase()] = name.slice('spacing-'.length);
      } else if (name.startsWith('radius-')) {
        radius[val.toLowerCase()] = name.slice('radius-'.length);
      }
    }
  }

  return { colors, spacing, radius };
}
