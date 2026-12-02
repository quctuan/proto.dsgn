export const USER_FLOW_FILE = 'user-flow.json';

export interface FlowScreen { id: string; label: string; width: number; height: number }
export interface FlowStep {
  id: string;
  label: string;
  hint: string;
  kind: 'screen' | 'business';
  screenId: string | null;
  candidates: string[];
  position: { x: number; y: number };
  manual?: { label?: boolean; screen?: boolean };
}
export interface FlowBranch {
  id: string;
  source: string;
  target: string;
  label: string;
  manual?: boolean;
  labelEdited?: boolean;
}
export interface UserFlow {
  version: 1;
  spec: string;
  steps: FlowStep[];
  branches: FlowBranch[];
  removedBranches: string[];
  viewport?: { x: number; y: number; zoom: number };
}
export const emptyFlow: UserFlow = { version: 1, spec: '', steps: [], branches: [], removedBranches: [] };

const normalize = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const slug = (text: string) => normalize(text).replaceAll(' ', '-');

export function screenLabel(path: string) {
  return path.split('/').at(-1)!.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ')
    .replace(/^\p{L}/u, character => character.toUpperCase());
}

function matchScreens(hint: string, screens: FlowScreen[]) {
  const exactPath = screens.filter(screen => screen.id.toLowerCase() === hint.toLowerCase());
  if (exactPath.length) return exactPath.map(screen => screen.id);
  if (hint.includes('/') || /\.html?$/i.test(hint)) return [];
  const name = normalize(screenLabel(hint));
  const exactName = screens.filter(screen => normalize(screen.label) === name);
  if (exactName.length) return exactName.map(screen => screen.id);
  const words = name.split(' ').filter(word => word.length > 1);
  return words.length ? screens.filter(screen => {
    const available = normalize(screen.label).split(' ');
    return words.every(word => available.includes(word));
  }).map(screen => screen.id) : [];
}

/** Parse headings or numbered steps and explicit PO decisions, without inferring an unstated branch. */
export function proposeFlow(spec: string, screens: FlowScreen[], previous: UserFlow = emptyFlow): UserFlow {
  type SpecStep = { id: string; label: string; hint?: string; business?: boolean };
  const definitions = new Map<string, SpecStep>();
  const links: { from: string; to: string; label: string }[] = [];
  const edgeSyntax = /(?:->|→)/;
  let current: SpecStep | undefined;

  function define(value: string) {
    const clean = value.trim().replace(/\*\*|\x60/g, '');
    const key = /\s*\{#([\w-]+)\}\s*$/.exec(clean);
    const label = (key ? clean.slice(0, key.index) : clean).trim();
    const id = key?.[1] ?? slug(label);
    if (!id) return undefined;
    const existing = definitions.get(id);
    if (existing) return existing;
    const step: SpecStep = { id, label };
    definitions.set(id, step);
    return step;
  }

  for (const raw of spec.split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-*]\s+/, '');
    if (!line || /^#\s/.test(line)) continue;
    if (edgeSyntax.test(line)) {
      const [left = '', tail = ''] = line.split(edgeSyntax, 2);
      const [to = '', ...condition] = tail.split(/\s+:\s+/);
      const contextual = /^on\s+/i.test(left.trim()) ? current : undefined;
      links.push({ from: contextual?.id ?? left.trim(), to: to.trim(), label: condition.join(' : ').trim() || (contextual ? left.trim().replace(/^on\s+/i, '') : 'Continue') });
      continue;
    }
    const heading = /^(?:#{2,6}\s+|\d+[.)]\s+)(.+)$/.exec(line);
    if (heading?.[1]) { current = define(heading[1]); continue; }
    const screen = /^screen\s*:\s*(.+)$/i.exec(line);
    if (current && screen?.[1]) { current.hint = screen[1].replace(/\x60/g, '').trim(); continue; }
    if (current && /^type\s*:\s*(business|decision|process)\s*$/i.test(line)) current.business = true;
  }

  function findOrDefine(value: string) {
    const key = value.replace(/^#/, '');
    return definitions.get(key) ?? [...definitions.values()].find(step => normalize(step.label) === normalize(value)) ?? define(value);
  }

  const generated: FlowBranch[] = [];
  const pairs = new Map<string, number>();
  for (const { from, to, label } of links) {
    const source = findOrDefine(from)?.id;
    const target = findOrDefine(to)?.id;
    if (!source || !target) continue;
    const pair = `${source}:${target}`;
    const ordinal = pairs.get(pair) ?? 0;
    pairs.set(pair, ordinal + 1);
    generated.push({ id: `${pair}:${ordinal}`, source, target, label });
  }

  const ids = [...definitions.keys()];
  if (!ids.length) throw new Error('Add step headings or numbered steps to the spec.');
  if (ids.length > 80 || generated.length > 240) throw new Error('A flow can have up to 80 steps and 240 connections.');
  if (!generated.length) ids.slice(1).forEach((id, index) => {
    const source = ids[index]!;
    generated.push({ id: `${source}:${id}:0`, source, target: id, label: 'Continue' });
  });

  const incoming = new Set(generated.filter(edge => edge.source !== edge.target).map(edge => edge.target));
  const depths = new Map<string, number>();
  const exits = new Map<string, string[]>();
  for (const edge of generated) exits.set(edge.source, [...(exits.get(edge.source) ?? []), edge.target]);
  const queue: { id: string; depth: number }[] = ids.filter(id => !incoming.has(id)).map(id => ({ id, depth: 0 }));
  for (const id of ids) {
    if (!queue.length) queue.push({ id, depth: 0 });
    while (queue.length) {
      const { id: next, depth } = queue.shift()!;
      if (depths.has(next)) continue;
      depths.set(next, depth);
      for (const target of exits.get(next) ?? []) queue.push({ id: target, depth: depth + 1 });
    }
  }

  const rows = new Map<number, number>();
  const previousSteps = new Map(previous.steps.map(step => [step.id, step]));
  const occupied = new Set(previous.steps.filter(step => definitions.has(step.id)).map(step => `${step.position.x},${step.position.y}`));
  const steps = ids.map(id => {
    const definition = definitions.get(id)!;
    const before = previousSteps.get(id);
    const kind = definition.business ? 'business' : 'screen';
    const hint = definition.hint ?? definition.label;
    const candidates = kind === 'screen' ? matchScreens(hint, screens) : [];
    const depth = depths.get(id) ?? 0;
    let row = rows.get(depth) ?? 0;
    while (occupied.has(`${depth * 338},${row * 226}`)) row += 1;
    const position = before?.position ?? { x: depth * 338, y: row * 226 };
    if (!before) rows.set(depth, row + 1);
    return {
      id, label: before?.manual?.label ? before.label : definition.label, hint, kind, candidates, position,
      screenId: before?.manual?.screen && kind === 'screen' ? before.screenId : candidates.length === 1 ? candidates[0]! : null,
      manual: before?.manual,
    } satisfies FlowStep;
  });
  const previousBranches = new Map(previous.branches.map(edge => [edge.id, edge]));
  const branches = generated.filter(edge => !previous.removedBranches.includes(edge.id)).map(edge => {
    const original = previousBranches.get(edge.id);
    return original?.labelEdited ? { ...edge, label: original.label, labelEdited: true } : edge;
  });
  branches.push(...previous.branches.filter(edge => edge.manual && definitions.has(edge.source) && definitions.has(edge.target)));
  return { ...previous, spec, steps, branches };
}

export function flowChanges(before: UserFlow, after: UserFlow) {
  const changes: string[] = [];
  for (const step of after.steps) {
    const prior = before.steps.find(item => item.id === step.id);
    if (!prior) changes.push(`Add step · ${step.label}`);
    else if (prior.label !== step.label || prior.screenId !== step.screenId || prior.kind !== step.kind
      || prior.hint !== step.hint || prior.candidates.join('\0') !== step.candidates.join('\0')) {
      changes.push(`Update step · ${prior.label}${prior.label === step.label ? '' : ` → ${step.label}`}`);
    }
  }
  for (const step of before.steps) if (!after.steps.some(item => item.id === step.id)) changes.push(`Remove step · ${step.label}`);
  function describe(edge: FlowBranch, flow: UserFlow) {
    const label = (id: string) => flow.steps.find(step => step.id === id)?.label ?? id;
    return `${label(edge.source)} → ${label(edge.target)} · ${edge.label}`;
  }
  for (const edge of after.branches) {
    const prior = before.branches.find(item => edge.id === item.id);
    if (!prior) changes.push(`Add connection · ${describe(edge, after)}`);
    else if (prior.label !== edge.label) changes.push(`Update connection · ${describe(edge, after)}`);
  }
  for (const edge of before.branches) if (!after.branches.some(item => item.id === edge.id)) changes.push(`Remove connection · ${describe(edge, before)}`);
  return changes;
}

function isPosition(value: unknown): value is FlowStep['position'] {
  return !!value && typeof value === 'object' && 'x' in value && 'y' in value
    && Number.isFinite(value.x) && Number.isFinite(value.y);
}

export function readUserFlow(raw: string): UserFlow {
  const value: UserFlow = JSON.parse(raw);
  if (value?.version !== 1 || typeof value.spec !== 'string' || !Array.isArray(value.steps) || !Array.isArray(value.branches)
    || value.steps.length > 80 || value.branches.length > 240 || !Array.isArray(value.removedBranches)
    || !value.removedBranches.every(id => typeof id === 'string')
    || !value.steps.every(step => step && typeof step.id === 'string' && typeof step.label === 'string'
      && typeof step.hint === 'string' && typeof step.position === 'object' && isPosition(step.position)
      && ['screen', 'business'].includes(step.kind) && (step.screenId === null || typeof step.screenId === 'string')
      && Array.isArray(step.candidates) && step.candidates.every(id => typeof id === 'string'))
    || new Set(value.steps.map(step => step.id)).size !== value.steps.length
    || !value.branches.every(edge => edge && typeof edge.id === 'string' && typeof edge.label === 'string'
      && value.steps.some(step => step.id === edge.source) && value.steps.some(step => step.id === edge.target))
    || new Set(value.branches.map(edge => edge.id)).size !== value.branches.length
    || (value.viewport && (!isPosition(value.viewport) || !Number.isFinite(value.viewport.zoom) || value.viewport.zoom <= 0))) {
    throw new Error('Invalid flow file.');
  }
  return value;
}
