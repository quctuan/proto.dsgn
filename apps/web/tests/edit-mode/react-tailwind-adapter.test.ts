// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  detectProjectSourceKind,
  extractTailwindThemeTokens,
  inspectReactTailwindTarget,
  instrumentReactTailwindPreview,
} from '../../src/edit-mode/react-tailwind-adapter';
import { buildVisualEditSource, type VisualEditChange } from '../../src/edit-mode/visual-edit';

const REACT_FIXTURE = `export function HeroCard() {
  return (
    <section className="flex flex-col p-4 gap-2 bg-white rounded-md">
      <h1 className="text-xl font-semibold">Hello Proto</h1>
      <a href="https://example.com" className="text-sm">Learn more</a>
    </section>
  );
}
`;

const HTML_FIXTURE = `<!doctype html>
<html>
  <body>
    <h1 data-od-id="hero-title">Legacy Atlas Title</h1>
  </body>
</html>
`;

describe('Dual-mode React+Tailwind & Legacy HTML adapter', () => {
  it('detects React+Tailwind vs Legacy HTML files accurately', () => {
    expect(detectProjectSourceKind('src/App.tsx')).toBe('react-tailwind');
    expect(detectProjectSourceKind('components/Card.jsx')).toBe('react-tailwind');
    expect(detectProjectSourceKind('index.html')).toBe('legacy-html');
    expect(detectProjectSourceKind(undefined, REACT_FIXTURE)).toBe('react-tailwind');
    expect(detectProjectSourceKind(undefined, HTML_FIXTURE)).toBe('legacy-html');
  });

  it('inspects React+Tailwind JSX elements into VisualEditPanel kebab-case style map', () => {
    const { oids } = instrumentReactTailwindPreview(REACT_FIXTURE, 'src/HeroCard.tsx');
    const section = inspectReactTailwindTarget(REACT_FIXTURE, oids[0]!);
    const h1 = inspectReactTailwindTarget(REACT_FIXTURE, oids[1]!);

    expect(section).toBeTruthy();
    expect(section?.tagName).toBe('section');
    expect(section?.styles.display).toBe('flex');
    expect(section?.styles['flex-direction']).toBe('column');
    expect(section?.styles.padding).toBe('16px');
    expect(section?.styles['background-color']).toBe('#ffffff');
    expect(section?.styles['border-radius']).toBe('6px');

    expect(h1?.text).toBe('Hello Proto');
    expect(h1?.styles['font-size']).toBe('20px');
    expect(h1?.styles['font-weight']).toBe('600');
  });

  it('routes React+Tailwind visual edits through AST engine with oidRemap and zero inline styles', () => {
    const { oids } = instrumentReactTailwindPreview(REACT_FIXTURE, 'src/HeroCard.tsx');
    const sectionOid = oids[0]!;
    const h1Oid = oids[1]!;
    const linkOid = oids[2]!;

    const theme = extractTailwindThemeTokens('@theme { --color-brand: #2563eb; }');
    const changes: VisualEditChange[] = [
      {
        target: { id: sectionOid, tagName: 'section', label: 'section' },
        key: 'padding',
        before: '16px',
        value: '24px',
      },
      {
        target: { id: sectionOid, tagName: 'section', label: 'section' },
        key: 'backgroundColor',
        before: '#ffffff',
        value: '#2563eb',
      },
      {
        target: { id: h1Oid, tagName: 'h1', label: 'h1' },
        key: 'text',
        before: 'Hello Proto',
        value: 'Shipped with AST',
      },
      {
        target: { id: linkOid, tagName: 'a', label: 'a' },
        key: 'href',
        before: 'https://example.com',
        value: 'https://proto.dsgn',
      },
    ];

    const res = buildVisualEditSource(REACT_FIXTURE, changes, {
      fileName: 'src/HeroCard.tsx',
      theme,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.source).not.toContain('style=');
    expect(res.source).not.toContain('data-oid');
    expect(res.source).toContain('p-6');
    expect(res.source).toContain('bg-brand');
    expect(res.source).toContain('Shipped with AST');
    expect(res.source).toContain('href="https://proto.dsgn"');
    expect(res.oidRemap?.[sectionOid]).toBeTruthy();

    const updatedSection = inspectReactTailwindTarget(res.source, res.oidRemap![sectionOid]!);
    expect(updatedSection?.classes).toContain('p-6');
    expect(updatedSection?.classes).toContain('bg-brand');
  });

  it('keeps legacy HTML visual edits working without regressions', () => {
    const res = buildVisualEditSource(
      HTML_FIXTURE,
      [
        {
          target: { id: 'hero-title', tagName: 'h1', label: 'h1' },
          key: 'text',
          before: 'Legacy Atlas Title',
          value: 'Updated Legacy Title',
        },
      ],
      { fileName: 'index.html' },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.source).toContain('Updated Legacy Title');
  });
});
