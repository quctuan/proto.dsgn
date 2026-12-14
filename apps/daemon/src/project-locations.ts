import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  ChatSessionMode,
  PortableChatMessage,
  PortableConversation,
  ProjectConversationsSnapshot,
  ProjectManifest,
} from '@open-design/contracts';
import type { ProjectLocationPrefs } from './app-config.js';
import { expandHomePrefix } from './home-expansion.js';
import { isSafeId } from './projects.js';

export type {
  PortableChatMessage,
  PortableConversation,
  ProjectConversationsSnapshot,
  ProjectManifest,
};

export const BUILT_IN_PROJECT_LOCATION_ID = 'default';
export const PROJECT_METADATA_DIR_NAME = '.open-design';
export const PROJECT_MANIFEST_RELATIVE_PATH = path.join(PROJECT_METADATA_DIR_NAME, 'project.json');
export const PROJECT_CONVERSATIONS_RELATIVE_PATH = path.join(
  PROJECT_METADATA_DIR_NAME,
  'conversations.json',
);

export const NON_PORTABLE_PROJECT_METADATA_KEYS: ReadonlySet<string> = new Set([
  'baseDir',
  'linkedDirs',
  'projectLocationId',
  'importedFrom',
  'fromTrustedPicker',
  'orchestratorWorkspace',
  '_commentFiles',
  'localCatalogScopes',
  'scenarioBinding',
  'strategyBinding',
  'exampleBinding',
]);

const TERMINAL_PORTABLE_RUN_STATUSES: ReadonlySet<string> = new Set([
  'succeeded',
  'failed',
  'canceled',
]);

export interface ProjectLocation extends ProjectLocationPrefs {
  builtIn?: boolean;
}

export function builtInProjectLocation(projectsDir: string): ProjectLocation {
  return {
    id: BUILT_IN_PROJECT_LOCATION_ID,
    name: 'OpenDesign projects',
    path: projectsDir,
    builtIn: true,
  };
}

export function allProjectLocations(projectsDir: string, external: ProjectLocationPrefs[] | undefined): ProjectLocation[] {
  return [builtInProjectLocation(projectsDir), ...(external ?? [])];
}

export function locationProjectDir(location: ProjectLocation, projectId: string): string {
  if (!isSafeId(projectId)) throw new Error('invalid project id');
  return path.join(location.path, projectId);
}

function assertInsideLocation(locationRoot: string, projectDir: string): void {
  const relative = path.relative(locationRoot, projectDir);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('project directory escapes project location');
  }
}

function isSafeChildDirName(childName: string): boolean {
  if (!childName || childName === '.' || childName === '..') return false;
  if (childName.startsWith('.')) return false;
  if (childName.includes('/') || childName.includes('\\') || childName.includes('\0')) return false;
  return true;
}

export async function createLocationProjectDir(location: ProjectLocation, projectId: string): Promise<string> {
  const root = await realpath(location.path);
  const target = locationProjectDir({ ...location, path: root }, projectId);
  await mkdir(target, { recursive: false });
  const info = await lstat(target);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('project directory must be a real directory');
  const canonical = await realpath(target);
  assertInsideLocation(root, canonical);
  return canonical;
}

const PROJECT_FOLDER_NAME_MAX_LENGTH = 80;

/**
 * Folder name for a newly created location project, derived from the project
 * name the user sees in the app so the folder is recognizable in Finder /
 * Explorer and in the shared team Git repo. The project id stays an opaque
 * UUID inside the manifest; only the directory name changes. Characters that
 * are unsafe in paths (or that the location scan rejects) are replaced, and
 * leading/trailing dots and spaces are stripped for Windows safety.
 */
export function projectFolderNameFromProjectName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '');
  const truncated = cleaned
    .slice(0, PROJECT_FOLDER_NAME_MAX_LENGTH)
    .trim()
    .replace(/[.\s]+$/, '');
  return truncated || 'Untitled project';
}

/**
 * Create the directory for a new project inside an external location, named
 * after the project. When the name is already taken inside the location,
 * suffixes ` (2)`, ` (3)`, ... are tried. An existing entry (including a
 * symlink) is never reused or followed — `mkdir` with `recursive: false`
 * fails on it and the next candidate is attempted.
 */
export async function createLocationProjectDirForName(
  location: ProjectLocation,
  projectName: string,
): Promise<string> {
  const root = await realpath(location.path);
  const baseName = projectFolderNameFromProjectName(projectName);
  for (let attempt = 1; attempt <= 100; attempt += 1) {
    const candidate = attempt === 1 ? baseName : `${baseName} (${attempt})`;
    const target = path.join(root, candidate);
    assertInsideLocation(root, target);
    try {
      await mkdir(target, { recursive: false });
    } catch (err: any) {
      if (err?.code === 'EEXIST') continue;
      throw err;
    }
    const info = await lstat(target);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('project directory must be a real directory');
    const canonical = await realpath(target);
    assertInsideLocation(root, canonical);
    return canonical;
  }
  throw new Error('could not allocate a project directory name');
}

export async function canonicalLocationChildDir(location: ProjectLocation, childName: string): Promise<string> {
  const root = await realpath(location.path);
  if (location.builtIn ? !isSafeId(childName) : !isSafeChildDirName(childName)) {
    throw new Error('invalid project directory name');
  }
  const target = path.join(root, childName);
  const info = await lstat(target);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('project directory must be a real directory');
  const canonical = await realpath(target);
  assertInsideLocation(root, canonical);
  return canonical;
}

export function manifestPath(projectDir: string): string {
  return path.join(projectDir, PROJECT_MANIFEST_RELATIVE_PATH);
}

export function conversationsSnapshotPath(projectDir: string): string {
  return path.join(projectDir, PROJECT_CONVERSATIONS_RELATIVE_PATH);
}

export async function ensureProjectLocation(locationPath: string): Promise<string> {
  const expanded = expandHomePrefix(locationPath.trim());
  if (!path.isAbsolute(expanded)) throw new Error(`project location must be an absolute path: ${locationPath}`);
  await mkdir(expanded, { recursive: true });
  return realpath(expanded);
}

export function sanitizePortableProjectMetadata(
  metadata: unknown,
): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata as Record<string, unknown>)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (NON_PORTABLE_PROJECT_METADATA_KEYS.has(key)) continue;
    if (value === undefined) continue;
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

async function writeJsonAtomic(filePath: string, payload: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    await rename(tmpPath, filePath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}

export async function writeProjectManifest(projectDir: string, manifest: ProjectManifest): Promise<void> {
  const sanitizedMetadata = sanitizePortableProjectMetadata(manifest.metadata);
  const payload: ProjectManifest = {
    schemaVersion: 1,
    id: manifest.id,
    name: manifest.name,
    createdAt: manifest.createdAt,
    updatedAt: manifest.updatedAt,
    skillId: manifest.skillId ?? null,
    designSystemId: manifest.designSystemId ?? null,
    ...(manifest.customInstructions !== undefined
      ? { customInstructions: manifest.customInstructions }
      : {}),
    ...(manifest.pendingPrompt !== undefined ? { pendingPrompt: manifest.pendingPrompt } : {}),
    ...(manifest.trashedAt !== undefined ? { trashedAt: manifest.trashedAt } : {}),
    ...(sanitizedMetadata ? { metadata: sanitizedMetadata } : {}),
  };
  await writeJsonAtomic(manifestPath(projectDir), payload);
}

export async function readProjectManifest(projectDir: string): Promise<ProjectManifest | null> {
  try {
    const raw = await readFile(manifestPath(projectDir), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (obj.schemaVersion !== 1) return null;
    if (typeof obj.id !== 'string' || !isSafeId(obj.id)) return null;
    if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
    const createdAt = typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now();
    const updatedAt = typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : createdAt;
    const customInstructions =
      typeof obj.customInstructions === 'string'
        ? obj.customInstructions.slice(0, 5000)
        : obj.customInstructions === null
          ? null
          : undefined;
    const pendingPrompt =
      typeof obj.pendingPrompt === 'string'
        ? obj.pendingPrompt
        : obj.pendingPrompt === null
          ? null
          : undefined;
    const trashedAt =
      typeof obj.trashedAt === 'number' && Number.isFinite(obj.trashedAt) && obj.trashedAt > 0
        ? obj.trashedAt
        : obj.trashedAt === null
          ? null
          : undefined;
    const metadata = sanitizePortableProjectMetadata(obj.metadata);
    return {
      schemaVersion: 1,
      id: obj.id,
      name: obj.name.trim(),
      createdAt,
      updatedAt,
      skillId: typeof obj.skillId === 'string' ? obj.skillId : null,
      designSystemId: typeof obj.designSystemId === 'string' ? obj.designSystemId : null,
      ...(customInstructions !== undefined ? { customInstructions } : {}),
      ...(pendingPrompt !== undefined ? { pendingPrompt } : {}),
      ...(trashedAt !== undefined ? { trashedAt } : {}),
      ...(metadata ? { metadata } : {}),
    };
  } catch (err: unknown) {
    const e = err as { code?: string; name?: string };
    if (e.code === 'ENOENT' || e.name === 'SyntaxError') return null;
    throw err;
  }
}

function normalizePortableSessionMode(value: unknown): ChatSessionMode {
  return value === 'chat' || value === 'plan' ? value : 'design';
}

function normalizeOptionalSessionMode(value: unknown): ChatSessionMode | null | undefined {
  if (value === 'design' || value === 'chat' || value === 'plan') return value;
  if (value === null) return null;
  return undefined;
}

function normalizeTerminalRunStatus(
  value: unknown,
): PortableChatMessage['runStatus'] {
  if (typeof value === 'string' && TERMINAL_PORTABLE_RUN_STATUSES.has(value)) {
    return value as 'succeeded' | 'failed' | 'canceled';
  }
  return undefined;
}

function normalizeStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const filtered = value.filter((item): item is string => typeof item === 'string');
  return filtered.length > 0 ? filtered : undefined;
}

function normalizeForkedInto(value: unknown): { title: string; conversationId: string } | null | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const rec = value as Record<string, unknown>;
  if (typeof rec.title === 'string' && typeof rec.conversationId === 'string') {
    return { title: rec.title, conversationId: rec.conversationId };
  }
  return undefined;
}

function parsePortableChatMessage(raw: unknown): PortableChatMessage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.role !== 'string' || !obj.role.trim()) return null;
  const content = typeof obj.content === 'string' ? obj.content : '';
  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now();
  const startedAt =
    typeof obj.startedAt === 'number' && Number.isFinite(obj.startedAt) ? obj.startedAt : undefined;
  const endedAt =
    typeof obj.endedAt === 'number' && Number.isFinite(obj.endedAt) ? obj.endedAt : undefined;
  const runStatus = normalizeTerminalRunStatus(obj.runStatus);
  const sessionMode = normalizeOptionalSessionMode(obj.sessionMode);
  const producedFiles = normalizeStringArray(obj.producedFiles);
  const traceObjectFiles = normalizeStringArray(obj.traceObjectFiles);
  const preTurnFileNames = normalizeStringArray(obj.preTurnFileNames);
  const forkedInto = normalizeForkedInto(obj.forkedInto);

  return {
    id: obj.id,
    role: obj.role,
    content,
    ...(typeof obj.agentId === 'string' ? { agentId: obj.agentId } : {}),
    ...(typeof obj.agentName === 'string' ? { agentName: obj.agentName } : {}),
    ...(runStatus ? { runStatus } : {}),
    ...(Array.isArray(obj.events) ? { events: obj.events } : {}),
    ...(Array.isArray(obj.attachments) ? { attachments: obj.attachments } : {}),
    ...(Array.isArray(obj.commentAttachments) ? { commentAttachments: obj.commentAttachments } : {}),
    ...(producedFiles ? { producedFiles } : {}),
    ...(traceObjectFiles ? { traceObjectFiles } : {}),
    ...(obj.feedback !== undefined && obj.feedback !== null ? { feedback: obj.feedback } : {}),
    ...(preTurnFileNames ? { preTurnFileNames } : {}),
    ...(sessionMode !== undefined ? { sessionMode } : {}),
    ...(forkedInto ? { forkedInto } : {}),
    ...(typeof obj.cancelOrigin === 'string' ? { cancelOrigin: obj.cancelOrigin } : {}),
    createdAt,
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...(endedAt !== undefined ? { endedAt } : {}),
  };
}

function parsePortableConversation(raw: unknown): PortableConversation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  const now = Date.now();
  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : now;
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : createdAt;
  const rawMessages = Array.isArray(obj.messages) ? obj.messages : [];
  const messages: PortableChatMessage[] = [];
  for (const item of rawMessages) {
    const parsed = parsePortableChatMessage(item);
    if (parsed) messages.push(parsed);
  }
  return {
    id: obj.id,
    title: typeof obj.title === 'string' ? obj.title : null,
    sessionMode: normalizePortableSessionMode(obj.sessionMode),
    createdAt,
    updatedAt,
    messages,
  };
}

export async function writeProjectConversationsSnapshot(
  projectDir: string,
  snapshot: ProjectConversationsSnapshot,
): Promise<void> {
  await writeJsonAtomic(conversationsSnapshotPath(projectDir), snapshot);
}

export async function readProjectConversationsSnapshot(
  projectDir: string,
): Promise<ProjectConversationsSnapshot | null> {
  try {
    const raw = await readFile(conversationsSnapshotPath(projectDir), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (obj.schemaVersion !== 1) return null;
    if (typeof obj.projectId !== 'string' || !isSafeId(obj.projectId)) return null;
    if (!Array.isArray(obj.conversations)) return null;
    const conversations: PortableConversation[] = [];
    for (const item of obj.conversations) {
      const parsedConv = parsePortableConversation(item);
      if (parsedConv) conversations.push(parsedConv);
    }
    const updatedAt =
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now();
    return {
      schemaVersion: 1,
      projectId: obj.projectId,
      updatedAt,
      conversations,
    };
  } catch (err: unknown) {
    const e = err as { code?: string; name?: string };
    if (e.code === 'ENOENT' || e.name === 'SyntaxError') return null;
    throw err;
  }
}

export async function scanProjectLocation(
  location: ProjectLocation,
): Promise<Array<{ dir: string; manifest: ProjectManifest }>> {
  const entries = await readdir(location.path, { withFileTypes: true });
  const found: Array<{ dir: string; manifest: ProjectManifest }> = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.')) continue;
    let dir: string;
    try {
      dir = await canonicalLocationChildDir(location, entry.name);
    } catch {
      continue;
    }
    const manifest = await readProjectManifest(dir);
    if (manifest) found.push({ dir, manifest });
  }
  return found;
}
