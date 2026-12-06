import * as esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';
import {
  applyAstPatches,
  bundlePreviewProject,
  inspectJsxNode,
  instrumentTsxForPreview,
} from '../src';

describe('Multi-edit roundtrip & Preview Bundler', () => {
  it('applies 5 sequential edits with exact oidRemap while untouched comments stay byte-for-byte identical', () => {
    const original = [
      '// Untouched license banner',
      'export function FeatureCard() {',
      '  // Keep this comment untouched',
      '  return (',
      '    <section className="flex flex-col p-4 gap-2 bg-white">',
      '      <h2 className="text-lg font-medium">Old Heading</h2>',
      '      <p className="text-sm">Old body copy</p>',
      '      <button className="px-3 py-1 rounded-md">Start</button>',
      '    </section>',
      '  );',
      '}',
      '',
    ].join('\n');

    const { oids } = instrumentTsxForPreview(original, 'src/FeatureCard.tsx');
    const sectionOid = oids.find((o) => inspectJsxNode(original, o)?.tagName === 'section')!;
    const h2Oid = oids.find((o) => inspectJsxNode(original, o)?.tagName === 'h2')!;
    const pOid = oids.find((o) => inspectJsxNode(original, o)?.tagName === 'p')!;
    const btnOid = oids.find((o) => inspectJsxNode(original, o)?.tagName === 'button')!;

    const res = applyAstPatches(original, [
      {
        kind: 'set-tailwind-styles',
        oid: sectionOid,
        styles: { padding: '24px', gap: '16px', 'border-radius': '16px' },
      },
      {
        kind: 'set-jsx-text',
        oid: h2Oid,
        value: 'Visual AST Engine',
      },
      {
        kind: 'set-tailwind-styles',
        oid: h2Oid,
        styles: { 'font-size': '24px', 'font-weight': '700' },
      },
      {
        kind: 'set-jsx-text',
        oid: pOid,
        value: 'Zero inline style overrides.',
      },
      {
        kind: 'set-tailwind-styles',
        oid: btnOid,
        styles: { 'background-color': '#2563eb', color: '#ffffff', 'padding-x': '16px' },
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('// Untouched license banner');
    expect(res.source).toContain('  // Keep this comment untouched');
    expect(res.source).not.toContain('data-oid');
    expect(res.source).not.toContain('style=');

    // Every original oid must remap cleanly to a valid inspectable node in the updated source
    const newSection = inspectJsxNode(res.source, res.oidRemap[sectionOid]!);
    const newH2 = inspectJsxNode(res.source, res.oidRemap[h2Oid]!);
    const newP = inspectJsxNode(res.source, res.oidRemap[pOid]!);
    const newBtn = inspectJsxNode(res.source, res.oidRemap[btnOid]!);

    expect(newSection?.classes).toEqual(
      expect.arrayContaining(['flex', 'flex-col', 'bg-white', 'p-6', 'gap-4', 'rounded-2xl']),
    );
    expect(newH2?.text).toBe('Visual AST Engine');
    expect(newH2?.classes).toEqual(expect.arrayContaining(['text-2xl', 'font-bold']));
    expect(newP?.text).toBe('Zero inline style overrides.');
    expect(newBtn?.classes).toEqual(
      expect.arrayContaining(['py-1', 'rounded-md', 'bg-[#2563eb]', 'text-white', 'px-4']),
    );
  });

  it('bundles a multi-file React + Tailwind v4 project with transient data-oid and __protoPreview runtime', async () => {
    const files = {
      'src/globals.css': '@import "tailwindcss";\n@theme { --color-brand: #2563eb; }',
      'src/Badge.tsx': `export function Badge({ label }: { label: string }) {\n  return <span className="px-2 py-1 rounded-full bg-brand text-white">{label}</span>;\n}\n`,
      'src/App.tsx': `import './globals.css';\nimport { Badge } from './Badge';\nexport default function App() {\n  return <main className="p-6"><Badge label="New" /></main>;\n}\n`,
    };
    const originalApp = files['src/App.tsx'];
    const originalBadge = files['src/Badge.tsx'];

    const bundled = await bundlePreviewProject({
      entryFile: 'src/App.tsx',
      files,
      esbuild: esbuild as unknown as Parameters<typeof bundlePreviewProject>[0]['esbuild'],
    });

    expect(bundled.ok).toBe(true);
    expect(bundled.jsCode).toBeTruthy();
    expect(bundled.html).toContain('@tailwindcss/browser@4');
    expect(bundled.html).toContain('--color-brand: #2563eb');
    expect(bundled.html).toContain('window.__protoPreview');
    expect(bundled.jsCode).toContain('data-oid');
    expect(bundled.jsCode).toContain('src/App.tsx:');
    expect(bundled.jsCode).toContain('src/Badge.tsx:');

    // Original files map was NOT mutated
    expect(files['src/App.tsx']).toBe(originalApp);
    expect(files['src/Badge.tsx']).toBe(originalBadge);
    expect(files['src/App.tsx']).not.toContain('data-oid');
  });

  it('rewrites bare npm imports to external CDN URLs cleanly', async () => {
    const bundled = await bundlePreviewProject({
      entryFile: 'src/App.tsx',
      cdnBase: 'https://esm.sh',
      files: {
        'src/App.tsx': `import { useState } from 'react';\nexport default function App() {\n  const [n] = useState(0);\n  return <div className="p-4">{n}</div>;\n}\n`,
      },
      esbuild: esbuild as unknown as Parameters<typeof bundlePreviewProject>[0]['esbuild'],
    });

    expect(bundled.ok).toBe(true);
    expect(bundled.jsCode).toContain('https://esm.sh/react');
  });

  it('returns structured error when entry file is missing', async () => {
    const bundled = await bundlePreviewProject({
      entryFile: 'src/Missing.tsx',
      files: {},
      esbuild: esbuild as unknown as Parameters<typeof bundlePreviewProject>[0]['esbuild'],
    });

    expect(bundled.ok).toBe(false);
    expect(bundled.error).toContain('Entry file not found');
  });
});
