import { writeNativeSandbox } from './vnpt-sandbox.js';
import { scanSwift } from './swift-import.js';
import { copyFile, mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { extractComponentsManifest } from '@open-design/contracts/design-systems/components-manifest';
import { renderDesignTokensJson, renderTailwindV4Css } from '@open-design/contracts/design-systems/derived-token-outputs';
import {
  buildDesignTokenContract,
  buildReportWithSelfCheck,
  validateDesignTokenOutputs,
  type DesignTokenBinding,
  type DesignTokenContractReport,
} from './token-contract.js';
import { writeRuntime } from './import-runtime.js';
import { designEvidence, profileImport, type ImportProfile } from './import-profile.js';
import { extractCssCustomProperties } from './token-evidence.js';
import { extractJsonAndZipTokens } from './token-sources.js';
import {
  extractComponentSpecsFromProject,
  renderComponentsCatalogMd,
  type ExtractedComponentSpec,
} from './component-specs.js';

export type LocalDesignSystemImportResult = {
  id: string;
  dir: string;
  files: string[];
};

export type LocalDesignSystemImportOptions = {
  now?: Date;
  name?: string;
  fallbackName?: string;
  documentation?: string;
  reservedIds?: Iterable<string>;
  source?: DesignSystemProjectSource;
  importMode?: 'normalized' | 'hybrid' | 'verbatim';
  craftApplies?: string[];
};

export type DesignSystemProjectSource =
  | { type: 'npm'; packageSpec: string; importedAt?: string }
  | { type: 'upload'; files: string[]; importedAt?: string }
  | {
      type: 'local';
      path: string;
      importedAt?: string;
    }
  | {
      type: 'github';
      url: string;
      branch?: string;
      commit?: string;
      importedAt?: string;
    }
  | {
      type: 'shadcn';
      reference: string;
      registryUrl?: string;
      item?: string;
      homepage?: string;
      importedAt?: string;
    };

type ProjectScan = {
  reactCatalog?: string;
  swift: Awaited<ReturnType<typeof scanSwift>>;
  profile: ImportProfile;
  sourceRoot: string;
  packageName: string | undefined;
  packageDescription: string | undefined;
  packageTech: string[];
  readmeExcerpt: string | undefined;
  cssVariables: CssVariable[];
  componentPageNames: string[];
  assetInventory: AssetInventoryEntry[];
  tailwindSignals: string[];
  assets: AssetCandidate[];
  fonts: FileCandidate[];
  components: ComponentSignal[];
  componentSpecs: ExtractedComponentSpec[];
  files: ProjectFile[];
};

type CssVariable = {
  name: string;
  value: string;
  source: string;
  line?: number;
};

type AssetCandidate = {
  absPath: string;
  relPath: string;
  size: number;
};

type FileCandidate = {
  absPath: string;
  relPath: string;
  size: number;
};

type AssetInventoryEntry = {
  path: string;
  size: number;
  kind: 'image' | 'vector' | 'font';
};

type ProjectFile = {
  absPath: string;
  relPath: string;
  size: number;
};

type ComponentSignal = {
  name: string;
  relPath: string;
  absPath: string;
  size: number;
};

const IGNORED_DIRS = new Set([
  '.cache',
  '.git',
  '.hg',
  '.next',
  '.nuxt',
  '.od',
  '.tmp',
  '_cacache',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
  'target',
  'vendor',
]);

const STYLE_EXTENSIONS = new Set(['.css', '.scss', '.sass', '.less']);
const COMPONENT_EXTENSIONS = new Set(['.tsx', '.jsx', '.vue', '.svelte']);
const ASSET_EXTENSIONS = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp', '.ico']);
const FONT_EXTENSIONS = new Set(['.woff', '.woff2', '.ttf', '.otf']);
const COMPONENT_NAMES = [
  'Button', 'Input', 'Textarea', 'Select', 'Checkbox', 'Radio', 'Switch', 'Toggle',
  'Badge', 'Tag', 'Chip', 'Card', 'Modal', 'Dialog', 'Drawer', 'Sheet',
  'Tabs', 'Accordion', 'Table', 'List', 'Avatar', 'Alert', 'Banner', 'Toast',
  'Tooltip', 'Popover', 'Dropdown', 'Menu', 'Nav', 'Navbar', 'Sidebar',
  'Header', 'Footer', 'Breadcrumb', 'Pagination', 'Progress', 'Skeleton',
  'Spinner', 'Slider', 'Stepper', 'Form', 'Field', 'Search', 'Divider',
];
export async function importLocalDesignSystemProject(
  sourceRootInput: string,
  userDesignSystemsRoot: string,
  options: LocalDesignSystemImportOptions = {},
): Promise<LocalDesignSystemImportResult> {
  const sourceRoot = await realpath(sourceRootInput);
  const sourceStats = await stat(sourceRoot);
  if (!sourceStats.isDirectory()) {
    throw new LocalDesignSystemImportError('BAD_REQUEST', 'local project path must be a directory');
  }

  const scan = await scanProject(sourceRoot, [
    options.name,
    options.fallbackName,
    path.basename(sourceRoot),
  ]);
  const displayName = cleanDisplayName(options.name ?? scan.packageName ?? options.fallbackName ?? path.basename(sourceRoot));
  const id = await reserveNextAvailableSlug(userDesignSystemsRoot, slugify(displayName), options.reservedIds);
  const outDir = path.join(userDesignSystemsRoot, id);
  const importMode = normalizeImportMode(options.importMode);
  const craftApplies = normalizeCraftList(options.craftApplies);
  const now = options.now ?? new Date();

  const files = [
    'USAGE.md',
    'DESIGN.md',
    'tokens.css',
    'tokens.source.css',
    'design-tokens.json',
    'tailwind-v4.css',
    'components.html',
    'components.manifest.json',
    'DS-CONTEXT.md',
    'assets.manifest.json',
    'manifest.json',
  ];
  const designMd = [renderDesignMd(id, displayName, scan), options.documentation].filter(Boolean).join('\n\n');
  const tokenContract = buildDesignTokenContract({ sourceTokens: scan.cssVariables, generatedAt: now });
  const tokensCss = tokenContract.tokensCss;
  const componentsHtml = renderComponentsHtml(displayName, tokensCss);
  const tokenContractReport = buildReportWithSelfCheck(
    tokenContract.report,
    validateDesignTokenOutputs({ tokensCss, fixtureHtml: componentsHtml }),
  );
  const componentsManifest = extractComponentsManifest({
    brandId: id,
    fixtureHtml: componentsHtml,
    tokensCss,
  });

  await writeFile(path.join(outDir, 'USAGE.md'), renderUsageMd(displayName, scan), 'utf8');
  await writeFile(path.join(outDir, 'DESIGN.md'), designMd, 'utf8');
  await writeFile(path.join(outDir, 'tokens.css'), tokensCss, 'utf8');
  await writeFile(path.join(outDir, 'tokens.source.css'), renderSourceTokensCss(scan.cssVariables), 'utf8');
  await writeFile(path.join(outDir, 'design-tokens.json'), renderDesignTokensJson({
    bindings: tokenContract.bindings,
    report: tokenContractReport,
  }), 'utf8');
  await writeFile(path.join(outDir, 'tailwind-v4.css'), renderTailwindV4Css(tokenContract.bindings), 'utf8');
  await writeFile(path.join(outDir, 'components.html'), componentsHtml, 'utf8');
  await writeFile(
    path.join(outDir, 'components.manifest.json'),
    `${JSON.stringify(componentsManifest, null, 2)}\n`,
    'utf8',
  );
  files.push(...(await writePreviewFiles(outDir, displayName, scan, tokenContract.bindings)));
  files.push(...(await writeSourceEvidenceFiles(outDir, scan, tokenContractReport)));
  const runtime = await writeRuntime(outDir, scan.files, scan.profile, scan.swift);
  files.push(...runtime.files);
  if (runtime.catalog) scan.reactCatalog = runtime.catalog;
  const nativeFiles = await writeNativeSandbox(outDir, scan.files, scan.swift,
    options.source?.type === 'github' ? options.source.commit : undefined);
  files.push(...nativeFiles);
  await writeFile(
    path.join(outDir, 'manifest.json'),
    `${JSON.stringify(
      renderManifest(id, displayName, scan, now, options.source, importMode, craftApplies),
      null,
      2,
    )}\n`,
    'utf8',
  );
  await writeFile(
    path.join(outDir, 'metadata.json'),
    `${JSON.stringify(
      {
        title: displayName,
        category: 'Imported',
        ...(nativeFiles.length || options.source?.type === 'github' ? {
          provenance: {
            ...(nativeFiles.length ? { localCodeFiles: ['Native/ProtoSandbox.xcodeproj/project.pbxproj'] } : {}),
            ...(options.source?.type === 'github' ? { githubUrls: [options.source.url], sourceNotes: options.source.branch } : {}),
          },
        } : {}),
        status: 'published',
        createdAt: now,
        updatedAt: now,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  files.push('metadata.json');

  const copiedAssets = await copyAssets(scan.assets, outDir);
  const copiedFonts = await copyFonts(scan.fonts, outDir);
  await writeFile(
    path.join(outDir, 'DS-CONTEXT.md'),
    renderDsContextMd(displayName, id, scan, tokenContract.bindings, copiedAssets, copiedFonts),
    'utf8',
  );
  const swiftRefs: string[] = [];
  if (scan.swift.views.size) {
    const viewFiles = new Set(scan.swift.views.values());
    for (const file of scan.files.filter(file => viewFiles.has(file.relPath)).slice(0, 100)) {
      const dest = 'source/components/' + swiftRefs.length + '-' + slugify(path.basename(file.relPath, '.swift')).slice(0, 120) + '.swift';
      await copyFile(file.absPath, path.join(outDir, dest));
      files.push(dest);
      swiftRefs.push('- ' + file.relPath + ' → ' + dest);
    }
  }
  if (scan.reactCatalog || scan.componentSpecs.length > 0 || swiftRefs.length) {
    await writeFile(
      path.join(outDir, 'COMPONENTS.md'),
      [
        scan.reactCatalog ?? (scan.componentSpecs.length ? renderComponentsCatalogMd(displayName, scan.componentSpecs) : ''),
        scan.swift.context,
        ...swiftRefs,
      ].filter(Boolean).join('\n'),
      'utf8',
    );
    files.push('COMPONENTS.md');
  }
  await writeFile(path.join(outDir, 'assets.manifest.json'), renderAssetsManifest(scan, now, copiedAssets), 'utf8');
  files.push(...copiedAssets);
  files.push(...copiedFonts);
  return { id, dir: outDir, files };
}

export class LocalDesignSystemImportError extends Error {
  constructor(
    readonly code: 'BAD_REQUEST' | 'INTERNAL_ERROR',
    message: string,
  ) {
    super(message);
    this.name = 'LocalDesignSystemImportError';
  }
}

async function scanProject(sourceRoot: string, modeHints: Array<string | undefined> = []): Promise<ProjectScan> {
  const [packageJson, readmeExcerpt, files] = await Promise.all([
    readPackageJson(sourceRoot),
    readReadme(sourceRoot),
    walkProject(sourceRoot),
  ]);
  const swift = await scanSwift(files);
  const styleFiles = files
    .filter((file) => STYLE_EXTENSIONS.has(path.extname(file.absPath).toLowerCase()))
    .slice(0, 120);
  const styleCssVariables = (await Promise.all(styleFiles.map((file) => readCssVariables(file.absPath, file.relPath))))
    .flat();
  // Repos whose tokens live in JSON inventories (Figma exports), Style
  // Dictionary files, or zipped collections often also ship a docs-site
  // stylesheet (e.g. `docsite/src/site.css`) with generic chrome variables
  // (`--accent`, `--border`, `--background`). Put extracted JSON/ZIP design
  // tokens FIRST so the brand's real tokens win over docs-site chrome.
  const jsonExtraction = await extractJsonAndZipTokens(files, {
    modeHints: [...modeHints, packageJson.name, readmeExcerpt].filter(
      (hint): hint is string => typeof hint === 'string' && hint.trim().length > 0,
    ),
  });
  const isDocsChromeStyle = (source: string): boolean =>
    /(?:^|\/)(?:docsite|docs-site|docs|storybook|website)\/(?:src|styles)\//i.test(source.replace(/\\/g, '/'));
  const cssVariables: CssVariable[] = [];
  const seenNames = new Set<string>();
  for (const token of [...swift.tokens, ...jsonExtraction.tokens]) {
    if (seenNames.has(token.name)) continue;
    seenNames.add(token.name);
    cssVariables.push(token);
  }
  for (const token of styleCssVariables) {
    // When real JSON/ZIP tokens exist, skip docs-site chrome stylesheets so
    // generic docsite colors never hijack the brand's token contract.
    if (jsonExtraction.tokens.length > 0 && isDocsChromeStyle(token.source)) continue;
    if (seenNames.has(token.name)) continue;
    seenNames.add(token.name);
    cssVariables.push(token);
  }
  const components = findComponentSignals(files);
  const componentExtraction = await extractComponentSpecsFromProject(files, components);
  return {
    sourceRoot,
    swift,
    profile: await profileImport(files),
    packageName: packageJson.name,
    packageDescription: packageJson.description,
    packageTech: packageJson.tech,
    readmeExcerpt,
    cssVariables: cssVariables.slice(0, 900),
    componentPageNames: jsonExtraction.componentNames,
    assetInventory: await scanAssetInventory(sourceRoot),
    tailwindSignals: await readTailwindSignals(sourceRoot),
    assets: await findAssets(sourceRoot, files),
    fonts: findFonts(sourceRoot, files),
    components,
    componentSpecs: componentExtraction.specs,
    files,
  };
}

async function readPackageJson(
  sourceRoot: string,
): Promise<{ name: string | undefined; description: string | undefined; tech: string[] }> {
  try {
    const parsed = JSON.parse(await readFile(path.join(sourceRoot, 'package.json'), 'utf8')) as Record<string, unknown>;
    const deps = {
      ...(isRecord(parsed.dependencies) ? parsed.dependencies : {}),
      ...(isRecord(parsed.devDependencies) ? parsed.devDependencies : {}),
    };
    return {
      name: typeof parsed.name === 'string' ? parsed.name : undefined,
      description: typeof parsed.description === 'string' ? parsed.description : undefined,
      tech: Object.keys(deps).filter((name) =>
        ['@tailwindcss', 'tailwindcss', 'react', 'vue', 'svelte', 'next', 'vite', 'framer-motion'].some((needle) =>
          name.includes(needle),
        ),
      ),
    };
  } catch {
    return { name: undefined, description: undefined, tech: [] };
  }
}

async function readReadme(sourceRoot: string): Promise<string | undefined> {
  for (const name of ['README.md', 'README.zh-CN.md', 'readme.md']) {
    try {
      const raw = await readFile(path.join(sourceRoot, name), 'utf8');
      return compactMarkdown(raw).slice(0, 1400);
    } catch {
      // Try the next common readme name.
    }
  }
  return undefined;
}

async function walkProject(sourceRoot: string): Promise<Array<{ absPath: string; relPath: string; size: number }>> {
  const out: Array<{ absPath: string; relPath: string; size: number }> = [];
  const queue = [sourceRoot];
  const relevantExt = new Set([
    ...STYLE_EXTENSIONS,
    ...COMPONENT_EXTENSIONS,
    ...FONT_EXTENSIONS,
    '.swift', '.ts', '.js', '.mjs', '.cjs', '.json', '.md', '.html', '.svg', '.zip',
  ]);
  while (queue.length > 0 && out.length < 8000) {
    const current = queue.shift()!;
    let entries = [];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    // Walk high-signal source directories before noisy build/audit/output dumps
    // so large repos never hit the file cap before component specs and tokens.
    const dirRank = (name: string): number => {
      const lower = name.toLowerCase();
      if (['src', 'source', 'components', 'ui', 'primitives', 'tokens', 'tokens-source', 'live-contexts', 'docsite', 'packages', 'design-system'].includes(lower)) return 0;
      if (['outputs', 'backups', 'screenshots', 'public'].includes(lower)) return 2;
      return 1;
    };
    entries.sort((a, b) => {
      if (a.isDirectory() && b.isDirectory()) {
        const diff = dirRank(a.name) - dirRank(b.name);
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.storybook') continue;
      const absPath = path.join(current, entry.name);
      const relPath = normalizeRel(path.relative(sourceRoot, absPath));
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) queue.push(absPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      const isNamedAsset = (ext === '.pdf' && /\.imageset$/i.test(current)) || ASSET_EXTENSIONS.has(ext)
        && (/\.imageset$/i.test(current) || /(logo|icon|favicon|mark|brand|avatar)/i.test(entry.name));
      if (!relevantExt.has(ext) && !isNamedAsset) continue;
      try {
        const info = await stat(absPath);
        // Token-bearing JSON inventories and zipped collections are often
        // far larger than source files; admit them under their own caps
        // instead of dropping the design system's real tokens.
        const maxSize = ext === '.zip' ? 32 * 1024 * 1024 : (ext === '.json' || ext === '.pdf') ? 8 * 1024 * 1024 : isNamedAsset ? 2 * 1024 * 1024 : 512 * 1024;
        if (info.size > maxSize) continue;
        out.push({ absPath, relPath, size: info.size });
      } catch {
        // Skip files that disappear during the scan.
      }
    }
  }
  return out;
}

const ASSET_INVENTORY_EXTENSIONS = new Map<string, AssetInventoryEntry['kind']>([
  ...Array.from(ASSET_EXTENSIONS).map((ext): [string, AssetInventoryEntry['kind']] =>
    [ext, ext === '.svg' ? 'vector' : 'image']),
  ...Array.from(FONT_EXTENSIONS).map((ext): [string, AssetInventoryEntry['kind']] => [ext, 'font']),
  ['.avif', 'image'],
]);

/**
 * Metadata-only inventory of every image/vector/font file in the source
 * tree. Binaries are not copied into the package except the small brand
 * subset (`copyAssets`/`copyFonts`); the inventory lets the agent know
 * what exists in the source system and which paths were actually copied.
 */
async function scanAssetInventory(sourceRoot: string): Promise<AssetInventoryEntry[]> {
  const out: AssetInventoryEntry[] = [];
  const queue = [sourceRoot];
  while (queue.length > 0 && out.length < 4000) {
    const current = queue.shift()!;
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const absPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) queue.push(absPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const kind = ASSET_INVENTORY_EXTENSIONS.get(path.extname(entry.name).toLowerCase());
      if (!kind) continue;
      try {
        const info = await stat(absPath);
        out.push({
          path: normalizeRel(path.relative(sourceRoot, absPath)),
          size: info.size,
          kind,
        });
      } catch {
        // Skip files that disappear during the scan.
      }
      if (out.length >= 4000) break;
    }
  }
  out.sort((a, b) => a.path.localeCompare(b.path));
  return out;
}

function renderAssetsManifest(scan: ProjectScan, generatedAt: Date, copiedAssets: string[]): string {
  const byKind: Record<string, number> = {};
  let totalBytes = 0;
  for (const entry of scan.assetInventory) {
    byKind[entry.kind] = (byKind[entry.kind] ?? 0) + 1;
    totalBytes += entry.size;
  }
  return `${JSON.stringify({
    generatedAt: generatedAt.toISOString(),
    sourceRoot: scan.sourceRoot,
    totalFiles: scan.assetInventory.length,
    totalBytes,
    byKind,
    note: 'Metadata inventory of the source tree. Only files listed under assets/ and fonts/ in this package were copied into Proto; other paths exist only in the source repository.',
    assets: scan.assetInventory.slice(0, 2000),
    copied: scan.assets.map((asset, i) => ({ source: asset.relPath, path: copiedAssets[i] })),
  }, null, 2)}\n`;
}

async function readCssVariables(absPath: string, relPath: string): Promise<CssVariable[]> {
  try {
    const raw = await readFile(absPath, 'utf8');
    return extractCssCustomProperties(raw, relPath);
  } catch {
    return [];
  }
}

async function readTailwindSignals(sourceRoot: string): Promise<string[]> {
  const candidates = [
    'tailwind.config.ts',
    'tailwind.config.js',
    'tailwind.config.mjs',
    'tailwind.config.cjs',
  ];
  for (const candidate of candidates) {
    try {
      const raw = await readFile(path.join(sourceRoot, candidate), 'utf8');
      const signals = new Set<string>();
      for (const key of ['colors', 'fontFamily', 'borderRadius', 'spacing', 'boxShadow']) {
        if (new RegExp(`\\b${key}\\s*:`).test(raw)) signals.add(key);
      }
      return Array.from(signals);
    } catch {
      // Try the next config name.
    }
  }
  return [];
}

async function findAssets(
  sourceRoot: string,
  files: Array<{ absPath: string; relPath: string; size: number }>,
): Promise<AssetCandidate[]> {
  let budget = 32 * 1024 * 1024;
  const catalog = files.filter(file => /\.xcassets\/.*\.imageset\/[^/]+\.(png|svg|jpe?g|webp)$/i.test(normalizeRel(file.relPath))
    && file.size <= 2 * 1024 * 1024 && (budget -= file.size) >= 0).slice(0, 1200);
  return files
    .filter((file) => {
      const ext = path.extname(file.relPath).toLowerCase();
      const rel = normalizeRel(file.relPath);
      if (!ASSET_EXTENSIONS.has(ext) || file.size > 2 * 1024 * 1024) return false;
      const isAssetRoot =
        rel.startsWith('assets/') || rel.startsWith('public/') || rel.startsWith('src/assets/');
      return isAssetRoot && /(logo|icon|favicon|mark|brand|avatar)/i.test(path.basename(file.relPath));
    })
    .slice(0, 12)
    .concat(catalog)
    .map((file) => ({
      absPath: file.absPath,
      relPath: normalizeRel(path.relative(sourceRoot, file.absPath)),
      size: file.size,
    }));
}

function findComponentSignals(files: ProjectFile[]): ComponentSignal[] {
  const found = new Map<string, ComponentSignal>();
  for (const file of files) {
    if (!COMPONENT_EXTENSIONS.has(path.extname(file.relPath).toLowerCase())) continue;
    const rel = normalizeRel(file.relPath);
    const basename = path.basename(file.relPath).replace(/\.[^.]+$/, '');
    if (/^(index|main|app|layout|page|_app|_document)$/i.test(basename) || /\.(test|spec|stories)$/i.test(basename)) {
      continue;
    }
    const component = COMPONENT_NAMES.find((name) => basename.toLowerCase().includes(name.toLowerCase()));
    if (component && !found.has(component)) {
      found.set(component, { name: component, relPath: rel, absPath: file.absPath, size: file.size });
      continue;
    }
    if (/(?:^|\/)(?:components|ui|primitives)\//i.test(rel) && !found.has(basename)) {
      found.set(basename, { name: basename, relPath: rel, absPath: file.absPath, size: file.size });
    }
  }
  return Array.from(found.values()).slice(0, 24);
}

function findFonts(sourceRoot: string, files: ProjectFile[]): FileCandidate[] {
  return files
    .filter((file) => FONT_EXTENSIONS.has(path.extname(file.relPath).toLowerCase()) && file.size <= 2 * 1024 * 1024)
    .slice(0, 8)
    .map((file) => ({
      absPath: file.absPath,
      relPath: normalizeRel(path.relative(sourceRoot, file.absPath)),
      size: file.size,
    }));
}

async function copyAssets(assets: AssetCandidate[], outDir: string): Promise<string[]> {
  if (assets.length === 0) return [];
  const assetsDir = path.join(outDir, 'assets');
  await mkdir(assetsDir, { recursive: true });
  const copied: string[] = [];
  for (const asset of assets) {
    const ext = path.extname(asset.relPath);
    const stem = slugify(path.basename(asset.relPath, ext)).slice(0, 180);
    let targetName = stem + ext.toLowerCase();
    for (let i = 2; copied.includes('assets/' + targetName); i++) targetName = stem + '-' + i + ext.toLowerCase();
    await copyFile(asset.absPath, path.join(assetsDir, targetName));
    copied.push(`assets/${targetName}`);
  }
  return copied;
}

async function copyFonts(fonts: FileCandidate[], outDir: string): Promise<string[]> {
  if (fonts.length === 0) return [];
  const fontsDir = path.join(outDir, 'fonts');
  await mkdir(fontsDir, { recursive: true });
  const copied: string[] = [];
  for (const font of fonts) {
    const targetName = slugify(path.basename(font.relPath, path.extname(font.relPath))) + path.extname(font.relPath).toLowerCase();
    await copyFile(font.absPath, path.join(fontsDir, targetName));
    copied.push(`fonts/${targetName}`);
  }
  return copied;
}

async function reserveNextAvailableSlug(
  root: string,
  preferred: string,
  reservedIds: Iterable<string> = [],
): Promise<string> {
  await mkdir(root, { recursive: true });
  const base = preferred || 'imported-design-system';
  const reserved = new Set(reservedIds);
  for (let index = 1; index < 1000; index += 1) {
    const id = index === 1 ? base : `${base}-${index}`;
    if (reserved.has(id)) continue;
    try {
      await mkdir(path.join(root, id));
      return id;
    } catch (error: any) {
      if (error?.code !== 'EEXIST') throw error;
    }
  }
  throw new LocalDesignSystemImportError('INTERNAL_ERROR', 'could not allocate design system id');
}

function renderManifest(
  id: string,
  name: string,
  scan: ProjectScan,
  now: Date,
  sourceOverride: DesignSystemProjectSource | undefined,
  importMode: 'normalized' | 'hybrid' | 'verbatim',
  craftApplies: string[],
) {
  const importedAt = now.toISOString();
  const source = sourceOverride ?? {
    type: 'local',
    path: scan.sourceRoot,
    importedAt,
  };
  return {
    schemaVersion: 'od-design-system-project/v1',
    id,
    name,
    category: 'Imported',
    description: scan.packageDescription ?? `Extracted from local project ${path.basename(scan.sourceRoot)}.`,
    source: {
      ...source,
      importedAt: source.importedAt ?? importedAt,
    },
    files: {
      design: 'DESIGN.md',
      tokens: 'tokens.css',
      designTokens: 'design-tokens.json',
      tailwind: 'tailwind-v4.css',
      components: 'components.html',
    },
    usage: 'USAGE.md',
    componentsManifest: 'components.manifest.json',
    importProfile: scan.profile,
    importMode,
    craft: {
      applies: craftApplies,
      suggested: craftApplies.includes('color') ? [] : ['color'],
      exemptions: [],
    },
    ...(scan.assets.length > 0 ? { assetsDir: 'assets' } : {}),
    ...(scan.fonts.length > 0
      ? {
          fonts: scan.fonts.map((font) => ({
            family: cleanDisplayName(path.basename(font.relPath, path.extname(font.relPath))),
            file: `fonts/${slugify(path.basename(font.relPath, path.extname(font.relPath)))}${path.extname(font.relPath).toLowerCase()}`,
          })),
        }
      : {}),
    preview: {
      dir: 'preview',
      pages: [
        { path: 'preview/colors.html', role: 'colors', title: 'Colors' },
        { path: 'preview/typography.html', role: 'typography', title: 'Typography' },
        { path: 'preview/spacing.html', role: 'spacing', title: 'Spacing' },
        { path: 'preview/components-buttons.html', role: 'buttons', title: 'Buttons' },
        { path: 'preview/components-inputs.html', role: 'inputs', title: 'Inputs' },
        { path: 'preview/app.html', role: 'app', title: 'App Preview' },
      ],
    },
    sourceFiles: {
      scanned: 'source/scanned-files.json',
      evidence: 'source/evidence.md',
      tokens: 'source/tokens.source.json',
      report: 'source/token-contract.report.json',
      snippets: 'source/snippets/INDEX.json',
    },
  };
}

function normalizeImportMode(value: unknown): 'normalized' | 'hybrid' | 'verbatim' {
  return value === 'normalized' || value === 'verbatim' || value === 'hybrid' ? value : 'hybrid';
}

function normalizeCraftList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const slug = entry.trim().toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || seen.has(slug)) continue;
    seen.add(slug);
    out.push(slug);
  }
  return out;
}

/**
 * Every extracted source token as plain CSS variables, verbatim. Unlike
 * `tokens.css` (the schema contract subset), this preserves the source
 * system's own full token set — Figma variables, Style Dictionary tokens,
 * zipped collections — so agents can reference the brand's real names
 * instead of guessing values from the normalized schema alone.
 */
function renderSourceTokensCss(tokens: readonly CssVariable[]): string {
  const seen = new Set<string>();
  const lines = [
    '/* All tokens extracted from the source design system, verbatim names and values. */',
    ':root {',
  ];
  // Semantic tokens first: consumers slice this file into a bounded agent
  // prompt budget, so brand/content/border/font/radius/spacing tokens must
  // land before raw palette ramps (global color scales) consume the slice.
  const semanticRank = (name: string): number =>
    /(?:^|--)(?:content|bg|background|border|text|fg|surface|brand|accent|primary|font|radius|spacing|space|shadow|elevation)(?:-|$)/.test(name)
      ? 0
      : 1;
  const ordered = tokens
    .map((token, index) => ({ token, index, rank: semanticRank(token.name.trim().toLowerCase()) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ token }) => token);
  for (const token of ordered) {
    const name = token.name.trim().toLowerCase();
    if (!/^--[a-z0-9][a-z0-9-]*$/.test(name) || seen.has(name)) continue;
    const value = token.value.trim();
    if (!value || /[\r\n;{}]/.test(value)) continue;
    seen.add(name);
    lines.push(`  ${name}: ${value}; /* from ${token.source} */`);
  }
  lines.push('}', '');
  return lines.join('\n');
}

/**
 * Compact, agent-first brief generated for every imported design system.
 * The Workbench agent loader puts this file first in the prompt so the
 * model gets the resolved schema tokens, the verbatim source-token pointer,
 * the component inventory, and the copied-vs-source-only asset split in one
 * read — instead of inferring the brand from whichever files happen to fit
 * the context budget.
 */
function renderDsContextMd(
  name: string,
  id: string,
  scan: ProjectScan,
  bindings: readonly DesignTokenBinding[],
  copiedAssets: readonly string[],
  copiedFonts: readonly string[],
): string {
  const formatKb = (size: number) => `${Math.max(1, Math.round(size / 1024))} KB`;
  const bindingLines = bindings.map(
    (binding) => `- \`${binding.name}: ${binding.value}\`${binding.confidence === 'fallback' || binding.confidence === 'low' ? ' (fallback — prefer a tokens.source.css value)' : ''}`,
  );
  const colorLines = tokenCandidates(scan.cssVariables, ['color', 'accent', 'primary', 'brand', 'background', 'surface', 'border', 'content', 'bg'])
    .slice(0, 24)
    .map((token) => `- \`${token.name}: ${token.value}\``);
  const fontLines = bindings
    .filter((binding) => binding.name.startsWith('--font-'));
  const componentLines = scan.componentSpecs.length > 0
    ? scan.componentSpecs.map((spec) => {
        const propsHint = spec.componentNames.length > 0 ? ` — exports: ${spec.componentNames.slice(0, 3).join(', ')}` : '';
        return `- ${spec.name}: \`source/components/${spec.slug}.tsx\` (${spec.variantCount} variant${spec.variantCount === 1 ? '' : 's'}${propsHint})`;
      })
    : scan.components.length > 0
      ? scan.components.map((component) => `- ${component.name}: \`${component.relPath}\``)
      : scan.componentPageNames.map((componentName) => `- ${componentName} (documented in the source design system)`);
  const notableInventory = scan.assetInventory
    .filter((entry) => /(logo|icon|favicon|brand|mark|avatar)/i.test(path.basename(entry.path)))
    .slice(0, 20);
  const inventoryByKind = scan.assetInventory.reduce<Record<string, number>>((acc, entry) => {
    acc[entry.kind] = (acc[entry.kind] ?? 0) + 1;
    return acc;
  }, {});
  return [
    `# ${name} — agent brief`,
    '',
    `Design system id: \`${id}\`. Read this file first, then \`tokens.source.css\` for the full verbatim token set.`,
    '',
    '## Rules',
    '',
    '- Copy the `:root` variables from `tokens.css` and `tokens.source.css` into the page stylesheet, then reference them with `var(--…)` everywhere. Do not hard-code brand colors, spacing, radius, or font sizes outside `:root`.',
    '- Use only token names defined in `tokens.css` / `tokens.source.css`; when a schema token is marked fallback, prefer the closest source token instead.',
    scan.reactCatalog
      ? '- Import the existing React components listed in COMPONENTS.md from the staged Page library. Use their actual props and tokens. Do not regenerate them from Swift.'
      : scan.componentSpecs.length > 0
      ? '- MANDATORY: Read `COMPONENTS.md` and the matching `source/components/<slug>.tsx` spec files before writing ANY UI component. Replicate the exact component structure, variants, dimensions, spacing, border-radius, typography, and `var(--…)` tokens — NEVER invent generic UI or fall back to shadcn/Tailwind defaults.'
      : '- Build components from the documented component patterns below (see also `components.html`); do not substitute generic library styling.',
    '- For brand imagery use copied paths in assets.manifest.json (copied[].path) or under "Copied into this package". Paths in `assets.manifest.json` that are not copied exist only in the source repository — do not reference them as local files or invent URLs.',
    '- Font families named in tokens are only guaranteed to render if the font file is listed under "Copied fonts"; otherwise the stack falls back to the next family.',
    '',
    ...(scan.swift.views.size && !scan.reactCatalog ? [
      'Read COMPONENTS.md for original SwiftUI implementations. Use staged React exports first. Use only selected assets from assets.manifest.json copied[].path as data URLs in Page source. Keep interaction state local.',
    ] : []),
    ...designEvidence(scan.profile),
    '## Schema tokens (resolved)',
    '',
    ...bindingLines,
    '',
    '## Source tokens',
    '',
    `- ${scan.cssVariables.length} source tokens extracted into \`tokens.source.css\` (verbatim names/values from the source system).`,
    ...colorLines,
    '',
    '## Typography & fonts',
    '',
    ...fontLines.map((binding) => `- \`${binding.name}: ${binding.value}\``),
    copiedFonts.length > 0
      ? `- Copied font files: ${copiedFonts.map((font) => `\`${font}\``).join(', ')}`
      : '- No font files were copied into this package; named families rely on system fallbacks unless the page bundles its own.',
    '',
    '## Components',
    '',
    ...(componentLines.length > 0 ? componentLines : ['- No component inventory detected; follow `components.html` proportions.']),
    '',
    '## Assets',
    '',
    `- Source inventory: ${scan.assetInventory.length} asset files (${Object.entries(inventoryByKind).map(([kind, count]) => `${count} ${kind}`).join(', ') || 'none'}); full list in \`assets.manifest.json\`.`,
    copiedAssets.length > 0
      ? `- Copied into this package: ${copiedAssets.slice(0, 32).map((asset) => `\`${asset}\``).join(', ')}`
      : '- No brand assets were copied into this package.',
    ...(notableInventory.length > 0
      ? [`- Notable source assets (not copied unless listed above): ${notableInventory.map((entry) => `\`${entry.path}\` (${formatKb(entry.size)})`).join(', ')}`]
      : []),
    '',
  ].join('\n');
}

function renderDesignMd(id: string, name: string, scan: ProjectScan): string {
  const colors = tokenCandidates(scan.cssVariables, ['color', 'accent', 'primary', 'background', 'surface', 'border'])
    .slice(0, 16)
    .map((token) => `- \`${token.name}: ${token.value}\` from \`${token.source}\``);
  const components = scan.components.length > 0
    ? scan.components.map((component) => `- ${component.name}: \`${component.relPath}\``)
    : scan.componentPageNames.map((componentName) => `- ${componentName} (documented in the source design system)`);
  const assets = scan.assets.map((asset) => `- \`${asset.relPath}\``);
  return [
    `# ${name}`,
    '',
    '> Category: Imported',
    '> Surface: web',
    '',
    scan.packageDescription ?? `Imported design system extracted from \`${scan.sourceRoot}\`.`,
    '',
    '## Source',
    '',
    `- Project path: \`${scan.sourceRoot}\``,
    `- Design system id: \`${id}\``,
    scan.packageTech.length > 0 ? `- Detected stack: ${scan.packageTech.map((item) => `\`${item}\``).join(', ')}` : '- Detected stack: not declared',
    scan.tailwindSignals.length > 0 ? `- Tailwind signals: ${scan.tailwindSignals.join(', ')}` : '- Tailwind signals: none detected',
    '',
    '## Product Notes',
    '',
    scan.readmeExcerpt ?? 'No README summary was found. Preserve the imported tokens and component proportions when generating new work.',
    '',
    '## Visual Tokens',
    '',
    colors.length > 0 ? colors.join('\n') : '- No CSS custom properties were found; tokens.css uses a neutral fallback palette.',
    '',
    '## Component Signals',
    '',
    components.length > 0 ? components.join('\n') : '- No common Button/Input/Card/Nav/Sidebar component files were detected.',
    '',
    '## Assets',
    '',
    assets.length > 0 ? assets.join('\n') : '- No logo/icon assets were copied for this import.',
    '',
    '## Agent Guidance',
    '',
    '- Use `tokens.css` as the first source of truth for color, radius, spacing, and type.',
    '- Use `tokens.source.css` for the source system\'s own full token set (verbatim names/values); reference those variables with `var(--…)` instead of hard-coding hex/px values.',
    '- Treat `components.html` as a compact fixture for proportions and state styling.',
    '- When a token is a direct extraction from the source project, preserve its semantic role before inventing new values.',
    '',
  ].join('\n');
}

function renderUsageMd(name: string, scan: ProjectScan): string {
  const highlights = [
    scan.packageDescription,
    scan.packageTech.length > 0 ? `Detected stack: ${scan.packageTech.join(', ')}` : undefined,
    scan.cssVariables.length > 0 ? `${scan.cssVariables.length} CSS custom properties found` : undefined,
    scan.components.length > 0 ? `Representative source components: ${scan.components.map((component) => component.name).join(', ')}` : undefined,
  ].filter((line): line is string => line !== undefined);

  return [
    `# ${name} Usage`,
    '',
    '> Auto-generated by OpenDesign importer. Review and edit before treating it as a canonical brand guide.',
    '',
    '## Read Order',
    '',
    '1. Read `DESIGN.md` for product context and visual principles.',
    '2. Paste `tokens.css` into the first `<style>` block of generated artifacts.',
    '3. Use `components.manifest.json` for available component patterns.',
    '4. Pull `preview/app.html` when layout fidelity matters.',
    '5. Pull `source/snippets/*` only when verbatim source behavior matters.',
    '',
    '## Design Highlights',
    '',
    ...(highlights.length > 0 ? highlights.map((line) => `- ${line}`) : ['- Imported web design system with generated OD tokens.']),
    '',
    '## Do',
    '',
    '- Preserve semantic roles from the source project before inventing new values.',
    '- Use `tokens.css` as the normalized OD token contract.',
    '- Check `source/tokens.source.json` when a source variable name matters.',
    '- Check `source/token-contract.report.json` before trusting fallback-heavy imports.',
    '',
    '## Avoid',
    '',
    '- Do not paste source snippets blindly into production code.',
    '- Do not treat fallback token values as high-confidence source evidence.',
    '- Do not rename OD standard tokens in generated artifacts.',
    '',
  ].join('\n');
}

function renderComponentsHtml(name: string, tokensCss: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(name)} components</title>
    <link rel="stylesheet" href="./tokens.css" />
    <style>
${indentCss(tokensCss, 6)}
      body { margin: 0; font-family: var(--font-body); color: var(--fg); background: var(--bg); }
      main { max-width: 960px; margin: 0 auto; padding: var(--space-8) var(--space-5); }
      nav { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); border-bottom: 1px solid var(--border-soft); padding-bottom: var(--space-4); }
      .brand { font-weight: 700; font-size: var(--text-lg); }
      .card { margin-top: var(--space-6); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); box-shadow: var(--elev-raised); padding: var(--space-6); }
      .row { display: flex; flex-wrap: wrap; gap: var(--space-3); align-items: center; }
      button { border: 1px solid transparent; border-radius: var(--radius-md); padding: 0.7rem 1rem; font: inherit; cursor: pointer; transition: background var(--motion-fast) var(--ease-standard), border-color var(--motion-fast) var(--ease-standard); }
      .primary { background: var(--accent); color: var(--accent-on); }
      .secondary { background: var(--surface-warm); border-color: var(--border); color: var(--fg); }
      input { min-width: 240px; border: 1px solid var(--border); border-radius: var(--radius-md); padding: 0.7rem 0.85rem; font: inherit; color: var(--fg); background: var(--surface); }
      h1 { margin: var(--space-6) 0 var(--space-2); font-size: var(--text-3xl); line-height: var(--leading-tight); }
      p { color: var(--fg-2); line-height: var(--leading-body); }
    </style>
  </head>
  <body>
    <main>
      <nav>
        <div class="brand">${escapeHtml(name)}</div>
        <div class="row"><button class="secondary">Preview</button><button class="primary">Create</button></div>
      </nav>
      <section class="card">
        <h1>Component fixture</h1>
        <p>This fixture gives agents a compact reference for imported tokens, common controls, and card proportions.</p>
        <div class="row">
          <button class="primary">Primary action</button>
          <button class="secondary">Secondary</button>
          <input value="Input value" aria-label="Example input" />
        </div>
      </section>
    </main>
  </body>
</html>
`;
}

async function writePreviewFiles(
  outDir: string,
  name: string,
  scan: ProjectScan,
  bindings: readonly DesignTokenBinding[],
): Promise<string[]> {
  const previewDir = path.join(outDir, 'preview');
  await mkdir(previewDir, { recursive: true });
  const pages: Array<[string, string]> = [
    ['colors.html', renderColorsPreview(name, bindings)],
    ['typography.html', renderTypographyPreview(name)],
    ['spacing.html', renderSpacingPreview(name)],
    ['components-buttons.html', renderButtonsPreview(name)],
    ['components-inputs.html', renderInputsPreview(name)],
    ['app.html', renderAppPreview(name, scan)],
  ];
  await Promise.all(pages.map(([fileName, html]) => writeFile(path.join(previewDir, fileName), html, 'utf8')));
  return pages.map(([fileName]) => `preview/${fileName}`);
}

async function writeSourceEvidenceFiles(
  outDir: string,
  scan: ProjectScan,
  tokenContractReport: DesignTokenContractReport,
): Promise<string[]> {
  const sourceDir = path.join(outDir, 'source');
  const snippetsDir = path.join(sourceDir, 'snippets');
  const componentsDir = path.join(sourceDir, 'components');
  await mkdir(snippetsDir, { recursive: true });
  await mkdir(componentsDir, { recursive: true });

  const writtenComponentFiles: string[] = [];
  const componentIndexEntries: Array<{
    name: string;
    slug: string;
    path: string;
    variantCount: number;
    componentNames: string[];
    sourcePaths: string[];
  }> = [];
  for (const spec of scan.componentSpecs) {
    const targetRel = `source/components/${spec.slug}.tsx`;
    await writeFile(path.join(outDir, targetRel), `${spec.code}\n`, 'utf8');
    writtenComponentFiles.push(targetRel);
    componentIndexEntries.push({
      name: spec.name,
      slug: spec.slug,
      path: targetRel,
      variantCount: spec.variantCount,
      componentNames: spec.componentNames,
      sourcePaths: spec.sourcePaths,
    });
  }
  await writeFile(
    path.join(componentsDir, 'INDEX.json'),
    `${JSON.stringify({ schemaVersion: 1, components: componentIndexEntries }, null, 2)}\n`,
    'utf8',
  );
  writtenComponentFiles.push('source/components/INDEX.json');

  const snippetEntries: Array<{
    path: string;
    role: string;
    language: string;
    sourcePath: string;
    bytes: number;
    reason: string;
  }> = [];
  const writtenSnippetFiles: string[] = [];

  for (const component of scan.components.slice(0, 10)) {
    const ext = path.extname(component.relPath);
    const targetName = `${slugify(path.basename(component.relPath, ext))}${ext}`;
    const targetRel = `source/snippets/${targetName}`;
    await copyFile(component.absPath, path.join(outDir, targetRel));
    snippetEntries.push({
      path: targetRel,
      role: component.name.toLowerCase(),
      language: ext.replace(/^\./, '') || 'text',
      sourcePath: component.relPath,
      bytes: component.size,
      reason: `Representative ${component.name} component detected by filename.`,
    });
    writtenSnippetFiles.push(targetRel);
  }

  await Promise.all([
    writeFile(
      path.join(sourceDir, 'scanned-files.json'),
      `${JSON.stringify({
        schemaVersion: 1,
        sourceRoot: scan.sourceRoot,
        files: scan.files.map((file) => ({
          path: normalizeRel(file.relPath),
          bytes: file.size,
          kind: classifyScannedFile(file.relPath),
        })),
      }, null, 2)}\n`,
      'utf8',
    ),
    writeFile(path.join(sourceDir, 'evidence.md'), renderEvidenceMd(scan), 'utf8'),
    writeFile(
      path.join(sourceDir, 'tokens.source.json'),
      `${JSON.stringify({
        schemaVersion: 1,
        strategy: ['css-vars', ...(scan.tailwindSignals.length > 0 ? ['tailwind-config'] : [])],
        tokenCount: scan.cssVariables.length,
        confidence: {
          color: scan.cssVariables.some((token) => isColorValue(token.value)) ? 'high' : 'low',
          type: scan.fonts.length > 0 ? 'medium' : 'low',
          spacing: scan.tailwindSignals.includes('spacing') ? 'medium' : 'low',
        },
        tokens: scan.cssVariables.map((token) => ({
          name: token.name,
          value: token.value,
          source: token.source,
          normalizedRole: inferTokenRole(token),
        })),
      }, null, 2)}\n`,
      'utf8',
    ),
    writeFile(
      path.join(sourceDir, 'token-contract.report.json'),
      `${JSON.stringify(tokenContractReport, null, 2)}\n`,
      'utf8',
    ),
    writeFile(
      path.join(snippetsDir, 'INDEX.json'),
      `${JSON.stringify({ schemaVersion: 1, snippets: snippetEntries }, null, 2)}\n`,
      'utf8',
    ),
  ]);

  return [
    'source/scanned-files.json',
    'source/evidence.md',
    'source/tokens.source.json',
    'source/token-contract.report.json',
    'source/snippets/INDEX.json',
    ...writtenSnippetFiles,
    ...writtenComponentFiles,
  ];
}

function renderColorsPreview(name: string, bindings: readonly DesignTokenBinding[]): string {
  const values = new Map(bindings.map((binding) => [binding.name, binding.value]));
  return renderPreviewPage(
    `${name} colors`,
    'Color evidence',
    ([
      ['Background', '--bg'],
      ['Surface', '--surface'],
      ['Foreground', '--fg'],
      ['Muted', '--muted'],
      ['Border', '--border'],
      ['Accent', '--accent'],
      ['Success', '--success'],
      ['Warning', '--warn'],
      ['Danger', '--danger'],
    ] satisfies Array<[string, string]>).map(([label, token]) => {
      const value = values.get(token) ?? 'transparent';
      return `<article class="swatch"><div style="background:${escapeHtml(value)}"></div><strong>${label}</strong><code>${token}: ${escapeHtml(value)}</code></article>`;
    }).join('\n'),
  );
}

function renderTypographyPreview(name: string): string {
  return renderPreviewPage(
    `${name} typography`,
    'Typography',
    '<h1>Build focused product surfaces</h1><h2>Section heading</h2><p>Body text uses the imported body token stack and normalized rhythm.</p><code>Code and metadata use the mono token.</code>',
  );
}

function renderSpacingPreview(name: string): string {
  return renderPreviewPage(
    `${name} spacing`,
    'Spacing and radius',
    [1, 2, 3, 4, 5, 6, 8].map((step) => `<article class="meter"><strong>--space-${step}</strong><span style="width:var(--space-${step})"></span></article>`).join('\n'),
  );
}

function renderButtonsPreview(name: string): string {
  return renderPreviewPage(
    `${name} buttons`,
    'Buttons',
    '<p><button class="primary">Primary action</button> <button class="secondary">Secondary action</button></p>',
  );
}

function renderInputsPreview(name: string): string {
  return renderPreviewPage(
    `${name} inputs`,
    'Inputs',
    '<label>Project name<input value="Imported design system" /></label><label>Notes<textarea>Preserve source evidence.</textarea></label>',
  );
}

function renderAppPreview(name: string, scan: ProjectScan): string {
  const componentItems = scan.components.map((component) => `<li>${escapeHtml(component.name)} <code>${escapeHtml(component.relPath)}</code></li>`).join('');
  return renderPreviewPage(
    `${name} app preview`,
    'App preview',
    `<section class="app-shell"><aside><strong>${escapeHtml(name)}</strong><nav>Overview<br/>Components<br/>Assets</nav></aside><main><h1>${escapeHtml(name)}</h1><p>${escapeHtml(scan.packageDescription ?? 'Imported design system preview.')}</p><ul>${componentItems || '<li>No representative components detected.</li>'}</ul></main></section>`,
  );
}

function renderPreviewPage(title: string, heading: string, body: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <link rel="stylesheet" href="../tokens.css" />
    <style>
      body { margin: 0; font-family: var(--font-body); color: var(--fg); background: var(--bg); }
      main { max-width: 1040px; margin: 0 auto; padding: var(--space-8) var(--space-5); }
      h1 { font-size: var(--text-3xl); line-height: var(--leading-tight); }
      .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: var(--space-4); }
      .swatch, .meter, label { display: grid; gap: var(--space-2); padding: var(--space-4); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); }
      .swatch div { height: 96px; border-radius: var(--radius-sm); border: 1px solid var(--border-soft); }
      .meter span { display: block; height: 20px; background: var(--accent); border-radius: var(--radius-sm); }
      button { border: 1px solid transparent; border-radius: var(--radius-md); padding: .7rem 1rem; font: inherit; }
      .primary { background: var(--accent); color: var(--accent-on); }
      .secondary { background: var(--surface-warm); border-color: var(--border); color: var(--fg); }
      input, textarea { border: 1px solid var(--border); border-radius: var(--radius-md); padding: .75rem; font: inherit; color: var(--fg); background: var(--surface); }
      .app-shell { display: grid; grid-template-columns: 240px 1fr; min-height: 420px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); overflow: hidden; }
      aside { padding: var(--space-5); background: var(--surface-warm); border-right: 1px solid var(--border); }
      aside nav { margin-top: var(--space-5); color: var(--muted); line-height: 2; }
      .app-shell main { margin: 0; padding: var(--space-6); }
    </style>
  </head>
  <body>
    <main>
      <p>Generated preview</p>
      <h1>${escapeHtml(heading)}</h1>
      <section class="grid">${body}</section>
    </main>
  </body>
</html>
`;
}

function renderEvidenceMd(scan: ProjectScan): string {
  return [
    '# Import Evidence',
    '',
    `- Source root: \`${scan.sourceRoot}\``,
    `- Package: ${scan.packageName === undefined ? 'not declared' : `\`${scan.packageName}\``}`,
    `- Description: ${scan.packageDescription ?? 'not declared'}`,
    `- CSS variables: ${scan.cssVariables.length}`,
    `- Tailwind signals: ${scan.tailwindSignals.length > 0 ? scan.tailwindSignals.join(', ') : 'none detected'}`,
    `- Assets copied: ${scan.assets.length}`,
    `- Fonts copied: ${scan.fonts.length}`,
    `- Representative snippets: ${scan.components.length}`,
    '',
    '## Representative Components',
    '',
    scan.components.length > 0
      ? scan.components.map((component) => `- ${component.name}: \`${component.relPath}\``).join('\n')
      : '- None detected.',
    '',
    '## Token Evidence',
    '',
    scan.cssVariables.length > 0
      ? scan.cssVariables.slice(0, 120).map((token) => `- \`${token.name}: ${token.value}\` from \`${token.source}\``).join('\n')
      : '- No CSS custom properties detected; normalized tokens use fallback values.',
    '',
  ].join('\n');
}

function tokenCandidates(tokens: CssVariable[], needles: string[]): CssVariable[] {
  return tokens.filter((token) => needles.some((needle) => token.name.toLowerCase().includes(needle)));
}

function isColorValue(value: string): boolean {
  return /^(#(?:[0-9a-f]{3,8})|rgb[a]?\(|hsl[a]?\(|oklch\(|color-mix\(|var\()/i.test(value.trim());
}

function classifyScannedFile(relPath: string): string {
  const ext = path.extname(relPath).toLowerCase();
  if (STYLE_EXTENSIONS.has(ext)) return 'style';
  if (COMPONENT_EXTENSIONS.has(ext)) return 'component';
  if (ASSET_EXTENSIONS.has(ext)) return 'asset';
  if (FONT_EXTENSIONS.has(ext)) return 'font';
  if (path.basename(relPath).toLowerCase().includes('readme')) return 'readme';
  if (path.basename(relPath) === 'package.json') return 'package';
  return 'other';
}

function inferTokenRole(token: CssVariable): string | undefined {
  const name = token.name.toLowerCase();
  if (['background', 'bg'].some((needle) => name.includes(needle))) return 'background';
  if (['surface', 'card'].some((needle) => name.includes(needle))) return 'surface';
  if (['foreground', 'text', 'fg'].some((needle) => name.includes(needle))) return 'foreground';
  if (name.includes('border')) return 'border';
  if (['accent', 'primary', 'brand'].some((needle) => name.includes(needle))) return 'accent';
  if (name.includes('radius')) return 'radius';
  if (name.includes('font')) return 'font';
  if (name.includes('space') || name.includes('gap')) return 'spacing';
  return undefined;
}

function compactMarkdown(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[[^\]]+]\([^)]*\)/g, (match) => match.replace(/^\[([^\]]+)].*$/, '$1'))
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 16)
    .join('\n');
}

function cleanDisplayName(value: string): string {
  return value.replace(/^@[^/]+\//, '').replace(/[-_]+/g, ' ').trim() || 'Imported Design System';
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/^@[^/]+\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'imported-design-system';
}

function normalizeRel(value: string): string {
  return value.split(path.sep).join('/');
}

function indentCss(css: string, spaces: number): string {
  const prefix = ' '.repeat(spaces);
  return css.trimEnd().split('\n').map((line) => `${prefix}${line}`).join('\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
