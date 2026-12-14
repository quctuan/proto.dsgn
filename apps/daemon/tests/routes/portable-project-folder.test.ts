import type http from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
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
import { drainPortableProjectSync } from '../../src/portable-project-store.js';
import { startServer } from '../../src/server.js';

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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locations: [] }),
    });
  });
});
