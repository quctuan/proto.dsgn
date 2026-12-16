import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { cp, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  closeDatabase,
  getProject,
  insertConversation,
  insertProject,
  listConversations,
  listMessages,
  openDatabase,
  upsertMessage,
} from '../src/db.js';
import {
  builtInProjectLocation,
  conversationsSnapshotPath,
  manifestPath,
  readProjectConversationsSnapshot,
  readProjectManifest,
  sanitizePortableProjectMetadata,
  writeProjectConversationsSnapshot,
  writeProjectManifest,
  type ProjectLocation,
} from '../src/project-locations.js';
import {
  backfillPortableProjects,
  isPortableProject,
  reconcilePortableProjectsOnStartup,
  scanLocationsIntoDb,
  syncProjectSnapshotToDisk,
} from '../src/portable-project-store.js';
import { makeIgnored } from '../src/project-watchers.js';

describe('portable self-contained project folder (unit & reconciliation)', () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix = 'od-portable-'): string {
    const dir = mkdtempSync(path.join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    closeDatabase();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('strips machine-local and daemon-owned keys from portable metadata', () => {
    const sanitized = sanitizePortableProjectMetadata({
      kind: 'prototype',
      intent: 'web-clone',
      platform: 'responsive',
      skipDiscoveryBrief: true,
      uiQualityPresetEnabled: true,
      baseDir: '/Users/alice/Documents/Proto/p1',
      linkedDirs: ['/Users/alice/code'],
      projectLocationId: 'loc_123',
      importedFrom: 'project-location',
      fromTrustedPicker: true,
      orchestratorWorkspace: { kind: 'scratch' },
      _commentFiles: { a: 1 },
      localCatalogScopes: { skill: { workspaceId: 'w', workspaceMemberId: 'm' } },
      scenarioBinding: { schemaVersion: 1 },
      strategyBinding: { schemaVersion: 1 },
      exampleBinding: { schemaVersion: 1 },
    });

    expect(sanitized).toEqual({
      kind: 'prototype',
      intent: 'web-clone',
      platform: 'responsive',
      skipDiscoveryBrief: true,
      uiQualityPresetEnabled: true,
    });
  });

  it('classifies built-in and project-location projects as portable, excluding imported source repos', () => {
    expect(isPortableProject({ metadata: { kind: 'prototype' } })).toBe(true);
    expect(isPortableProject({ metadata: null })).toBe(true);
    expect(
      isPortableProject({
        metadata: {
          kind: 'prototype',
          baseDir: '/tmp/work/p1',
          importedFrom: 'project-location',
          projectLocationId: 'loc_1',
        },
      }),
    ).toBe(true);
    expect(
      isPortableProject({
        metadata: {
          kind: 'prototype',
          baseDir: '/tmp/user-git-repo',
          importedFrom: 'folder',
        },
      }),
    ).toBe(false);
  });

  it('ignores .open-design internal files in project-watchers', () => {
    const rootDir = '/tmp/proto-project';
    const ignored = makeIgnored(rootDir);
    expect(ignored(path.join(rootDir, '.open-design', 'project.json'))).toBe(true);
    expect(ignored(path.join(rootDir, '.open-design', 'conversations.json'))).toBe(true);
    expect(ignored(path.join(rootDir, 'index.html'))).toBe(false);
  });

  it('round-trips manifest & conversations snapshot while normalizing non-terminal runStatus', async () => {
    const projectDir = makeTempDir('od-portable-roundtrip-');
    await writeProjectManifest(projectDir, {
      schemaVersion: 1,
      id: 'proj-rt',
      name: 'Round Trip',
      createdAt: 1000,
      updatedAt: 2000,
      skillId: 'skill-a',
      designSystemId: 'ds-a',
      customInstructions: 'Keep spacing tight',
      pendingPrompt: 'Build checkout',
      trashedAt: null,
      metadata: {
        kind: 'prototype',
        platform: 'mobile-ios',
        baseDir: '/should/be/stripped',
      },
    });
    const manifest = await readProjectManifest(projectDir);
    expect(manifest).toEqual({
      schemaVersion: 1,
      id: 'proj-rt',
      name: 'Round Trip',
      createdAt: 1000,
      updatedAt: 2000,
      skillId: 'skill-a',
      designSystemId: 'ds-a',
      customInstructions: 'Keep spacing tight',
      pendingPrompt: 'Build checkout',
      trashedAt: null,
      metadata: {
        kind: 'prototype',
        platform: 'mobile-ios',
      },
    });

    await writeProjectConversationsSnapshot(projectDir, {
      schemaVersion: 1,
      projectId: 'proj-rt',
      updatedAt: 3000,
      conversations: [
        {
          id: 'conv-1',
          title: 'First pass',
          sessionMode: 'design',
          createdAt: 1100,
          updatedAt: 2500,
          messages: [
            {
              id: 'm-user',
              role: 'user',
              content: 'Design a checkout flow',
              createdAt: 1200,
            },
            {
              id: 'm-assistant-done',
              role: 'assistant',
              content: 'Done!',
              agentId: 'claude',
              runStatus: 'succeeded',
              producedFiles: ['index.html'],
              createdAt: 1300,
              startedAt: 1250,
              endedAt: 1300,
            },
            {
              id: 'm-assistant-inflight',
              role: 'assistant',
              content: 'Working...',
              runStatus: 'running' as any,
              createdAt: 1400,
            },
          ],
        },
      ],
    });

    const snapshot = await readProjectConversationsSnapshot(projectDir);
    expect(snapshot).not.toBeNull();
    expect(snapshot!.conversations).toHaveLength(1);
    expect(snapshot!.conversations[0]!.messages[1]!.runStatus).toBe('succeeded');
    expect(snapshot!.conversations[0]!.messages[2]!.runStatus).toBeUndefined();
  });

  it('migrates a copied built-in project folder to a fresh device DB with full chat history', async () => {
    const deviceAData = makeTempDir('od-device-a-');
    const deviceAProjects = path.join(deviceAData, 'projects');
    await mkdir(deviceAProjects, { recursive: true });
    const dbA = openDatabase(deviceAData, { dataDir: deviceAData });

    insertProject(dbA, {
      id: 'proj-portable-a',
      name: 'Checkout Redesign',
      skillId: 'ui-craft',
      designSystemId: null,
      pendingPrompt: null,
      metadata: { kind: 'prototype', platform: 'mobile-ios', skipDiscoveryBrief: true },
      customInstructions: 'Use Vietnamese labels',
      createdAt: 1000,
      updatedAt: 5000,
    });
    insertConversation(dbA, {
      id: 'conv-a1',
      projectId: 'proj-portable-a',
      title: 'Main exploration',
      sessionMode: 'design',
      createdAt: 1000,
      updatedAt: 4000,
    });
    upsertMessage(dbA, 'conv-a1', {
      id: 'msg-a1',
      role: 'user',
      content: 'Tạo màn hình giỏ hàng',
      createdAt: 1500,
    });
    upsertMessage(dbA, 'conv-a1', {
      id: 'msg-a2',
      role: 'assistant',
      content: 'Đã tạo xong index.html',
      agentId: 'claude',
      agentName: 'Claude',
      runId: 'ephemeral-run-123',
      runStatus: 'succeeded',
      producedFiles: ['index.html'],
      createdAt: 2000,
      startedAt: 1600,
      endedAt: 2000,
    });

    const projectDirA = path.join(deviceAProjects, 'proj-portable-a');
    await mkdir(projectDirA, { recursive: true });
    await writeFile(path.join(projectDirA, 'index.html'), '<h1>Checkout</h1>', 'utf8');
    await syncProjectSnapshotToDisk(dbA, deviceAProjects, 'proj-portable-a', { createDir: true });
    closeDatabase();

    // Device B: brand-new empty data dir; user copies only the project folder.
    const deviceBData = makeTempDir('od-device-b-');
    const deviceBProjects = path.join(deviceBData, 'projects');
    await mkdir(deviceBProjects, { recursive: true });
    await cp(projectDirA, path.join(deviceBProjects, 'proj-portable-a'), { recursive: true });

    const dbB = openDatabase(deviceBData, { dataDir: deviceBData });
    const reconcile = await reconcilePortableProjectsOnStartup({
      db: dbB,
      projectsDir: deviceBProjects,
      locations: [builtInProjectLocation(deviceBProjects)],
    });

    expect(reconcile.scan.imported).toHaveLength(1);
    const restored = getProject(dbB, 'proj-portable-a');
    expect(restored).not.toBeNull();
    expect(restored!.name).toBe('Checkout Redesign');
    expect(restored!.skillId).toBe('ui-craft');
    expect(restored!.customInstructions).toBe('Use Vietnamese labels');
    expect(restored!.metadata?.platform).toBe('mobile-ios');
    expect(restored!.metadata?.baseDir).toBeUndefined();

    const convs = listConversations(dbB, 'proj-portable-a');
    expect(convs).toHaveLength(1);
    expect(convs[0]!.id).toBe('conv-a1');
    expect(convs[0]!.title).toBe('Main exploration');

    const msgs = listMessages(dbB, 'conv-a1');
    expect(msgs).toHaveLength(2);
    expect(msgs[0]!.content).toBe('Tạo màn hình giỏ hàng');
    expect(msgs[1]!.content).toBe('Đã tạo xong index.html');
    expect(msgs[1]!.runStatus).toBe('succeeded');
    expect(msgs[1]!.runId).toBeUndefined();
    expect(msgs[1]!.producedFiles).toEqual(['index.html']);
    expect(await readFile(path.join(deviceBProjects, 'proj-portable-a', 'index.html'), 'utf8')).toBe('<h1>Checkout</h1>');
  });

  it('handles renamed external folders, live ID collisions, and corrupt conversations.json safely', async () => {
    const dataDir = makeTempDir('od-edge-data-');
    const projectsDir = path.join(dataDir, 'projects');
    const extRoot = makeTempDir('od-edge-ext-');
    await mkdir(projectsDir, { recursive: true });
    const db = openDatabase(dataDir, { dataDir });

    const extLocation: ProjectLocation = {
      id: 'ext-docs',
      name: 'Documents',
      path: await realpath(extRoot),
    };

    const renamedDir = path.join(extLocation.path, 'My Marketing Redesign v2');
    await mkdir(renamedDir, { recursive: true });
    await writeProjectManifest(renamedDir, {
      schemaVersion: 1,
      id: 'proj-renamed',
      name: 'Marketing Redesign',
      createdAt: 1000,
      updatedAt: 2000,
    });
    await writeFile(conversationsSnapshotPath(renamedDir), '{not valid json', 'utf8');

    const scan1 = await scanLocationsIntoDb({
      db,
      projectsDir,
      locations: [builtInProjectLocation(projectsDir), extLocation],
    });
    expect(scan1.imported).toHaveLength(1);
    expect(scan1.imported[0].id).toBe('proj-renamed');
    expect(scan1.imported[0].metadata?.baseDir).toBe(await realpath(renamedDir));
    expect(listConversations(db, 'proj-renamed')).toHaveLength(1);

    const dupCopyDir = path.join(extLocation.path, 'My Marketing Redesign v2 copy');
    await cp(renamedDir, dupCopyDir, { recursive: true });
    const scanDup = await scanLocationsIntoDb({
      db,
      projectsDir,
      locations: [builtInProjectLocation(projectsDir), extLocation],
    });
    expect(scanDup.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: await realpath(dupCopyDir),
          reason: 'project id already registered at another path',
        }),
      ]),
    );
    expect(getProject(db, 'proj-renamed')!.metadata?.baseDir).toBe(await realpath(renamedDir));
    rmSync(dupCopyDir, { recursive: true, force: true });

    const movedDir = path.join(extLocation.path, 'Marketing Final 2026');
    await rename(renamedDir, movedDir);
    const scanReloc = await scanLocationsIntoDb({
      db,
      projectsDir,
      locations: [builtInProjectLocation(projectsDir), extLocation],
    });
    expect(getProject(db, 'proj-renamed')!.name).toBe('Marketing Final 2026');
    expect((await readProjectManifest(movedDir))?.name).toBe('Marketing Final 2026');
    expect(scanReloc.relocated).toEqual(['proj-renamed']);
    expect(getProject(db, 'proj-renamed')!.metadata?.baseDir).toBe(await realpath(movedDir));
  });

  it('backfills legacy built-in projects on startup without touching imported git repos', async () => {
    const dataDir = makeTempDir('od-backfill-data-');
    const projectsDir = path.join(dataDir, 'projects');
    const gitRepoDir = makeTempDir('od-user-git-repo-');
    await mkdir(projectsDir, { recursive: true });
    const db = openDatabase(dataDir, { dataDir });

    insertProject(db, {
      id: 'legacy-builtin',
      name: 'Legacy Project',
      createdAt: 1000,
      updatedAt: 2000,
      metadata: { kind: 'prototype' },
    });
    insertConversation(db, {
      id: 'legacy-conv',
      projectId: 'legacy-builtin',
      title: 'Old chat',
      sessionMode: 'design',
      createdAt: 1000,
      updatedAt: 2000,
    });
    upsertMessage(db, 'legacy-conv', {
      id: 'legacy-msg',
      role: 'user',
      content: 'Old prompt',
      createdAt: 1500,
    });

    insertProject(db, {
      id: 'imported-repo',
      name: 'My Git Repo',
      createdAt: 1000,
      updatedAt: 2000,
      metadata: { kind: 'prototype', baseDir: gitRepoDir, importedFrom: 'folder' },
    });

    const result = await backfillPortableProjects({ db, projectsDir });
    expect(result.backfilledManifests).toBe(1);
    expect(result.backfilledConversations).toBe(1);

    const legacyDir = path.join(projectsDir, 'legacy-builtin');
    expect(existsSync(manifestPath(legacyDir))).toBe(true);
    expect(existsSync(conversationsSnapshotPath(legacyDir))).toBe(true);
    const snap = await readProjectConversationsSnapshot(legacyDir);
    expect(snap!.conversations[0]!.messages[0]!.content).toBe('Old prompt');

    expect(existsSync(path.join(gitRepoDir, '.open-design'))).toBe(false);
  });
});
