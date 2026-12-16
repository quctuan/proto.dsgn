import type { FlowBranch, FlowScreen, FlowStep, UserFlow } from './model';

export function stateOf(text: string) {
  const value = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('đ', 'd');
  if (/\b(retry|try again|thu lai|recover|recovery)\b/.test(value)) return 'Retry';
  if (/\b(error|fail(ed|ure)?|declin(e|ed)|rejected|invalid|expired|denied|loi|that bai|het han|tu choi|sai)\b/.test(value)) return 'Error';
  if (/\b(success(ful)?|confirmed|accepted|completed|thanh cong|hoan tat)\b/.test(value)) return 'Success';
  if (/\b(loading|pending|dang tai|dang xu ly)\b/.test(value)) return 'Loading';
  if (/\b(empty|no data|du lieu trong|chua co du lieu)\b/.test(value)) return 'Empty';
  if (/\b(permission|access request|cap quyen|xin quyen)\b/.test(value)) return 'Permission';
  if (/\b(cancel|back|skip|alternative|huy|quay lai)\b/.test(value)) return 'Alternative';
  return '';
}

export function journey(flow: UserFlow, folded = new Set<string>(), rowHeight = 350) {
  const byId = new Map(flow.steps.map(step => [step.id, step]));
  const exits = new Map<string, FlowBranch[]>();
  const incoming = new Set<string>();
  const score = (edge: FlowBranch) => {
    const state = stateOf(edge.label) || stateOf(byId.get(edge.target)?.label ?? '');
    return state === 'Success' ? 0 : !state ? 1 : state === 'Loading' ? 2 : 3;
  };
  for (const edge of flow.branches) {
    incoming.add(edge.target);
    exits.set(edge.source, [...exits.get(edge.source) ?? [], edge]);
  }
  for (const list of exits.values()) list.sort((a, b) => score(a) - score(b));
  const roots: string[] = [];
  const primary = new Set<string>();
  const placed = new Map<string, FlowStep['position']>();
  const pending: { id: string; column: number }[] = [];
  let row = 0;
  // Walk one continuous path per lane. Rejoins and retry loops keep their original destination.
  for (const step of [...flow.steps.filter(item => !incoming.has(item.id)), ...flow.steps]) {
    if (placed.has(step.id)) continue;
    roots.push(step.id);
    pending.push({ id: step.id, column: 0 });
    while (pending.length) {
      let { id, column } = pending.shift()!;
      if (placed.has(id)) continue;
      while (!placed.has(id)) {
        placed.set(id, { x: column++ * 460, y: row * rowHeight });
        const options = exits.get(id) ?? [];
        const next = options.find(edge => !placed.has(edge.target));
        if (!next) break;
        primary.add(next.id);
        for (const edge of options) {
          if (edge !== next && !placed.has(edge.target)) pending.push({ id: edge.target, column });
        }
        id = next.target;
      }
      row++;
    }
  }
  const visible = new Set<string>();
  const queue = [...roots];
  const branches: FlowBranch[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    if (visible.has(id)) continue;
    visible.add(id);
    for (const edge of exits.get(id) ?? []) {
      if (!primary.has(edge.id) && folded.has(edge.id)) continue;
      branches.push(edge);
      queue.push(edge.target);
    }
  }
  return { placed, primary, exits, visible, branches };
}

export function thumbnailScale(screen: FlowScreen) {
  return Math.min(216 / screen.width, 324 / screen.height);
}

export function arrange(flow: UserFlow, keep: FlowStep[] = [], screens: FlowScreen[] = []): UserFlow {
  const linked = new Set(flow.steps.map(step => step.screenId));
  // Reserve the card header, footer and connector gutter below the tallest thumbnail.
  const rowHeight = screens.reduce((height, screen) => linked.has(screen.id)
    ? Math.max(height, Math.ceil(screen.height * thumbnailScale(screen)) + 188) : height, 350);
  const { placed } = journey(flow, new Set(), rowHeight);
  const fixed = new Map(keep.filter(step => placed.has(step.id)).map(step => [step.id, step.position]));
  const used = [...fixed.values()];
  const steps = flow.steps.map(step => {
    if (fixed.has(step.id)) return { ...step, position: fixed.get(step.id)! };
    const position = placed.get(step.id)!;
    while (used.some(p => Math.abs(p.x - position.x) < 265 && Math.abs(p.y - position.y) < rowHeight - 80)) position.y += rowHeight;
    used.push(position);
    return { ...step, position };
  });
  return { ...flow, steps };
}

export type Box = { x: number; y: number; width: number; height: number };
export function route(sx: number, sy: number, tx: number, ty: number, boxes: Box[], lane: number) {
  const left = Math.min(sx, tx), right = Math.max(sx, tx);
  const obstacles = boxes.filter(b => b.x < right + 30 && b.x + b.width > left - 30);
  if (tx > sx + 170 && Math.abs(sy - ty) < 16 && !lane && !obstacles.some(b => b.x > sx && b.x < tx && sy >= b.y && sy <= b.y + b.height)) {
    return { path: `M ${sx} ${sy} L ${tx} ${ty}`, x: (sx + tx) / 2, y: (sy + ty) / 2 };
  }
  const sorted = obstacles.sort((a, b) => a.y - b.y);
  function clearLane(start: number) {
    let y = start;
    for (const b of sorted) {
      if (y >= b.y - 19 && y <= b.y + b.height + 19) y = b.y + b.height + 20;
    }
    return y;
  }
  const first = clearLane(Math.abs(sy - ty) < 16 ? sy + 162 : (sy + ty) / 2);
  const y = lane ? clearLane(first + lane * 28) : first;
  const out = sx + 22 + lane * 4, end = tx - 22 - lane * 4;
  return { path: `M ${sx} ${sy} H ${out} V ${y} H ${end} V ${ty} H ${tx}`, x: (sx + tx) / 2, y };
}
