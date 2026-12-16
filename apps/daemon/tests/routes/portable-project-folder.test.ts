import type http from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  conversationsSnapshotPath,
  manifestPath,
  readProjectConversationsSnapshot,
  readProjectManifest,
  writeProjectConversationsSnapshot,
  writeProjectManifest,
} from '../../src/project-locations.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { drainPortableProjectSync } from '../../src/portable-project-store.js';
import { startServer } from '../../src/server.js';

const execFileAsync = promisify(execFile);

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return String(stdout).trim();
}

describe('portable self-contained project folder (HTTP routes)', () => {
  let server: http.Server;
  let baseUrl: string;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    const started = (await startServer({ port: 0, returnServer: true })) as {
      url: string;
      server: http.Server;
    };
    baseUrl = started.url;
    server = started.server;
  }, 30_000);

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  afterAll(() => {
    return new Promise<void>((resolve) => {
      if (!server) return resolve();
      server.close(() => resolve());
    });
  });

  function makeTempDir(prefix = 'od-portable-http-'): string {
    const dir = mkdtempSync(path.join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  it('materializes built-in folder + manifest + conversations on create and syncs PATCH & messages', async () => {
    const projectId = `portable-builtin-${Date.now()}`;
    const createResp = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: projectId,
        name: 'Initial Name',
        customInstructions: 'Keep it clean',
      }),
    });
    expect(createResp.status).toBe(200);
    const createBody = (await createResp.json()) as {
      project: { id: string };
      conversationId: string;
    };

    const detailResp = await fetch(`${baseUrl}/api/projects/${projectId}`);
    const detail = (await detailResp.json()) as { resolvedDir: string };
    expect(existsSync(manifestPath(detail.resolvedDir))).toBe(true);
    expect(existsSync(conversationsSnapshotPath(detail.resolvedDir))).toBe(true);

    const patchResp = await fetch(`${baseUrl}/api/projects/${projectId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Renamed Portable Project',
        customInstructions: 'Updated instructions',
      }),
    });
    expect(patchResp.status).toBe(200);

    const msgId = `msg-${Date.now()}`;
    const msgResp = await fetch(
      `${baseUrl}/api/projects/${projectId}/conversations/${createBody.conversationId}/messages/${msgId}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'user',
          content: 'Remember this turn on another device',
        }),
      },
    );
    expect(msgResp.status).toBe(200);

    await drainPortableProjectSync(projectId);

    const manifest = await readProjectManifest(detail.resolvedDir);
    expect(manifest?.name).toBe('Renamed Portable Project');
    expect(manifest?.customInstructions).toBe('Updated instructions');

    const convSnap = await readProjectConversationsSnapshot(detail.resolvedDir);
    expect(convSnap?.conversations).toHaveLength(1);
    expect(convSnap?.conversations[0]?.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: msgId,
          content: 'Remember this turn on another device',
        }),
      ]),
    );
  });

  it('discovers a folder copied directly into built-in PROJECTS_DIR via scan with its chat history', async () => {
    const dataDir = process.env.OD_DATA_DIR;
    if (!dataDir) throw new Error('OD_DATA_DIR is required for daemon route tests');
    const projectsDir = path.join(dataDir, 'projects');
    const copiedId = `copied-builtin-${Date.now()}`;
    const copiedDir = path.join(projectsDir, copiedId);
    tempDirs.push(copiedDir);
    await mkdir(copiedDir, { recursive: true });
    await writeFile(path.join(copiedDir, 'index.html'), '<h1>Copied</h1>', 'utf8');
    await writeProjectManifest(copiedDir, {
      schemaVersion: 1,
      id: copiedId,
      name: 'Copied Into BuiltIn',
      createdAt: Date.now() - 5000,
      updatedAt: Date.now() - 1000,
      customInstructions: 'Portable instruction',
    });
    const convId = `conv-copied-${Date.now()}`;
    await writeProjectConversationsSnapshot(copiedDir, {
      schemaVersion: 1,
      projectId: copiedId,
      updatedAt: Date.now(),
      conversations: [
        {
          id: convId,
          title: 'Copied thread',
          sessionMode: 'design',
          createdAt: Date.now() - 4000,
          updatedAt: Date.now() - 1000,
          messages: [
            {
              id: `m-copied-${Date.now()}`,
              role: 'user',
              content: 'Hello from previous Mac',
              createdAt: Date.now() - 3000,
            },
          ],
        },
      ],
    });

    const scanResp = await fetch(`${baseUrl}/api/project-locations/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(scanResp.status).toBe(200);
    const scanBody = (await scanResp.json()) as { imported: Array<{ id: string; name: string }> };
    expect(scanBody.imported.some((p) => p.id === copiedId && p.name === 'Copied Into BuiltIn')).toBe(true);

    const msgsResp = await fetch(`${baseUrl}/api/projects/${copiedId}/conversations/${convId}/messages`);
    expect(msgsResp.status).toBe(200);
    const msgsBody = (await msgsResp.json()) as { messages: Array<{ content: string }> };
    expect(msgsBody.messages.map((m) => m.content)).toEqual(['Hello from previous Mac']);
  });

  it('deletes external project-location folder on permanent DELETE so re-scan does not resurrect it', async () => {
    const extDir = makeTempDir('od-delete-ext-');
    await fetch(`${baseUrl}/api/project-locations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locations: [{ id: 'del-ext', name: 'Delete Ext', path: extDir }] }),
    });

    const projectId = `ext-del-${Date.now()}`;
    const createResp = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: projectId,
        name: 'To Be Deleted',
        projectLocationId: 'del-ext',
      }),
    });
    expect(createResp.status).toBe(200);
    const created = (await createResp.json()) as {
      project: { metadata?: { baseDir?: string } };
    };
    const projectDir = created.project.metadata?.baseDir!;
    expect(existsSync(projectDir)).toBe(true);

    const delResp = await fetch(`${baseUrl}/api/projects/${projectId}`, { method: 'DELETE' });
    expect(delResp.status).toBe(200);
    expect(existsSync(projectDir)).toBe(false);

    const scanResp = await fetch(`${baseUrl}/api/project-locations/scan`, { method: 'POST' });
    const scanBody = (await scanResp.json()) as { imported: Array<{ id: string }> };
    expect(scanBody.imported.some((p) => p.id === projectId)).toBe(false);

    await fetch(`${baseUrl}/api/project-locations`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ locations: [] }),
    });
  });

  it('syncs a Git-backed projects folder: status, push, teammate edit, pull+refresh', async () => {
    const bare = makeTempDir('od-git-bare-');
    const memberA = makeTempDir('od-git-member-a-');
    const projectsDirPath = path.join(memberA, 'Proto Projects');
    await mkdir(projectsDirPath, { recursive: true });
    await git(bare, 'init', '--bare');
    await git(memberA, 'init', '-b', 'main');
    await git(memberA, 'config', 'user.email', 'a@test.dev');
    await git(memberA, 'config', 'user.name', 'Member A');
    await git(memberA, 'remote', 'add', 'origin', bare);
    await writeFile(path.join(memberA, '.gitignore'), '.open-design/*.tmp\n', 'utf8');
    await git(memberA, 'add', '.gitignore');
    await git(memberA, 'commit', '-m', 'init');
    await git(memberA, 'push', '-u', 'origin', 'main');

    const put = await fetch(`${baseUrl}/api/project-locations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        locations: [{ id: 'git-team', name: 'Team Git', path: projectsDirPath }],
      }),
    });
    expect(put.status).toBe(200);

    const projectId = `gitproj-${Date.now()}`;
    const createResp = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: projectId,
        name: 'Team Project v1',
        projectLocationId: 'git-team',
      }),
    });
    expect(createResp.status).toBe(200);
    await drainPortableProjectSync(projectId);

    const status1 = (await (
      await fetch(`${baseUrl}/api/project-locations/git/status?locationId=git-team`)
    ).json()) as { status: { isRepo: boolean; branch: string | null; dirtyCount: number } };
    expect(status1.status.isRepo).toBe(true);
    expect(status1.status.branch).toBe('main');
    expect(status1.status.dirtyCount).toBeGreaterThan(0);

    const pushResp = await fetch(`${baseUrl}/api/project-locations/git/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locationId: 'git-team', message: 'add team project' }),
    });
    expect(pushResp.status).toBe(200);
    const pushBody = (await pushResp.json()) as { committed: boolean; commit: string | null };
    expect(pushBody.committed).toBe(true);
    expect(pushBody.commit).toBeTruthy();

    // Teammate: clone, rename the project in its manifest, push back.
    const memberB = makeTempDir('od-git-member-b-');
    await git(memberB, 'clone', '-b', 'main', bare, 'repo');
    const repoB = path.join(memberB, 'repo');
    await git(repoB, 'config', 'user.email', 'b@test.dev');
    await git(repoB, 'config', 'user.name', 'Member B');
    // The project folder carries the project name, not the project id.
    const manifestB = path.join(repoB, 'Proto Projects', 'Team Project v1', '.open-design', 'project.json');
    const manifestData = JSON.parse(await readFile(manifestB, 'utf8'));
    manifestData.name = 'Team Project v2 (renamed by B)';
    await writeFile(manifestB, JSON.stringify(manifestData, null, 2), 'utf8');
    await git(repoB, 'add', '-A');
    await git(repoB, 'commit', '-m', 'rename by B');
    await git(repoB, 'push');

    const pullResp = await fetch(`${baseUrl}/api/project-locations/git/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locationId: 'git-team' }),
    });
    expect(pullResp.status).toBe(200);
    const pullBody = (await pullResp.json()) as {
      scan: { refreshed?: string[]; imported: Array<{ id: string }> };
    };
    expect(pullBody.scan.refreshed ?? []).toContain(projectId);

    const list = (await (await fetch(`${baseUrl}/api/projects`)).json()) as {
      projects: Array<{ id: string; name: string }>;
    };
    expect(list.projects.find((p) => p.id === projectId)?.name).toBe(
      'Team Project v2 (renamed by B)',
    );

    await fetch(`${baseUrl}/api/project-locations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locations: [] }),
    });
  }, 60_000);

  it('rebinds a built-in project into a configured location as a portable project-location project', async () => {
    const locDir = makeTempDir('od-rebind-location-');
    const put = await fetch(`${baseUrl}/api/project-locations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        locations: [{ id: 'team-loc', name: 'Team', path: locDir }],
      }),
    });
    expect(put.status).toBe(200);

    const projectId = `rebind-${Date.now()}`;
    const createResp = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: projectId, name: 'Built-in To Move' }),
    });
    expect(createResp.status).toBe(200);
    await drainPortableProjectSync(projectId);

    const targetDir = path.join(locDir, projectId);
    await mkdir(targetDir, { recursive: true });
    await writeFile(path.join(targetDir, 'index.html'), '<h1>moved</h1>', 'utf8');

    const rebindResp = await fetch(`${baseUrl}/api/projects/${projectId}/working-dir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseDir: targetDir }),
    });
    expect(rebindResp.status).toBe(200);
    const rebound = (await rebindResp.json()) as {
      project: { metadata?: Record<string, unknown> };
    };
    expect(rebound.project.metadata?.importedFrom).toBe('project-location');
    expect(rebound.project.metadata?.projectLocationId).toBe('team-loc');

    // Portable snapshot now materializes into the team folder.
    await drainPortableProjectSync(projectId);
    expect(existsSync(manifestPath(targetDir))).toBe(true);
    expect(existsSync(conversationsSnapshotPath(targetDir))).toBe(true);

    const patchResp = await fetch(`${baseUrl}/api/projects/${projectId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Moved And Renamed' }),
    });
    expect(patchResp.status).toBe(200);
    await drainPortableProjectSync(projectId);
    const newDir = path.join(locDir, 'Moved And Renamed');
    expect(existsSync(targetDir)).toBe(false);
    expect((await readProjectManifest(newDir))?.name).toBe('Moved And Renamed');
    expect(await readFile(path.join(newDir, 'index.html'), 'utf8')).toBe('<h1>moved</h1>');
    await rename(newDir, path.join(locDir, 'Finder'));
    const detail = await fetch(`${baseUrl}/api/projects/${projectId}`);
    expect(await detail.json()).toMatchObject({ project: { id: projectId, name: 'Finder' } });

    await fetch(`${baseUrl}/api/project-locations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locations: [] }),
    });
  }, 60_000);
});
