import type { PreviewBundleOptions } from '@open-design/tailwind-ast-engine';

type BrowserEsbuildModule = NonNullable<PreviewBundleOptions['esbuild']> & {
  initialize: (options: { wasmURL: string; worker?: boolean }) => Promise<void>;
};

const ESBUILD_WASM_VERSION = '0.25.12';
const DEFAULT_ESM_URL = `https://esm.sh/esbuild-wasm@${ESBUILD_WASM_VERSION}/esm/browser.min.js`;
const DEFAULT_WASM_URL = `https://unpkg.com/esbuild-wasm@${ESBUILD_WASM_VERSION}/esbuild.wasm`;

let initPromise: Promise<NonNullable<PreviewBundleOptions['esbuild']>> | null = null;
let testOverride: NonNullable<PreviewBundleOptions['esbuild']> | null = null;

/** Allows tests to inject native `esbuild` or a mock bundler cleanly. */
export function setBrowserEsbuildOverride(
  instance: NonNullable<PreviewBundleOptions['esbuild']> | null,
): void {
  testOverride = instance;
  if (!instance) initPromise = null;
}

/**
 * Lazily loads and initializes `esbuild-wasm` once per browser session.
 * Uses runtime dynamic ESM import so Next.js/Turbopack never pulls Node-only
 * `esbuild-wasm` binaries into the client bundle.
 */
export async function getBrowserEsbuild(options?: {
  esmUrl?: string;
  wasmUrl?: string;
}): Promise<NonNullable<PreviewBundleOptions['esbuild']>> {
  if (testOverride) return testOverride;
  if (initPromise) return initPromise;

  const esmUrl = options?.esmUrl ?? DEFAULT_ESM_URL;
  const wasmUrl = options?.wasmUrl ?? DEFAULT_WASM_URL;

  initPromise = (async () => {
    const dynamicImport = new Function('u', 'return import(u)') as (
      url: string,
    ) => Promise<Partial<BrowserEsbuildModule> & { default?: BrowserEsbuildModule }>;
    const loaded = await dynamicImport(esmUrl);
    const api = (typeof loaded.build === 'function' ? loaded : loaded.default) as
      | BrowserEsbuildModule
      | undefined;
    if (!api || typeof api.build !== 'function' || typeof api.initialize !== 'function') {
      throw new Error('Failed to load browser esbuild-wasm module.');
    }
    try {
      await api.initialize({ wasmURL: wasmUrl, worker: true });
    } catch (err) {
      // Ignore "Cannot call initialize more than once" when hot-reloading in dev
      if (!(err instanceof Error && /more than once/i.test(err.message))) {
        throw err;
      }
    }
    return api;
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}
