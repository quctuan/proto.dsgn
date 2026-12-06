import type { PreviewBundleOptions } from '@open-design/tailwind-ast-engine';

type BrowserEsbuildModule = NonNullable<PreviewBundleOptions['esbuild']> & {
  initialize: (options: { wasmURL: string; worker?: boolean }) => Promise<void>;
};

const ESBUILD_WASM_VERSION = '0.25.12';
const LOCAL_ESM_URL = '/vendor/esbuild/browser.min.js';
const LOCAL_WASM_URL = '/vendor/esbuild/esbuild.wasm';
const CDN_ESM_URL = `https://esm.sh/esbuild-wasm@${ESBUILD_WASM_VERSION}/esm/browser.min.js`;
const CDN_WASM_URL = `https://unpkg.com/esbuild-wasm@${ESBUILD_WASM_VERSION}/esbuild.wasm`;

let initPromise: Promise<NonNullable<PreviewBundleOptions['esbuild']>> | null = null;
let testOverride: NonNullable<PreviewBundleOptions['esbuild']> | null = null;

/** Allows tests to inject native `esbuild` or a mock bundler cleanly. */
export function setBrowserEsbuildOverride(
  instance: NonNullable<PreviewBundleOptions['esbuild']> | null,
): void {
  testOverride = instance;
  if (!instance) initPromise = null;
}

async function tryInitFrom(
  esmUrl: string,
  wasmUrl: string,
): Promise<BrowserEsbuildModule> {
  const dynamicImport = new Function('u', 'return import(u)') as (
    url: string,
  ) => Promise<Partial<BrowserEsbuildModule> & { default?: BrowserEsbuildModule }>;
  const loaded = await dynamicImport(esmUrl);
  const api = (typeof loaded.build === 'function' ? loaded : loaded.default) as
    | BrowserEsbuildModule
    | undefined;
  if (!api || typeof api.build !== 'function' || typeof api.initialize !== 'function') {
    throw new Error(`Invalid browser esbuild-wasm module from ${esmUrl}`);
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
}

/**
 * Lazily loads and initializes `esbuild-wasm` once per browser session.
 * Prefers local `/vendor/esbuild/*` assets (zero CORS, instant load) and falls back
 * automatically to CDN if local vendor assets are absent.
 */
export async function getBrowserEsbuild(options?: {
  esmUrl?: string;
  wasmUrl?: string;
}): Promise<NonNullable<PreviewBundleOptions['esbuild']>> {
  if (testOverride) return testOverride;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (options?.esmUrl || options?.wasmUrl) {
      return tryInitFrom(options.esmUrl ?? CDN_ESM_URL, options.wasmUrl ?? CDN_WASM_URL);
    }
    try {
      return await tryInitFrom(LOCAL_ESM_URL, LOCAL_WASM_URL);
    } catch {
      return await tryInitFrom(CDN_ESM_URL, CDN_WASM_URL);
    }
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}
