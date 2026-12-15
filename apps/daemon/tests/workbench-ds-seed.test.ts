import { describe, expect, it } from 'vitest';

import {
  DS_SEED_MARKER,
  buildDesignSystemSeedBlock,
  injectDesignSystemSeed,
} from '../src/routes/workbench-local.js';

const SCHEMA_CSS = `:root {
  --bg: #fff;
  --surface: #ffffff;
  --fg: #0a0a0a;
  --accent: #3079ff;
  --accent-on: #ffffff;
  --danger: #dc2626;
  --border: #e5e7eb;
  --font-body: "Inter Tight", sans-serif;
}`;

const SOURCE_CSS = `:root {
  --content-brand-default: #3079FF;
  --content-neutral-strong: #34404B;
}`;

describe('design-system seeding for staged workbench runs', () => {
  it('builds a seed block with template aliases only for declared DS variables', () => {
    const seed = buildDesignSystemSeedBlock(SCHEMA_CSS, SOURCE_CSS);
    expect(seed).toContain(DS_SEED_MARKER);
    expect(seed).toContain('--content-brand-default: #3079FF;');
    // shadcn-style aliases onto declared DS schema tokens
    expect(seed).toContain('--primary: var(--accent);');
    expect(seed).toContain('--background: var(--bg);');
    expect(seed).toContain('--foreground: var(--fg);');
    expect(seed).toContain('--card: var(--surface);');
    expect(seed).toContain('--destructive: var(--danger);');
  });

  it('does not alias a template variable the DS already declares itself', () => {
    const seed = buildDesignSystemSeedBlock(
      ':root { --accent: #3079ff; --primary: #123456; }',
      '',
    );
    expect(seed).not.toContain('--primary: var(--accent);');
    expect(seed).toContain('--primary: #123456;');
  });

  it('injects at the end of the stylesheet, fixes the starter font, and is idempotent', () => {
    const starter = `@theme inline {
  --font-sans: 'Inter', ui-sans-serif, sans-serif;
}
:root {
  --primary: oklch(0.5 0.1 250);
  --radius: 0.625rem;
}
`;
    const seed = buildDesignSystemSeedBlock(SCHEMA_CSS, SOURCE_CSS);
    const seeded = injectDesignSystemSeed(starter, seed);

    expect(seeded).toContain('--font-sans: var(--font-body);');
    expect(seeded.indexOf(DS_SEED_MARKER)).toBeGreaterThan(seeded.indexOf('--radius: 0.625rem;'));
    expect(seeded).toContain('--accent: #3079ff;');

    const reseeded = injectDesignSystemSeed(seeded, seed);
    expect(reseeded).toBe(seeded);
  });

  it('returns an empty block when the DS has no token files', () => {
    expect(buildDesignSystemSeedBlock('', '')).toBe('');
    expect(injectDesignSystemSeed(':root {}', '')).toBe(':root {}');
  });
});
