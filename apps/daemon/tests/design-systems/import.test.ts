import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { importLocalDesignSystemProject } from '../../src/design-systems/import.js';
import { listDesignSystems, readDesignSystemAssets, readDesignSystemPackageInfo } from '../../src/design-systems/index.js';

describe('importLocalDesignSystemProject', () => {
  let tempRoot: string;
  let sourceRoot: string;
  let userDesignSystemsRoot: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'od-ds-import-'));
    sourceRoot = path.join(tempRoot, 'source-app');
    userDesignSystemsRoot = path.join(tempRoot, 'user-design-systems');
    fs.mkdirSync(path.join(sourceRoot, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(sourceRoot, 'src', 'styles'), { recursive: true });
    fs.mkdirSync(path.join(sourceRoot, 'src', 'assets', 'fonts'), { recursive: true });
    fs.mkdirSync(path.join(sourceRoot, 'public'), { recursive: true });
    fs.writeFileSync(
      path.join(sourceRoot, 'package.json'),
      JSON.stringify({
        name: '@acme/kami-app',
        description: 'A focused workspace for AI design reviews.',
        dependencies: { react: '^18.0.0', tailwindcss: '^3.0.0' },
      }),
    );
    fs.writeFileSync(
      path.join(sourceRoot, 'README.md'),
      '# Kami App\n\nA calm review surface with crisp cards and bright primary actions.\n',
    );
    fs.writeFileSync(
      path.join(sourceRoot, 'src', 'styles', 'tokens.css'),
      ':root { --color-primary: #ff3366; --color-background: #101014; --radius-card: 12px; }',
    );
    fs.writeFileSync(
      path.join(sourceRoot, 'tailwind.config.ts'),
      'export default { theme: { extend: { colors: {}, fontFamily: {}, borderRadius: {} } } }',
    );
    fs.writeFileSync(path.join(sourceRoot, 'src', 'components', 'Button.tsx'), 'export function Button() {}');
    fs.writeFileSync(path.join(sourceRoot, 'public', 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" />');
    fs.writeFileSync(path.join(sourceRoot, 'src', 'assets', 'fonts', 'AcmeSans-Regular.woff2'), 'font');
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('generates a design-system project from a local app directory', async () => {
    const result = await importLocalDesignSystemProject(sourceRoot, userDesignSystemsRoot, {
      now: new Date('2026-05-18T09:00:00.000Z'),
    });

    expect(result.id).toBe('kami-app');
    expect(result.files).toEqual(
      expect.arrayContaining([
        'USAGE.md',
        'DESIGN.md',
        'tokens.css',
        'design-tokens.json',
        'tailwind-v4.css',
        'components.html',
        'components.manifest.json',
        'manifest.json',
        'assets/logo.svg',
        'fonts/acmesans-regular.woff2',
        'preview/colors.html',
        'preview/typography.html',
        'preview/spacing.html',
        'preview/components-buttons.html',
        'preview/components-inputs.html',
        'preview/app.html',
        'source/scanned-files.json',
        'source/evidence.md',
        'source/tokens.source.json',
        'source/token-contract.report.json',
        'source/snippets/INDEX.json',
        'source/snippets/button.tsx',
        'DS-CONTEXT.md',
        'assets.manifest.json',
      ]),
    );

    const assetsManifest = JSON.parse(
      fs.readFileSync(path.join(result.dir, 'assets.manifest.json'), 'utf8'),
    ) as { assets: Array<{ path: string; kind: string }>; totalFiles: number };
    expect(assetsManifest.assets.map((asset) => asset.path)).toEqual(
      expect.arrayContaining(['public/logo.svg', 'src/assets/fonts/AcmeSans-Regular.woff2']),
    );

    const dsContext = fs.readFileSync(path.join(result.dir, 'DS-CONTEXT.md'), 'utf8');
    expect(dsContext).toContain('Copied into this package: `assets/logo.svg`');
    expect(dsContext).toContain('Copied font files:');

    const manifest = JSON.parse(fs.readFileSync(path.join(result.dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    expect(manifest).toMatchObject({
      schemaVersion: 'od-design-system-project/v1',
      id: 'kami-app',
      name: 'kami app',
      category: 'Imported',
      source: {
        type: 'local',
        path: fs.realpathSync.native(sourceRoot),
        importedAt: '2026-05-18T09:00:00.000Z',
      },
      files: {
        design: 'DESIGN.md',
        tokens: 'tokens.css',
        designTokens: 'design-tokens.json',
        tailwind: 'tailwind-v4.css',
        components: 'components.html',
      },
      usage: 'USAGE.md',
      componentsManifest: 'components.manifest.json',
      importMode: 'hybrid',
      assetsDir: 'assets',
      craft: {
        applies: [],
        suggested: ['color'],
        exemptions: [],
      },
      preview: {
        dir: 'preview',
      },
      sourceFiles: {
        scanned: 'source/scanned-files.json',
        evidence: 'source/evidence.md',
        tokens: 'source/tokens.source.json',
        report: 'source/token-contract.report.json',
        snippets: 'source/snippets/INDEX.json',
      },
    });
    expect((manifest.preview as { pages: unknown[] }).pages).toHaveLength(6);
    expect(manifest.fonts).toMatchObject([{ family: 'AcmeSans Regular', file: 'fonts/acmesans-regular.woff2' }]);

    const design = fs.readFileSync(path.join(result.dir, 'DESIGN.md'), 'utf8');
    expect(design).toContain('A focused workspace for AI design reviews.');
    expect(design).toContain('Button: `src/components/Button.tsx`');
    expect(design).toContain('`--color-primary: #ff3366`');

    const usage = fs.readFileSync(path.join(result.dir, 'USAGE.md'), 'utf8');
    expect(usage).toContain('Auto-generated by OpenDesign importer');
    expect(usage).toContain('## Read Order');
    expect(usage).toContain('source/tokens.source.json');
    expect(usage).toContain('source/token-contract.report.json');

    const designTokens = JSON.parse(
      fs.readFileSync(path.join(result.dir, 'design-tokens.json'), 'utf8'),
    ) as {
      format: string;
      contract: string;
      tokens: Array<{ name: string; value: string; type: string; confidence: string; sourceName?: string }>;
    };
    expect(designTokens).toMatchObject({
      format: 'od-design-tokens/v1',
      contract: 'TOKEN_SCHEMA',
    });
    expect(designTokens.tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: '--accent', value: '#ff3366', type: 'color', sourceName: '--color-primary' }),
        expect.objectContaining({ name: '--bg', value: '#101014', type: 'color', sourceName: '--color-background' }),
      ]),
    );

    const tailwindV4 = fs.readFileSync(path.join(result.dir, 'tailwind-v4.css'), 'utf8');
    expect(tailwindV4).toContain('@import "tailwindcss";');
    expect(tailwindV4).toContain('@import "./tokens.css";');
    expect(tailwindV4).toContain('--color-accent: var(--accent);');
    expect(tailwindV4).toContain('--radius-md: var(--radius-md);');

    const componentsManifest = JSON.parse(
      fs.readFileSync(path.join(result.dir, 'components.manifest.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(componentsManifest).toMatchObject({
      schemaVersion: 1,
      brandId: 'kami-app',
      source: {
        componentsHtml: 'components.html',
        tokensCss: 'tokens.css',
      },
    });

    const scannedFiles = JSON.parse(
      fs.readFileSync(path.join(result.dir, 'source', 'scanned-files.json'), 'utf8'),
    ) as { files: Array<{ path: string; kind: string }> };
    expect(scannedFiles.files).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'src/styles/tokens.css', kind: 'style' }),
        expect.objectContaining({ path: 'src/components/Button.tsx', kind: 'component' }),
      ]),
    );

    const sourceTokens = JSON.parse(
      fs.readFileSync(path.join(result.dir, 'source', 'tokens.source.json'), 'utf8'),
    ) as { tokenCount: number; tokens: Array<{ name: string; normalizedRole?: string }> };
    expect(sourceTokens.tokenCount).toBe(3);
    expect(sourceTokens.tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: '--color-primary', normalizedRole: 'accent' }),
      ]),
    );

    const contractReport = JSON.parse(
      fs.readFileSync(path.join(result.dir, 'source', 'token-contract.report.json'), 'utf8'),
    ) as {
      contract: string;
      summary: { declaredTokens: number; sourceBackedTokens: number; grade: string };
      selfCheck: { ok: boolean; errors: string[] };
      tokens: Array<{ name: string; confidence: string; sourceName?: string }>;
    };
    expect(contractReport.contract).toBe('TOKEN_SCHEMA');
    expect(contractReport.selfCheck).toMatchObject({ ok: true, errors: [] });
    expect(contractReport.summary.declaredTokens).toBeGreaterThan(40);
    expect(contractReport.summary.sourceBackedTokens).toBeGreaterThan(0);
    expect(contractReport.summary.grade).toMatch(/excellent|usable|needs-review|needs-rebuild/);
    expect(contractReport.tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: '--accent', confidence: 'medium', sourceName: '--color-primary' }),
        expect.objectContaining({ name: '--bg', confidence: 'medium', sourceName: '--color-background' }),
      ]),
    );

    const snippetsIndex = JSON.parse(
      fs.readFileSync(path.join(result.dir, 'source', 'snippets', 'INDEX.json'), 'utf8'),
    ) as { snippets: Array<{ path: string; role: string; sourcePath: string }> };
    expect(snippetsIndex.snippets).toEqual([
      expect.objectContaining({
        path: 'source/snippets/button.tsx',
        role: 'button',
        sourcePath: 'src/components/Button.tsx',
      }),
    ]);
    expect(fs.readFileSync(path.join(result.dir, 'preview', 'app.html'), 'utf8')).toContain('src/components/Button.tsx');

    const assets = await readDesignSystemAssets(userDesignSystemsRoot, 'kami-app');
    expect(assets.tokensCss).toContain('--accent: #ff3366;');
    expect(assets.tokensCss).toContain('--bg: #101014;');
    expect(assets.tokensCss).toContain('--font-body:');
    expect(assets.tokensCss).toContain('--container-max:');
    expect(assets.tokensCss).not.toContain('--font-sans');
    expect(assets.tokensCss).not.toContain('--section-y:');
    expect(assets.fixtureHtml).toContain('Component fixture');

    const packageInfo = await readDesignSystemPackageInfo(userDesignSystemsRoot, 'kami-app');
    expect(packageInfo?.manifest?.sourceFiles?.report).toBe('source/token-contract.report.json');
    expect(packageInfo?.availableFiles).toEqual(
      expect.arrayContaining([
        'components.html',
        'preview/app.html',
        'preview/colors.html',
      ]),
    );
    expect(packageInfo?.availableFiles).not.toContain('system/kit.html');
    expect(packageInfo?.sourceEvidence?.tokenContract).toMatchObject({
      contract: 'TOKEN_SCHEMA',
      selfCheckOk: true,
    });

    const systems = await listDesignSystems(userDesignSystemsRoot);
    expect(systems).toMatchObject([
      {
        id: 'kami-app',
        title: 'kami app',
        category: 'Imported',
        summary: 'A focused workspace for AI design reviews.',
      },
    ]);
  });

  it('atomically reserves distinct ids for concurrent imports with the same name', async () => {
    const [first, second] = await Promise.all([
      importLocalDesignSystemProject(sourceRoot, userDesignSystemsRoot),
      importLocalDesignSystemProject(sourceRoot, userDesignSystemsRoot),
    ]);

    expect(new Set([first.id, second.id])).toEqual(new Set(['kami-app', 'kami-app-2']));
    for (const result of [first, second]) {
      const manifest = JSON.parse(
        fs.readFileSync(path.join(result.dir, 'manifest.json'), 'utf8'),
      ) as { id: string };
      expect(manifest.id).toBe(result.id);
    }
  });

  it('allocates a new slug instead of colliding with existing systems', async () => {
    const first = await importLocalDesignSystemProject(sourceRoot, userDesignSystemsRoot, {
      reservedIds: ['kami-app'],
    });
    const second = await importLocalDesignSystemProject(sourceRoot, userDesignSystemsRoot, {
      reservedIds: ['kami-app'],
    });

    expect(first.id).toBe('kami-app-2');
    expect(second.id).toBe('kami-app-3');
  });

  it('extracts Figma inventory and Style Dictionary JSON tokens when no CSS variables exist', async () => {
    fs.rmSync(sourceRoot, { recursive: true, force: true });
    fs.mkdirSync(path.join(sourceRoot, 'docsite', 'source'), { recursive: true });
    fs.writeFileSync(
      path.join(sourceRoot, 'README.md'),
      '# VNPT Design System\n\nBrand tokens for the VNPT app.\n',
    );
    fs.writeFileSync(
      path.join(sourceRoot, 'docsite', 'source', 'inventory.json'),
      JSON.stringify({
        tokens: [
          { collection: '1. Color modes', mode: 'VIBE CLUB', name: 'bg/brand/primary', type: 'color', value: { hex: '#FF00AA' } },
          { collection: '1. Color modes', mode: 'VNPT', name: 'bg/brand/primary', type: 'color', value: { hex: '#0B5FFF' } },
          { collection: '1. Color modes', mode: 'VNPT', name: 'content/neutral/strong', type: 'color', value: { components: [0.2, 0.25, 0.3], alpha: 1 } },
          { collection: '2. Radius', mode: 'Mode 1', name: 'radius-md', type: 'number', value: 12 },
          { collection: '4. Typography', mode: 'Mode 1', name: 'font/Family/iOS', type: 'string', value: 'SF Pro Display' },
        ],
        pages: [
          { displayName: 'Alert', pageKind: 'component' },
          { displayName: 'Buttons', pageKind: 'component' },
          { displayName: 'Cover', pageKind: 'cover' },
        ],
      }),
    );
    fs.writeFileSync(
      path.join(sourceRoot, 'tokens.json'),
      JSON.stringify({
        color: { brand: { primary: { $value: '#12B76A', $type: 'color' } } },
        space: { md: { value: 16, type: 'dimension' } },
      }),
    );

    const result = await importLocalDesignSystemProject(sourceRoot, userDesignSystemsRoot, {
      now: new Date('2026-05-18T09:00:00.000Z'),
    });

    const sourceCss = fs.readFileSync(path.join(result.dir, 'tokens.source.css'), 'utf8');
    // README names the VNPT mode, so it wins over VIBE CLUB for the same token.
    expect(sourceCss).toContain('--bg-brand-primary: #0B5FFF;');
    expect(sourceCss).not.toContain('#FF00AA');
    expect(sourceCss).toContain('--content-neutral-strong: #33404d;');
    expect(sourceCss).toContain('--radius-md: 12px;');
    expect(sourceCss).toContain('--font-family-ios: SF Pro Display;');
    expect(sourceCss).toContain('--color-brand-primary: #12B76A;');
    expect(sourceCss).toContain('--space-md: 16px;');

    const tokensCss = fs.readFileSync(path.join(result.dir, 'tokens.css'), 'utf8');
    expect(tokensCss).toContain('--accent:');

    const dsContext = fs.readFileSync(path.join(result.dir, 'DS-CONTEXT.md'), 'utf8');
    expect(dsContext).toContain('--accent:');
    expect(dsContext).toContain('Alert (documented in the source design system)');

    const designMd = fs.readFileSync(path.join(result.dir, 'DESIGN.md'), 'utf8');
    expect(designMd).toContain('Alert (documented in the source design system)');
    expect(designMd).toContain('Buttons (documented in the source design system)');
    expect(result.files).toContain('tokens.source.css');
  });

  it('extracts Figma live-contexts component specs into COMPONENTS.md and source/components/*.tsx', async () => {
    fs.rmSync(sourceRoot, { recursive: true, force: true });
    fs.mkdirSync(path.join(sourceRoot, 'docsite', 'source', 'live-contexts'), { recursive: true });
    fs.writeFileSync(path.join(sourceRoot, 'README.md'), '# VNPT Design System\n');
    fs.writeFileSync(
      path.join(sourceRoot, 'docsite', 'source', 'live-contexts', '11649-12205.json'),
      JSON.stringify({
        page: 'Buttons',
        nodeId: '11649:12205',
        code: [
          'const imgLiveArea = "https://www.figma.com/api/mcp/asset/expired-123.svg";',
          'type ButtonsPrimaryProps = {',
          '  label?: string;',
          '  size?: "Large" | "Medium" | "Small";',
          '};',
          'export default function ButtonsPrimary({ label = "Continue", size = "Large" }: ButtonsPrimaryProps) {',
          '  return <button className="h-[48px] px-[var(--spacing\\/inset\\/16x,16px)] rounded-[32px] bg-[var(--bg\\/brand\\/primary,#0B5FFF)]">{label}</button>;',
          '}',
        ].join('\n'),
      }),
    );

    const result = await importLocalDesignSystemProject(sourceRoot, userDesignSystemsRoot, {
      now: new Date('2026-05-18T09:00:00.000Z'),
    });

    expect(result.files).toContain('COMPONENTS.md');
    expect(result.files).toContain('source/components/buttons.tsx');
    expect(result.files).toContain('source/components/INDEX.json');

    const componentsMd = fs.readFileSync(path.join(result.dir, 'COMPONENTS.md'), 'utf8');
    expect(componentsMd).toContain('### Buttons (`source/components/buttons.tsx`');
    expect(componentsMd).toContain('ButtonsPrimaryProps');
    expect(componentsMd).toContain('--bg-brand-primary (#0B5FFF)');
    expect(componentsMd).toContain('--spacing-inset-16x (16px)');

    const buttonsTsx = fs.readFileSync(path.join(result.dir, 'source', 'components', 'buttons.tsx'), 'utf8');
    expect(buttonsTsx).not.toContain('figma.com/api/mcp/asset');
    expect(buttonsTsx).toContain('var(--spacing-inset-16x,16px)');
    expect(buttonsTsx).toContain('var(--bg-brand-primary,#0B5FFF)');

    const dsContext = fs.readFileSync(path.join(result.dir, 'DS-CONTEXT.md'), 'utf8');
    expect(dsContext).toContain('COMPONENTS.md');
    expect(dsContext).toContain('source/components/buttons.tsx');
  });

  it('writes selected importMode and applied craft semantics into manifest', async () => {
    const result = await importLocalDesignSystemProject(sourceRoot, userDesignSystemsRoot, {
      now: new Date('2026-05-18T09:00:00.000Z'),
      importMode: 'verbatim',
      craftApplies: ['color', 'accessibility-baseline', 'color'],
    });

    const manifest = JSON.parse(fs.readFileSync(path.join(result.dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    expect(manifest).toMatchObject({
      importMode: 'verbatim',
      craft: {
        applies: ['color', 'accessibility-baseline'],
        suggested: [],
        exemptions: [],
      },
    });
  });
});
