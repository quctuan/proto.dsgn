import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDatabase, getProject, insertProject, listUnboundProjects, openDatabase, updateProject } from '../src/db.js';

describe('project trash (db)', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), 'od-project-trash-')); });
  afterEach(() => { closeDatabase(); rmSync(dir, { recursive: true, force: true }); });

  it('trashes, hides from the default unbound list, lists under trash, and restores', () => {
    const db = openDatabase(dir, { dataDir: dir });
    insertProject(db, { id: 'keep', name: 'Keep', createdAt: 1, updatedAt: 2 });
    insertProject(db, { id: 'gone', name: 'Gone', createdAt: 1, updatedAt: 3 });

    expect(getProject(db, 'gone')?.trashedAt).toBeNull();
    updateProject(db, 'gone', { trashedAt: 5000 });
    expect(getProject(db, 'gone')?.trashedAt).toBe(5000);

    expect(listUnboundProjects(db).map((p) => p.id)).toEqual(['keep']);
    expect(listUnboundProjects(db, { trash: true }).map((p) => p.id)).toEqual(['gone']);

    updateProject(db, 'gone', { trashedAt: null });
    expect(getProject(db, 'gone')?.trashedAt).toBeNull();
    expect(listUnboundProjects(db).map((p) => p.id).sort()).toEqual(['gone', 'keep']);
    expect(listUnboundProjects(db, { trash: true })).toEqual([]);
  });

  it('migrates a database created before the trashed_at column', () => {
    const db = openDatabase(dir, { dataDir: dir });
    insertProject(db, { id: 'legacy', name: 'Legacy', createdAt: 1, updatedAt: 2 });
    db.exec('ALTER TABLE projects DROP COLUMN trashed_at');
    closeDatabase();

    const migrated = openDatabase(dir, { dataDir: dir });
    expect(getProject(migrated, 'legacy')?.trashedAt).toBeNull();
    updateProject(migrated, 'legacy', { trashedAt: 7000 });
    expect(getProject(migrated, 'legacy')?.trashedAt).toBe(7000);
  });
});
