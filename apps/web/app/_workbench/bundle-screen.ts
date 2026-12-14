import { bundlePreviewProject } from '@open-design/tailwind-ast-engine';
import { getBrowserEsbuild } from '../../src/canvas-v2/esbuild-browser';
import type { Files } from './fixture';
import { applyReactInitialScreen } from './react-virtual-screens';

export interface BundleScreenOptions {
  virtualScreen?: string;
  knownScreenIds?: readonly string[];
}

// A revision owns its immutable files. Share in-flight builds between the picker, board, and user flow.
const revisions = new WeakMap<Files, Map<string, Promise<string | undefined>>>();

export function bundleScreen(files: Files, file: string, options?: BundleScreenOptions) {
  const virtualScreen = options?.virtualScreen;
  const cacheKey = virtualScreen ? `${file}::${virtualScreen}` : file;
  const cache = revisions.get(files) ?? new Map<string, Promise<string | undefined>>();
  revisions.set(files, cache);
  const existing = cache.get(cacheKey);
  if (existing) return existing;

  const bundledFiles = virtualScreen && typeof files[file] === 'string'
    ? { ...files, [file]: applyReactInitialScreen(files[file], virtualScreen, options?.knownScreenIds) }
    : files;

  const build = getBrowserEsbuild().then(esbuild => bundlePreviewProject({
    entryFile: bundledFiles['src/main.tsx'] && file === 'src/App.tsx' ? 'src/main.tsx' : file,
    files: bundledFiles,
    globalCss: bundledFiles['src/globals.css'],
    esbuild,
  })).then(result => result.ok ? result.html : undefined).catch(() => undefined);
  cache.set(cacheKey, build);
  void build.then(html => { if (!html) cache.delete(cacheKey); });
  return build;
}
