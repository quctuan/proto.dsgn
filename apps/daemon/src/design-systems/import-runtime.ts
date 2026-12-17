import { supportsVnpt, webStarter } from './vnpt-sandbox.js';
import { swiftRuntime } from './swift-runtime.js';
import type { scanSwift } from './swift-import.js';
import { parse } from '@babel/parser';
import type { Node } from '@babel/types';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isWorkbenchPageRunFile } from '@open-design/contracts';
import type { ImportProfile } from './import-profile.js';

export type SourceFileEntry = {
  relPath: string;
  absPath: string;
  size: number;
};

export type RuntimeModuleRecord = {
  source: string;
  dependencies: string[];
  exports: string[];
};

export type ReactRuntimeManifest = {
  libraryIndex?: string;
  version: 1;
  entry?: string;
  modules: Record<string, RuntimeModuleRecord>;
  components: string[];
};

export type StagedRuntime = {
  additions: Record<string, string>;
  hint: string;
  entry?: string | undefined;
  base: string;
};

export const PROTO_SOURCE_PREFIX = 'src/components/ui/proto-source/';
const RUNTIME_MANIFEST_PATH = 'source/react-runtime.json';
const MAX_TOTAL_RUNTIME_BYTES = 1_200_000;
const MAX_SINGLE_FILE_BYTES = 220_000;
const MAX_STAGED_MANIFEST_BYTES = 2_500_000;
const MAX_MODULE_ATTEMPTS = 400;
const MAX_GRAPH_DEPTH = 40;

const SKIPPED_PATH_PATTERN =
  /(^|\/)(?:api|server|auth|config|secrets?|credentials?|__tests__|node_modules|dist|build|docs?|examples?|fixtures?|mocks?)(\/|\.)|\.(?:test|spec|stories|story|d|server)\./i;
const VALID_MODULE_EXT = /\.(?:[jt]sx?|css)$/;
const RESOLVE_EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js', '/index.jsx'];
const BUILTIN_SPECIFIERS = /^(?:react(?:-dom)?(?:\/.*)?|@phosphor-icons\/react)$/;
const ALLOWED_BROWSER_PACKAGES =
  /^(?:@radix-ui\/react-[\w-]+|lucide-react|clsx|class-variance-authority|tailwind-merge|react-router-dom|date-fns|zustand|framer-motion|@mui\/material|antd)(?:\/[^\s]*)?$/;
const ENV_OR_SECRET_PATTERN =
  /\bprocess\.env\.(?!NODE_ENV)|import\.meta\.env|BEGIN [\w ]*PRIVATE KEY|\b(?:AKIA[A-Z0-9]{16}|sk-[\w-]{24,})/;
const SEMVER_RANGE_PATTERN = /^[~^]?(\d+\.\d+\.\d+)$/;

type SpecifierRef = {
  start: number;
  end: number;
  value: string;
};

function walkAst(node: Node, visit: (node: Node) => void): void {
  visit(node);
  for (const nested of Object.values(node)) {
    const items = Array.isArray(nested) ? nested : [nested];
    for (const item of items) {
      if (item && typeof item === 'object' && typeof item.type === 'string' && typeof item.start === 'number') {
        walkAst(item as Node, visit);
      }
    }
  }
}

function inspectModuleSource(code: string): { refs: SpecifierRef[]; names: string[] } {
  const ast = parse(code, { sourceType: 'module', plugins: ['jsx', 'typescript'] });
  const refs: SpecifierRef[] = [];
  const names = new Set<string>();

  walkAst(ast.program, (node) => {
    if (node.type === 'ExportDefaultDeclaration') {
      names.add('default');
    }
    if (node.type === 'ExportNamedDeclaration') {
      const decl = node.declaration;
      if ((decl?.type === 'FunctionDeclaration' || decl?.type === 'ClassDeclaration') && decl.id) {
        names.add(decl.id.name);
      }
      if (decl?.type === 'VariableDeclaration') {
        for (const declarator of decl.declarations) {
          if (declarator.id.type === 'Identifier') {
            names.add(declarator.id.name);
          }
        }
      }
      for (const spec of node.specifiers) {
        if (spec.exported.type === 'Identifier') {
          names.add(spec.exported.name);
        }
      }
    }

    if (node.type === 'ImportDeclaration' && node.importKind === 'type') return;
    if (node.type === 'ExportNamedDeclaration' && node.exportKind === 'type') return;

    const source =
      node.type === 'ImportDeclaration' ||
      node.type === 'ExportNamedDeclaration' ||
      node.type === 'ExportAllDeclaration'
        ? node.source
        : node.type === 'CallExpression' && node.callee.type === 'Import'
          ? node.arguments[0]
          : undefined;

    if (source?.type === 'StringLiteral' && typeof source.start === 'number' && typeof source.end === 'number') {
      refs.push({ start: source.start, end: source.end, value: source.value });
    }

    const isDynamicRequire =
      node.type === 'CallExpression' &&
      ((node.callee.type === 'Identifier' && node.callee.name === 'require') ||
        (node.callee.type === 'Import' && source?.type !== 'StringLiteral'));
    if (isDynamicRequire) {
      throw new Error('Dynamic module specifier is not supported');
    }
  });

  return { refs, names: [...names] };
}

function packageNameFromSpecifier(specifier: string): string {
  const parts = specifier.split('/');
  return parts.slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
}

async function indexPackageMetadata(
  fileIndex: Map<string, SourceFileEntry>,
): Promise<{ packageRoots: Map<string, string>; pinnedVersions: Map<string, string> }> {
  const packageRoots = new Map<string, string>();
  const pinnedVersions = new Map<string, string>();

  for (const [key, entry] of fileIndex) {
    if (!/(^|\/)package\.json$/.test(key) || entry.size > 160_000) continue;
    const pkg = await readFile(entry.absPath, 'utf8')
      .then((raw) => JSON.parse(raw) as Record<string, unknown>)
      .catch(() => null);
    if (!pkg || typeof pkg !== 'object') continue;

    const dir = path.posix.dirname(key);
    if (typeof pkg.name === 'string' && pkg.name.length > 0) {
      packageRoots.set(pkg.name, dir === '.' ? '' : dir);
    }

    const allDeps = {
      ...(typeof pkg.peerDependencies === 'object' && pkg.peerDependencies ? pkg.peerDependencies : {}),
      ...(typeof pkg.dependencies === 'object' && pkg.dependencies ? pkg.dependencies : {}),
    };
    for (const [depName, rawVersion] of Object.entries(allDeps)) {
      if (typeof rawVersion !== 'string') continue;
      const match = SEMVER_RANGE_PATTERN.exec(rawVersion.trim());
      if (match?.[1]) {
        pinnedVersions.set(depName, match[1]);
      }
    }
  }

  return { packageRoots, pinnedVersions };
}

/**
 * Collects a self-contained graph of real React components and application entry
 * modules from an imported repository so Proto can stage and execute them directly
 * in the Page runtime without cloning the whole repository.
 */
export async function collectRuntime(
  files: SourceFileEntry[],
  profile: ImportProfile,
): Promise<ReactRuntimeManifest | undefined> {
  const fileIndex = new Map(files.map((f) => [f.relPath.replaceAll('\\', '/'), f]));
  const { packageRoots, pinnedVersions } = await indexPackageMetadata(fileIndex);

  const modules: Record<string, RuntimeModuleRecord> = Object.create(null);
  const failed = new Set<string>();
  let totalBytes = 0;
  let attempts = 0;

  function resolveImportTarget(fromFile: string, specifier: string): string | undefined {
    const fromDir = path.posix.dirname(fromFile);
    const localPrefix = fromFile.match(/^(.*?)(?:src\/)/)?.[1] ?? '';
    const pkgName = packageNameFromSpecifier(specifier);
    const pkgRoot = packageRoots.get(pkgName);

    let candidates: string[] = [];
    if (specifier.startsWith('.')) {
      candidates = [path.posix.join(fromDir, specifier)];
    } else if (specifier.startsWith('@/') || specifier.startsWith('~/')) {
      const subpath = specifier.slice(2);
      candidates = [`${localPrefix}src/${subpath}`, `${localPrefix}${subpath}`];
    } else if (pkgRoot !== undefined) {
      const subpath = specifier.slice(pkgName.length).replace(/^\/+/, '');
      candidates = subpath
        ? [path.posix.join(pkgRoot, 'src', subpath), path.posix.join(pkgRoot, subpath)]
        : [path.posix.join(pkgRoot, 'src', 'index'), path.posix.join(pkgRoot, 'index')];
    }

    for (const candidate of candidates) {
      const stems = [candidate, candidate.replace(/\.js$/, '')];
      for (const stem of stems) {
        for (const ext of RESOLVE_EXTENSIONS) {
          const resolved = stem + ext;
          if (fileIndex.has(resolved)) return resolved;
        }
      }
    }
    return undefined;
  }

  async function loadModule(file: string, depth = 0): Promise<boolean> {
    if (failed.has(file)) return false;
    if (modules[file]) return true;

    const entry = fileIndex.get(file);
    if (
      !entry ||
      depth > MAX_GRAPH_DEPTH ||
      attempts++ >= MAX_MODULE_ATTEMPTS ||
      !VALID_MODULE_EXT.test(file) ||
      SKIPPED_PATH_PATTERN.test(file) ||
      entry.size > MAX_SINGLE_FILE_BYTES ||
      !isWorkbenchPageRunFile(PROTO_SOURCE_PREFIX + file) ||
      !/^[-\w@./()[\] ]+$/.test(file)
    ) {
      return false;
    }

    try {
      let source = await readFile(entry.absPath, 'utf8');
      if (source.includes('\0') || ENV_OR_SECRET_PATTERN.test(source)) {
        throw new Error('Environment-dependent or sensitive module');
      }

      const isCss = file.endsWith('.css');
      if (
        isCss &&
        (/\.module\.css$/.test(file) || /@import\s+(?!["']tailwindcss["'])|url\s*\((?!['"]?data:)/i.test(source))
      ) {
        throw new Error('Stylesheet requires external loader');
      }

      const { refs, names } = isCss ? { refs: [], names: [] } : inspectModuleSource(source);
      const dependencies: string[] = [];

      for (const ref of refs.sort((a, b) => b.start - a.start)) {
        if (BUILTIN_SPECIFIERS.test(ref.value)) continue;
        const target = resolveImportTarget(file, ref.value);
        let rewrittenSpecifier: string;
        if (target) {
          dependencies.push(target);
          rewrittenSpecifier = `@/${PROTO_SOURCE_PREFIX.slice(4)}${target}`;
        } else {
          if (!ALLOWED_BROWSER_PACKAGES.test(ref.value)) {
            throw new Error(`Unsupported external dependency: ${ref.value}`);
          }
          const pkgName = packageNameFromSpecifier(ref.value);
          const version = pinnedVersions.get(pkgName);
          if (!version) {
            throw new Error(`Unpinned browser dependency: ${pkgName}`);
          }
          rewrittenSpecifier = `${pkgName}@${version}${ref.value.slice(pkgName.length)}`;
        }
        source = source.slice(0, ref.start) + JSON.stringify(rewrittenSpecifier) + source.slice(ref.end);
      }

      const byteLen = Buffer.byteLength(source);
      if (totalBytes + byteLen > MAX_TOTAL_RUNTIME_BYTES) {
        throw new Error('Import runtime byte budget exceeded');
      }

      modules[file] = { source, dependencies, exports: names };
      totalBytes += byteLen;

      for (const dep of dependencies) {
        if (!(await loadModule(dep, depth + 1))) {
          throw new Error(`Incomplete dependency graph at ${dep}`);
        }
      }
      return true;
    } catch {
      if (modules[file]) {
        totalBytes -= Buffer.byteLength(modules[file].source);
      }
      delete modules[file];
      failed.add(file);
      return false;
    }
  }

  const runtime: ReactRuntimeManifest = { version: 1, modules, components: [] };

  const reachable = new Set<string>();
  // Resolve the package barrel through the same dependency and safety checks as
  // every other module. Never seed a library consumer from the example app.
  const vnptRoot = packageRoots.get('myvnpt-design-system-react');
  const index = vnptRoot === undefined ? undefined : path.posix.join(vnptRoot, 'src/index.ts');
  if (index && await loadModule(index) && acceptCompleteGraph(index)) {
    runtime.libraryIndex = index;
    for (const file of Object.keys(modules)) {
      if (!reachable.has(file)) delete modules[file];
      else if (modules[file]!.exports.some(name => /^SUI[A-Z]/.test(name))) runtime.components.push(file);
    }
    if (runtime.components.length) return runtime;
    delete runtime.libraryIndex;
    reachable.clear();
  }

  for (const entryFile of profile.entries) {
    if (
      (await loadModule(entryFile)) &&
      (/createRoot\s*\(|hydrateRoot\s*\(|ReactDOM\.render\s*\(/.test(modules[entryFile]!.source) ||
        modules[entryFile]!.exports.includes('default'))
    ) {
      runtime.entry = entryFile;
      break;
    }
  }

  for (const file of fileIndex.keys()) {
    if (
      !/(^|\/)(components|primitives|ui)\/|(^|\/)[A-Z][\w-]*\.[jt]sx$/.test(file) ||
      !VALID_MODULE_EXT.test(file) ||
      SKIPPED_PATH_PATTERN.test(file)
    ) {
      continue;
    }
    if ((await loadModule(file)) && modules[file]!.exports.some((n) => n === 'default' || /^[A-Z]/.test(n))) {
      runtime.components.push(file);
    }
  }

  // Ensure cyclic references never publish a partially resolved subgraph.
  function acceptCompleteGraph(rootFile: string): boolean {
    const stack = [rootFile];
    const visited = new Set<string>();
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (visited.has(current)) continue;
      const mod = modules[current];
      if (!mod) return false;
      visited.add(current);
      stack.push(...mod.dependencies);
    }
    for (const key of visited) reachable.add(key);
    return true;
  }

  if (runtime.entry && !acceptCompleteGraph(runtime.entry)) {
    delete runtime.entry;
  }
  runtime.components = runtime.components.filter(acceptCompleteGraph);
  for (const key of Object.keys(modules)) {
    if (!reachable.has(key)) delete modules[key];
  }

  if (reachable.size === 0) return undefined;
  return runtime;
}

export async function writeRuntime(
  outDir: string,
  files: SourceFileEntry[],
  profile: ImportProfile,
  swift?: Awaited<ReturnType<typeof scanSwift>>,
): Promise<{ files: string[]; catalog?: string }> {
  const react = await collectRuntime(files, profile);
  const runtime = react ?? (swift && swiftRuntime(swift));
  if (!runtime) return { files: [] };
  const extras: string[] = [];
  if (!react && swift && supportsVnpt(swift) && runtime.modules['swift-ui.tsx']) {
    const web = path.join(outDir, 'Web');
    await mkdir(web, {recursive:true});
    const outputs = {
      'App.tsx': webStarter.replace('@/components/ui/proto-source/swift-ui','./swift-ui'),
      'swift-ui.tsx': runtime.modules['swift-ui.tsx'].source,
      'main.tsx': "import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')!).render(<App />);",
      'index.html': '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>My VNPT</title><body><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>',
      'package.json': JSON.stringify({private:true,scripts:{dev:'vite',build:'vite build --base=./'},dependencies:{react:'18.3.1','react-dom':'18.3.1'},devDependencies:{vite:'^7.0.0'}},null,2),
    };
    for (const [name,contents] of Object.entries(outputs)) {
      await writeFile(path.join(web,name),contents);
      extras.push('Web/'+name);
    }
  }
  await writeFile(path.join(outDir, RUNTIME_MANIFEST_PATH), JSON.stringify(runtime), 'utf8');
  const filesWritten = [RUNTIME_MANIFEST_PATH, ...extras];
  if (!runtime.libraryIndex) return { files: filesWritten };
  const catalog = [
    '# My VNPT React', '',
    'Import the staged React modules directly. The paths below are relative to the versioned Page library. Read the matching TypeScript props before use. Swift files are references only.',
    ...runtime.components.map(file => '- ' + file + ' — ' + runtime.modules[file]!.exports.join(', ')),
  ].join('\n');
  return { files: filesWritten, catalog };
}

export async function stageRuntime(
  dsDir: string,
  existingFiles: Record<string, string>,
): Promise<StagedRuntime | undefined> {
  const handle = await open(
    path.join(dsDir, RUNTIME_MANIFEST_PATH),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_STAGED_MANIFEST_BYTES) return undefined;

    const runtime = JSON.parse(await handle.readFile('utf8')) as ReactRuntimeManifest;
    if (runtime.version !== 1 || !runtime.modules || !Array.isArray(runtime.components)) {
      return undefined;
    }

    // Older imports bundled an example payment screen. A library must never
    // choose a screen for the user, including on the first Build of a Page.
    const swiftLibrary = runtime.components.includes('swift-ui.tsx') && runtime.modules['swift-ui.tsx']?.exports.includes('swiftTokens');
    if (swiftLibrary && runtime.entry === 'Payment.tsx') {
      delete runtime.modules['Payment.tsx'];
      delete runtime.entry;
    }
    const identity = createHash('sha256').update(JSON.stringify(runtime)).digest('hex').slice(0, 12);
    const base = `${PROTO_SOURCE_PREFIX}${identity}/`;
    const additions: Record<string, string> = {};

    for (const [file, mod] of Object.entries(runtime.modules)) {
      const stagedPath = base + file;
      if (!isWorkbenchPageRunFile(stagedPath) || !VALID_MODULE_EXT.test(file)) return undefined;
      if (typeof mod.source !== 'string' || mod.source.includes('\0')) return undefined;
      if (!Object.hasOwn(existingFiles, stagedPath)) {
        additions[stagedPath] = mod.source.replaceAll(
          '@/components/ui/proto-source/',
          `@/components/ui/proto-source/${identity}/`,
        );
      }
    }

    const componentLines = runtime.components
      .slice(0, 80)
      .map((file) => `${base}${file} exports ${runtime.modules[file]!.exports.join(', ')}`);
    const entry = runtime.entry && runtime.modules[runtime.entry] ? base + runtime.entry : undefined;

    const hint = [
      'Use the real React modules already staged in the Page. Import them directly using @/ for src/. Prefer these over reproducing the same components from specs. Keep src/App.tsx as the default screen and preserve existing edits. Do not execute repository scripts or install packages.',
      entry ? `Original application entry: ${entry}. Preserve its providers and layout when adapting the app.` : '',
      ...(runtime.libraryIndex && runtime.modules[runtime.libraryIndex] ? [
        'My VNPT React is linked. Use the individual imports listed below to keep the Page small, or import named exports from @/' + base.slice(4) + runtime.libraryIndex.replace(/\.ts$/, '') + '. Use these components instead of recreating them from Swift or installing another package.',
        'Read the staged props. SUIButton uses title and onClick, SUIStatusChip uses title and style, SUILineProgress takes progress from 0 to 1.',
      ] : []),
      ...(swiftLibrary ? [
        'Build the requested screen from the linked SwiftUI library. Import the staged exports below directly. Read their prop types before composing them. Use COMPONENTS.md and the matching Swift file only for missing web components. Use swiftTokens for styling and local state for interactions.',
        'For mobile plans use SUILineProgress (progress 0–1, label) for quota, SUIStatusChip or SUIStatusDot for plan state, SUITag for offers, SUIButton for actions and SUIBottomSheetList for choices only when exported below.',
      ] : []),
      ...componentLines,
    ]
      .filter(Boolean)
      .join('\n');

    return { additions, hint, entry, base };
  } finally {
    await handle.close();
  }
}

/**
 * Retains only staged runtime modules that are actually imported (directly or
 * transitively) by the Page's own files, avoiding bloating revisions with unused code.
 */
export function pruneRuntime(files: Record<string, string>, additions: Record<string, string>): void {
  const keep = new Set<string>();

  const resolveLocal = (fromFile: string, specifier: string): string | undefined => {
    const key = specifier.startsWith('@/')
      ? `src/${specifier.slice(2)}`
      : specifier.startsWith('.')
        ? path.posix.join(path.posix.dirname(fromFile), specifier)
        : specifier.replace(/^\//, '');
    return RESOLVE_EXTENSIONS.map((ext) => key + ext).find((candidate) => Object.hasOwn(files, candidate));
  };

  function visit(file: string): void {
    if (keep.has(file)) return;
    keep.add(file);
    if (!/\.[jt]sx?$/.test(file)) return;
    try {
      for (const ref of inspectModuleSource(files[file]!).refs) {
        const target = resolveLocal(file, ref.value);
        if (target) visit(target);
      }
    } catch {
      // If a file cannot be parsed, err on the side of preserving staged additions.
      for (const key of Object.keys(additions)) keep.add(key);
    }
  }

  for (const file of Object.keys(files)) {
    if (!Object.hasOwn(additions, file)) visit(file);
  }
  for (const file of Object.keys(additions)) {
    if (!keep.has(file)) delete files[file];
  }
}

/**
 * Seeds `src/App.tsx` and `src/main.tsx` from the imported frontend entry when
 * starting a brand-new Page, refusing server-only modules.
 */
export function seedApplication(runtime: StagedRuntime): Record<string, string> {
  const result: Record<string, string> = {};
  const entry = runtime.entry;
  if (!entry) return result;

  const original = runtime.additions[entry];
  if (!original || /['"]use server['"]|export default async |\bgetServerSideProps\b/.test(original)) {
    return result;
  }

  const mainPath = 'src/main.tsx';
  const appPath = 'src/App.tsx';

  if (/\bcreateRoot\s*\(|ReactDOM\.render\s*\(/.test(original)) {
    const appFile = Object.keys(runtime.additions).find(
      (file) => /\/App\.[jt]sx?$/.test(file) && original.includes(`@/${file.slice(4)}`),
    );
    if (appFile) {
      result[appPath] = runtime.additions[appFile]!;
      result[mainPath] = original.replaceAll(`@/${appFile.slice(4)}`, './App');
    } else {
      result[appPath] = original;
      result[mainPath] = "import './App';";
    }
  } else if (/export\s+default\b/.test(original)) {
    result[appPath] = original;
    result[mainPath] =
      "import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')!).render(<App />);\n";
  }

  return result;
}
