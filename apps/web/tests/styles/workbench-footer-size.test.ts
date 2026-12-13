// Regression guard: the Annotations footer ("Copy for Agent" + "Send batch")
// must share ONE shadcn size so the pair can never render at different heights
// again. Also guards the Pages switcher: hover fill lives on the whole row,
// the panel sizes to content, and the create primary button keeps a legible
// label colour (ui-primary-foreground on ui-primary).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(path: string) {
  return readFileSync(new URL(path, import.meta.url), 'utf8');
}

function rules(css: string) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Array<{ selectors: string[]; body: string }> = [];
  const re = /([^{}]+)\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    out.push({ selectors: (m[1] ?? '').split(',').map(s => s.trim()).filter(Boolean), body: m[2] ?? '' });
  }
  return out;
}

function decl(css: string, selector: string, prop: string) {
  let found: string | undefined;
  for (const rule of rules(css)) {
    if (!rule.selectors.includes(selector)) continue;
    const v = new RegExp(`(?:^|[;\\n])\\s*${prop}:\\s*([^;]+);`).exec(rule.body)?.[1]?.trim();
    if (v) found = v;
  }
  return found;
}

const annotationsCss = read('../../src/annotations/Annotations.module.css');
const switcherCss = read('../../app/_workbench/workbench-page-switcher.module.css');
const workbenchCss = read('../../app/_workbench/workbench.module.css');

describe('Annotations footer buttons share one size', () => {
  it('pins both buttons to the same height via a shared selector', () => {
    const shared = rules(annotationsCss).find(r =>
      r.selectors.includes('.footerRow .secondaryBtn')
      && r.selectors.includes('.footerRow .sendBatchButton'));
    expect(shared).toBeTruthy();
    expect(shared!.body).toMatch(/height:\s*36px/);
    expect(shared!.body).toMatch(/font-size:\s*12px/);
    expect(shared!.body).toMatch(/border-radius:\s*var\(--ui-radius/);
  });

  it('does not give the secondary button its own divergent height', () => {
    // The old bespoke .secondaryBtn height (30px) must be overridden in the
    // footer context by the shared rule.
    expect(decl(annotationsCss, '.footerRow .secondaryBtn', 'height')).toBe('36px');
    expect(decl(annotationsCss, '.footerRow .sendBatchButton', 'height')).toBe('36px');
  });

  it('keeps both buttons on one baseline inside the footer wrapper', () => {
    // stretch alignment + equal height = the pair can never sit at different
    // vertical offsets, regardless of label/icon differences.
    expect(decl(annotationsCss, '.footerRow', 'align-items')).toBe('stretch');
    expect(decl(annotationsCss, '.footerRow', 'display')).toBe('grid');
  });
});

describe('Pages trigger follows the Annotations column', () => {
  it('anchors to the same 12px wrapper inset and bottom rail', () => {
    expect(decl(workbenchCss, '.pageSwitcher', 'inset-inline-start')).toBe('12px');
    expect(decl(workbenchCss, '.pageSwitcher', 'inset-block-end')).toBe('12px');
    expect(decl(workbenchCss, '.pageSwitcher', 'display')).toBe('flex');
    expect(decl(workbenchCss, '.pageSwitcher', 'align-items')).toBe('stretch');
  });

  it('shares the 36px / 12px size token with the footer actions', () => {
    expect(decl(switcherCss, '.root .trigger', 'block-size')).toBe('36px');
    expect(decl(switcherCss, '.root .trigger', 'min-block-size')).toBe('36px');
    expect(decl(switcherCss, '.root .trigger', 'font-size')).toBe('12px');
    // Footer actions use the same height token.
    expect(decl(annotationsCss, '.footerRow .secondaryBtn', 'height')).toBe('36px');
  });
});

describe('Pages switcher row hover + popup + primary label', () => {
  it('puts the hover fill on the whole row, not only the name button', () => {
    const clean = switcherCss.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(clean).toMatch(/\.row:hover:not\(:has\([^)]*aria-disabled[^{]*\{[^}]*background:\s*var\(--ui-accent\)/);
    // The inner name button must stay transparent so grip/actions share it.
    expect(decl(switcherCss, '.panel .pageButton', 'background')).toBe('transparent');
    // …including on hover/active: the shared Button component paints its own
    // light hover background, which must be explicitly defeated here —
    // otherwise only the name box lights up and its label washes out.
    expect(switcherCss.replace(/\/\*[\s\S]*?\*\//g, '')).toMatch(
      /\.panel \.pageButton:hover:not\(:disabled, \[aria-disabled='true'\]\)\s*\{[^}]*background:\s*transparent/,
    );
    expect(switcherCss.replace(/\/\*[\s\S]*?\*\//g, '')).toMatch(
      /\.panel \.pageButton:active:not\(:disabled, \[aria-disabled='true'\]\)\s*\{[^}]*background:\s*transparent/,
    );
    // Root-cause lock: row controls must be native buttons. The shared
    // components <Button> paints its own light hover background, which is
    // what produced the white box over just the Page name.
    // The current Page must have NO resting background (bold + check only);
    // a fill appears exclusively on whole-row hover.
    expect(decl(switcherCss, '.row[data-current]', 'background')).toBe('transparent');
    const switcherTsx = read('../../app/_workbench/workbench-page-switcher.tsx');
    expect(switcherTsx).toContain('<button type="button" className={`${ui.control} ${styles.pageButton}`}');
    expect(switcherTsx).not.toContain('<Button className={`${ui.control} ${styles.pageButton}`}');
    expect(switcherTsx).not.toContain('styles.iconButton}`\n          aria-label={`Actions for');
    expect(switcherTsx).toContain('<button ref={triggerRef} type="button" className={`${ui.button} ${styles.iconButton}`}');
  });

  it('sizes the panel to content and only scrolls the list', () => {
    expect(decl(switcherCss, '.panel', 'overflow')).toBe('hidden');
    expect(decl(switcherCss, '.panel', 'display')).toBe('flex');
    expect(decl(switcherCss, '.panel .list', 'overflow-y')).toBe('auto');
  });

  it('keeps the create primary label legible (dark ink on light surface)', () => {
    expect(decl(switcherCss, '.panel .nameForm .primaryButton', 'color'))
      .toBe('var(--ui-primary-foreground)');
    expect(decl(switcherCss, '.panel .nameForm .primaryButton', 'background'))
      .toBe('var(--ui-primary)');
  });
});
