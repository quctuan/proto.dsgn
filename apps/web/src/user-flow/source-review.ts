import { arrange } from './journey';
import type { FlowScreen, UserFlow } from './model';

// Read literal navigation only. Never mount project markup or evaluate event handlers.
export function reviewSources(base: UserFlow, screens: FlowScreen[], files: Readonly<Record<string, string>>) {
  const steps = [...base.steps];
  const branches = [...base.branches];
  const notes = new Set<string>();
  const byScreen = new Map(steps.filter(s => s.screenId).map(s => [s.screenId, s]));
  function ensure(screen: FlowScreen) {
    const found = byScreen.get(screen.id);
    if (found) return found;
    let id = 'source-' + screen.id;
    while (steps.some(s => s.id === id)) id += '-';
    const step = { id, label: screen.label, kind: 'screen' as const, screenId: screen.id, hint: screen.id,
      candidates: [screen.id], position: { x: 0, y: 0 } };
    steps.push(step);
    byScreen.set(screen.id, step);
    return step;
  }
  for (const screen of screens) {
    const file = screen.file ?? screen.id;
    const text = Object.hasOwn(files, file) ? files[file] : undefined;
    if (!text) continue;
    if (screens.filter(s => (s.file ?? s.id) === file).length > 1) {
      notes.add(file + ' · Shared screen source. Check dynamic navigation with Agent.');
      continue;
    }
    if (!base.steps.length) ensure(screen);
    const source = text.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    for (const match of source.matchAll(/<(a|button|Link)\b((?:=>|[^>])*)>([\s\S]*?)<\/\1\s*>/gi)) {
      const attrs = match[2]!;
      const action = match[3]!.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
        || /aria-label=["']([^"']+)/i.exec(attrs)?.[1] || 'Unnamed action';
      const href = /(?:\b(?:href|to|data-screen)\s*=\s*\{?\s*|(?:navigate|setScreen|router\.push)\(\s*|location(?:\.href)?\s*=\s*)["']([^"']*)["']/i.exec(attrs)?.[1];
      if (href && /^(?:[a-z]+:|\/\/)/i.test(href)) continue;
      let path: string | undefined;
      try {
        if (href) path = decodeURIComponent(new URL(href, 'https://local.invalid/' + file).pathname.slice(1));
      } catch {
        notes.add(screen.label + ' · ' + action + ' → Invalid destination');
        continue;
      }
      const candidates = href && !href.startsWith('#') ? screens.filter(s => s.id === href || s.route === href || (s.file ?? s.id) === path) : [];
      if (candidates.length !== 1) {
        notes.add(screen.label + ' · ' + action + ' → ' + (href || 'Destination unverified'));
        continue;
      }
      const from = ensure(screen), to = ensure(candidates[0]!);
      const id = 'inferred:' + JSON.stringify([from.id, to.id, action]);
      if (from === to || base.removedBranches.includes(id) || branches.some(e => e.source === from.id && e.target === to.id)) continue;
      branches.push({ id, source: from.id, target: to.id, label: action, inferred: true });
    }
  }
  if (steps.length > 80 || branches.length > 240) throw new Error('Select a smaller flow (80 steps, 240 connections).');
  return { flow: arrange({ ...base, steps, branches }, base.steps, screens), notes: [...notes] };
}
