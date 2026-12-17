import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { importLocalDesignSystemProject } from '../../src/design-systems/import.js';
import {
  pruneRuntime,
  seedApplication,
  stageRuntime,
} from '../../src/design-systems/import-runtime.js';
import {
  nativeMarker,
  nativeOverlay,
  snapshotFilesSignature,
  trustedApp,
} from '../../src/design-systems/native-preview.js';

const temporaryDirs: string[] = [];
const originalTrustedRoots = process.env.PROTO_TRUSTED_FE_ROOTS;

afterEach(async () => {
  if (originalTrustedRoots === undefined) {
    delete process.env.PROTO_TRUSTED_FE_ROOTS;
  } else {
    process.env.PROTO_TRUSTED_FE_ROOTS = originalTrustedRoots;
  }
  for (const dir of temporaryDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function createImportedProject(files: Record<string, string>) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'import-runtime-'));
  temporaryDirs.push(tmp);
  const inputDir = path.join(tmp, 'input');
  const outputDir = path.join(tmp, 'output');
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(inputDir, relPath);
    await mkdir(path.dirname(absPath), { recursive: true });
    await writeFile(absPath, content, 'utf8');
  }
  const result = await importLocalDesignSystemProject(inputDir, outputDir);
  return { inputDir, outputDir: result.dir };
}

describe('import-runtime', () => {
  it('collects, stages, seeds, and prunes real React component graphs with caret semver deps', async () => {
    const { outputDir } = await createImportedProject({
      'package.json': JSON.stringify({
        name: 'demo-app',
        dependencies: {
          react: '^18.3.1',
          clsx: '^2.1.1',
        },
      }),
      'src/main.tsx': `import { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')!).render(<App />);\n`,
      'src/App.tsx': `import { Button } from '@/components/Button';\nexport default function App() { return <Button label="Save" />; }\n`,
      'src/components/Button.tsx': `import clsx from 'clsx';\nimport { badgeClass } from './badge';\nexport function Button({ label }: { label: string }) { return <button className={clsx('btn', badgeClass)}>{label}</button>; }\n`,
      'src/components/badge.ts': `export const badgeClass = 'rounded px-3 py-1';\n`,
      'src/components/UnusedCard.tsx': `export function UnusedCard() { return <div>Unused</div>; }\n`,
      'src/components/SecretWidget.tsx': `export function SecretWidget() { return <div>{process.env.API_SECRET}</div>; }\n`,
    });

    const staged = await stageRuntime(outputDir, {});
    expect(staged).toBeDefined();
    expect(staged!.entry).toContain('src/main.tsx');

    // Secret-dependent component is excluded; valid components and pinned clsx@2.1.1 are included.
    const stagedKeys = Object.keys(staged!.additions);
    expect(stagedKeys.some((k) => k.endsWith('src/components/Button.tsx'))).toBe(true);
    expect(stagedKeys.some((k) => k.endsWith('src/components/UnusedCard.tsx'))).toBe(true);
    expect(stagedKeys.some((k) => k.endsWith('src/components/SecretWidget.tsx'))).toBe(false);

    const buttonKey = stagedKeys.find((k) => k.endsWith('src/components/Button.tsx'))!;
    expect(staged!.additions[buttonKey]).toContain('"clsx@2.1.1"');

    // Seed initial Page files from the entry.
    const seeded = seedApplication(staged!);
    expect(seeded['src/App.tsx']).toContain('Button');
    expect(seeded['src/main.tsx']).toContain('./App');

    // Prune drops UnusedCard while keeping Button and its transitive dependency badge.ts.
    const pageFiles: Record<string, string> = { ...staged!.additions, ...seeded };
    pruneRuntime(pageFiles, staged!.additions);

    const remainingKeys = Object.keys(pageFiles);
    expect(remainingKeys.some((k) => k.endsWith('src/components/Button.tsx'))).toBe(true);
    expect(remainingKeys.some((k) => k.endsWith('src/components/badge.ts'))).toBe(true);
    expect(remainingKeys.some((k) => k.endsWith('src/components/UnusedCard.tsx'))).toBe(false);
  });

  it('refuses to seed server-only entries', () => {
    const base = 'src/components/ui/proto-source/abcdef123456/';
    const entry = `${base}app/page.tsx`;
    const seeded = seedApplication({
      base,
      entry,
      hint: '',
      additions: {
        [entry]: `'use server';\nexport default async function Page() { return <main />; }\n`,
      },
    });
    expect(seeded).toEqual({});
  });
});

describe('native-preview', () => {
  it('restores relative imports when building native overlay for Vite and Next entries', () => {
    const base = 'src/components/ui/proto-source/0123456789ab/';
    const viteOverlay = nativeOverlay(
      { base, entry: `${base}src/main.tsx` },
      {
        'src/main.tsx': `import App from './App';\ncreateRoot(root).render(<App />);`,
        'src/App.tsx': `import { Button } from '@/components/ui/proto-source/0123456789ab/src/components/Button.tsx';\nexport default () => <Button />;`,
        [`${base}src/components/Button.tsx`]: `export function Button() { return <button>OK</button>; }`,
      },
    );

    expect(viteOverlay).toBeDefined();
    expect(viteOverlay!['src/App.tsx']).toContain('./components/Button.tsx');
    expect(viteOverlay!['src/main.tsx']).toContain('./App.tsx');
    expect(viteOverlay!['src/components/Button.tsx']).toContain('export function Button');

    const nextOverlay = nativeOverlay(
      { base, entry: `${base}app/orders/page.tsx` },
      {
        'src/main.tsx': `import App from './App';`,
        'src/App.tsx': `import { Panel } from '@/components/ui/proto-source/0123456789ab/components/Panel.tsx';\nexport default () => <Panel />;`,
      },
    );
    expect(nextOverlay).toBeDefined();
    expect(nextOverlay!['app/orders/page.tsx']).toContain('../../components/Panel.tsx');
  });

  it('computes order-independent signatures and ignores the native session marker', () => {
    const sigA = snapshotFilesSignature({
      'src/App.tsx': 'export default () => <div />;',
      'src/main.tsx': 'import "./App";',
      [nativeMarker]: '{"token":"11111111-1111-1111-1111-111111111111"}',
    });
    const sigB = snapshotFilesSignature({
      'src/main.tsx': 'import "./App";',
      'src/App.tsx': 'export default () => <div />;',
    });
    expect(sigA).toBe(sigB);
  });

  it('blocks native execution unless PROTO_TRUSTED_FE_ROOTS explicitly trusts the local repo root', async () => {
    const { outputDir } = await createImportedProject({
      'package.json': JSON.stringify({
        name: 'untrusted-fe',
        dependencies: { react: '18.3.1', vite: '6.0.0' },
      }),
      'src/main.tsx': `import { createRoot } from 'react-dom/client';\ncreateRoot(document.getElementById('root')!).render(<div />);\n`,
    });

    delete process.env.PROTO_TRUSTED_FE_ROOTS;
    expect(await trustedApp(outputDir)).toBeUndefined();

    process.env.PROTO_TRUSTED_FE_ROOTS = '/some/other/repo';
    expect(await trustedApp(outputDir)).toBeUndefined();
  });
});

it('uses the My VNPT React barrel and its dependencies without seeding a demo or Swift fallback', async () => {
  const { outputDir } = await createImportedProject({
    'React/package.json': '{"name":"myvnpt-design-system-react"}',
    'React/src/index.ts': "export * from './SUIButton'; export * from './SUIRows';",
    'React/src/SUIButton.tsx': "import { blue } from './tokens'; export function SUIButton(){return <button style={{color:blue}}/>}",
    'React/src/tokens.ts': "export const blue = '#3079FF';",
    'React/src/SUIRows.tsx': 'export function SUIStatusChip(){return <span/>}',
    'React/examples/App.tsx': 'export default function App(){return <div/>}',
    'React/src/Private.tsx': 'export function Private(){return null}',
    'Components/SUIButton.swift': 'import SwiftUI\nstruct SUIButton: View {}',
  });
  const staged = (await stageRuntime(outputDir, {}))!;
  expect(seedApplication(staged)).toEqual({});
  expect(staged.hint).toContain('React/src/index');
  expect(staged.hint).toContain('SUIStatusChip');
  expect(Object.keys(staged.additions)).toHaveLength(4);
  const files = { ...staged.additions, 'src/App.tsx': "import { SUIButton } from '@/" + staged.base.slice(4) + "React/src/SUIButton'; export default SUIButton" };
  pruneRuntime(files, staged.additions);
  expect(Object.keys(files).sort()).toEqual(['src/App.tsx', staged.base+'React/src/SUIButton.tsx', staged.base+'React/src/tokens.ts']);
});
