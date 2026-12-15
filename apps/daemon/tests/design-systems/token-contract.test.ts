import { describe, expect, it } from 'vitest';

import {
  buildDesignTokenContract,
  validateDesignTokenOutputs,
} from '../../src/design-systems/token-contract.js';

describe('design token contract builder', () => {
  it('maps source evidence into TOKEN_SCHEMA without emitting source aliases', () => {
    const contract = buildDesignTokenContract({
      generatedAt: new Date('2026-05-18T09:00:00.000Z'),
      sourceTokens: [
        { name: '--color-primary', value: '#ff3366', source: 'src/tokens.css', line: 2 },
        { name: '--color-background', value: '#101014', source: 'src/tokens.css', line: 3 },
        { name: '--radius-card', value: '12px', source: 'src/tokens.css', line: 4 },
        { name: '--color-broken', value: 'var(--source-only)', source: 'src/tokens.css', line: 5 },
      ],
    });

    expect(contract.tokensCss).toContain('--accent: #ff3366;');
    expect(contract.tokensCss).toContain('--bg: #101014;');
    expect(contract.tokensCss).toContain('--radius-md: 12px;');
    expect(contract.tokensCss).not.toContain('--color-primary');
    expect(contract.tokensCss).not.toContain('var(--source-only)');
    expect(contract.report.selfCheck.ok).toBe(true);
    expect(contract.report.tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: '--accent',
          confidence: 'medium',
          sourceName: '--color-primary',
          sources: ['src/tokens.css:2'],
        }),
        expect.objectContaining({
          name: '--surface-warm',
          confidence: 'alias',
          value: 'var(--surface)',
        }),
      ]),
    );
  });

  it('binds a Figma-namespaced token set (bg/content/border families) without inverting roles', () => {
    // Regression fixture shaped like the My VNPT source sheet: the old
    // substring + alphabetical-tiebreak matcher produced
    // --accent: #F5F8FF (the page background) and --border: #3079FF (the
    // brand color), and let one source token back two schema tokens.
    const tok = (name: string, value: string) => ({ name, value, source: 'docsite/source/inventory.json' });
    const contract = buildDesignTokenContract({
      generatedAt: new Date('2026-05-18T09:00:00.000Z'),
      sourceTokens: [
        tok('--content-neutral-strong', '#34404B'),
        tok('--content-neutral-medium', '#717981'),
        tok('--content-neutral-light', '#9AA0A5'),
        tok('--content-neutral-white', '#FFFFFF'),
        tok('--content-neutral-placeholder', '#C2C6C9'),
        tok('--content-brand-default', '#3079FF'),
        tok('--content-brand-high-contrast', '#183D80'),
        tok('--content-danger-default', '#FF5040'),
        tok('--content-warning-default', '#FFBE40'),
        tok('--content-success-default', '#33CC80'),
        tok('--border-neutral-strong', '#9AA0A5'),
        tok('--border-neutral-medium', '#E0E0E0'),
        tok('--border-neutral-light', '#EDEDED'),
        tok('--border-brand-default', '#3079FF'),
        tok('--bg-neutral-white', '#FFFFFF'),
        tok('--bg-neutral-light', '#F4F4F4'),
        tok('--bg-brand-strong', '#3079FF'),
        tok('--bg-brand-medium', '#EAF1FF'),
        tok('--bg-brand-light', '#F5F8FF'),
        tok('--radius-8x', '8px'),
        tok('--radius-12x', '12px'),
        tok('--radius-16x', '16px'),
        tok('--radius-full', '999px'),
        tok('--spacing-8x', '8px'),
        tok('--spacing-12x', '12px'),
        tok('--spacing-24x', '24px'),
        tok('--spacing-48x', '48px'),
        tok('--spacing-96x', '96px'),
        tok('--font-family-android', 'Inter Tight'),
        tok('--font-size-sm', '14px'),
        tok('--font-size-md', '16px'),
        tok('--font-size-lg', '18px'),
        tok('--font-line-height-md', '24'),
      ],
    });
    const byName = new Map(contract.report.tokens.map((t) => [t.name, t]));
    expect(byName.get('--bg')?.value).toBe('#F5F8FF');
    expect(byName.get('--bg')?.sourceName).toBe('--bg-brand-light');
    expect(byName.get('--accent')?.value).toBe('#3079FF');
    expect(byName.get('--accent')?.sourceName).toBe('--content-brand-default');
    expect(byName.get('--border')?.value).toBe('#E0E0E0');
    expect(byName.get('--border')?.sourceName).toBe('--border-neutral-medium');
    expect(byName.get('--fg')?.value).toBe('#34404B');
    expect(byName.get('--radius-md')?.value).toBe('12px');
    expect(byName.get('--radius-lg')?.value).toBe('16px');
    expect(byName.get('--space-6')?.value).toBe('24px');
    expect(byName.get('--text-base')?.value).toBe('16px');
    expect(byName.get('--text-sm')?.value).toBe('14px');
    expect(byName.get('--leading-body')?.value).toBe('24');

    // One source token backs at most one schema token.
    const sourceNames = contract.report.tokens
      .map((t) => t.sourceName)
      .filter((name): name is string => Boolean(name));
    expect(new Set(sourceNames).size).toBe(sourceNames.length);
    expect(contract.report.selfCheck.ok).toBe(true);
  });

  it('checks fixture references against the final schema declarations', () => {
    const contract = buildDesignTokenContract({ sourceTokens: [] });

    expect(validateDesignTokenOutputs({
      tokensCss: contract.tokensCss,
      fixtureHtml: '<style>.ok { color: var(--accent); }</style>',
    })).toMatchObject({ ok: true, errors: [] });

    expect(validateDesignTokenOutputs({
      tokensCss: contract.tokensCss,
      fixtureHtml: '<style>.bad { color: var(--source-accent); }</style>',
    })).toMatchObject({
      ok: false,
      errors: ['components.html references undeclared token --source-accent'],
    });
  });
});
