import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { importDesignSystemSources } from '../../src/design-systems/import-sources.js';
import { LocalDesignSystemImportError } from '../../src/design-systems/import.js';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string) {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('importDesignSystemSources', () => {
  it('imports uploaded CSS and documentation files into the design systems catalog', async () => {
    const dataRoot = await makeTempDir('od-ds-sources-data-');
    const systemsRoot = await makeTempDir('od-ds-sources-out-');

    const result = await importDesignSystemSources(
      {
        source: 'upload',
        name: 'Aurora UI',
        files: [
          {
            name: 'tokens.css',
            content: ':root { --brand-primary: #1a56db; --surface-bg: #0a0a0a; --radius-md: 8px }',
          },
          {
            name: 'DESIGN.md',
            content: '# Aurora Guidelines\nUse neutral surfaces and crisp hairline borders.',
          },
        ],
      },
      dataRoot,
      systemsRoot,
      [],
    );

    expect(result.id).toBe('aurora-ui');
    expect(result.dir).toBe(path.join(systemsRoot, result.id));
    expect(result.files).toContain('DESIGN.md');

    const designMd = await readFile(path.join(systemsRoot, result.id, 'DESIGN.md'), 'utf8');
    expect(designMd).toContain('Aurora UI');
    expect(designMd).toContain('# Aurora Guidelines');
    expect(designMd).toContain('--brand-primary');
  });

  it('rejects path traversal, unsupported extensions, duplicate names, and empty files', async () => {
    const dataRoot = await makeTempDir('od-ds-sources-data-');
    const systemsRoot = await makeTempDir('od-ds-sources-out-');

    await expect(
      importDesignSystemSources(
        { source: 'upload', name: 'Bad', files: [{ name: '../escape.css', content: 'body{}' }] },
        dataRoot,
        systemsRoot,
        [],
      ),
    ).rejects.toThrow(LocalDesignSystemImportError);

    await expect(
      importDesignSystemSources(
        { source: 'upload', name: 'Bad', files: [{ name: 'script.js', content: 'alert(1)' }] },
        dataRoot,
        systemsRoot,
        [],
      ),
    ).rejects.toThrow(LocalDesignSystemImportError);

    await expect(
      importDesignSystemSources(
        {
          source: 'upload',
          name: 'Dup',
          files: [
            { name: 'theme.css', content: ':root { --a: #fff; }' },
            { name: 'THEME.css', content: ':root { --b: #000; }' },
          ],
        },
        dataRoot,
        systemsRoot,
        [],
      ),
    ).rejects.toThrow(/duplicate/i);

    await expect(
      importDesignSystemSources(
        { source: 'upload', name: 'Empty', files: [{ name: 'theme.css', content: '   ' }] },
        dataRoot,
        systemsRoot,
        [],
      ),
    ).rejects.toThrow(/empty/i);
  });

  it('validates public npm package specs before hitting the registry', async () => {
    const dataRoot = await makeTempDir('od-ds-sources-data-');
    const systemsRoot = await makeTempDir('od-ds-sources-out-');

    await expect(
      importDesignSystemSources(
        { source: 'npm', name: 'Invalid Spec', packageSpec: 'https://evil.example/pkg.tgz' },
        dataRoot,
        systemsRoot,
        [],
      ),
    ).rejects.toThrow(/public npm package/i);

    await expect(
      importDesignSystemSources(
        { source: 'npm', name: '   ', packageSpec: '@scope/pkg@1.0.0' },
        dataRoot,
        systemsRoot,
        [],
      ),
    ).rejects.toThrow(/name/i);
  });
});
