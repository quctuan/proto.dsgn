import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { list } from 'tar';
import type { ImportDesignSystemSourcesRequest } from '@open-design/contracts';
import { importLocalDesignSystemProject, LocalDesignSystemImportError } from './import.js';

const sourceFile = /\.(css|scss|sass|less|tsx|jsx|vue|svelte|swift|md|json)$/i;
const limit = 512 * 1024;
function invalid(message: string): never {
  throw new LocalDesignSystemImportError('BAD_REQUEST', message);
}

async function download(url: string, max: number) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) invalid('Could not download this public npm package. Check the name and version.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > max) {
      await reader.cancel();
      invalid('This npm package is too large.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function npmFiles(spec: string) {
  const match = typeof spec === 'string' && spec.trim().match(/^((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)(?:@([a-zA-Z0-9][\w.+-]*))?$/);
  if (!match || spec.length > 256) invalid('Enter a public npm package name with an optional version or tag.');
  try {
    const registry = 'https://registry.npmjs.org';
    const metadata = await download(registry + '/' + encodeURIComponent(match[1]!) + '/' + (match[2] ?? 'latest'), 2 ** 21);
    const { dist } = JSON.parse(metadata.toString('utf8'));
    const url = new URL(dist.tarball);
    if (url.origin !== registry || url.username || url.password) invalid('Unsupported npm registry.');
    const archive = await download(url.href, 12 * 1024 * 1024);
    if (dist.integrity !== 'sha512-' + createHash('sha512').update(archive).digest('base64')) {
      invalid('Could not verify npm package integrity.');
    }
    // Read regular files into memory, never extract package paths or run install scripts.
    const files: Array<{ name: string; content: string }> = [];
    const data = gunzipSync(archive, { maxOutputLength: 48 * 1024 * 1024 });
    await new Promise<void>((resolve, reject) => {
      const parser = list({ strict: true, onReadEntry(entry) {
        const name = path.posix.basename(entry.path);
        if (entry.type !== 'File' || entry.size > limit || !entry.path.startsWith('package/')
          || entry.path.includes('/node_modules/') || !sourceFile.test(name)
          || (/\.(md|json)$/i.test(name) && !/^(design\.md|.*tokens.*\.json)$/i.test(name))) return;
        const chunks: Buffer[] = [];
        entry.on('data', chunk => chunks.push(chunk));
        entry.on('end', () => {
          if (files.length < 160) files.push({ name: files.length + '-' + name, content: Buffer.concat(chunks).toString('utf8') });
        });
      } });
      parser.once('error', reject).once('end', resolve);
      parser.end(data);
    });
    return files;
  } catch (err) {
    if (err instanceof LocalDesignSystemImportError) throw err;
    invalid('Could not read this npm package. Check the package or upload the source files.');
  }
}

export async function importDesignSystemSources(
  input: ImportDesignSystemSourcesRequest, dataRoot: string, systemsRoot: string, reservedIds: Iterable<string>,
) {
  const name = typeof input?.name === 'string' && input.name.trim();
  if (!name || name.length > 100) invalid('Enter a design system name of up to 100 characters.');
  const npm = input.source === 'npm';
  const files = npm ? await npmFiles(input.packageSpec) : input.source === 'upload' ? input.files : null;
  if (!Array.isArray(files) || !files.length || files.length > (npm ? 160 : 40)) {
    invalid('No supported design files found. Upload 1–40 source files.');
  }
  const temp = await mkdtemp(path.join(dataRoot, 'design-import-'));
  try {
    const docs: string[] = [];
    let bytes = 0;
    const names = new Set<string>();
    for (const file of files) {
      if (!file || typeof file.name !== 'string' || !sourceFile.test(file.name) || /^[.]|[\\/:<>\x00-\x1f]/.test(file.name)
        || Buffer.byteLength(file.name) > 220 || typeof file.content !== 'string' || file.content.includes('\0')) {
        invalid('Choose CSS, Sass, Less, JSX, TSX, Vue, Svelte, Markdown or JSON files.');
      }
      if (!file.content.trim() && npm) continue;
      const size = Buffer.byteLength(file.content);
      bytes += size;
      if (size > limit || bytes > (npm ? 16 : 2) * 1024 * 1024) invalid('Design files exceed the import size limit.');
      if (!file.content.trim() || names.has(file.name.toLowerCase())) invalid('Remove empty files or duplicate filenames.');
      names.add(file.name.toLowerCase());
      if (/\.(md|json)$/i.test(file.name)) docs.push('## ' + file.name + '\n\n' + file.content);
      await writeFile(path.join(temp, file.name), file.content, { flag: 'wx' });
    }
    if (!names.size) invalid('No supported design files found.');
    return await importLocalDesignSystemProject(temp, systemsRoot, {
      name, reservedIds, documentation: docs.join('\n\n'),
      source: npm ? { type: 'npm', packageSpec: input.packageSpec } : { type: 'upload', files: [...names] },
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
