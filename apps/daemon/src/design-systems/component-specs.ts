import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Component specification extraction for imported design systems.
 *
 * Many design-system repositories (such as Figma-exported docsites) store
 * their real component specs inside JSON code-context files
 * (`live-contexts/*.json`, `code-contexts.json`, `additional-code-contexts.json`)
 * rather than standalone `.tsx` files. Without extracting those specs, the
 * imported package only carries bare component names and the agent falls back
 * to inventing generic UI.
 *
 * This module extracts, cleans, and normalizes component specs from both JSON
 * code-context sources and conventional component source files, writing:
 *   - `source/components/<slug>.tsx` (clean per-component reference code)
 *   - `source/components/INDEX.json` (machine-readable component index)
 *   - `COMPONENTS.md` (dense agent-first spec catalog with props, tokens,
 *     geometry, and representative JSX for every component family)
 */

export type ComponentSpecFileInput = {
  absPath: string;
  relPath: string;
  size: number;
};

export type ExtractedComponentSpec = {
  name: string;
  slug: string;
  sourcePaths: string[];
  variantCount: number;
  componentNames: string[];
  propsSummary: string[];
  tokensUsed: string[];
  geometrySummary: string[];
  code: string;
};

export type ComponentSpecExtraction = {
  specs: ExtractedComponentSpec[];
};

const MAX_SPEC_JSON_BYTES = 4 * 1024 * 1024;
const MAX_COMPONENT_FAMILIES = 60;
const MAX_CLEAN_CODE_PER_FAMILY = 24_000;
const MAX_VARIANTS_INCLUDED_PER_FAMILY = 4;

const CORE_COMPONENT_ORDER = [
  'button', 'input', 'top navigation', 'navigation', 'menu bar', 'tab',
  'cell item', 'card', 'bottomsheet', 'sheet', 'modal', 'popup', 'dialog',
  'badge', 'tag', 'chip', 'alert', 'banner', 'snackbar', 'snack message',
  'toggle', 'switch', 'checkbox', 'radio', 'filter', 'avatar', 'divider',
  'section header', 'progress', 'step', 'otp', 'empty state', 'skeleton',
  'tooltip', 'nudge', 'status', 'pagination',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'component';
}

function slugifyCssVarName(rawName: string): string {
  const slug = rawName
    .trim()
    .toLowerCase()
    .replace(/^--/, '')
    .replace(/\\\//g, '-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug ? `--${slug}` : '';
}

/**
 * Cleans Figma MCP / exported component JSX:
 * - Removes expired `const img... = "https://www.figma.com/api/mcp/asset/...";` lines
 * - Normalizes escaped slash CSS vars `var(--foo\/bar,fallback)` -> `var(--foo-bar, fallback)`
 *   so they match the slugified variable names in `tokens.source.css`
 */
export function cleanComponentCode(rawCode: string): string {
  let code = rawCode.replace(/\r\n/g, '\n');
  // Strip expired Figma MCP asset URL declarations that bloat files by 40-60%.
  code = code.replace(/^\s*const\s+img[A-Za-z0-9_]*\s*=\s*["']https?:\/\/www\.figma\.com\/api\/mcp\/asset\/[^"']*["'];?\s*\n?/gm, '');
  // Normalize `var(--a\/b\/c, fallback)` and `var(--a/b/c, fallback)` to `--a-b-c`.
  code = code.replace(/var\(\s*(--[A-Za-z0-9_\\/-]+)(\s*,[^)]+)?\)/g, (_match, rawVar: string, fallback: string | undefined) => {
    const normalized = slugifyCssVarName(rawVar);
    if (!normalized) return _match;
    if (!fallback) return `var(${normalized})`;
    return `var(${normalized},${fallback.slice(1).trim()})`;
  });
  return code.trim();
}

function extractPropsSummary(code: string): string[] {
  const out: string[] = [];
  const typeRe = /(?:type|interface)\s+([A-Za-z0-9_]+Props)\s*(?:=\s*)?\{([\s\S]*?)\}/g;
  let match: RegExpExecArray | null;
  while ((match = typeRe.exec(code)) !== null && out.length < 4) {
    const typeName = match[1];
    const body = match[2] ?? '';
    const fields = body
      .split('\n')
      .map((line) => line.trim().replace(/;$/, ''))
      .filter((line) => line && !line.startsWith('//') && !/^className\??:/.test(line))
      .slice(0, 12);
    if (fields.length > 0) {
      out.push(`${typeName}: { ${fields.join('; ')} }`);
    }
  }
  return out;
}

function extractFunctionNames(code: string): string[] {
  const names = new Set<string>();
  const fnRe = /(?:export\s+default\s+|export\s+)?function\s+([A-Z][A-Za-z0-9_]*)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = fnRe.exec(code)) !== null) {
    if (match[1]) names.add(match[1]);
  }
  const constRe = /(?:export\s+)?const\s+([A-Z][A-Za-z0-9_]*)\s*=\s*(?:\(|React\.forwardRef)/g;
  while ((match = constRe.exec(code)) !== null) {
    if (match[1]) names.add(match[1]);
  }
  return Array.from(names).slice(0, 8);
}

function extractCssTokensUsed(code: string): string[] {
  const tokens = new Set<string>();
  const varRe = /var\(\s*(--[a-z0-9-]+)(?:\s*,\s*([^)]+))?\)/gi;
  let match: RegExpExecArray | null;
  while ((match = varRe.exec(code)) !== null) {
    const name = match[1]?.toLowerCase();
    const fallback = match[2]?.trim();
    if (!name) continue;
    tokens.add(fallback ? `${name} (${fallback})` : name);
    if (tokens.size >= 24) break;
  }
  return Array.from(tokens);
}

function extractGeometrySummary(code: string): string[] {
  const signals = new Set<string>();
  const patterns: Array<[RegExp, string]> = [
    [/\b(h-\[[^\]]+\]|min-h-\[[^\]]+\]|h-\d+)\b/g, 'height'],
    [/\b(px-\[[^\]]+\]|py-\[[^\]]+\]|p-\[[^\]]+\])\b/g, 'padding'],
    [/\b(rounded-\[[^\]]+\]|rounded-(?:full|xl|2xl|lg|md|sm))\b/g, 'radius'],
    [/\b(gap-\[[^\]]+\])\b/g, 'gap'],
    [/\b(text-\[length:[^\]]+\]|text-\[\d+px\])\b/g, 'font-size'],
    [/\b(bg-\[[^\]]+\])\b/g, 'bg'],
    [/\b(border-\[[^\]]+\])\b/g, 'border'],
  ];
  for (const [re] of patterns) {
    let match: RegExpExecArray | null;
    let perKind = 0;
    while ((match = re.exec(code)) !== null && perKind < 4) {
      const token = match[1];
      if (token && token.length <= 72) {
        signals.add(token);
        perKind += 1;
      }
    }
  }
  return Array.from(signals).slice(0, 18);
}

function looksLikeComponentCode(text: string): boolean {
  if (text.length < 60) return false;
  return /(?:export\s+(?:default\s+)?function\s+[A-Z]|function\s+[A-Z][A-Za-z0-9_]*\s*\(|return\s*\(\s*<|<div\s+className=|className=)/m.test(text);
}

function inferPageNameFromCode(code: string, fallback: string): string {
  const fnNames = extractFunctionNames(code);
  if (fnNames[0]) {
    // Split PascalCase into readable name if no explicit page name is given.
    return fnNames[0].replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim();
  }
  return fallback;
}

type RawCodeEntry = {
  familyName: string;
  relPath: string;
  nodeId?: string | undefined;
  code: string;
};

function collectCodeEntriesFromJson(parsed: unknown, relPath: string, out: RawCodeEntry[]): void {
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      collectCodeEntriesFromJson(item, relPath, out);
    }
    return;
  }
  if (!isRecord(parsed)) return;

  // Shape 1: `{ page: "Buttons", nodeId: "11649:12205", code: "..." }` (live-contexts/*.json)
  if (typeof parsed.code === 'string' && looksLikeComponentCode(parsed.code)) {
    const rawPage = typeof parsed.page === 'string' && parsed.page.trim() && parsed.page.toLowerCase() !== 'unknown'
      ? parsed.page.trim()
      : inferPageNameFromCode(parsed.code, path.basename(relPath, '.json'));
    out.push({
      familyName: rawPage,
      relPath,
      nodeId: typeof parsed.nodeId === 'string' ? parsed.nodeId : undefined,
      code: parsed.code,
    });
    return;
  }

  // Shape 2: `{ contexts: [{ nodeId, page?, texts: [code, ...] }] }` (code-contexts.json)
  if (Array.isArray(parsed.contexts)) {
    for (const ctx of parsed.contexts) {
      if (!isRecord(ctx)) continue;
      const texts = Array.isArray(ctx.texts) ? ctx.texts.filter((t): t is string => typeof t === 'string') : [];
      const codeText = typeof ctx.code === 'string'
        ? ctx.code
        : texts.find((t) => looksLikeComponentCode(t));
      if (!codeText || !looksLikeComponentCode(codeText)) continue;
      const rawPage = typeof ctx.page === 'string' && ctx.page.trim() && ctx.page.toLowerCase() !== 'unknown'
        ? ctx.page.trim()
        : inferPageNameFromCode(codeText, path.basename(relPath, '.json'));
      out.push({
        familyName: rawPage,
        relPath,
        nodeId: typeof ctx.nodeId === 'string' ? ctx.nodeId : undefined,
        code: codeText,
      });
    }
    return;
  }

  // Shape 3: `{ texts: [code, ...] }`
  if (Array.isArray(parsed.texts)) {
    const codeText = parsed.texts.find((t): t is string => typeof t === 'string' && looksLikeComponentCode(t));
    if (codeText) {
      const rawPage = typeof parsed.page === 'string' && parsed.page.trim() && parsed.page.toLowerCase() !== 'unknown'
        ? parsed.page.trim()
        : inferPageNameFromCode(codeText, path.basename(relPath, '.json'));
      out.push({
        familyName: rawPage,
        relPath,
        nodeId: typeof parsed.nodeId === 'string' ? parsed.nodeId : undefined,
        code: codeText,
      });
    }
  }
}

function isLikelyCodeContextJson(relPath: string): boolean {
  const lower = relPath.toLowerCase().replace(/\\/g, '/');
  return /(?:live-contexts\/|code-contexts|component-specs|components\/).+\.json$/.test(lower);
}

function componentSortRank(name: string): number {
  const lower = name.toLowerCase();
  const idx = CORE_COMPONENT_ORDER.findIndex((needle) => lower.includes(needle));
  return idx === -1 ? CORE_COMPONENT_ORDER.length : idx;
}

export async function extractComponentSpecsFromProject(
  files: readonly ComponentSpecFileInput[],
  sourceComponents: ReadonlyArray<{ name: string; relPath: string; absPath: string; size: number }>,
): Promise<ComponentSpecExtraction> {
  const rawEntries: RawCodeEntry[] = [];

  // 1. Scan JSON code-context files (e.g. Figma docsite live-contexts/*.json, code-contexts.json).
  const jsonCandidates = files
    .filter((file) => isLikelyCodeContextJson(file.relPath) && file.size <= MAX_SPEC_JSON_BYTES)
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  for (const file of jsonCandidates) {
    try {
      const text = await readFile(file.absPath, 'utf8');
      const parsed = JSON.parse(text) as unknown;
      collectCodeEntriesFromJson(parsed, file.relPath, rawEntries);
    } catch {
      // Skip unreadable or non-JSON files.
    }
  }

  // 2. Also include conventional source component files (.tsx/.jsx/.vue/.svelte).
  for (const component of sourceComponents) {
    if (component.size > 256 * 1024) continue;
    try {
      const code = await readFile(component.absPath, 'utf8');
      if (code.trim().length > 0) {
        rawEntries.push({
          familyName: component.name,
          relPath: component.relPath,
          code,
        });
      }
    } catch {
      // Skip unreadable component files.
    }
  }

  // 3. Group by normalized component family name.
  const grouped = new Map<string, { displayName: string; entries: RawCodeEntry[] }>();
  for (const entry of rawEntries) {
    const slug = slugify(entry.familyName);
    const existing = grouped.get(slug);
    if (existing) {
      existing.entries.push(entry);
    } else {
      grouped.set(slug, { displayName: entry.familyName, entries: [entry] });
    }
  }

  // 4. Build normalized, clean specs per component family.
  const specs: ExtractedComponentSpec[] = [];
  for (const [slug, group] of grouped.entries()) {
    const cleanedEntries = group.entries
      .map((entry) => ({
        ...entry,
        cleaned: cleanComponentCode(entry.code),
      }))
      .filter((entry) => entry.cleaned.length > 0);
    if (cleanedEntries.length === 0) continue;

    // Prefer entries with TypeScript prop definitions and moderate size (most representative).
    cleanedEntries.sort((a, b) => {
      const aHasProps = /(?:type|interface)\s+[A-Za-z0-9_]+Props/.test(a.cleaned) ? 0 : 1;
      const bHasProps = /(?:type|interface)\s+[A-Za-z0-9_]+Props/.test(b.cleaned) ? 0 : 1;
      if (aHasProps !== bHasProps) return aHasProps - bHasProps;
      return a.cleaned.length - b.cleaned.length;
    });

    const selected = cleanedEntries.slice(0, MAX_VARIANTS_INCLUDED_PER_FAMILY);
    const combinedParts: string[] = [];
    let combinedChars = 0;
    for (const item of selected) {
      const header = `// Source: ${item.relPath}${item.nodeId ? ` (node ${item.nodeId})` : ''}`;
      const remaining = MAX_CLEAN_CODE_PER_FAMILY - combinedChars;
      if (remaining < 400) break;
      const body = item.cleaned.length > remaining ? `${item.cleaned.slice(0, remaining)}\n// ...truncated` : item.cleaned;
      const block = `${header}\n${body}`;
      combinedParts.push(block);
      combinedChars += block.length + 2;
    }

    const combinedCode = combinedParts.join('\n\n');
    const allProps = new Set<string>();
    const allFnNames = new Set<string>();
    const allTokens = new Set<string>();
    const allGeometry = new Set<string>();

    for (const item of selected) {
      for (const prop of extractPropsSummary(item.cleaned)) allProps.add(prop);
      for (const fn of extractFunctionNames(item.cleaned)) allFnNames.add(fn);
      for (const tok of extractCssTokensUsed(item.cleaned)) allTokens.add(tok);
      for (const geo of extractGeometrySummary(item.cleaned)) allGeometry.add(geo);
    }

    specs.push({
      name: group.displayName,
      slug,
      sourcePaths: Array.from(new Set(group.entries.map((e) => e.relPath))).slice(0, 10),
      variantCount: group.entries.length,
      componentNames: Array.from(allFnNames).slice(0, 8),
      propsSummary: Array.from(allProps).slice(0, 4),
      tokensUsed: Array.from(allTokens).slice(0, 20),
      geometrySummary: Array.from(allGeometry).slice(0, 16),
      code: combinedCode,
    });
  }

  specs.sort((a, b) => {
    const rankDiff = componentSortRank(a.name) - componentSortRank(b.name);
    if (rankDiff !== 0) return rankDiff;
    return a.name.localeCompare(b.name);
  });

  return { specs: specs.slice(0, MAX_COMPONENT_FAMILIES) };
}

/**
 * Renders a compact, agent-first component catalog (`COMPONENTS.md`) so the
 * agent knows every real component in the design system, its variants/props,
 * exact CSS tokens, geometry, and where its full TSX spec lives on disk.
 */
export function renderComponentsCatalogMd(
  designSystemName: string,
  specs: readonly ExtractedComponentSpec[],
): string {
  const lines: string[] = [
    `# ${designSystemName} — Component Specifications`,
    '',
    `Extracted ${specs.length} real component families from the source design system.`,
    '',
    '## Mandatory Component Compliance Rules',
    '',
    '- NEVER invent generic button, input, card, nav, tab, toggle, modal, or list styles when a matching component exists below.',
    '- Before building any UI element, check its spec below AND read its full reference file in `source/components/<slug>.tsx` for exact layout, variants, border-radius, spacing, typography, and `var(--…)` tokens.',
    '- Preserve the exact heights, paddings, radii, borders, font sizes, and semantic color tokens from these specs.',
    '- Do NOT substitute generic shadcn/ui or arbitrary Tailwind defaults when this design system defines the component.',
    '',
    '## Component Inventory & Anatomy',
    '',
  ];

  for (const spec of specs) {
    lines.push(`### ${spec.name} (\`source/components/${spec.slug}.tsx\` · ${spec.variantCount} variant${spec.variantCount === 1 ? '' : 's'})`);
    if (spec.componentNames.length > 0) {
      lines.push(`- Components: \`${spec.componentNames.join('`, `')}\``);
    }
    if (spec.propsSummary.length > 0) {
      for (const propLine of spec.propsSummary.slice(0, 2)) {
        lines.push(`- Props: \`${propLine}\``);
      }
    }
    if (spec.tokensUsed.length > 0) {
      lines.push(`- Tokens: ${spec.tokensUsed.slice(0, 14).map((t) => `\`${t}\``).join(', ')}`);
    }
    if (spec.geometrySummary.length > 0) {
      lines.push(`- Geometry/Classes: ${spec.geometrySummary.slice(0, 12).map((g) => `\`${g}\``).join(', ')}`);
    }
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}
