/**
 * Coverage for `DELETE /api/skills/:id`. After review feedback on PR #955,
 * the route resolves the on-disk folder by `skill.dir` rather than by
 * re-slugifying the frontmatter id, so it has to handle both shapes that
 * land under USER_SKILLS_DIR:
 *
 *   1. Import shape — `<userSkillsDir>/<slugifySkillName(name)>/SKILL.md`
 *      (the daemon picks the folder name from the frontmatter `name`).
 *   2. Install shape — `<userSkillsDir>/<sanitizeRepoName(url)>/` or
 *      `<userSkillsDir>/<basename(realpath)>/`, often a symlink to the
 *      user's source tree, where the folder name is independent of the
 *      frontmatter `name`.
 *
 * The earlier handler matched only shape 1 and silently 404'd shape 2,
 * leaving installed folders behind. These tests pin both shapes plus a
 * sibling-traversal guard so the regression cannot return.
 */
import type http from 'node:http';
import { mkdirSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { readAppConfig, writeAppConfig } from '../../src/app-config.js';
import { startServer } from '../../src/server.js';

describe('DELETE /api/skills/:id', () => {
  let server: http.Server;
  let baseUrl: string;
  let userSkillsDir: string;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    const started = (await startServer({ port: 0, returnServer: true })) as {
      url: string;
      server: http.Server;
    };
    baseUrl = started.url;
    server = started.server;
    const dataDir = process.env.OD_DATA_DIR;
    if (!dataDir) throw new Error('OD_DATA_DIR is required for daemon route tests');
    userSkillsDir = path.join(dataDir, 'skills');
    mkdirSync(userSkillsDir, { recursive: true });
  });

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
    await writeAppConfig(process.env.OD_DATA_DIR!, { disabledSkills: [] });
  });

  afterAll(() => {
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });

  function seedSkill(folderName: string, frontmatterName: string): string {
    const dir = path.join(userSkillsDir, folderName);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'SKILL.md'),
      `---\nname: ${frontmatterName}\ndescription: fixture for delete route\n---\nbody`,
    );
    return dir;
  }

  it('removes an import-shaped skill (folder named after the slugified frontmatter id)', async () => {
    const dir = seedSkill('blog-helper', 'blog-helper');
    expect(existsSync(dir)).toBe(true);

    const resp = await fetch(`${baseUrl}/api/skills/blog-helper`, { method: 'DELETE' });
    expect(resp.status).toBe(200);
    expect(existsSync(dir)).toBe(false);
  });

  it('removes an install-shaped skill where the folder name does not match the frontmatter id', async () => {
    // GitHub install: `installFromTarget` writes the clone under the
    // sanitized repo name, even though the SKILL.md inside advertises a
    // different `name`. Re-slugifying the id (the previous handler) would
    // miss this directory entirely.
    const dir = seedSkill('awesome-skill-pack', 'totally-different-id');
    expect(existsSync(dir)).toBe(true);

    const resp = await fetch(`${baseUrl}/api/skills/totally-different-id`, { method: 'DELETE' });
    expect(resp.status).toBe(200);
    expect(existsSync(dir)).toBe(false);
  });

  it('removes a symlinked local install without following the link to the source tree', async () => {
    // Local-path install: `installFromTarget` symlinks the user's source
    // directory into USER_SKILLS_DIR. Deleting must unlink the symlink,
    // not recurse into and wipe the user's own files.
    const sourceTree = mkdtempSync(path.join(tmpdir(), 'od-skill-source-'));
    tempDirs.push(sourceTree);
    writeFileSync(
      path.join(sourceTree, 'SKILL.md'),
      `---\nname: linked-skill\ndescription: fixture\n---\nbody`,
    );
    writeFileSync(path.join(sourceTree, 'guard.txt'), 'must survive delete');

    const linkPath = path.join(userSkillsDir, 'linked-skill');
    symlinkSync(sourceTree, linkPath);

    const resp = await fetch(`${baseUrl}/api/skills/linked-skill`, { method: 'DELETE' });
    expect(resp.status).toBe(200);
    expect(existsSync(linkPath)).toBe(false);
    // The symlink target must remain untouched — unlinkSync, never rm -rf.
    expect(existsSync(path.join(sourceTree, 'guard.txt'))).toBe(true);
  });

  it('removes a shipped default skill from the catalog without touching the bundled folder', async () => {
    const before = (await (await fetch(`${baseUrl}/api/skills`)).json()) as {
      skills: Array<{ id: string }>;
    };
    expect(before.skills.some((skill) => skill.id === 'baseline-ui')).toBe(true);

    const resp = await fetch(`${baseUrl}/api/skills/baseline-ui`, { method: 'DELETE' });
    expect(resp.status).toBe(200);

    const after = (await (await fetch(`${baseUrl}/api/skills`)).json()) as {
      skills: Array<{ id: string }>;
    };
    expect(after.skills.some((skill) => skill.id === 'baseline-ui')).toBe(false);
    expect((await readAppConfig(process.env.OD_DATA_DIR!)).disabledSkills).toContain('baseline-ui');
    expect(existsSync(path.resolve(import.meta.dirname, '../../../../skills/default-ui/baseline-ui'))).toBe(true);
  });

  it('removes a shipped system skill seeded as a user skill and tombstones the bundled copy', async () => {
    // Some installs seed `skills/default-ui/` copies into the user-skills
    // root, so the listing reports them with source "user". Deleting must
    // remove the writable copy AND tombstone the id so the bundled copy does
    // not immediately reappear on the next catalog read.
    const dir = seedSkill('baseline-ui', 'baseline-ui');
    expect(existsSync(dir)).toBe(true);

    const resp = await fetch(`${baseUrl}/api/skills/baseline-ui`, { method: 'DELETE' });
    expect(resp.status).toBe(200);
    expect(existsSync(dir)).toBe(false);
    expect((await readAppConfig(process.env.OD_DATA_DIR!)).disabledSkills).toContain('baseline-ui');
    const after = (await (await fetch(`${baseUrl}/api/skills`)).json()) as {
      skills: Array<{ id: string }>;
    };
    expect(after.skills.some((skill) => skill.id === 'baseline-ui')).toBe(false);
  });

  it('returns 404 for a skill that is outside the skills catalog', async () => {
    // `live-artifact` ships under the repo's design-templates root, not the
    // skills roots; DELETE /api/skills must not fall through to another root.
    const resp = await fetch(`${baseUrl}/api/skills/live-artifact`, { method: 'DELETE' });
    expect([400, 403, 404]).toContain(resp.status);
    expect(resp.status).not.toBe(200);
  });

  it('returns 404 for an unknown id', async () => {
    const resp = await fetch(`${baseUrl}/api/skills/does-not-exist-${Date.now()}`, {
      method: 'DELETE',
    });
    expect(resp.status).toBe(404);
  });
});
