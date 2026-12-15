import { readFile } from 'node:fs/promises';
import path from 'node:path';

import JSZip from 'jszip';

/**
 * Token extraction from JSON/ZIP design-token sources.
 *
 * Many real design-system repos do not expose their tokens as CSS custom
 * properties at all: Figma exports ship them as JSON variable inventories
 * (`{ tokens: [{ name, type, value, mode, collection }] }`), Style
 * Dictionary / DTCG files as nested `{ value }` / `{ $value }` trees, and
 * whole collections zipped (`Design System.zip` containing per-collection
 * zip files). The CSS-only scanner in import.ts misses all of those and
 * falls back to scraping the repo's docs-site chrome, so the imported
 * package ends up with a generic palette instead of the brand's tokens.
 *
 * This module normalizes those shapes into `--css-var: value` tokens that
 * the token contract can bind to schema roles, plus the full raw set the
 * importer writes to `tokens.source.css` for the agent to consume verbatim.
 */

export type ExtractedSourceToken = {
  name: string;
  value: string;
  source: string;
};

export type TokenSourceFile = {
  absPath: string;
  relPath: string;
  size: number;
};

export type TokenSourceExtraction = {
  tokens: ExtractedSourceToken[];
  componentNames: string[];
};

const MAX_TOKENS = 900;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const MAX_ZIP_BYTES = 32 * 1024 * 1024;
const MAX_ZIP_DEPTH = 2;

type PendingToken = {
  /** Original token name (Figma path or Style Dictionary path). */
  originalName: string;
  cssName: string;
  value: string;
  source: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function slugifyTokenName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/^--/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug ? `--${slug}` : '';
}

const GENERIC_MODES = new Set(['value', 'mode 1', 'mode1', 'default', 'light', 'light mode']);

function modeRank(mode: string | undefined, hints: readonly string[]): number {
  if (!mode) return 2;
  const normalized = mode.trim().toLowerCase();
  if (!normalized) return 2;
  const haystacks = hints.map((hint) => hint.toLowerCase());
  if (haystacks.some((hint) => hint.includes(normalized))) return 0;
  if (GENERIC_MODES.has(normalized)) return 1;
  return 2;
}

function colorRecordToCss(value: Record<string, unknown>): string | null {
  const hex = typeof value.hex === 'string' ? value.hex.trim() : '';
  const alpha = typeof value.alpha === 'number' ? value.alpha : undefined;
  if (/^#[0-9a-f]{3,8}$/i.test(hex)) {
    if (alpha !== undefined && alpha < 1 && hex.length === 7) {
      const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
      return `${hex}${a.toString(16).padStart(2, '0')}`.toLowerCase();
    }
    return hex;
  }
  const components = Array.isArray(value.components) ? value.components : null;
  if (components && components.length >= 3 && components.every((c) => typeof c === 'number')) {
    const toHex = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16).padStart(2, '0');
    const base = `#${components.slice(0, 3).map((c) => toHex(c as number)).join('')}`;
    if (alpha !== undefined && alpha < 1) {
      const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
      return `${base}${a.toString(16).padStart(2, '0')}`;
    }
    return base;
  }
  const rgb = ['r', 'red'].map((k) => value[k]).find((v) => typeof v === 'number');
  const g = value.g ?? value.green;
  const b = value.b ?? value.blue;
  if (typeof rgb === 'number' && typeof g === 'number' && typeof b === 'number') {
    const a = typeof value.a === 'number' ? value.a : typeof value.alpha === 'number' ? value.alpha : undefined;
    const scale = (n: number) => (n <= 1 ? Math.round(n * 255) : Math.round(n));
    const hex = `#${[rgb, g, b].map((n) => scale(n).toString(16).padStart(2, '0')).join('')}`;
    if (a !== undefined && a < 1) {
      const aa = Math.round((a <= 1 ? a : a / 255) * 255);
      return `${hex}${aa.toString(16).padStart(2, '0')}`;
    }
    return hex;
  }
  return null;
}

function convertTokenValue(
  rawValue: unknown,
  tokenName: string,
  declaredType: string | undefined,
): string | null {
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (!trimmed || /^\{[^{}]+\}$/.test(trimmed)) return null; // alias ref, resolved later
    return trimmed;
  }
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
    const name = tokenName.toLowerCase();
    const type = (declaredType ?? '').toLowerCase();
    if (type === 'duration') return `${rawValue}ms`;
    if (/weight|opacity|ratio|leading|line-height|lineheight/.test(name) || type === 'fontweight') {
      return String(rawValue);
    }
    return rawValue === 0 ? '0' : `${rawValue}px`;
  }
  if (typeof rawValue === 'boolean') return String(rawValue);
  if (isRecord(rawValue)) {
    const color = colorRecordToCss(rawValue);
    if (color) return color;
    // Single-value composite leaves, e.g. typography tokens carrying only a family.
    const family = rawValue.fontFamily ?? rawValue.fontFamilyCss;
    if (typeof family === 'string' && family.trim()) return family.trim();
    return null;
  }
  return null;
}

function aliasTargetName(rawValue: unknown): string | null {
  if (typeof rawValue === 'string') {
    const match = /^\{([^{}]+)\}$/.exec(rawValue.trim());
    return match?.[1]?.trim() ?? null;
  }
  if (isRecord(rawValue)) {
    if (rawValue.type === 'VARIABLE_ALIAS' && typeof rawValue.name === 'string') return rawValue.name;
    const ref = rawValue.$value ?? rawValue.value;
    if (typeof ref === 'string') return aliasTargetName(ref);
  }
  return null;
}

function parseFigmaInventory(
  parsed: Record<string, unknown>,
  sourceLabel: string,
  modeHints: readonly string[],
  out: PendingToken[],
  componentNames: string[],
): boolean {
  let handled = false;
  const tokens = parsed.tokens;
  if (Array.isArray(tokens)) {
    type Candidate = { entry: Record<string, unknown>; rank: number; index: number };
    const bestByName = new Map<string, Candidate>();
    tokens.forEach((entry, index) => {
      if (!isRecord(entry) || typeof entry.name !== 'string' || !entry.name.trim()) return;
      const rank = modeRank(typeof entry.mode === 'string' ? entry.mode : undefined, modeHints);
      const existing = bestByName.get(entry.name);
      if (!existing || rank < existing.rank) bestByName.set(entry.name, { entry, rank, index });
    });
    for (const { entry } of [...bestByName.values()].sort((a, b) => a.index - b.index)) {
      const originalName = String(entry.name);
      const cssName = slugifyTokenName(originalName);
      if (!cssName) continue;
      const declaredType = typeof entry.type === 'string' ? entry.type : undefined;
      const value = convertTokenValue(entry.value, originalName, declaredType);
      const collection = typeof entry.collection === 'string' ? entry.collection : '';
      const source = collection ? `${sourceLabel} (${collection})` : sourceLabel;
      out.push({
        originalName,
        cssName,
        value: value ?? `\u0000alias:${aliasTargetName(entry.value) ?? ''}`,
        source,
      });
    }
    if (bestByName.size > 0) handled = true;
  }
  const pages = parsed.pages;
  if (Array.isArray(pages)) {
    for (const page of pages) {
      if (!isRecord(page)) continue;
      const kind = typeof page.pageKind === 'string' ? page.pageKind.toLowerCase() : '';
      const displayName = typeof page.displayName === 'string' ? page.displayName.trim() : '';
      if (displayName && kind.includes('component')) componentNames.push(displayName);
    }
  }
  return handled;
}

function walkStyleDictionary(
  node: unknown,
  pathParts: string[],
  sourceLabel: string,
  out: PendingToken[],
): void {
  if (!isRecord(node)) return;
  const hasValue = '$value' in node || 'value' in node;
  const declaredType =
    (typeof node.$type === 'string' ? node.$type : undefined) ??
    (typeof node.type === 'string' ? node.type : undefined);
  if (hasValue && pathParts.length > 0) {
    const originalName = pathParts.join('/');
    const cssName = slugifyTokenName(originalName);
    const rawValue = '$value' in node ? node.$value : node.value;
    const value = convertTokenValue(rawValue, originalName, declaredType);
    if (cssName) {
      out.push({
        originalName,
        cssName,
        value: value ?? `\u0000alias:${aliasTargetName(rawValue) ?? ''}`,
        source: sourceLabel,
      });
    }
    return;
  }
  for (const [key, child] of Object.entries(node)) {
    if (key.startsWith('$') || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    walkStyleDictionary(child, [...pathParts, key], sourceLabel, out);
  }
}

function parseTokenJsonText(
  text: string,
  sourceLabel: string,
  modeHints: readonly string[],
  out: PendingToken[],
  componentNames: string[],
): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return;
  }
  if (!isRecord(parsed)) return;
  const before = out.length;
  if (parseFigmaInventory(parsed, sourceLabel, modeHints, out, componentNames)) return;
  walkStyleDictionary(parsed, [], sourceLabel, out);
  void before;
}

async function extractFromZipBuffer(
  buffer: Buffer,
  sourceLabel: string,
  modeHints: readonly string[],
  out: PendingToken[],
  componentNames: string[],
  depth: number,
): Promise<void> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return;
  }
  const entries = Object.values(zip.files)
    .filter((entry) => !entry.dir && !entry.name.startsWith('__MACOSX/'))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (out.length >= MAX_TOKENS) return;
    const ext = path.extname(entry.name).toLowerCase();
    const label = `${sourceLabel}!/${entry.name}`;
    try {
      if (ext === '.json') {
        const text = await entry.async('text');
        if (text.length <= MAX_JSON_BYTES) parseTokenJsonText(text, label, modeHints, out, componentNames);
      } else if (ext === '.zip' && depth < MAX_ZIP_DEPTH) {
        const nested = await entry.async('nodebuffer');
        if (nested.length <= MAX_ZIP_BYTES) {
          await extractFromZipBuffer(nested as unknown as Buffer, label, modeHints, out, componentNames, depth + 1);
        }
      }
    } catch {
      // Skip unreadable entries.
    }
  }
}

export async function extractJsonAndZipTokens(
  files: readonly TokenSourceFile[],
  options: { modeHints?: readonly string[] } = {},
): Promise<TokenSourceExtraction> {
  const modeHints = (options.modeHints ?? []).filter((hint) => typeof hint === 'string' && hint.trim().length > 0);
  const pending: PendingToken[] = [];
  const componentNames: string[] = [];

  const jsonFiles = files
    .filter((file) => path.extname(file.relPath).toLowerCase() === '.json' && file.size <= MAX_JSON_BYTES)
    .sort((a, b) => b.size - a.size);
  for (const file of jsonFiles) {
    if (pending.length >= MAX_TOKENS) break;
    try {
      const text = await readFile(file.absPath, 'utf8');
      parseTokenJsonText(text, file.relPath, modeHints, pending, componentNames);
    } catch {
      // Skip unreadable files.
    }
  }

  const zipFiles = files
    .filter((file) => path.extname(file.relPath).toLowerCase() === '.zip' && file.size <= MAX_ZIP_BYTES)
    .sort((a, b) => a.relPath.localeCompare(b.relPath));
  for (const file of zipFiles) {
    if (pending.length >= MAX_TOKENS) break;
    try {
      const buffer = await readFile(file.absPath);
      await extractFromZipBuffer(buffer, file.relPath, modeHints, pending, componentNames, 0);
    } catch {
      // Skip unreadable archives.
    }
  }

  // Resolve alias placeholders against concrete values collected above.
  const byOriginalName = new Map<string, string>();
  const byCssName = new Map<string, string>();
  for (const token of pending) {
    if (token.value.startsWith('\u0000alias:')) continue;
    if (!byOriginalName.has(token.originalName)) byOriginalName.set(token.originalName, token.value);
    if (!byCssName.has(token.cssName)) byCssName.set(token.cssName, token.value);
  }
  const resolveAlias = (target: string): string | undefined =>
    byOriginalName.get(target) ?? byCssName.get(slugifyTokenName(target));

  const seen = new Set<string>();
  const tokens: ExtractedSourceToken[] = [];
  for (const token of pending) {
    if (seen.has(token.cssName)) continue;
    let value = token.value;
    if (value.startsWith('\u0000alias:')) {
      const target = value.slice('\u0000alias:'.length);
      const resolved = target ? resolveAlias(target) : undefined;
      if (!resolved) continue;
      value = resolved;
    }
    seen.add(token.cssName);
    byOriginalName.set(token.originalName, value);
    byCssName.set(token.cssName, value);
    tokens.push({ name: token.cssName, value, source: token.source });
    if (tokens.length >= MAX_TOKENS) break;
  }

  return {
    tokens,
    componentNames: Array.from(new Set(componentNames)).slice(0, 80),
  };
}
