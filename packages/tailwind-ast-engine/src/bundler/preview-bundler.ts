import { instrumentTsxForPreview } from '../instrument';
import type { PreviewBundleOptions, PreviewBundleResult, VirtualFileMap } from '../types';
import { SHADCN_UI_THEME_CSS, SHADCN_UI_VIRTUAL_FILES } from './shadcn-ui-kit';
import { buildPreviewHtmlDocument } from './tailwind-runtime';

const DEFAULT_CDN_BASE = 'https://esm.sh';
const PHOSPHOR_PACKAGE = '@phosphor-icons/react';
const PHOSPHOR_VERSION = '2.1.10';
const RESOLVE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.css'];
const PINNED_REACT_SPECIFIERS: Record<string, string> = {
  react: 'react@18.3.1',
  'react/jsx-runtime': 'react@18.3.1/jsx-runtime',
  'react/jsx-dev-runtime': 'react@18.3.1/jsx-dev-runtime',
  'react-dom': 'react-dom@18.3.1',
  'react-dom/client': 'react-dom@18.3.1/client',
};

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
  if (/^https?:\/\//.test(specifier)) return specifier;
  const trimmedBase = cdnBase.replace(/\/+$/, '');
  const pinnedReact = PINNED_REACT_SPECIFIERS[specifier];
  if (pinnedReact) return `${trimmedBase}/${pinnedReact}`;
  const resolved = specifier === PHOSPHOR_PACKAGE || specifier.startsWith(`${PHOSPHOR_PACKAGE}/`)
    ? `${PHOSPHOR_PACKAGE}@${PHOSPHOR_VERSION}${specifier.slice(PHOSPHOR_PACKAGE.length)}`
    : specifier;
  const sep = resolved.includes('?') ? '&' : '?';
  return `${trimmedBase}/${resolved}${sep}external=react,react-dom`;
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
  const includeShadcnUi = options.includeShadcnUi !== false;
  const normalizedEntry = normalizePath(options.entryFile);

  const virtualFiles = new Map<string, string>();
  const userFilePaths = new Set<string>();

  if (includeShadcnUi) {
    for (const [rawPath, content] of Object.entries(SHADCN_UI_VIRTUAL_FILES)) {
      virtualFiles.set(normalizePath(rawPath), content);
    }
  }
  for (const [rawPath, content] of Object.entries(options.files)) {
    const normalized = normalizePath(rawPath);
    virtualFiles.set(normalized, content);
    userFilePaths.add(normalized);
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
        // Only instrument user project files so clicking a built-in shadcn/ui component
        // targets the caller's JSX node (via forwarded `...props`) instead of virtual internals.
        if (options.instrument !== false && (loader === 'tsx' || loader === 'jsx') && userFilePaths.has(args.path)) {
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

    const userCss = [options.globalCss?.trim() ?? '', ...importedCssChunks]
      .filter(Boolean)
      .join('\n\n');

    const hasShadcnTheme =
      userCss.includes('--color-background') || userCss.includes('--background:');
    const combinedCss = [
      includeShadcnUi && !hasShadcnTheme ? SHADCN_UI_THEME_CSS.trim() : '',
      userCss.replace(/^\s*@import\s+["']tailwindcss["'];?\s*/gm, '').trim(),
    ]
      .filter(Boolean)
      .join('\n\n');

    const html = buildPreviewHtmlDocument({
      jsCode: outputFile.text,
      globalCss: combinedCss
        ? combinedCss.includes('@import "tailwindcss"') || combinedCss.includes("@import 'tailwindcss'")
          ? combinedCss
          : `@import "tailwindcss";\n\n${combinedCss}`
        : undefined,
      cdnBase,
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
