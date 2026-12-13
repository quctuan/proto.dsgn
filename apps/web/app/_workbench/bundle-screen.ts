import { bundlePreviewProject } from '@open-design/tailwind-ast-engine';
import { getBrowserEsbuild } from '../../src/canvas-v2/esbuild-browser';
import type { Files } from './fixture';

// A revision owns its immutable files. Share in-flight builds between the picker and board.
const revisions = new WeakMap<Files, Map<string, Promise<string | undefined>>>();

export function bundleScreen(files: Files, file: string) {
  const cache = revisions.get(files) ?? new Map<string, Promise<string | undefined>>();
  revisions.set(files, cache);
  const existing = cache.get(file);
  if (existing) return existing;
  const build = getBrowserEsbuild().then(esbuild => bundlePreviewProject({
    entryFile: files['src/main.tsx'] && file === 'src/App.tsx' ? 'src/main.tsx' : file,
    files, globalCss: files['src/globals.css'], esbuild,
  })).then(result => result.ok ? result.html : undefined).catch(() => undefined);
  cache.set(file, build);
  void build.then(html => { if (!html) cache.delete(file); });
  return build;
}
