import { readFile } from 'node:fs/promises';
import type { SourceFileEntry } from './import-runtime.js';

const slug = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replaceAll('_', '-')
    .toLowerCase();
const hex = /Color\(hex:\s*"#([a-f\d]{6}(?:[a-f\d]{2})?)"\)/gi;

// Read declarations as data. Never evaluate Swift or interpolate source into JSX.
export async function scanSwift(files: SourceFileEntry[]) {
  const tokens: { name: string; value: string; source: string }[] = [];
  const views = new Map<string, string>();
  const variants: string[] = [];
  const aliases: [string, string, string][] = [];
  const palette = new Map<string, string>([
    ['.white', '#FFFFFF'],
    ['.black', '#000000'],
  ]);
  let bytes = 0;
  for (const file of files) {
    if (!file.relPath.endsWith('.swift')) continue;
    bytes += file.size;
    if (bytes > 8_000_000) break;
    const raw = await readFile(file.absPath, 'utf8');
    if (!/import SwiftUI/.test(raw)) continue;
    const add = (key: string, value: string) =>
      tokens.push({ name: '--' + slug(key), value, source: file.relPath });
    const angles = new Map<string, number>();
    for (const [, keys, angle] of raw.matchAll(/case ([.\w, ]+): return \.linear\((-?\d+)\)/g)) {
      for (const key of keys!.match(/\w+/g) ?? []) angles.set(key, Number(angle) + 90);
    }
    let scope = '';
    for (const line of raw.split(/\r?\n/)) {
      const decl = /^\s*(?:public )?enum (\w+)/.exec(line);
      if (decl) scope = decl[1]!;
      if (/^\s*}/.test(line)) scope = '';
      const view = /^(?:public )?struct (\w+)(?:<[^>]+>)?\s*:\s*View\b/.exec(line);
      if (view) views.set(view[1]!, file.relPath);
      const literal = /^\s*(?:public )?static let (\w+)\s*(?:: Color)?\s*=/.exec(line);
      const colors = Array.from(line.matchAll(hex), (m) => '#' + m[1]);
      if (literal && colors[0]) {
        palette.set(scope + '.' + literal[1], colors[0]);
        add([scope, literal[1]].filter(Boolean).join('-'), colors[0]);
      }
      if (!/^\s*case /.test(line)) continue;
      if (/(Spacing|Radius|FontSize|LineHeight)$/.test(scope)) {
        for (const [, key, value] of line.matchAll(/(\w+)\s*=\s*(\d+(?:\.\d+)?)/g))
          add(scope.replace(/^SUI/, '') + '-' + key, value + 'px');
      }
      if (/FontWeight$/.test(scope)) {
        const weight = /case (regular|medium|bold)\s*=/.exec(line)?.[1];
        if (weight)
          add('font-weight-' + weight, weight === 'regular' ? '400' : weight === 'medium' ? '500' : '700');
      }
      if (
        /\/(Components|UI)\//i.test('/' + file.relPath) &&
        scope &&
        !line.includes(':') &&
        variants.length < 80
      ) {
        variants.push(
          scope +
            ' — ' +
            line
              .trim()
              .slice(5)
              .split('//')[0]!
              .replace(/[^\w, ]/g, '')
              .slice(0, 160),
        );
      }
      const branch = /case \.(\w+): return (.+)/.exec(line);
      if (!branch || !scope) continue;
      const key = branch[1]!;
      if (angles.has(key) && colors.length >= 2)
        add('gradient-' + key, 'linear-gradient(' + angles.get(key) + 'deg, ' + colors.join(', ') + ')');
      else if (colors.length === 1) add(scope + '-' + key, colors[0]!);
      else aliases.push([scope + '-' + key, branch[2]!.trim(), file.relPath]);
    }
  }
  for (const [key, ref, source] of aliases) {
    const value = palette.get(ref);
    if (value) tokens.unshift({ name: '--' + slug(key), value, source });
  }
  const context = views.size
    ? [
        '## SwiftUI source views (reference only)',
        'Prefer staged React adapters where available. Other views require web implementations using the imported tokens.',
        ...Array.from(views, ([key, file]) => key + ' — ' + file).slice(0, 100),
        ...variants,
        '',
      ].join('\n')
    : '';
  return { tokens, views, context };
}
