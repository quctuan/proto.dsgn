import type { WorkbenchPageSnapshot } from '@open-design/contracts';

export interface DiscoveredVirtualScreen {
  /** Stable screen identifier (e.g. 'orders-list', 'create-order'). */
  id: string;
  /** Backing source file (e.g. 'src/App.tsx'). */
  file: string;
  /** Human-readable display label (e.g. 'Danh sách đơn hàng'). */
  label: string;
  /** Optional route/screen state value injected when rendering this screen. */
  virtualScreen: string;
}

const BOOTSTRAP_ENTRY_RE = /(?:^|\/)main\.[jt]sx?$/i;
const REACT_FILE_RE = /\.[jt]sx$/i;

/**
 * React bootstrap entry files (`src/main.tsx`, `main.tsx`) only mount `<App />`
 * into `#root` and are never standalone design screens when another React screen
 * file exists alongside them.
 */
export function isBootstrapEntryFile(file: string): boolean {
  return BOOTSTRAP_ENTRY_RE.test(file);
}

interface RawFlowStep {
  id?: unknown;
  label?: unknown;
  kind?: unknown;
  screenId?: unknown;
  candidates?: unknown;
}

function readFlowSteps(snapshot: WorkbenchPageSnapshot | undefined): RawFlowStep[] {
  if (!snapshot) return [];
  const fromDoc = (doc: unknown): RawFlowStep[] => {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return [];
    const steps = (doc as { steps?: unknown }).steps;
    return Array.isArray(steps) ? (steps as RawFlowStep[]) : [];
  };

  const flowSteps = fromDoc(snapshot.flow);
  if (flowSteps.length > 0) return flowSteps;

  const rawJson = snapshot.files?.['user-flow.json'];
  if (typeof rawJson === 'string' && rawJson.trim()) {
    try {
      return fromDoc(JSON.parse(rawJson));
    } catch {
      return [];
    }
  }
  return [];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function humanizeScreenId(id: string): string {
  const cleaned = id
    .replace(/^[#/]+/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!cleaned) return id;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function sourceContainsLiteral(source: string, value: string): boolean {
  if (!value) return false;
  const escaped = escapeRegExp(value);
  return new RegExp(`(['"\`])${escaped}\\1`).test(source);
}

/**
 * Static extraction of union-typed or state-branched screen IDs from a React
 * SPA entry file (e.g. `type ScreenId = 'a' | 'b'; const [screen, setScreen] = useState<ScreenId>('a')`).
 */
export function extractReactScreenIdsFromSource(source: string): string[] {
  if (!source) return [];

  // 1. Find `useState<TypeName>('initial')` where TypeName is a string literal union
  const typedStateMatch = source.match(
    /(?:React\.)?useState\s*<\s*([A-Za-z_$][\w$]*)\s*>\s*\(\s*['"`]([^'"`\n]+)['"`]\s*\)/,
  );
  if (typedStateMatch) {
    const [, typeName, initialId] = typedStateMatch;
    if (typeName && initialId) {
      const unionRe = new RegExp(
        `(?:export\\s+)?type\\s+${escapeRegExp(typeName)}\\s*=\\s*([^;\\n]+(?:\\n\\s*\\|[^;\\n]+)*)`,
      );
      const unionMatch = source.match(unionRe);
      if (unionMatch?.[1]) {
        const ids = Array.from(unionMatch[1].matchAll(/['"`]([^'"`\n]+)['"`]/g))
          .map(match => match[1]!)
          .filter(Boolean);
        if (ids.length >= 2 && ids.includes(initialId)) {
          return Array.from(new Set(ids));
        }
      }
    }
  }

  // 2. Find `const [screen/view/page/step/route, set...] = useState('initial')`
  //    and collect string literals compared against that variable (`var === '...'` or `case '...':`).
  const stateVarMatch = source.match(
    /const\s*\[\s*(screen|view|page|route|step|currentScreen|activeScreen|activeView|activePage)\s*,\s*set[A-Za-z0-9_$]*\s*\]\s*=\s*(?:React\.)?useState(?:<[^>]+>)?\s*\(\s*['"`]([^'"`\n]+)['"`]\s*\)/,
  );
  if (stateVarMatch) {
    const [, varName, initialId] = stateVarMatch;
    if (varName && initialId) {
      const found = new Set<string>([initialId]);
      const cmpRe = new RegExp(`\\b${escapeRegExp(varName)}\\s*===\\s*['"\`]([^'"\`\\n]+)['"\`]`, 'g');
      for (const match of source.matchAll(cmpRe)) {
        if (match[1]) found.add(match[1]);
      }
      const switchRe = new RegExp(`switch\\s*\\(\\s*${escapeRegExp(varName)}\\s*\\)\\s*\\{([\\s\\S]{0,6000})\\}`);
      const switchMatch = source.match(switchRe);
      if (switchMatch?.[1]) {
        for (const match of switchMatch[1].matchAll(/case\s+['"`]([^'"`\n]+)['"`]\s*:/g)) {
          if (match[1]) found.add(match[1]);
        }
      }
      if (found.size >= 2) {
        return Array.from(found);
      }
    }
  }

  return [];
}

/**
 * Expand a single React SPA entry file (e.g. `src/App.tsx`) into its individual
 * virtual screens using both `user-flow.json` / `snapshot.flow` and static
 * source inspection, so Preview, Frames, Screens, and User Flow stay unified.
 */
export function discoverReactVirtualScreens(
  snapshot: WorkbenchPageSnapshot | undefined,
  reactFile: string,
): DiscoveredVirtualScreen[] {
  if (!snapshot || !REACT_FILE_RE.test(reactFile)) return [];
  const source = snapshot.files?.[reactFile];
  if (typeof source !== 'string' || !source.trim()) return [];

  const sourceIds = extractReactScreenIdsFromSource(source);
  const flowSteps = readFlowSteps(snapshot);
  const result: DiscoveredVirtualScreen[] = [];
  const seen = new Set<string>();

  for (const step of flowSteps) {
    if (step.kind !== 'screen') continue;
    const id = typeof step.id === 'string' ? step.id.trim() : '';
    if (!id || seen.has(id)) continue;
    const label = typeof step.label === 'string' && step.label.trim() ? step.label.trim() : humanizeScreenId(id);
    const stepFile = typeof step.screenId === 'string' ? step.screenId : '';
    const candidates = Array.isArray(step.candidates)
      ? step.candidates.filter((item): item is string => typeof item === 'string')
      : [];
    const referencesReactFile = stepFile === reactFile
      || candidates.includes(reactFile)
      || stepFile === id;
    const matchesSource = sourceIds.includes(id) || sourceContainsLiteral(source, id);
    if (referencesReactFile && matchesSource) {
      seen.add(id);
      result.push({ id, file: reactFile, label, virtualScreen: id });
    }
  }

  for (const id of sourceIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      file: reactFile,
      label: humanizeScreenId(id),
      virtualScreen: id,
    });
  }

  // Only expand when there are at least 2 distinct screens (or 1 explicitly named flow screen).
  if (result.length >= 2) return result;
  return [];
}

/**
 * Builds a replacement for the initial-value literal that keeps every
 * subsequent character at its original offset.
 *
 * The bundled preview is instrumented with `data-oid="<file>:<start>:<end>"`
 * attributes computed from THIS transformed source, while Edit/Inspect
 * resolve those oids against the original source with exact offset matching
 * (`inspectJsxNode`). A plain literal swap shifts all following offsets by
 * the length difference, so picking any element on a virtual screen whose id
 * is longer/shorter than the initial id silently finds no node. Padding the
 * replacement to the original literal length (or, when the target id does
 * not fit, referencing an identifier of exactly that length declared at the
 * end of the file, which shifts nothing) preserves the invariant.
 */
function offsetPreservingReplacement(
  source: string,
  targetScreenId: string,
  originalLiteralLength: number,
): { replacement: string; declaration: string } {
  const literal = JSON.stringify(targetScreenId);
  if (literal.length <= originalLiteralLength) {
    return { replacement: literal.padEnd(originalLiteralLength), declaration: '' };
  }
  for (let salt = 0; salt < 10000; salt++) {
    const tail = salt === 0 ? 'odInit' : `od${salt.toString(36)}`;
    const name = ('_' + tail).padEnd(originalLiteralLength, '_').slice(0, originalLiteralLength);
    if (name.length !== originalLiteralLength) continue;
    if (new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(source)) continue;
    return { replacement: name, declaration: `\nconst ${name} = ${literal};\n` };
  }
  // No collision-free identifier of the required length; fall back to the
  // plain literal (pre-existing behaviour, offsets after it shift).
  return { replacement: literal, declaration: '' };
}

/**
 * Non-destructively rewrites ONLY the initial screen-state `useState(...)`
 * literal in an in-memory copy of a React entry file so the preview/thumbnail
 * boots directly into `targetScreenId`.
 */
export function applyReactInitialScreen(
  source: string,
  targetScreenId: string | undefined,
  knownScreenIds?: readonly string[],
): string {
  if (!source || !targetScreenId) return source;
  const known = knownScreenIds && knownScreenIds.length > 0 ? new Set(knownScreenIds) : null;
  let declaration = '';

  // Pass 1: Match `const [screenVar, set...] = useState<...>('initial')`
  const stateDeclRe = /(const\s*\[\s*([A-Za-z_$][\w$]*)\s*,\s*set[A-Za-z0-9_$]*\s*\]\s*=\s*(?:React\.)?useState(?:<[^>]+>)?\s*\(\s*)(['"`])([^'"`\n]+)\3(\s*\))/g;
  let replaced = false;
  const next = source.replace(stateDeclRe, (full, prefix: string, varName: string, quote: string, initialVal: string, suffix: string) => {
    if (replaced) return full;
    const matchesKnown = known ? known.has(initialVal) : false;
    const matchesVarName = /^(?:screen|view|page|route|step|currentScreen|activeScreen|activeView|activePage)$/i.test(varName);
    if (!matchesKnown && !matchesVarName) return full;
    replaced = true;
    const built = offsetPreservingReplacement(source, targetScreenId, quote.length + initialVal.length + quote.length);
    declaration = built.declaration;
    return `${prefix}${built.replacement}${suffix}`;
  });
  if (replaced) return next + declaration;

  // Pass 2: Fallback to any `useState<...>('knownId')` when known IDs are supplied
  if (known) {
    const anyUseStateRe = /((?:React\.)?useState(?:<[^>]+>)?\s*\(\s*)(['"`])([^'"`\n]+)\2(\s*\))/g;
    const fallback = source.replace(anyUseStateRe, (full, prefix: string, quote: string, initialVal: string, suffix: string) => {
      if (replaced || !known.has(initialVal)) return full;
      replaced = true;
      const built = offsetPreservingReplacement(source, targetScreenId, quote.length + initialVal.length + quote.length);
      declaration = built.declaration;
      return `${prefix}${built.replacement}${suffix}`;
    });
    if (replaced) return fallback + declaration;
  }

  return source;
}
