import { randomUUID } from 'node:crypto';
import { access, lstat, mkdir, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import type Database from 'better-sqlite3';
import type {
  ChatSessionMode,
  PortableChatMessage,
  PortableConversation,
  ProjectConversationsSnapshot,
  ProjectManifest,
} from '@open-design/contracts';
import {
  ensureWorkspaceProject,
  getConversation,
  getProject,
  insertConversation,
  insertProject,
  listConversations,
  listMessages,
  listProjects,
  updateConversation,
  updateProject,
  upsertMessage,
} from './db.js';
import {
  bindCreatedProjectToWorkspace,
} from './collab/created-project-workspace.js';
import type { WorkspaceResourceContext } from './collab/workspace-resource-mutation.js';
import {
  conversationsSnapshotPath,
  hydrateProjectEmbeddedDesignSystem,
  manifestPath,
  readProjectConversationsSnapshot,
  readProjectManifest,
  sanitizePortableProjectMetadata,
  scanProjectLocation,
  syncProjectEmbeddedDesignSystem,
  writeProjectConversationsSnapshot,
  writeProjectManifest,
  type ProjectLocation,
} from './project-locations.js';
import { resolveProjectDir } from './projects.js';
import { boundPersistedAgentEvents } from './runtimes/run-event-payload-budget.js';
import { isOrchestratorScratchWorkspace } from './workspace-contract.js';

type SqliteDb = Database.Database;

const TERMINAL_RUN_STATUSES: ReadonlySet<string> = new Set([
  'succeeded',
  'failed',
  'canceled',
]);

// Per-project serialized async write queue so rapid successive mutations
// (e.g. metadata updates + conversation writes) never race on disk.
const projectSyncQueues = new Map<string, Promise<void>>();

function enqueueProjectSync(projectId: string, task: () => Promise<void>): Promise<void> {
  const prev = projectSyncQueues.get(projectId) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(task)
    .finally(() => {
      if (projectSyncQueues.get(projectId) === next) {
        projectSyncQueues.delete(projectId);
      }
    });
  projectSyncQueues.set(projectId, next);
  return next;
}

export async function drainPortableProjectSync(projectId?: string): Promise<void> {
  if (projectId) {
    await (projectSyncQueues.get(projectId) ?? Promise.resolve()).catch(() => {});
    return;
  }
  await Promise.allSettled(Array.from(projectSyncQueues.values()));
}

/**
 * True when the project is managed by Proto (either built-in under PROJECTS_DIR
 * or created/scanned inside a configured Project Location). User-owned imported
 * folders (`importedFrom === 'folder'`) and orchestrator scratch workspaces are
 * excluded so Proto never writes `.open-design/` into external source repos.
 */
export function isPortableProject(project: { metadata?: Record<string, unknown> | null } | null | undefined): boolean {
  if (!project) return false;
  const meta = project.metadata;
  if (isOrchestratorScratchWorkspace(meta)) return false;
  if (!meta || typeof meta !== 'object') return true;
  if (meta.importedFrom === 'project-location' || typeof meta.projectLocationId === 'string') {
    return true;
  }
  if (typeof meta.baseDir === 'string' && path.isAbsolute(path.normalize(meta.baseDir))) {
    return false;
  }
  return true;
}

export function buildProjectManifestFromRow(project: Record<string, any>): ProjectManifest {
  const metadata = sanitizePortableProjectMetadata(project.metadata);
  return {
    schemaVersion: 1,
    id: String(project.id),
    name: String(project.name ?? project.id),
    createdAt: Number(project.createdAt ?? Date.now()),
    updatedAt: Number(project.updatedAt ?? project.createdAt ?? Date.now()),
    skillId: typeof project.skillId === 'string' ? project.skillId : null,
    designSystemId: typeof project.designSystemId === 'string' ? project.designSystemId : null,
    ...(project.customInstructions !== undefined
      ? { customInstructions: project.customInstructions ?? null }
      : {}),
    ...(project.pendingPrompt !== undefined ? { pendingPrompt: project.pendingPrompt ?? null } : {}),
    ...(project.trashedAt !== undefined ? { trashedAt: project.trashedAt ?? null } : {}),
    ...(metadata ? { metadata } : {}),
  };
}

function normalizeSessionMode(value: unknown): ChatSessionMode {
  return value === 'chat' || value === 'plan' ? value : 'design';
}

function toPortableChatMessage(message: Record<string, any>): PortableChatMessage {
  const runStatus =
    typeof message.runStatus === 'string' && TERMINAL_RUN_STATUSES.has(message.runStatus)
      ? (message.runStatus as 'succeeded' | 'failed' | 'canceled')
      : undefined;
  const boundedEvents = Array.isArray(message.events)
    ? [...boundPersistedAgentEvents(message.events)]
    : undefined;
  const sessionMode =
    message.sessionMode === 'design' || message.sessionMode === 'chat' || message.sessionMode === 'plan'
      ? (message.sessionMode as ChatSessionMode)
      : undefined;
  return {
    id: String(message.id),
    role: String(message.role),
    content: typeof message.content === 'string' ? message.content : '',
    ...(typeof message.agentId === 'string' ? { agentId: message.agentId } : {}),
    ...(typeof message.agentName === 'string' ? { agentName: message.agentName } : {}),
    ...(runStatus ? { runStatus } : {}),
    ...(boundedEvents && boundedEvents.length > 0 ? { events: boundedEvents } : {}),
    ...(Array.isArray(message.attachments) && message.attachments.length > 0
      ? { attachments: message.attachments }
      : {}),
    ...(Array.isArray(message.commentAttachments) && message.commentAttachments.length > 0
      ? { commentAttachments: message.commentAttachments }
      : {}),
    ...(Array.isArray(message.producedFiles) && message.producedFiles.length > 0
      ? { producedFiles: message.producedFiles }
      : {}),
    ...(Array.isArray(message.traceObjectFiles) && message.traceObjectFiles.length > 0
      ? { traceObjectFiles: message.traceObjectFiles }
      : {}),
    ...(message.feedback !== undefined && message.feedback !== null
      ? { feedback: message.feedback }
      : {}),
    ...(Array.isArray(message.preTurnFileNames) && message.preTurnFileNames.length > 0
      ? { preTurnFileNames: message.preTurnFileNames }
      : {}),
    ...(sessionMode ? { sessionMode } : {}),
    ...(message.forkedInto ? { forkedInto: message.forkedInto } : {}),
    ...(typeof message.cancelOrigin === 'string' ? { cancelOrigin: message.cancelOrigin } : {}),
    createdAt: Number(message.createdAt ?? Date.now()),
    ...(typeof message.startedAt === 'number' && Number.isFinite(message.startedAt)
      ? { startedAt: message.startedAt }
      : {}),
    ...(typeof message.endedAt === 'number' && Number.isFinite(message.endedAt)
      ? { endedAt: message.endedAt }
      : {}),
  };
}

export function buildProjectConversationsSnapshotFromDb(
  db: SqliteDb,
  projectId: string,
): ProjectConversationsSnapshot {
  const rawConversations = listConversations(db, projectId);
  const conversations: PortableConversation[] = rawConversations.map((conv: Record<string, any>) => {
    const rawMessages = listMessages(db, String(conv.id));
    return {
      id: String(conv.id),
      title: typeof conv.title === 'string' ? conv.title : null,
      sessionMode: normalizeSessionMode(conv.sessionMode),
      createdAt: Number(conv.createdAt ?? Date.now()),
      updatedAt: Number(conv.updatedAt ?? conv.createdAt ?? Date.now()),
      messages: rawMessages.map((msg: Record<string, any>) => toPortableChatMessage(msg)),
    };
  });
  return {
    schemaVersion: 1,
    projectId,
    updatedAt: Date.now(),
    conversations,
  };
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function syncProjectManifestToDisk(
  db: SqliteDb,
  projectsDir: string,
  projectId: string,
  opts: { createDir?: boolean } = {},
): Promise<boolean> {
  return enqueueProjectSync(projectId, async () => {
    const project = getProject(db, projectId);
    if (!project || !isPortableProject(project)) return;
    let projectDirPath: string;
    try {
      projectDirPath = resolveProjectDir(projectsDir, project.id, project.metadata);
    } catch {
      return;
    }
    if (!opts.createDir && !(await pathExists(projectDirPath))) {
      return;
    }
    if (opts.createDir) {
      await mkdir(projectDirPath, { recursive: true });
    }
    await writeProjectManifest(projectDirPath, buildProjectManifestFromRow(project));
    await syncProjectEmbeddedDesignSystem(
      projectDirPath,
      project.designSystemId,
      path.join(path.dirname(projectsDir), 'design-systems'),
    );
  }).then(() => true, (err) => {
    console.warn(`[portable-project] manifest sync failed for ${projectId}:`, String(err));
    return false;
  });
}

export async function syncProjectConversationsToDisk(
  db: SqliteDb,
  projectsDir: string,
  projectId: string,
  opts: { createDir?: boolean } = {},
): Promise<boolean> {
  return enqueueProjectSync(projectId, async () => {
    const project = getProject(db, projectId);
    if (!project || !isPortableProject(project)) return;
    let projectDirPath: string;
    try {
      projectDirPath = resolveProjectDir(projectsDir, project.id, project.metadata);
    } catch {
      return;
    }
    if (!opts.createDir && !(await pathExists(projectDirPath))) {
      return;
    }
    if (opts.createDir) {
      await mkdir(projectDirPath, { recursive: true });
    }
    const snapshot = buildProjectConversationsSnapshotFromDb(db, project.id);
    await writeProjectConversationsSnapshot(projectDirPath, snapshot);
  }).then(() => true, (err) => {
    console.warn(`[portable-project] conversations sync failed for ${projectId}:`, String(err));
    return false;
  });
}

export async function syncProjectSnapshotToDisk(
  db: SqliteDb,
  projectsDir: string,
  projectId: string,
  opts: { createDir?: boolean } = {},
): Promise<boolean> {
  return enqueueProjectSync(projectId, async () => {
    const project = getProject(db, projectId);
    if (!project || !isPortableProject(project)) return;
    let projectDirPath: string;
    try {
      projectDirPath = resolveProjectDir(projectsDir, project.id, project.metadata);
    } catch {
      return;
    }
    if (!opts.createDir && !(await pathExists(projectDirPath))) {
      return;
    }
    if (opts.createDir) {
      await mkdir(projectDirPath, { recursive: true });
    }
    await writeProjectManifest(projectDirPath, buildProjectManifestFromRow(project));
    await syncProjectEmbeddedDesignSystem(
      projectDirPath,
      project.designSystemId,
      path.join(path.dirname(projectsDir), 'design-systems'),
    );
    const snapshot = buildProjectConversationsSnapshotFromDb(db, project.id);
    await writeProjectConversationsSnapshot(projectDirPath, snapshot);
  }).then(() => true, (err) => {
    console.warn(`[portable-project] full snapshot sync failed for ${projectId}:`, String(err));
    return false;
  });
}

export function scheduleProjectManifestSync(
  db: SqliteDb,
  projectsDir: string,
  projectId: string,
): void {
  void syncProjectManifestToDisk(db, projectsDir, projectId, { createDir: false });
}

export function scheduleProjectConversationsSync(
  db: SqliteDb,
  projectsDir: string,
  projectId: string,
): void {
  void syncProjectConversationsToDisk(db, projectsDir, projectId, { createDir: false });
}

export function scheduleProjectSnapshotSync(
  db: SqliteDb,
  projectsDir: string,
  projectId: string,
  opts: { createDir?: boolean } = {},
): void {
  void syncProjectSnapshotToDisk(db, projectsDir, projectId, opts);
}

/**
 * Safely deletes an external project-location directory on permanent project
 * deletion (`DELETE /api/projects/:id`), so a permanently deleted project does
 * not reappear on the next auto-scan.
 *
 * Strictly refuses to delete:
 *  - user-owned imported folders (`importedFrom !== 'project-location'`)
 *  - directories outside the configured external project locations
 *  - symlinks or directories whose `.open-design/project.json` id does not match
 */
export async function removeExternalProjectLocationDir(
  project: { id: string; metadata?: Record<string, unknown> | null },
  locations: ProjectLocation[],
): Promise<boolean> {
  const meta = project.metadata;
  if (!meta || meta.importedFrom !== 'project-location' || typeof meta.baseDir !== 'string') {
    return false;
  }
  const externalLocations = locations.filter((loc) => !loc.builtIn);
  if (externalLocations.length === 0) return false;
  let info;
  try {
    info = await lstat(meta.baseDir);
  } catch {
    return false;
  }
  if (!info.isDirectory() || info.isSymbolicLink()) return false;
  let canonicalDir: string;
  try {
    canonicalDir = await realpath(meta.baseDir);
  } catch {
    return false;
  }
  let insideConfiguredExternalLocation = false;
  for (const loc of externalLocations) {
    let canonicalLoc: string;
    try {
      canonicalLoc = await realpath(loc.path);
    } catch {
      continue;
    }
    const rel = path.relative(canonicalLoc, canonicalDir);
    if (rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      insideConfiguredExternalLocation = true;
      break;
    }
  }
  if (!insideConfiguredExternalLocation) return false;
  const manifest = await readProjectManifest(canonicalDir).catch(() => null);
  if (!manifest || manifest.id !== project.id) return false;
  await rm(canonicalDir, { recursive: true, force: true });
  return true;
}

export interface ScanLocationsIntoDbOptions {
  db: SqliteDb;
  projectsDir: string;
  locations: ProjectLocation[];
  includeBuiltIn?: boolean;
  /**
   * When true, projects that are already registered are refreshed from
   * their on-disk `.open-design/` snapshot (Git pull flow: a teammate's
   * pushed rename/settings/chat turns become visible locally). Snapshot
   * data is merged in — conversations/messages are upserted, local
   * conversations absent from the snapshot are kept, and the project's
   * sqlite `updatedAt` is never rewound below its current value.
   */
  refreshExisting?: boolean;
  createHome?: WorkspaceResourceContext | null;
  randomId?: () => string;
}

export interface ScanLocationsIntoDbResult {
  scanned: number;
  imported: any[];
  existing: string[];
  relocated: string[];
  refreshed: string[];
  skipped: Array<{ path: string; reason: string }>;
}

function normalizePathForCompare(p: string): string {
  const normalized = path.normalize(p);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * Refresh one already-registered project from its on-disk snapshot.
 * Manifest fields win when present in the snapshot; machine-local
 * metadata keys (`baseDir`, `projectLocationId`, …) are preserved from
 * the local row. Conversations/messages are upserted by id; local
 * conversations missing from the snapshot are kept (never deleted).
 * Returns true when anything actually changed.
 */
async function refreshProjectFromSnapshot(
  db: SqliteDb,
  projectId: string,
  manifest: ProjectManifest,
  dir: string,
): Promise<boolean> {
  const current = getProject(db, projectId);
  if (!current) return false;
  let changed = false;

  const portableMetadata = sanitizePortableProjectMetadata(manifest.metadata) ?? null;
  const mergedMetadata = {
    ...(current.metadata ?? {}),
    ...(portableMetadata ?? {}),
  };
  // Machine-local keys must survive a refresh from a snapshot written on
  // another device (they are stripped from portable snapshots already,
  // but stay explicit about the ones this location scan depends on).
  for (const key of ['baseDir', 'projectLocationId', 'importedFrom'] as const) {
    const localValue = (current.metadata as Record<string, unknown> | null)?.[key];
    if (localValue !== undefined) {
      (mergedMetadata as Record<string, unknown>)[key] = localValue;
    }
  }
  const patch: Record<string, unknown> = { metadata: mergedMetadata };
  if (typeof manifest.name === 'string' && manifest.name !== current.name) {
    patch.name = manifest.name;
    changed = true;
  }
  if (manifest.skillId !== undefined && manifest.skillId !== (current.skillId ?? null)) {
    patch.skillId = manifest.skillId;
    changed = true;
  }
  if (
    manifest.designSystemId !== undefined
    && manifest.designSystemId !== (current.designSystemId ?? null)
  ) {
    patch.designSystemId = manifest.designSystemId;
    changed = true;
  }
  if (
    manifest.customInstructions !== undefined
    && (manifest.customInstructions ?? null) !== (current.customInstructions ?? null)
  ) {
    patch.customInstructions = manifest.customInstructions ?? null;
    changed = true;
  }
  if (JSON.stringify(mergedMetadata) !== JSON.stringify(current.metadata ?? {})) {
    changed = true;
  }
  const snapshotUpdatedAt =
    typeof manifest.updatedAt === 'number' ? manifest.updatedAt : current.updatedAt;
  patch.updatedAt = Math.max(snapshotUpdatedAt, current.updatedAt ?? 0);

  const snapshot = await readProjectConversationsSnapshot(dir);
  const conversations =
    snapshot && snapshot.projectId === projectId ? snapshot.conversations : [];

  db.transaction(() => {
    updateProject(db, projectId, patch);
    for (const conv of conversations) {
      const existingConv = getConversation(db, conv.id);
      if (existingConv) {
        if (
          existingConv.title !== (conv.title ?? null)
          || existingConv.sessionMode !== conv.sessionMode
        ) {
          updateConversation(db, conv.id, {
            title: conv.title ?? null,
            sessionMode: conv.sessionMode,
            updatedAt: conv.updatedAt,
          });
          changed = true;
        }
      } else {
        insertConversation(db, {
          id: conv.id,
          projectId,
          title: conv.title ?? null,
          sessionMode: conv.sessionMode,
          createdAt: conv.createdAt,
          updatedAt: conv.updatedAt,
        });
        changed = true;
      }
      for (const msg of conv.messages) {
        const before = db
          .prepare(`SELECT content FROM messages WHERE id = ?`)
          .get(msg.id) as { content?: string } | undefined;
        upsertMessage(db, conv.id, {
          id: msg.id,
          role: msg.role,
          content: msg.content,
          agentId: msg.agentId ?? null,
          agentName: msg.agentName ?? null,
          runStatus: msg.runStatus ?? null,
          events: msg.events,
          attachments: msg.attachments,
          commentAttachments: msg.commentAttachments,
          producedFiles: msg.producedFiles,
          traceObjectFiles: msg.traceObjectFiles,
          feedback: msg.feedback,
          preTurnFileNames: msg.preTurnFileNames,
          sessionMode: msg.sessionMode ?? null,
          forkedInto: msg.forkedInto ?? null,
          cancelOrigin: msg.cancelOrigin ?? null,
          createdAt: msg.createdAt,
          startedAt: msg.startedAt ?? null,
          endedAt: msg.endedAt ?? null,
        });
        if (!before || before.content !== msg.content) changed = true;
      }
    }
  })();
  return changed;
}

export async function scanLocationsIntoDb(
  opts: ScanLocationsIntoDbOptions,
): Promise<ScanLocationsIntoDbResult> {
  const {
    db,
    locations,
    includeBuiltIn = false,
    refreshExisting = false,
    createHome = null,
    randomId = () => randomUUID(),
  } = opts;
  const imported: any[] = [];
  const existing: string[] = [];
  const relocated: string[] = [];
  const refreshed: string[] = [];
  const skipped: Array<{ path: string; reason: string }> = [];
  let scanned = 0;
  const now = Date.now();

  const builtInLocation = locations.find((loc) => loc.builtIn);
  const userDesignSystemsDir = builtInLocation
    ? path.join(path.dirname(builtInLocation.path), 'design-systems')
    : null;

  for (const location of locations) {
    let found: Array<{ dir: string; manifest: ProjectManifest }>;
    try {
      found = await scanProjectLocation(location);
    } catch (err: any) {
      if (location.builtIn && err?.code === 'ENOENT') continue;
      skipped.push({ path: location.path, reason: String(err?.message ?? err) });
      continue;
    }

    for (const entry of found) {
      if (userDesignSystemsDir) {
        await hydrateProjectEmbeddedDesignSystem(entry.dir, userDesignSystemsDir).catch((err) => {
          console.warn(`[portable-project] design system hydration failed for ${entry.dir}:`, String(err));
        });
      }
      const { manifest } = entry;
      const existingProject = getProject(db, manifest.id);

      if (existingProject) {
        // For built-in locations, only report already-registered projects when
        // the caller explicitly asks for `includeBuiltIn`. Unregistered folders
        // copied into built-in storage are always imported below.
        if (location.builtIn) {
          if (includeBuiltIn) {
            scanned += 1;
            existing.push(manifest.id);
          }
          continue;
        }
        scanned += 1;
        const existingBaseDir =
          typeof existingProject.metadata?.baseDir === 'string'
            ? existingProject.metadata.baseDir
            : null;
        if (
          existingBaseDir
          && normalizePathForCompare(existingBaseDir) !== normalizePathForCompare(entry.dir)
        ) {
          const oldExists = await pathExists(existingBaseDir);
          if (
            !oldExists
            && (existingProject.metadata?.importedFrom === 'project-location'
              || typeof existingProject.metadata?.projectLocationId === 'string')
          ) {
            if (found.filter(item => item.manifest.id === manifest.id).length !== 1) {
              skipped.push({ path: entry.dir, reason: 'ambiguous project id' });
              continue;
            }
            updateProject(db, manifest.id, {
              name: path.basename(entry.dir).normalize('NFC'),
              metadata: {
                ...(existingProject.metadata ?? {}),
                baseDir: entry.dir,
                importedFrom: 'project-location',
                projectLocationId: location.id,
              },
              updatedAt: existingProject.updatedAt,
            });
            await syncProjectManifestToDisk(db, opts.projectsDir, manifest.id);
            relocated.push(manifest.id);
            existing.push(manifest.id);
          } else {
            skipped.push({
              path: entry.dir,
              reason: 'project id already registered at another path',
            });
          }
          continue;
        }
        if (refreshExisting) {
          try {
            if (await refreshProjectFromSnapshot(db, manifest.id, manifest, entry.dir)) {
              refreshed.push(manifest.id);
            }
          } catch (err: any) {
            skipped.push({ path: entry.dir, reason: String(err?.message ?? err) });
          }
        }
        existing.push(manifest.id);
        continue;
      }

      // Built-in projects resolve by `<PROJECTS_DIR>/<id>`, so a folder copied
      // directly into built-in storage must have a directory name matching its
      // manifest id.
      if (location.builtIn && path.basename(entry.dir) !== manifest.id) {
        scanned += 1;
        skipped.push({
          path: entry.dir,
          reason: 'built-in project folder name must match manifest id',
        });
        continue;
      }

      scanned += 1;
      try {
        const conversationsSnapshot = await readProjectConversationsSnapshot(entry.dir);
        const restoredConversations =
          conversationsSnapshot && conversationsSnapshot.projectId === manifest.id
            ? conversationsSnapshot.conversations
            : [];
        const portableMetadata = sanitizePortableProjectMetadata(manifest.metadata) ?? {};
        const metadata = location.builtIn
          ? {
              kind: 'prototype',
              ...portableMetadata,
            }
          : {
              kind: 'prototype',
              ...portableMetadata,
              baseDir: entry.dir,
              importedFrom: 'project-location',
              projectLocationId: location.id,
            };

        const project = db.transaction(() => {
          const inserted = insertProject(db, {
            id: manifest.id,
            name: manifest.name,
            skillId: manifest.skillId ?? null,
            designSystemId: manifest.designSystemId ?? null,
            pendingPrompt: manifest.pendingPrompt ?? null,
            metadata,
            customInstructions: manifest.customInstructions ?? null,
            createdAt: manifest.createdAt,
            updatedAt: manifest.updatedAt,
          });
          if (manifest.trashedAt != null) {
            updateProject(db, manifest.id, {
              trashedAt: manifest.trashedAt,
              updatedAt: manifest.updatedAt,
            });
          }

          if (restoredConversations.length > 0) {
            for (const conv of restoredConversations) {
              const existingConv = db
                .prepare(`SELECT id FROM conversations WHERE id = ?`)
                .get(conv.id) as { id: string } | undefined;
              const convId = existingConv ? randomId() : conv.id;
              insertConversation(db, {
                id: convId,
                projectId: manifest.id,
                title: conv.title ?? null,
                sessionMode: conv.sessionMode,
                createdAt: conv.createdAt,
                updatedAt: conv.updatedAt,
              });
              for (const msg of conv.messages) {
                const existingMsg = db
                  .prepare(`SELECT id FROM messages WHERE id = ?`)
                  .get(msg.id) as { id: string } | undefined;
                const msgId = existingMsg ? randomId() : msg.id;
                upsertMessage(db, convId, {
                  id: msgId,
                  role: msg.role,
                  content: msg.content,
                  agentId: msg.agentId ?? null,
                  agentName: msg.agentName ?? null,
                  runStatus: msg.runStatus ?? null,
                  events: msg.events,
                  attachments: msg.attachments,
                  commentAttachments: msg.commentAttachments,
                  producedFiles: msg.producedFiles,
                  traceObjectFiles: msg.traceObjectFiles,
                  feedback: msg.feedback,
                  preTurnFileNames: msg.preTurnFileNames,
                  sessionMode: msg.sessionMode ?? null,
                  forkedInto: msg.forkedInto ?? null,
                  cancelOrigin: msg.cancelOrigin ?? null,
                  createdAt: msg.createdAt,
                  startedAt: msg.startedAt ?? null,
                  endedAt: msg.endedAt ?? null,
                });
              }
            }
          } else {
            insertConversation(db, {
              id: randomId(),
              projectId: manifest.id,
              title: null,
              createdAt: now,
              updatedAt: now,
            });
          }

          bindCreatedProjectToWorkspace(
            (input) => ensureWorkspaceProject(db, input),
            createHome,
            manifest.id,
            now,
          );
          return getProject(db, manifest.id) ?? inserted;
        })();

        if (project) imported.push(project);
      } catch (err: any) {
        skipped.push({ path: entry.dir, reason: String(err?.message ?? err) });
      }
    }
  }

  return { scanned, imported, existing, relocated, refreshed, skipped };
}

export interface BackfillPortableProjectsResult {
  checked: number;
  backfilledManifests: number;
  backfilledConversations: number;
  failed: number;
}

/**
 * One-pass non-destructive backfill for projects created before self-contained
 * project folders existed. Only writes files that are currently missing so
 * existing user-edited manifests or snapshots are never clobbered.
 */
export async function backfillPortableProjects(opts: {
  db: SqliteDb;
  projectsDir: string;
}): Promise<BackfillPortableProjectsResult> {
  const { db, projectsDir } = opts;
  const projects = listProjects(db);
  let checked = 0;
  let backfilledManifests = 0;
  let backfilledConversations = 0;
  let failed = 0;

  for (const project of projects) {
    if (!isPortableProject(project)) continue;
    checked += 1;
    try {
      const dir = resolveProjectDir(projectsDir, project.id, project.metadata);
      const isExternal =
        typeof project.metadata?.baseDir === 'string' && path.isAbsolute(project.metadata.baseDir);
      // Do not conjure up missing external directories (an unmounted USB/drive);
      // only backfill when the external project folder is present. Built-in
      // managed folders are always under PROJECTS_DIR and safe to materialize.
      if (isExternal && !(await pathExists(dir))) continue;
      if (!isExternal) {
        await mkdir(dir, { recursive: true });
      }
      const hasManifest = await pathExists(manifestPath(dir));
      const hasConversations = await pathExists(conversationsSnapshotPath(dir));
      if (!hasManifest) {
        await writeProjectManifest(dir, buildProjectManifestFromRow(project));
        backfilledManifests += 1;
      }
      if (!hasConversations) {
        const snapshot = buildProjectConversationsSnapshotFromDb(db, project.id);
        await writeProjectConversationsSnapshot(dir, snapshot);
        backfilledConversations += 1;
      }
    } catch {
      failed += 1;
    }
  }

  return { checked, backfilledManifests, backfilledConversations, failed };
}

export interface StartupReconcileResult {
  backfill: BackfillPortableProjectsResult;
  scan: ScanLocationsIntoDbResult;
}

export async function reconcilePortableProjectsOnStartup(opts: {
  db: SqliteDb;
  projectsDir: string;
  locations: ProjectLocation[];
  randomId?: () => string;
}): Promise<StartupReconcileResult> {
  const backfill = await backfillPortableProjects({
    db: opts.db,
    projectsDir: opts.projectsDir,
  });
  const scan = await scanLocationsIntoDb({
    db: opts.db,
    projectsDir: opts.projectsDir,
    locations: opts.locations,
    includeBuiltIn: true,
    createHome: null,
    ...(opts.randomId ? { randomId: opts.randomId } : {}),
  });
  return { backfill, scan };
}
