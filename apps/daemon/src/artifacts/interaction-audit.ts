import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Deterministic interaction audit for generated previews.
 *
 * A preview design is only finished when every visible control does
 * something: buttons navigate or change state, tabs/chips switch content,
 * links go somewhere real, and inputs accept and act on typing. Agents
 * sometimes ship screenshot-grade screens whose controls are inert; this
 * audit finds those dead controls by scanning the staged/generated source
 * so the host can request a repair turn (workbench Build) or surface the
 * evidence as a run diagnostic (main chat) instead of trusting prose.
 *
 * The scan is intentionally conservative: it only flags controls that have
 * NO plausible wiring (no handler, no form submission, no route, no
 * spread props, not disabled). Library/component-definition code that
 * forwards props via spread, and vendored design-system sources staged
 * under `proto-source/`, are never flagged.
 */

export type InteractionAuditFindingKind = 'button' | 'link' | 'input' | 'tab';

export interface InteractionAuditFinding {
  file: string;
  line: number;
  kind: InteractionAuditFindingKind;
  /** Visible label text when recoverable, trimmed to a short snippet. */
  label: string;
  reason: string;
}

export interface InteractionAuditResult {
  ok: boolean;
  deadControlCount: number;
  scannedFileCount: number;
  findings: InteractionAuditFinding[];
}

const MAX_FINDINGS = 40;
const SCANNABLE = /\.(tsx|jsx|html?|vue)$/i;
const SKIPPED_PATH = /(?:^|\/)(?:node_modules|dist|\.od-skills|proto-source)(?:\/|$)/i;

const isScannableFile = (file: string): boolean =>
  SCANNABLE.test(file) && !SKIPPED_PATH.test(file.replaceAll('\\', '/'));

interface TagSpan {
  tag: string;
  attrs: string;
  start: number;
  end: number;
  selfClosing: boolean;
}

/** Scan one opening tag starting after `<tagName`; tolerates quotes and JSX braces. */
function scanTags(content: string): TagSpan[] {
  const tags: TagSpan[] = [];
  const tagRe = /<([A-Za-z][A-Za-z0-9._-]*)/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(content)) !== null) {
    const tag = (match[1] ?? '').toLowerCase();
    let i = tagRe.lastIndex;
    let quote: string | null = null;
    let braceDepth = 0;
    let end = -1;
    while (i < content.length) {
      const ch = content[i];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
      } else if (ch === '{') {
        braceDepth += 1;
      } else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
      } else if (ch === '>' && braceDepth === 0) {
        end = i;
        break;
      }
      i += 1;
    }
    if (end < 0) break;
    const attrs = content.slice(tagRe.lastIndex, end);
    tags.push({
      tag,
      attrs,
      start: match.index,
      end,
      selfClosing: /\/\s*$/.test(attrs),
    });
    tagRe.lastIndex = end + 1;
  }
  return tags;
}

function lineAt(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content[i] === '\n') line += 1;
  }
  return line;
}

function innerLabel(content: string, tag: TagSpan): string {
  if (tag.selfClosing) return '';
  const rest = content.slice(tag.end + 1, tag.end + 241);
  const close = rest.indexOf('<');
  const text = (close >= 0 ? rest.slice(0, close) : rest)
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.slice(0, 48);
}

function formRanges(content: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const re = /<form\b[\s\S]*?<\/form\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

const hasAttr = (attrs: string, name: string): boolean =>
  new RegExp(`(?:^|\\s)${name}(?:\\s*=|\\s|>|$)`).test(attrs) || new RegExp(`\\b${name}\\s*=`).test(attrs);

const hasSpread = (attrs: string): boolean => /\{\s*\.\.\./.test(attrs);
const hasHandler = (attrs: string): boolean =>
  /\b(onClick|onPress|onMouseDown|onTouchStart|onChange|onInput|onKeyDown|onKeyUp|onclick|onchange|oninput)\s*=/.test(attrs);
const hasRoute = (attrs: string): boolean => /\bdata-(route|od-[\w-]*route|screen)[\w-]*\s*=/i.test(attrs);

function stringAttr(attrs: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return match ? (match[1] ?? match[2] ?? '') : undefined;
}

function navigationTargetBasename(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.startsWith('#')) return null;
  if (/^(mailto:|tel:|sms:|javascript:|data:|blob:)/i.test(value)) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return null; // absolute external URL
  const clean = value.split('?')[0]?.split('#')[0] ?? '';
  const segment = clean.split('/').pop() ?? '';
  if (!segment || segment.includes('${') || !/\.[a-z0-9]{1,8}$/i.test(segment)) return null;
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function auditNavigationTargets(
  file: string,
  content: string,
  knownBasenames: ReadonlySet<string>,
  findings: InteractionAuditFinding[],
): void {
  const seen = new Set<string>();
  const check = (raw: string, index: number) => {
    const basename = navigationTargetBasename(raw);
    if (!basename || knownBasenames.has(basename)) return;
    const key = `${index}:${basename}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({
      file,
      line: lineAt(content, index),
      kind: 'link',
      label: basename,
      reason: `navigation target not found in project: ${basename}`,
    });
  };
  const attrRe = /\b(?:href|data-route|action)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(content)) !== null) {
    check(m[1] ?? m[2] ?? '', m.index);
    if (findings.length >= MAX_FINDINGS) return;
  }
  const locRe = /\blocation\s*(?:\.\s*(?:assign|replace)\s*\(|\.\s*href\s*=)\s*(?:'([^']*)'|"([^"]*)")/g;
  while ((m = locRe.exec(content)) !== null) {
    check(m[1] ?? m[2] ?? '', m.index);
    if (findings.length >= MAX_FINDINGS) return;
  }
}

function auditFile(
  file: string,
  content: string,
  findings: InteractionAuditFinding[],
  knownBasenames?: ReadonlySet<string>,
): void {
  const forms = formRanges(content);
  const inForm = (index: number) => forms.some(([a, b]) => index >= a && index < b);
  for (const span of scanTags(content)) {
    if (findings.length >= MAX_FINDINGS) return;
    const { tag, attrs } = span;
    const push = (kind: InteractionAuditFindingKind, reason: string) => {
      findings.push({
        file,
        line: lineAt(content, span.start),
        kind,
        label: innerLabel(content, span),
        reason,
      });
    };

    const isTab = /\brole\s*=\s*(?:"tab"|'tab'|\{\s*["']tab["']\s*\})/.test(attrs);
    if (isTab && tag !== 'button' && tag !== 'a') {
      if (!hasHandler(attrs) && !hasSpread(attrs)) {
        push('tab', 'tab element has no click handler');
      }
      continue;
    }

    if (tag === 'button') {
      const type = (stringAttr(attrs, 'type') ?? '').toLowerCase();
      // A plain <button> inside a <form> defaults to type="submit"; only an
      // explicit type="button" opts out of native form submission.
      const submits = type !== 'button' && inForm(span.start);
      if (
        hasHandler(attrs) || hasSpread(attrs) || hasRoute(attrs) || submits
        || /\bformAction\s*=/.test(attrs) || /\bdisabled\b/.test(attrs)
      ) continue;
      push('button', 'button has no click handler, route, or form submit');
      continue;
    }

    if (tag === 'a') {
      if (hasRoute(attrs) || hasSpread(attrs)) continue;
      if (/\bhref\s*=\s*\{/.test(attrs)) continue;
      const href = stringAttr(attrs, 'href');
      if (href === undefined) {
        push('link', 'link has no href');
      } else if (href.trim() === '' || href.trim() === '#' || /^javascript:/i.test(href.trim())) {
        push('link', 'link href is a placeholder');
      }
      continue;
    }

    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const type = (stringAttr(attrs, 'type') ?? '').toLowerCase();
      if (type === 'hidden') continue;
      if (hasSpread(attrs) || hasRoute(attrs)) continue;
      const lines: Array<[boolean, string]> = [
        [hasHandler(attrs), ''],
        [/\breadOnly\b/i.test(attrs), ''],
        [inForm(span.start), ''],
      ];
      if (lines.some(([ok]) => ok)) continue;
      if (/\bvalue\s*=/.test(attrs) && /\bdefaultValue\s*=/.test(attrs) === false) {
        push('input', 'controlled field has a value but no change handler');
      } else {
        push('input', 'field has no change handler, form, or route');
      }
    }
  }
  if (knownBasenames && findings.length < MAX_FINDINGS) {
    auditNavigationTargets(file, content, knownBasenames, findings);
  }
}

/** Audit an in-memory file map (path -> content), e.g. a staged workbench workspace. */
export function auditInteractionFiles(
  files: Record<string, string>,
  options: { knownFiles?: Iterable<string> } = {},
): InteractionAuditResult {
  const knownBasenames = new Set<string>();
  for (const known of options.knownFiles ?? Object.keys(files)) {
    const base = known.replaceAll('\\', '/').split('/').pop();
    if (base) knownBasenames.add(base);
  }
  const checkTargets = options.knownFiles !== undefined;
  const findings: InteractionAuditFinding[] = [];
  let scannedFileCount = 0;
  for (const [file, content] of Object.entries(files)) {
    if (!isScannableFile(file)) continue;
    scannedFileCount += 1;
    auditFile(file, content, findings, checkTargets ? knownBasenames : undefined);
    if (findings.length >= MAX_FINDINGS) break;
  }
  return {
    ok: findings.length === 0,
    deadControlCount: findings.length,
    scannedFileCount,
    findings,
  };
}

/** Collect file basenames under a project root (names only, capped) for target checks. */
async function collectProjectBasenames(root: string): Promise<string[]> {
  const names: string[] = [];
  const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  while (queue.length > 0 && names.length < 4000) {
    const { dir, depth } = queue.shift()!;
    let entries: Array<{ name: string; isDirectory(): boolean }> = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (depth < 4 && !SKIPPED_PATH.test(`/${entry.name}/`) && entry.name !== '.git') {
          queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
        }
      } else {
        names.push(entry.name);
      }
    }
  }
  return names;
}

/** Audit specific project files on disk; paths outside `projectRoot` are skipped. */
export async function auditInteractionProjectFiles(
  projectRoot: string,
  candidates: Iterable<string>,
): Promise<InteractionAuditResult> {
  const files: Record<string, string> = {};
  const root = path.resolve(projectRoot);
  for (const candidate of candidates) {
    const resolved = path.isAbsolute(candidate) ? path.resolve(candidate) : path.resolve(root, candidate);
    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) continue;
    const rel = path.relative(root, resolved).replaceAll(path.sep, '/');
    if (!isScannableFile(rel) || files[rel] !== undefined) continue;
    try {
      files[rel] = await fs.readFile(resolved, 'utf8');
    } catch {
      // Missing or unreadable candidates are not interaction findings.
    }
  }
  const knownFiles = await collectProjectBasenames(root).catch(() => Object.keys(files));
  return auditInteractionFiles(files, { knownFiles });
}

/** One-line-per-finding summary for a repair prompt. */
export function formatInteractionFindings(result: InteractionAuditResult, max = 25): string {
  return result.findings
    .slice(0, max)
    .map((f) => `- ${f.file}:${f.line} <${f.kind}>${f.label ? ` "${f.label}"` : ''} — ${f.reason}`)
    .join('\n');
}
