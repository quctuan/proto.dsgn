import { lstatSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import type { ProjectLocation } from '@open-design/contracts';
import { PROJECT_MANIFEST_RELATIVE_PATH, projectFolderNameFromProjectName, scanProjectLocation } from './project-locations.js';

type PortableRow = { id: string; metadata?: { baseDir?: string; projectLocationId?: string } | null };

export function projectLocationFor(row: PortableRow, locations: ProjectLocation[]) {
  const dir = row.metadata?.baseDir;
  return dir && locations.find(loc => !loc.builtIn && loc.id === row.metadata?.projectLocationId
    && path.dirname(dir) === loc.path);
}

export function verifyProjectFolder(dir: string, id: string) {
  if (!lstatSync(dir).isDirectory() || !lstatSync(path.join(dir, '.open-design')).isDirectory()
    || JSON.parse(readFileSync(path.join(dir, PROJECT_MANIFEST_RELATIVE_PATH), 'utf8')).id !== id)
    throw new Error('Project folder identity mismatch.');
}

// Keep the move and synchronous SQLite update together, without an await between them.
export function renamePortableFolder<T>(dir: string, id: string, name: string, save: (next: string) => T): T {
  verifyProjectFolder(dir, id);
  const next = path.join(path.dirname(dir), projectFolderNameFromProjectName(name));
  if (dir === next) return save(dir);
  const target = lstatSync(next, { throwIfNoEntry: false });
  if (target && (target.ino !== lstatSync(dir).ino || target.isSymbolicLink()))
    throw new Error('Project folder already exists.');
  renameSync(dir, next);
  try {
    const value = save(next);
    if (!value) throw new Error('Project disappeared during rename.');
    return value;
  } catch (error) {
    renameSync(next, dir);
    throw error;
  }
}

export async function reconcileMissingFolders(rows: PortableRow[], locations: ProjectLocation[],
  save: (id: string, oldDir: string, newDir: string) => void) {
  const missing = new Map<ProjectLocation, PortableRow[]>();
  for (const row of rows) {
    const loc = projectLocationFor(row, locations);
    if (!loc) continue;
    try {
      if (lstatSync(row.metadata!.baseDir!, { throwIfNoEntry: false })) continue;
    } catch {
      // An offline or inaccessible volume must not break the project catalog.
      continue;
    }
    const group = missing.get(loc) ?? [];
    group.push(row);
    missing.set(loc, group);
  }
  for (const [loc, group] of missing) {
    const found = await scanProjectLocation(loc).catch(() => []);
    for (const row of group) {
      const matches = found.filter(entry => entry.manifest.id === row.id);
      if (matches.length === 1 && matches[0] && !lstatSync(row.metadata!.baseDir!, { throwIfNoEntry: false }))
        save(row.id, row.metadata!.baseDir!, matches[0].dir);
    }
  }
}
