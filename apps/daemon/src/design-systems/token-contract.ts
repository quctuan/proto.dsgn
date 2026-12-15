import {
  TOKEN_SCHEMA,
  type TokenLayer,
  type TokenSpec,
} from '@open-design/contracts/design-systems/token-schema';

export type DesignTokenEvidenceConfidence = 'high' | 'medium' | 'low' | 'fallback' | 'alias';

export type SourceDesignToken = {
  name: string;
  value: string;
  source: string;
  line?: number;
  usage?: string[];
};

export type DesignTokenBinding = {
  name: string;
  layer: TokenLayer;
  value: string;
  confidence: DesignTokenEvidenceConfidence;
  reason: string;
  sources: string[];
  sourceName?: string;
};

export type DesignTokenContractReport = {
  schemaVersion: 1;
  contract: 'TOKEN_SCHEMA';
  generatedAt: string;
  summary: {
    totalTokens: number;
    declaredTokens: number;
    sourceBackedTokens: number;
    sourceBackedA1: number;
    requiredA1: number;
    fallbackTokens: number;
    aliasTokens: number;
    score: number;
    grade: 'excellent' | 'usable' | 'needs-review' | 'needs-rebuild';
    recommendRebuild: boolean;
  };
  layers: Record<TokenLayer, {
    total: number;
    sourceBacked: number;
    fallback: number;
    alias: number;
  }>;
  selfCheck: {
    ok: boolean;
    errors: string[];
    warnings: string[];
  };
  tokens: DesignTokenBinding[];
};

export type DesignTokenContract = {
  bindings: DesignTokenBinding[];
  report: DesignTokenContractReport;
  tokensCss: string;
};

type TokenDefaults = Record<string, string>;

type RoleHint = {
  needles: string[];
  validator?: (value: string) => boolean;
  fallback?: string;
  /** Trailing tone segment bonus, best first (e.g. white > light). */
  preferredTail?: readonly string[];
  /** Trailing tone segments that rarely mean the schema role (e.g. strong/disabled). */
  avoidTail?: readonly string[];
  /** Namespace head segment bonus (content-… text, bg-… surfaces, border-… edges). */
  preferredHead?: readonly string[];
  /** Tone segment (second segment) that disqualifies the candidate for this role. */
  avoidTone?: readonly string[];
};

const DEFAULT_BODY_FONT =
  'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const DEFAULT_MONO_FONT =
  'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Monaco, Consolas, monospace';

const DEFAULT_TOKEN_VALUES: TokenDefaults = {
  '--bg': '#f8fafc',
  '--surface': '#ffffff',
  '--fg': '#111827',
  '--muted': '#6b7280',
  '--border': '#d1d5db',
  '--accent': '#2563eb',
  '--font-display': DEFAULT_BODY_FONT,
  '--font-body': DEFAULT_BODY_FONT,
  '--text-xs': '0.75rem',
  '--text-sm': '0.875rem',
  '--text-base': '1rem',
  '--text-lg': '1.125rem',
  '--text-xl': '1.375rem',
  '--text-2xl': '1.75rem',
  '--text-3xl': '2.25rem',
  '--text-4xl': '3rem',
  '--leading-body': '1.55',
  '--leading-tight': '1.15',
  '--tracking-display': '0',
  '--section-y-desktop': '96px',
  '--section-y-tablet': '68px',
  '--section-y-phone': '48px',
  '--container-max': '1120px',
  '--container-gutter-desktop': '32px',
  '--container-gutter-tablet': '24px',
  '--container-gutter-phone': '16px',
};

const ROLE_HINTS: Partial<Record<string, RoleHint>> = {
  // Figma-exported token sets are usually namespaced as {head}-{tone}-{state}
  // e.g. --bg-brand-light, --content-neutral-strong, --border-neutral-medium.
  // The head decides the role family; the tail decides the tier. Hints below
  // say both explicitly so e.g. --bg never binds a brand tint and --accent
  // only binds the brand-default tone from the content/bg/border families.
  '--bg': {
    needles: ['background', 'bg'],
    validator: isColorValue,
    preferredHead: ['bg', 'background'],
    preferredTail: ['white', 'light', 'default'],
    avoidTail: ['strong', 'contrast'],
  },
  '--surface': {
    needles: ['surface', 'card', 'popover', 'panel'],
    validator: isColorValue,
    preferredTail: ['white', 'default', 'light'],
    avoidTail: ['strong', 'contrast'],
  },
  '--surface-warm': { needles: ['surface-warm', 'secondary', 'subtle'], validator: isColorValue },
  '--fg': {
    needles: ['foreground', 'text', 'fg', 'content'],
    validator: isColorValue,
    preferredHead: ['content', 'text', 'fg', 'foreground'],
    preferredTail: ['strong', 'default'],
    avoidTail: ['white', 'light', 'medium', 'placeholder', 'disabled'],
    avoidTone: ['brand', 'danger', 'warning', 'success', 'error'],
  },
  '--fg-2': {
    needles: ['text-secondary', 'secondary-foreground', 'secondary-fg', 'fg-2'],
    validator: isColorValue,
    preferredHead: ['content'],
    preferredTail: ['medium'],
    avoidTone: ['brand', 'danger', 'warning', 'success', 'error'],
  },
  '--muted': {
    needles: ['muted', 'placeholder', 'subtext', 'content'],
    validator: isColorValue,
    preferredHead: ['content'],
    preferredTail: ['medium', 'light', 'placeholder'],
    avoidTone: ['brand', 'danger', 'warning', 'success', 'error'],
  },
  '--meta': {
    needles: ['meta', 'caption', 'tertiary', 'content'],
    validator: isColorValue,
    preferredHead: ['content'],
    preferredTail: ['light'],
    avoidTone: ['brand', 'danger', 'warning', 'success', 'error'],
  },
  '--border': {
    needles: ['border'],
    validator: isColorValue,
    preferredHead: ['border'],
    preferredTail: ['medium', 'default'],
    avoidTail: ['strong', 'brand', 'danger', 'warning', 'success', 'white'],
  },
  '--border-soft': {
    needles: ['border-soft', 'border-subtle', 'separator'],
    validator: isColorValue,
    preferredHead: ['border'],
    preferredTail: ['light'],
  },
  '--accent': {
    needles: ['accent', 'primary', 'brand'],
    validator: isColorValue,
    preferredHead: ['content', 'bg'],
    preferredTail: ['default'],
    avoidTail: ['light', 'medium', 'strong', 'high-contrast'],
  },
  '--accent-on': { needles: ['accent-on', 'primary-foreground', 'accent-foreground', 'on-primary'], validator: isColorValue },
  '--success': {
    needles: ['success', 'positive'],
    validator: isColorValue,
    preferredHead: ['content', 'bg'],
    preferredTail: ['default'],
    avoidTail: ['light', 'medium', 'strong', 'high-contrast'],
  },
  '--warn': {
    needles: ['warning', 'warn'],
    validator: isColorValue,
    preferredHead: ['content', 'bg'],
    preferredTail: ['default'],
    avoidTail: ['light', 'medium', 'strong', 'high-contrast'],
  },
  '--danger': {
    needles: ['danger', 'error', 'destructive'],
    validator: isColorValue,
    preferredHead: ['content', 'bg'],
    preferredTail: ['default'],
    avoidTail: ['light', 'medium', 'strong', 'high-contrast'],
  },
  '--font-display': { needles: ['font-display', 'font-heading', 'font-title', 'font-sans', 'font-family'], validator: isFontValue },
  '--font-body': { needles: ['font-body', 'font-sans', 'font-family', 'font'], validator: isFontValue },
  '--font-mono': { needles: ['font-mono', 'font-code', 'font-monospace'], validator: isFontValue },
  '--text-xs': {
    needles: ['font-size-xxs', 'font-size-xs', 'text-xs'],
    validator: isLengthLike,
    preferredTail: ['xs'],
    avoidTail: ['md', 'lg', 'xl', '2xl', '3xl', '4xl'],
  },
  '--text-sm': {
    needles: ['font-size-sm', 'text-sm'],
    validator: isLengthLike,
    preferredTail: ['sm'],
    avoidTail: ['md', 'lg', 'xl', '2xl', '3xl', '4xl'],
  },
  '--text-base': {
    needles: ['font-size-md', 'font-size-base', 'text-base'],
    validator: isLengthLike,
    avoidTail: ['xs', 'sm', '2xl', '3xl', '4xl'],
  },
  '--text-lg': {
    needles: ['font-size-lg', 'text-lg'],
    validator: isLengthLike,
    preferredTail: ['lg'],
    avoidTail: ['md', 'xl', '2xl', '3xl', '4xl'],
  },
  '--text-xl': {
    needles: ['font-size-xl', 'text-xl'],
    validator: isLengthLike,
    preferredTail: ['xl'],
    avoidTail: ['2xl', '3xl', '4xl', 'md', 'lg'],
  },
  '--text-2xl': {
    needles: ['font-size-2xl', 'text-2xl'],
    validator: isLengthLike,
    preferredTail: ['2xl'],
    avoidTail: ['3xl', '4xl', 'xl'],
  },
  '--text-3xl': {
    needles: ['font-size-3xl', 'text-3xl'],
    validator: isLengthLike,
    preferredTail: ['3xl'],
    avoidTail: ['4xl', '2xl'],
  },
  '--text-4xl': {
    needles: ['font-size-4xl', 'text-4xl'],
    validator: isLengthLike,
    preferredTail: ['4xl'],
    avoidTail: ['3xl', '2xl'],
  },
  '--radius-sm': {
    needles: ['radius-sm', 'radius-small', 'radius-8x', 'radius-6x', 'radius-4x', 'radius-2x'],
    validator: isLengthLike,
    preferredTail: ['8x', '6x', '4x'],
    avoidTail: ['12x', '16x', '20x', '24x', '32x', 'full'],
  },
  '--leading-body': {
    needles: ['font-line-height-md', 'line-height-md', 'leading-md'],
    validator: isNumberLike,
  },
  '--leading-tight': {
    needles: ['font-line-height-sm', 'line-height-sm', 'leading-sm', 'font-line-height-xs'],
    validator: isNumberLike,
  },
  '--section-y-desktop': { needles: ['spacing-96x', 'section-y-desktop'], validator: isLengthLike },
  '--section-y-phone': { needles: ['spacing-48x', 'section-y-phone'], validator: isLengthLike },
  '--radius-md': {
    needles: ['radius-md', 'radius-card', 'radius'],
    validator: isLengthLike,
    preferredTail: ['10x', '12x', 'md'],
    avoidTail: ['full', '16x', '20x', '24x', '32x'],
  },
  '--radius-lg': {
    needles: ['radius-lg', 'radius-xl', 'radius-panel', 'radius-16x'],
    validator: isLengthLike,
    preferredTail: ['16x', 'lg', 'xl'],
    avoidTail: ['full', '20x', '24x', '32x'],
  },
  '--radius-pill': {
    needles: ['radius-pill', 'radius-full'],
    validator: isLengthLike,
    preferredTail: ['full', 'pill'],
  },
  '--elev-flat': { needles: ['elev-flat', 'shadow-none'], validator: isShadowValue },
  '--elev-ring': { needles: ['elev-ring', 'ring'], validator: isShadowValue },
  '--elev-raised': { needles: ['elev-raised', 'shadow', 'elevation'], validator: isShadowValue },
  '--focus-ring': { needles: ['focus-ring', 'focus'], validator: isShadowValue },
  '--motion-fast': { needles: ['motion-fast', 'duration-fast'], validator: isDurationValue },
  '--motion-base': { needles: ['motion-base', 'duration-base', 'duration'], validator: isDurationValue },
  '--ease-standard': { needles: ['ease-standard', 'ease', 'easing'], validator: isEasingValue },
  '--container-max': { needles: ['container-max', 'container'], validator: isLengthLike },
  '--container-gutter-desktop': { needles: ['container-gutter-desktop', 'gutter-desktop'], validator: isLengthLike },
  '--container-gutter-tablet': { needles: ['container-gutter-tablet', 'gutter-tablet'], validator: isLengthLike },
  '--container-gutter-phone': { needles: ['container-gutter-phone', 'gutter-phone'], validator: isLengthLike },
};

const SCHEMA_NAMES = new Set(TOKEN_SCHEMA.map((spec) => spec.name));

export function buildDesignTokenContract(input: {
  sourceTokens: SourceDesignToken[];
  generatedAt?: Date;
}): DesignTokenContract {
  const generatedAt = (input.generatedAt ?? new Date()).toISOString();
  const sourceTokens = input.sourceTokens.map((token) => ({
    ...token,
    name: token.name.trim(),
    value: token.value.trim(),
  }));
  const assignments = assignCandidates(TOKEN_SCHEMA, sourceTokens);
  const assignedByToken = new Map<string, Set<string>>();
  for (const [specName, token] of assignments) {
    const owners = assignedByToken.get(token.name) ?? new Set<string>();
    owners.add(specName);
    assignedByToken.set(token.name, owners);
  }
  const bindings = TOKEN_SCHEMA.map((spec) => bindSchemaToken(spec, sourceTokens, assignments.get(spec.name), assignedByToken));
  const tokensCss = renderDesignTokenContractCss(bindings);
  const selfCheck = validateDesignTokenOutputs({ tokensCss });
  const report = buildReport(bindings, generatedAt, selfCheck);
  return { bindings, report, tokensCss };
}

export function renderDesignTokenContractCss(bindings: readonly DesignTokenBinding[]): string {
  const lines = [
    ':root {',
    '  /* OD TOKEN_SCHEMA contract. Evidence lives in source/token-contract.report.json. */',
  ];
  for (const binding of bindings) {
    lines.push(`  ${binding.name}: ${binding.value};`);
  }
  lines.push('}', '');
  return lines.join('\n');
}

export function validateDesignTokenOutputs(input: {
  tokensCss: string;
  fixtureHtml?: string;
}): DesignTokenContractReport['selfCheck'] {
  const errors: string[] = [];
  const warnings: string[] = [];
  const declarations = parseTokenDeclarations(input.tokensCss);
  const declaredNames = new Set(declarations.keys());

  for (const spec of TOKEN_SCHEMA) {
    if (!declaredNames.has(spec.name)) errors.push(`tokens.css is missing ${spec.name}`);
  }
  for (const name of declaredNames) {
    if (!SCHEMA_NAMES.has(name)) errors.push(`tokens.css declares non-schema token ${name}`);
  }
  for (const [name, value] of declarations) {
    for (const ref of extractVarReferences(value)) {
      if (!declaredNames.has(ref)) errors.push(`${name} references undeclared token ${ref}`);
    }
  }
  if (input.fixtureHtml !== undefined) {
    for (const ref of extractVarReferences(input.fixtureHtml)) {
      if (!declaredNames.has(ref)) errors.push(`components.html references undeclared token ${ref}`);
    }
  }
  const fixtureCssWithoutRoot = input.fixtureHtml?.replace(/:root(?!\[)\s*\{[\s\S]*?\}/g, '') ?? '';
  const accentUses = (fixtureCssWithoutRoot.match(/var\(--accent\)/g) ?? []).length;
  if (accentUses > 2) warnings.push(`components.html references --accent ${accentUses} times; schema lint target is <=2 visible uses`);

  return { ok: errors.length === 0, errors, warnings };
}

export function buildReportWithSelfCheck(
  report: DesignTokenContractReport,
  selfCheck: DesignTokenContractReport['selfCheck'],
): DesignTokenContractReport {
  return buildReport(report.tokens, report.generatedAt, selfCheck);
}

type ScoredCandidate = { token: SourceDesignToken; score: number };

/**
 * Score every (schema token, source token) pair once, then assign greedily
 * by descending score. Two invariants matter for real Figma token sets:
 *  - a source token backs at most one schema token, so --accent and
 *    --border can never silently share the same brand value;
 *  - head/tail segment bonuses decide tiers (--bg-brand-light is the page
 *    background, --content-brand-default is the accent), instead of an
 *    alphabetical tie-break among substring matches.
 */
function assignCandidates(
  specs: readonly TokenSpec[],
  sourceTokens: readonly SourceDesignToken[],
): Map<string, SourceDesignToken> {
  const pairs: Array<{ specName: string; candidate: ScoredCandidate; exact: boolean }> = [];
  for (const spec of specs) {
    const hint = ROLE_HINTS[spec.name];
    for (const token of sourceTokens) {
      if (!valueIsUsableForSchema(token.value)) continue;
      if (token.name === spec.name) {
        pairs.push({ specName: spec.name, candidate: { token, score: 1000 }, exact: true });
        continue;
      }
      if (!hint) continue;
      const score = scoreTokenName(token.name, hint);
      if (score <= 0) continue;
      if (hint.validator && !hint.validator(token.value)) continue;
      pairs.push({ specName: spec.name, candidate: { token, score }, exact: false });
    }
  }
  pairs.sort((a, b) => b.candidate.score - a.candidate.score
    || a.candidate.token.name.localeCompare(b.candidate.token.name)
    || a.specName.localeCompare(b.specName));
  const bySpec = new Map<string, SourceDesignToken>();
  const usedTokens = new Set<string>();
  for (const pair of pairs) {
    if (bySpec.has(pair.specName) || usedTokens.has(pair.candidate.token.name)) continue;
    bySpec.set(pair.specName, pair.candidate.token);
    usedTokens.add(pair.candidate.token.name);
  }
  return bySpec;
}

function bindSchemaToken(
  spec: TokenSpec,
  sourceTokens: readonly SourceDesignToken[],
  assigned?: SourceDesignToken,
  assignedByToken?: Map<string, Set<string>>,
): DesignTokenBinding {
  const exact = assigned?.name === spec.name ? assigned : undefined;
  if (exact !== undefined) {
    return binding(spec, exact.value, 'high', `Exact source token ${exact.name} matched TOKEN_SCHEMA.`, sourceRefs(exact), exact.name);
  }

  if (assigned !== undefined) {
    return binding(
      spec,
      assigned.value,
      'medium',
      `Mapped source token ${assigned.name} to ${spec.name} by role/name heuristic.`,
      sourceRefs(assigned),
      assigned.name,
    );
  }

  // Spacing scale: schema --space-{n} tiers are defined by their pixel
  // size (see each spec fallback: --space-2 is the 8px tier), while source
  // scales name tokens either by step (--spacing-md) or by raw pixel value
  // (--spacing-24x = 24px). Match on the pixel value so a 2px-based scale
  // cannot land on the 8px tier by numeric coincidence.
  const spaceTierPx = /^--space-\d+$/.test(spec.name)
    ? Number.parseFloat(spec.fallback ?? DEFAULT_TOKEN_VALUES[spec.name] ?? '')
    : Number.NaN;
  if (Number.isFinite(spaceTierPx)) {
    const scaled = sourceTokens.find(
      (token) => /spacing|space/.test(token.name)
        && Number.parseFloat(token.value) === spaceTierPx
        && isLengthLike(token.value)
        && valueIsUsableForSchema(token.value)
        // The greedy assignment already gave some spacing tokens to other
        // schema roles (e.g. --section-y-phone); a source token backs one
        // schema token only.
        && [...(assignedByToken?.get(token.name) ?? [])].every((owner) => owner === spec.name),
    );
    if (scaled !== undefined) {
      return binding(spec, scaled.value, 'medium', `Mapped spacing token ${scaled.name} (${spaceTierPx}px) to ${spec.name} by pixel tier.`, sourceRefs(scaled), scaled.name);
    }
  }

  if (spec.layer === 'B-slot' && spec.aliasTo !== undefined) {
    return binding(spec, spec.aliasTo, 'alias', `No richer source tier found; using schema alias ${spec.aliasTo}.`, []);
  }

  const fallback = spec.fallback ?? DEFAULT_TOKEN_VALUES[spec.name];
  if (fallback !== undefined) {
    const confidence: DesignTokenEvidenceConfidence = spec.layer === 'A2' ? 'fallback' : 'low';
    const reason =
      spec.layer === 'A2'
        ? 'No source-backed value found; using TOKEN_SCHEMA A2 fallback.'
        : 'No source-backed A1 value found; using conservative importer default.';
    return binding(spec, fallback, confidence, reason, []);
  }

  return binding(spec, 'initial', 'low', 'No source-backed value or schema fallback found.', []);
}

function scoreTokenName(name: string, hint: RoleHint): number {
  const normalized = name.toLowerCase().replace(/^--/, '');
  const segments = normalized.split('-');
  let best = 0;
  for (const needle of hint.needles) {
    const normalizedNeedle = needle.toLowerCase().replace(/^--/, '');
    if (normalized === normalizedNeedle) best = Math.max(best, 100);
    else if (normalized.endsWith(`-${normalizedNeedle}`)) best = Math.max(best, 80);
    else if (normalized.includes(normalizedNeedle)) best = Math.max(best, 40);
  }
  if (best === 0) return 0;

  const head = segments[0] ?? '';
  if (hint.preferredHead?.includes(head)) best += 30;
  else if (hint.preferredHead?.length) best -= 15;

  const tone = segments[1] ?? '';
  if (hint.avoidTone?.includes(tone)) best -= 80;

  // Tail matching works on the joined tail so multi-segment states such as
  // "high-contrast" or tone words like "brand"/"danger" compare correctly.
  const tailOf = (count: number) => segments.slice(-count).join('-');
  const tailBonus = (count: number, wanted: readonly string[] | undefined, weight: number) => {
    if (!wanted?.length) return 0;
    return wanted.includes(tailOf(count)) ? weight : 0;
  };
  for (let count = 1; count <= 3; count += 1) {
    best += tailBonus(count, hint.preferredTail, 45 - (count - 1) * 10);
  }
  // A forbidden tone anywhere in the name disqualifies the tier, not only
  // at the tail: --border-brand-default must lose to the neutral border
  // even though its last segment reads "default".
  const avoidHit = hint.avoidTail?.some(
    (avoid) => segments.includes(avoid) || tailOf(1) === avoid || tailOf(2) === avoid || tailOf(3) === avoid,
  );
  if (avoidHit) best -= 60;
  return best;
}

function buildReport(
  bindings: readonly DesignTokenBinding[],
  generatedAt: string,
  selfCheck: DesignTokenContractReport['selfCheck'],
): DesignTokenContractReport {
  const layers = Object.fromEntries(
    (['A1-identity', 'A1-structure', 'A2', 'B-slot'] satisfies TokenLayer[]).map((layer) => {
      const layerBindings = bindings.filter((binding) => binding.layer === layer);
      return [
        layer,
        {
          total: layerBindings.length,
          sourceBacked: layerBindings.filter(isSourceBacked).length,
          fallback: layerBindings.filter((binding) => binding.confidence === 'fallback' || binding.confidence === 'low').length,
          alias: layerBindings.filter((binding) => binding.confidence === 'alias').length,
        },
      ];
    }),
  ) as DesignTokenContractReport['layers'];
  const a1Bindings = bindings.filter((binding) => binding.layer === 'A1-identity' || binding.layer === 'A1-structure');
  const sourceBackedA1 = a1Bindings.filter(isSourceBacked).length;
  const fallbackTokens = bindings.filter((binding) => binding.confidence === 'fallback' || binding.confidence === 'low').length;
  const aliasTokens = bindings.filter((binding) => binding.confidence === 'alias').length;
  const a1Coverage = a1Bindings.length === 0 ? 1 : sourceBackedA1 / a1Bindings.length;
  const nonFallbackRatio = bindings.length === 0 ? 1 : 1 - fallbackTokens / bindings.length;
  const nonAliasRatio = bindings.length === 0 ? 1 : 1 - aliasTokens / bindings.length;
  const score = Math.max(0, Math.min(100, Math.round((a1Coverage * 0.7 + nonFallbackRatio * 0.2 + nonAliasRatio * 0.1) * 100)));
  const grade = score >= 80 ? 'excellent' : score >= 60 ? 'usable' : score >= 40 ? 'needs-review' : 'needs-rebuild';

  return {
    schemaVersion: 1,
    contract: 'TOKEN_SCHEMA',
    generatedAt,
    summary: {
      totalTokens: TOKEN_SCHEMA.length,
      declaredTokens: bindings.length,
      sourceBackedTokens: bindings.filter(isSourceBacked).length,
      sourceBackedA1,
      requiredA1: a1Bindings.length,
      fallbackTokens,
      aliasTokens,
      score,
      grade,
      recommendRebuild: grade === 'needs-review' || grade === 'needs-rebuild' || !selfCheck.ok,
    },
    layers,
    selfCheck,
    tokens: [...bindings],
  };
}

function binding(
  spec: TokenSpec,
  value: string,
  confidence: DesignTokenEvidenceConfidence,
  reason: string,
  sources: string[],
  sourceName?: string,
): DesignTokenBinding {
  return {
    name: spec.name,
    layer: spec.layer,
    value,
    confidence,
    reason,
    sources,
    ...(sourceName === undefined ? {} : { sourceName }),
  };
}

function sourceRefs(token: SourceDesignToken): string[] {
  const primary = token.line === undefined ? token.source : `${token.source}:${token.line}`;
  const usage = token.usage ?? [];
  return Array.from(new Set([primary, ...usage]));
}

function isSourceBacked(binding: DesignTokenBinding): boolean {
  return binding.confidence === 'high' || binding.confidence === 'medium';
}

function parseTokenDeclarations(css: string): Map<string, string> {
  const rootBody = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/:root(?!\[)\s*\{([\s\S]*?)\}/)?.[1];
  const declarations = new Map<string, string>();
  if (rootBody === undefined) return declarations;
  for (const rawDecl of rootBody.split(';')) {
    const decl = rawDecl.trim();
    if (!decl.startsWith('--')) continue;
    const colonIndex = decl.indexOf(':');
    if (colonIndex === -1) continue;
    declarations.set(decl.slice(0, colonIndex).trim(), decl.slice(colonIndex + 1).trim().replace(/\s+/g, ' '));
  }
  return declarations;
}

function extractVarReferences(value: string): string[] {
  return Array.from(value.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)).map((match) => match[1]!).filter(Boolean);
}

function valueIsUsableForSchema(value: string): boolean {
  return extractVarReferences(value).every((ref) => SCHEMA_NAMES.has(ref));
}

function isColorValue(value: string): boolean {
  return /^(#(?:[0-9a-f]{3,8})|rgb[a]?\(|hsl[a]?\(|oklch\(|color-mix\(|var\()/i.test(value.trim());
}

function isFontValue(value: string): boolean {
  return /[A-Za-z]/.test(value) && value.length <= 180;
}

function isNumberLike(value: string): boolean {
  return /^(?:\d+(?:\.\d+)?|var\()/i.test(value.trim());
}

function isLengthLike(value: string): boolean {
  return /^(?:\d+(?:\.\d+)?(?:px|rem|em|ch|vw|vh|%)|clamp\(|calc\(|var\()/i.test(value.trim());
}

function isDurationValue(value: string): boolean {
  return /^(?:\d+(?:\.\d+)?m?s|var\()/i.test(value.trim());
}

function isEasingValue(value: string): boolean {
  return /^(?:cubic-bezier\(|linear|ease(?:-in|-out|-in-out)?|var\()/i.test(value.trim());
}

function isShadowValue(value: string): boolean {
  const trimmed = value.trim();
  return trimmed === 'none' || /^(?:\d|0\s|var\(|color-mix\()/i.test(trimmed) || trimmed.includes(' ');
}
