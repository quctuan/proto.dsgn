import { instrumentTsxForPreview } from '../instrument';
import type { PreviewBundleOptions, PreviewBundleResult, VirtualFileMap } from '../types';
import { buildPreviewHtmlDocument } from './tailwind-runtime';

const DEFAULT_CDN_BASE = 'https://esm.sh';
const RESOLVE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.css'];

interface EsbuildResolveArgs {
  path: string;
  importer: string;
  resolveDir: string;
}

interface EsbuildLoadArgs {
  path: string;
}

interface EsbuildPluginBuild {
  onResolve(
    options: { filter: RegExp; namespace?: string },
    callback: (args: EsbuildResolveArgs) => { path: string; namespace?: string; external?: boolean } | null | undefined,
  ): void;
  onLoad(
    options: { filter: RegExp; namespace?: string },
    callback: (args: EsbuildLoadArgs) => { contents: string; loader?: string; resolveDir?: string } | null | undefined,
  ): void;
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

function dirnamePosix(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? '' : filePath.slice(0, idx);
}

function joinPosix(baseDir: string, relativePath: string): string {
  const raw = baseDir ? `${baseDir}/${relativePath}` : relativePath;
  const parts = raw.split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

function resolveVirtualFile(
  specifier: string,
  importer: string,
  files: Map<string, string>,
): string | null {
  let candidateBase: string;
  if (specifier.startsWith('@/')) {
    candidateBase = `src/${specifier.slice(2)}`;
  } else if (specifier.startsWith('/')) {
    candidateBase = normalizePath(specifier);
  } else if (specifier.startsWith('.')) {
    candidateBase = joinPosix(dirnamePosix(importer), specifier);
  } else {
    candidateBase = normalizePath(specifier);
  }

  if (files.has(candidateBase)) return candidateBase;
  for (const ext of RESOLVE_EXTENSIONS) {
    const withExt = `${candidateBase}${ext}`;
    if (files.has(withExt)) return withExt;
  }
  for (const ext of RESOLVE_EXTENSIONS) {
    const indexPath = `${candidateBase}/index${ext}`;
    if (files.has(indexPath)) return indexPath;
  }
  return null;
}

function toCdnUrl(specifier: string, cdnBase: string): string {
  const trimmedBase = cdnBase.replace(/\/+$/, '');
  if (/^https?:\/\//.test(specifier)) return specifier;
  return `${trimmedBase}/${specifier}`;
}

function getLoaderForPath(filePath: string): 'tsx' | 'ts' | 'jsx' | 'js' {
  if (filePath.endsWith('.tsx')) return 'tsx';
  if (filePath.endsWith('.ts')) return 'ts';
  if (filePath.endsWith('.jsx')) return 'jsx';
  return 'js';
}

/**
 * Bundles an in-memory React + TSX/TS project for iframe preview.
 * Transient `data-oid` and `data-od-dynamic` attributes are injected ONLY during
 * virtual `onLoad` instrumentation — the input `options.files` map is never mutated.
 */
export async function bundlePreviewProject(
  options: PreviewBundleOptions,
): Promise<PreviewBundleResult> {
  const cdnBase = options.cdnBase ?? DEFAULT_CDN_BASE;
  const normalizedEntry = normalizePath(options.entryFile);

  const virtualFiles = new Map<string, string>();
  for (const [rawPath, content] of Object.entries(options.files)) {
    virtualFiles.set(normalizePath(rawPath), content);
  }

  if (!virtualFiles.has(normalizedEntry)) {
    return {
      ok: false,
      error: `Entry file not found in virtual filesystem: ${options.entryFile}`,
    };
  }

  let esbuildApi = options.esbuild;
  if (!esbuildApi) {
    try {
      const mod = await import('esbuild-wasm');
      esbuildApi = mod as unknown as PreviewBundleOptions['esbuild'];
    } catch (err) {
      return {
        ok: false,
        error: `Failed to load esbuild instance: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  if (!esbuildApi) {
    return { ok: false, error: 'No esbuild instance available.' };
  }

  const instrumentedFiles: VirtualFileMap = {};
  const importedCssChunks: string[] = [];
  const VIRTUAL_NS = 'proto-virtual';

  const virtualFsPlugin = {
    name: 'proto-virtual-fs',
    setup(build: EsbuildPluginBuild) {
      build.onResolve({ filter: /.*/ }, (args: EsbuildResolveArgs) => {
        // Entry point or relative / alias path
        const isLocal =
          !args.importer ||
          args.path.startsWith('.') ||
          args.path.startsWith('/') ||
          args.path.startsWith('@/');

        if (isLocal) {
          const resolved = resolveVirtualFile(args.path, args.importer, virtualFiles);
          if (resolved) {
            return { path: resolved, namespace: VIRTUAL_NS };
          }
          // Entry file missed
          return null;
        }

        // Bare npm package specifier -> external ESM CDN URL
        return {
          path: toCdnUrl(args.path, cdnBase),
          external: true,
        };
      });

      build.onLoad({ filter: /.*/, namespace: VIRTUAL_NS }, (args: EsbuildLoadArgs) => {
        const source = virtualFiles.get(args.path);
        if (source === undefined) return null;

        if (args.path.endsWith('.css')) {
          importedCssChunks.push(source);
          return {
            contents: 'export default "";',
            loader: 'js',
          };
        }

        const loader = getLoaderForPath(args.path);
        if (loader === 'tsx' || loader === 'jsx') {
          const instrumented = instrumentTsxForPreview(source, args.path);
          instrumentedFiles[args.path] = instrumented.code;
          return {
            contents: instrumented.code,
            loader,
          };
        }

        return {
          contents: source,
          loader,
        };
      });
    },
  };

  try {
    const result = await esbuildApi.build({
      entryPoints: [normalizedEntry],
      bundle: true,
      write: false,
      format: 'esm',
      jsx: 'automatic',
      target: 'es2022',
      plugins: [virtualFsPlugin],
    });

    if (result.errors && result.errors.length > 0) {
      return {
        ok: false,
        error: result.errors.map((e) => e.text).join('\n'),
      };
    }

    const outputFile = result.outputFiles?.[0];
    if (!outputFile) {
      return {
        ok: false,
        error: 'esbuild produced no output bundle.',
      };
    }

    const combinedCss = [options.globalCss?.trim() ?? '', ...importedCssChunks]
      .filter(Boolean)
      .join('\n\n');

    const html = buildPreviewHtmlDocument({
      jsCode: outputFile.text,
      globalCss: combinedCss || undefined,
    });

    return {
      ok: true,
      jsCode: outputFile.text,
      html,
      instrumentedFiles,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
