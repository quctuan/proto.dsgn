import { describe, expect, it } from 'vitest';
import {
  cssStylesToTailwindDelta,
  extractThemeTokensFromCss,
  mergeStyleDelta,
  mergeTailwindClasses,
  tailwindClassesToStyleMap,
} from '../src';

describe('CSS <-> Tailwind v4 bi-directional mapper', () => {
  it('maps layout flex & grid CSS properties to canonical Tailwind v4 classes', () => {
    const delta = cssStylesToTailwindDelta({
      display: 'flex',
      'flex-direction': 'column',
      'justify-content': 'space-between',
      'align-items': 'center',
      gap: '16px',
      'flex-wrap': 'wrap',
    });

    expect(delta.add).toEqual([
      'flex',
      'flex-col',
      'justify-between',
      'items-center',
      'gap-4',
      'flex-wrap',
    ]);
  });

  it('maps grid-template-columns and spacing scale cleanly', () => {
    const delta = cssStylesToTailwindDelta({
      display: 'grid',
      'grid-template-columns': 'repeat(3, minmax(0, 1fr))',
      padding: '24px',
      'margin-top': '12px',
      'padding-x': '16px',
    });

    expect(delta.add).toEqual(['grid', 'grid-cols-3', 'p-6', 'mt-3', 'px-4']);
  });

  it('maps sizing, typography, colors, borders, radius, and shadow', () => {
    const delta = cssStylesToTailwindDelta({
      width: '100%',
      height: '48px',
      'font-size': '20px',
      'font-weight': '600',
      'text-align': 'center',
      'background-color': '#ffffff',
      color: '#000000',
      'border-width': '1px',
      'border-radius': '12px',
      opacity: '0.5',
    });

    expect(delta.add).toEqual([
      'w-full',
      'h-12',
      'text-xl',
      'font-semibold',
      'text-center',
      'bg-white',
      'text-black',
      'border',
      'rounded-xl',
      'opacity-50',
    ]);
  });

  it('maps position, align-self, font-family, and semantic design tokens cleanly', () => {
    const delta = cssStylesToTailwindDelta({
      position: 'sticky',
      'align-self': 'center',
      'font-family': "'Inter', sans-serif",
      'background-color': 'primary',
      color: 'var(--primary-foreground)',
      'border-color': 'muted-foreground/30',
    });

    expect(delta.add).toEqual([
      'sticky',
      'self-center',
      "font-['Inter',sans-serif]",
      'bg-primary',
      'text-primary-foreground',
      'border-muted-foreground/30',
    ]);

    const cleared = cssStylesToTailwindDelta({
      position: null,
      'align-self': '',
      'font-family': null,
    });
    expect(mergeStyleDelta("sticky self-center font-['Inter',sans-serif] text-sm", cleared)).toBe('text-sm');
  });

  it('falls back to arbitrary bracket values for non-scale px and custom hex colors', () => {
    const delta = cssStylesToTailwindDelta({
      padding: '13px',
      'background-color': '#1b2430',
      'font-size': '17px',
      'border-radius': '10px',
    });

    expect(delta.add).toEqual([
      'p-[13px]',
      'bg-[#1b2430]',
      'text-[17px]',
      'rounded-[10px]',
    ]);
  });

  it('extracts @theme tokens from globals.css and prefers custom theme tokens over arbitrary hex', () => {
    const css = `
      @import "tailwindcss";
      @theme {
        --color-brand: #2563EB;
        --color-surface: #F8FAFC;
        --spacing-gutter: 22px;
        --radius-card: 14px;
      }
    `;
    const theme = extractThemeTokensFromCss(css);
    expect(theme.colors?.['#2563eb']).toBe('brand');
    expect(theme.colors?.['#f8fafc']).toBe('surface');
    expect(theme.spacing?.['22px']).toBe('gutter');
    expect(theme.radius?.['14px']).toBe('card');

    const delta = cssStylesToTailwindDelta(
      {
        'background-color': '#2563eb',
        padding: '22px',
        'border-radius': '14px',
      },
      theme,
    );
    expect(delta.add).toEqual(['bg-brand', 'p-gutter', 'rounded-card']);
  });

  it('eliminates conflicting Tailwind utilities using tailwind-merge', () => {
    const merged = mergeTailwindClasses('p-4 bg-slate-100 text-sm rounded-md', {
      add: ['p-6', 'bg-[#1b2430]', 'rounded-xl'],
    });
    expect(merged).toBe('text-sm p-6 bg-[#1b2430] rounded-xl');
  });

  it('removes utilities cleanly when a CSS property is cleared with null or empty string', () => {
    const delta = cssStylesToTailwindDelta({
      padding: null,
      'background-color': '',
      'border-radius': null,
    });
    const next = mergeStyleDelta('flex p-6 bg-white rounded-xl text-sm', delta);
    expect(next).toBe('flex text-sm');
  });

  it('preserves text wrapping utilities when reading or clearing text color', () => {
    const classes = 'text-2xl text-red-500 text-balance';
    expect(tailwindClassesToStyleMap(classes.split(' ')).color).toBe('red-500');
    expect(mergeStyleDelta(classes, cssStylesToTailwindDelta({ color: null }))).toBe('text-2xl text-balance');
  });

  it('reverse-parses Tailwind utility classes back into inspector CSS map', () => {
    const map = tailwindClassesToStyleMap([
      'relative',
      'flex',
      'flex-col',
      'justify-between',
      'items-center',
      'self-stretch',
      'gap-4',
      'p-6',
      'px-[13px]',
      'mx-4',
      'w-full',
      'h-12',
      'font-serif',
      'text-2xl',
      'font-bold',
      'text-center',
      'bg-[#1b2430]',
      'text-white',
      'rounded-xl',
      'border',
    ]);

    expect(map.position).toBe('relative');
    expect(map.display).toBe('flex');
    expect(map.flexDirection).toBe('column');
    expect(map.justifyContent).toBe('space-between');
    expect(map.alignItems).toBe('center');
    expect(map.alignSelf).toBe('stretch');
    expect(map.gap).toBe('16px');
    expect(map.padding).toBe('24px');
    expect(map.paddingLeft).toBe('13px');
    expect(map.paddingRight).toBe('13px');
    expect(map.marginLeft).toBe('16px');
    expect(map.marginRight).toBe('16px');
    expect(map.width).toBe('100%');
    expect(map.height).toBe('48px');
    expect(map.fontFamily).toBe('serif');
    expect(map.fontSize).toBe('24px');
    expect(map.fontWeight).toBe('700');
    expect(map.textAlign).toBe('center');
    expect(map.backgroundColor).toBe('#1b2430');
    expect(map.color).toBe('#ffffff');
    expect(map.borderRadius).toBe('12px');
    expect(map.borderWidth).toBe('1px');
  });
});
