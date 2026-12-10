/** GET pages returns the index. GET pages?page=<uuid> returns Page history.
 * POST pages accepts one command. Requests are scoped by ?project=<id>.
 */
export type WorkbenchPageJson = null | boolean | number | string | WorkbenchPageJson[] | WorkbenchPageDocument;
export interface WorkbenchPageDocument { [key: string]: WorkbenchPageJson }

export interface WorkbenchPageMetadata {
  pageId: string;
  name: string;
  position: number;
  archivedAt: string | null;
}

export interface WorkbenchPageIndex {
  version: string;
  defaultPageId: string;
  /** Permanent fallback for older annotation and revision links. */
  legacyPageId: string;
  pages: WorkbenchPageMetadata[];
}

export interface WorkbenchPageIndexResponse {
  /** Explicit migration is required when this is null. */
  pageIndex: WorkbenchPageIndex | null;
}

export interface WorkbenchPageScreen {
  id: string;
  file: string;
  route?: string;
}

export interface WorkbenchPageSnapshot {
  entryFile: string | null;
  files: Record<string, string>;
  screens: WorkbenchPageScreen[];
  /** Both the existing board and User Flow document formats are preserved. */
  board: WorkbenchPageDocument | null;
  flow: WorkbenchPageDocument | null;
}

export interface WorkbenchPageLegacyRevision {
  id: number;
  label: string;
  createdAt?: number;
  bookmarked?: boolean;
  files: Record<string, string>;
}

export interface WorkbenchPageRevision extends Omit<WorkbenchPageLegacyRevision, 'files'> {
  snapshot: WorkbenchPageSnapshot;
}

export interface WorkbenchPageContentResponse {
  pageId: string;
  version: string;
  headRevisionId: number | null;
  revisions: WorkbenchPageRevision[];
}

/** Captured when a turn is sent. A null base identifies a Page with no revision. */
export interface WorkbenchPageRunTarget {
  readonly projectId: string;
  readonly pageId: string;
  readonly baseRevisionId: number | null;
  readonly turnId: string;
}

export type WorkbenchPageRunMode = 'Build' | 'Ask' | 'Plan';

/** Candidate only. The caller writes it using the Page version captured at Send. */
export interface WorkbenchPageRunResult {
  target: WorkbenchPageRunTarget;
  snapshot: WorkbenchPageSnapshot;
}

export interface WorkbenchPageRunPreparation {
  target: WorkbenchPageRunTarget;
  baseSnapshot: WorkbenchPageSnapshot | null;
  leaseId: string;
}

export interface WorkbenchPagePreviewTarget {
  pageId: string;
  revisionId: number;
}

/** Optional browser-only data. Durable legacy state takes precedence. */
export interface WorkbenchPageLegacyData {
  entryFile?: string;
  revisions?: WorkbenchPageLegacyRevision[];
  board?: WorkbenchPageDocument;
  flow?: WorkbenchPageDocument;
}

type IndexFence = { indexVersion: string };
type ContentFence = { pageId: string; pageVersion: string; baseRevisionId: number | null };

export type WorkbenchPageCommand = { requestId: string } & (
  | { operation: 'migrate'; legacy?: WorkbenchPageLegacyData }
  | (IndexFence & (
    | { operation: 'create'; name: string }
    | { operation: 'rename'; pageId: string; name: string }
    | { operation: 'reorder'; pageIds: string[] }
    | { operation: 'archive'; pageId: string }
    | { operation: 'restore'; pageId: string; name?: string }
  ))
  | (ContentFence & (
    | { operation: 'commit'; label: string; snapshot: WorkbenchPageSnapshot }
    | { operation: 'restore-revision'; label: string; revisionId: number }
  ))
);

/** Retries return the original receipt even if the current state has changed. */
export type WorkbenchPageCommandResponse =
  | { indexVersion: string; pageId: string | null }
  | { pageId: string; pageVersion: string; headRevisionId: number };

export const WORKBENCH_PAGE_ERRORS = {
  PWB01: [404, 'PAGE_NOT_FOUND', 'Page or revision not found.'],
  PWB02: [409, 'PAGE_MIGRATION_REQUIRED', 'Migrate the project before changing Pages.'],
  PWB03: [409, 'PAGE_VERSION_CONFLICT', 'This Page or Page list changed. Reload and try again.'],
  PWB04: [409, 'PAGE_ARCHIVED', 'Restore this Page before changing it.'],
  PWB05: [409, 'PAGE_NAME_CONFLICT', 'An active Page already uses this name.'],
  PWB06: [409, 'LAST_ACTIVE_PAGE', 'Keep at least one active Page.'],
  PWB07: [409, 'PAGE_REQUEST_CONFLICT', 'This request ID was already used for a different command.'],
  PWB08: [400, 'INVALID_PAGE_DATA', 'Page data is invalid.'],
  PWB09: [413, 'PAGE_STORAGE_LIMIT', 'This Page has reached its storage limit.'],
  PWB10: [409, 'PAGE_LEGACY_WRITE_BLOCKED', 'This project uses Pages. Reload with a Page-aware Workbench.'],
  PWB11: [409, 'PAGE_RUN_ACTIVE', 'An Agent turn is already running for this Project.'],
} as const;
type ErrorKey = keyof typeof WORKBENCH_PAGE_ERRORS;

export class WorkbenchPageError extends Error {
  readonly status: number;
  readonly code: typeof WORKBENCH_PAGE_ERRORS[ErrorKey][1];

  constructor(key: ErrorKey) {
    const [status, code, message] = WORKBENCH_PAGE_ERRORS[key];
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const WORKBENCH_PAGE_LEGACY_COLLECTIONS = ['revisions', 'board', 'flow'] as const;
export const WORKBENCH_PAGE_REQUEST_BYTES = 3_200_000;
export const WORKBENCH_PAGE_STORAGE_BYTES = 8_000_000;

export const isWorkbenchPageId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
export const isWorkbenchPageDocument = (value: unknown): value is WorkbenchPageDocument =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function requirePageData(condition: unknown): asserts condition {
  if (!condition) throw new WorkbenchPageError('PWB08');
}

function validatePageJson(value: unknown) {
  try {
    JSON.stringify(value, (key, item: unknown) => {
      requirePageData(!/[\0\ud800-\udfff]/u.test(key)
        && (typeof item !== 'string' || !/[\0\ud800-\udfff]/u.test(item))
        && (typeof item !== 'number' || Number.isFinite(item)));
      return item;
    });
  } catch {
    throw new WorkbenchPageError('PWB08');
  }
}

export function isWorkbenchPageFile(path: string): boolean {
  return Array.from(path).length <= 160 && !/[\\:%<>"|?*\p{Cc}\ud800-\udfff]/u.test(path)
    && path.split('/').every(part => part.length > 0 && !part.startsWith('.') && !/[. ]$/.test(part)
      && !/^(?:aux|con|nul|prn|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
}

export const isWorkbenchPageEntry = (path: string): boolean =>
  isWorkbenchPageFile(path) && /\.(?:html?|[jt]sx)$/i.test(path);

function validFiles(value: unknown): value is Record<string, string> {
  if (!isWorkbenchPageDocument(value)) return false;
  const paths = Object.keys(value).map(path => path.toLowerCase());
  const unique = new Set(paths);
  return unique.size === paths.length && paths.every(path => {
    const parts = path.split('/');
    return parts.every((_, i) => i === parts.length - 1 || !unique.has(parts.slice(0, i + 1).join('/')));
  }) && Object.entries(value).every(([path, content]) => isWorkbenchPageFile(path) && typeof content === 'string'
    && !content.includes('\0') && !/[\ud800-\udfff]/u.test(content));
}

export const isWorkbenchPageRevisionId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function parseWorkbenchPageRunTarget(value: unknown): WorkbenchPageRunTarget {
  requirePageData(isWorkbenchPageDocument(value));
  const { projectId, pageId, baseRevisionId, turnId } = value;
  requirePageData((projectId === 'atlas' || isWorkbenchPageId(projectId)) && isWorkbenchPageId(pageId)
    && (baseRevisionId === null || isWorkbenchPageRevisionId(baseRevisionId)) && isWorkbenchPageId(turnId));
  return { projectId, pageId, baseRevisionId, turnId };
}

export function matchesWorkbenchPageRunTarget(value: unknown, target: WorkbenchPageRunTarget): boolean {
  return isWorkbenchPageDocument(value) && target.projectId === value.projectId && target.pageId === value.pageId
    && target.baseRevisionId === value.baseRevisionId && target.turnId === value.turnId;
}

export function resolveWorkbenchPageRunBase(content: WorkbenchPageContentResponse, target: WorkbenchPageRunTarget) {
  if (content.pageId !== target.pageId) throw new WorkbenchPageError('PWB01');
  if (content.headRevisionId !== target.baseRevisionId) throw new WorkbenchPageError('PWB03');
  if (target.baseRevisionId === null) return null;
  const revision = content.revisions.find(item => item.id === target.baseRevisionId);
  if (!revision) throw new WorkbenchPageError('PWB01');
  return revision.snapshot;
}

export function resolveWorkbenchPagePreview(content: WorkbenchPageContentResponse, target: WorkbenchPagePreviewTarget, entry: string) {
  if (content.pageId !== target.pageId) throw new WorkbenchPageError('PWB01');
  const snapshot = content.revisions.find(item => item.id === target.revisionId)?.snapshot;
  if (!snapshot || !Object.hasOwn(snapshot.files, entry)
    || (entry !== snapshot.entryFile && !snapshot.screens.some(screen => screen.file === entry))) {
    throw new WorkbenchPageError('PWB01');
  }
  return snapshot;
}

export function isWorkbenchPageRunFile(path: string): boolean {
  return isWorkbenchPageFile(path) && !path.split('/').some(part =>
    /^(?:attachments|node_modules|tmp|temp|__pycache__)$/i.test(part));
}

const pageFlowFile = 'user-flow.json';

export function stageWorkbenchPageRunFiles(base: WorkbenchPageSnapshot | null): Record<string, string> {
  const files = Object.fromEntries(Object.entries(base?.files ?? {}).filter(([path]) => isWorkbenchPageRunFile(path)));
  if (base?.flow) files[pageFlowFile] = JSON.stringify(base.flow, null, 2);
  return files;
}
const nonEmptyName = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && Array.from(value.trim()).length <= 100
    && !/[\p{Cc}\ud800-\udfff]/u.test(value.trim());

export function checkWorkbenchPageLegacyRevisions(value: unknown): WorkbenchPageLegacyRevision[] {
  requirePageData(Array.isArray(value));
  let previous = 0;
  for (const revision of value) {
    requirePageData(isWorkbenchPageDocument(revision) && isWorkbenchPageRevisionId(revision.id) && revision.id > previous
      && typeof revision.label === 'string' && validFiles(revision.files)
      && (revision.createdAt === undefined || typeof revision.createdAt === 'number' && Number.isFinite(revision.createdAt))
      && (revision.bookmarked === undefined || typeof revision.bookmarked === 'boolean'));
    previous = revision.id;
  }
  return value;
}

function validateSnapshot(value: unknown) {
  requirePageData(isWorkbenchPageDocument(value));
  const { entryFile, files, screens, board, flow } = value;
  requirePageData(validFiles(files) && typeof entryFile === 'string' && isWorkbenchPageEntry(entryFile)
    && Object.hasOwn(files, entryFile) && Array.isArray(screens)
    && (board === null || isWorkbenchPageDocument(board)) && (flow === null || isWorkbenchPageDocument(flow)));
  const ids = new Set<string>();
  for (const screen of screens) {
    requirePageData(isWorkbenchPageDocument(screen) && typeof screen.id === 'string' && screen.id.length > 0
      && Array.from(screen.id).length <= 160 && !/[\p{Cc}\ud800-\udfff]/u.test(screen.id) && !ids.has(screen.id)
      && typeof screen.file === 'string' && isWorkbenchPageEntry(screen.file) && Object.hasOwn(files, screen.file)
      && (screen.route === undefined || typeof screen.route === 'string' && screen.route.startsWith('/')
        && !screen.route.startsWith('//') && !/[\\\p{Cc}\ud800-\udfff]/u.test(screen.route) && Array.from(screen.route).length <= 500));
    ids.add(screen.id);
  }
}

function parsePageRunSnapshot(value: unknown): WorkbenchPageSnapshot {
  validateSnapshot(value);
  validatePageJson(value);
  return value as WorkbenchPageSnapshot;
}

export function parseWorkbenchPageRunBase(value: unknown, target: WorkbenchPageRunTarget): WorkbenchPageSnapshot | null {
  if (target.baseRevisionId === null) {
    requirePageData(value === null);
    return null;
  }
  return parsePageRunSnapshot(value);
}

export function parseWorkbenchPageRunResult(value: unknown, target: WorkbenchPageRunTarget): WorkbenchPageRunResult {
  requirePageData(isWorkbenchPageDocument(value) && matchesWorkbenchPageRunTarget(value.target, target));
  const snapshot = parsePageRunSnapshot(value.snapshot);
  requirePageData(snapshot.entryFile && snapshot.files[snapshot.entryFile]?.trim());
  if (target.baseRevisionId === null) {
    requirePageData(snapshot.screens.some(screen => screen.file === snapshot.entryFile)
      && snapshot.flow && hasLinkedPageFlowStep(readGeneratedPageFlow(JSON.stringify(snapshot.flow), snapshot.screens)));
  }
  return { target, snapshot };
}

/** Read the existing User Flow v1 format and enforce links to this Page's Screens. */
function readGeneratedPageFlow(raw: string, screens: WorkbenchPageScreen[]): WorkbenchPageDocument {
  let flow: unknown;
  try { flow = JSON.parse(raw); } catch { throw new WorkbenchPageError('PWB08'); }
  const ids = new Set(screens.map(screen => screen.id));
  const position = (value: unknown) => isWorkbenchPageDocument(value)
    && typeof value.x === 'number' && Number.isFinite(value.x) && typeof value.y === 'number' && Number.isFinite(value.y);
  requirePageData(isWorkbenchPageDocument(flow) && flow.version === 1 && typeof flow.spec === 'string'
    && Array.isArray(flow.steps) && flow.steps.length > 0 && flow.steps.length <= 80
    && Array.isArray(flow.branches) && flow.branches.length <= 240
    && Array.isArray(flow.removedBranches) && flow.removedBranches.every(id => typeof id === 'string')
    && (flow.viewport == null || position(flow.viewport) && isWorkbenchPageDocument(flow.viewport)
      && typeof flow.viewport.zoom === 'number' && Number.isFinite(flow.viewport.zoom) && flow.viewport.zoom > 0));
  const stepIds = new Set<string>();
  for (const step of flow.steps) {
    requirePageData(isWorkbenchPageDocument(step) && typeof step.id === 'string' && step.id && !stepIds.has(step.id)
      && typeof step.label === 'string' && typeof step.hint === 'string' && position(step.position)
      && (step.kind === 'screen' || step.kind === 'business')
      && (step.screenId === null || step.kind === 'screen' && typeof step.screenId === 'string' && ids.has(step.screenId))
      && Array.isArray(step.candidates) && step.candidates.every(id => typeof id === 'string' && ids.has(id)));
    stepIds.add(step.id);
  }
  const branchIds = new Set<string>();
  for (const branch of flow.branches) {
    requirePageData(isWorkbenchPageDocument(branch) && typeof branch.id === 'string' && branch.id && !branchIds.has(branch.id)
      && typeof branch.source === 'string' && stepIds.has(branch.source) && typeof branch.target === 'string'
      && stepIds.has(branch.target) && typeof branch.label === 'string');
    branchIds.add(branch.id);
  }
  return flow;
}

function hasLinkedPageFlowStep(flow: WorkbenchPageDocument) {
  return Array.isArray(flow.steps) && flow.steps.some(step => isWorkbenchPageDocument(step) && typeof step.screenId === 'string');
}

export function workbenchPageRunGuidance(base: WorkbenchPageSnapshot | null, mode: WorkbenchPageRunMode): string {
  if (mode !== 'Build') return 'This Page turn is read-only. Answer in chat and do not change files.';
  return [
    'Build only in the staged Page. Add or update complete files using their relative paths. Preserve unrelated files and manual edits.',
    base?.entryFile
      ? `Keep the existing entry ${JSON.stringify(base.entryFile)} and existing Screen IDs. Screens (data): ${JSON.stringify(base.screens)}.`
      : 'Create an executable index.html with inline styles and interactions, or src/App.tsx with a default React component and its local dependencies.',
    'Each additional HTML screen uses its relative file path as its Screen ID. The first Screen ID is the entry path.',
    'On the first Build, create user-flow.json with steps linked to the generated Screens and branches for the requested decisions. When changing the flow, preserve existing IDs and manual edits.',
    'User Flow v1 example: {"version":1,"spec":"## Start","steps":[{"id":"start","label":"Start","hint":"Start","kind":"screen","screenId":"index.html","candidates":["index.html"],"position":{"x":0,"y":0}}],"branches":[],"removedBranches":[]}.',
    'Each branch has an id, source and target step IDs, and label. Steps without a Screen use screenId: null and candidates: [] to show Needs design.',
  ].join('\n');
}

/** Build a complete commit candidate from authorized changes. Existing files stay intact. */
export function buildWorkbenchPageRunResult(
  target: WorkbenchPageRunTarget,
  base: WorkbenchPageSnapshot | null,
  changed: Record<string, string>,
): WorkbenchPageRunResult | undefined {
  requirePageData(validFiles(changed) && Object.keys(changed).every(isWorkbenchPageRunFile));
  if (base && !Object.keys(changed).length) return undefined;
  const files = { ...base?.files, ...changed };
  const entryFile = base?.entryFile ?? ['index.html', 'src/App.tsx'].find(path => Object.hasOwn(files, path));
  requirePageData(entryFile && Object.hasOwn(files, entryFile) && files[entryFile]?.trim());
  const screens = [...(base?.screens ?? [])];
  for (const file of [entryFile, ...Object.keys(changed).filter(path => /\.html?$/i.test(path))]) {
    if (!screens.some(screen => screen.file === file)) screens.push({ id: file, file });
  }
  const flow = Object.hasOwn(changed, pageFlowFile) ? readGeneratedPageFlow(changed[pageFlowFile]!, screens) : base?.flow ?? null;
  requirePageData(base || flow);
  const snapshot = { entryFile, files, screens, board: base?.board ?? null, flow };
  return parseWorkbenchPageRunResult({ target, snapshot }, target);
}

export function parseWorkbenchPageCommand(input: unknown): WorkbenchPageCommand {
  requirePageData(isWorkbenchPageDocument(input) && isWorkbenchPageId(input.requestId));
  validatePageJson(input);
  const { operation, pageId, legacy, indexVersion, pageVersion, baseRevisionId, name, label } = input;
  if (operation === 'migrate') {
    if (legacy !== undefined) {
      requirePageData(isWorkbenchPageDocument(legacy)
        && (legacy.entryFile === undefined || typeof legacy.entryFile === 'string' && isWorkbenchPageEntry(legacy.entryFile))
        && (legacy.board === undefined || isWorkbenchPageDocument(legacy.board))
        && (legacy.flow === undefined || isWorkbenchPageDocument(legacy.flow)));
      if (legacy.revisions !== undefined) checkWorkbenchPageLegacyRevisions(legacy.revisions);
    }
  } else if (operation === 'commit' || operation === 'restore-revision') {
    requirePageData(isWorkbenchPageId(pageId) && isWorkbenchPageId(pageVersion)
      && (baseRevisionId === null || isWorkbenchPageRevisionId(baseRevisionId)) && nonEmptyName(label));
    if (operation === 'commit') validateSnapshot(input.snapshot);
    else requirePageData(isWorkbenchPageRevisionId(input.revisionId));
    return { ...input, label: label.trim() } as WorkbenchPageCommand;
  } else {
    requirePageData(isWorkbenchPageId(indexVersion));
    switch (operation) {
      case 'reorder':
        requirePageData(Array.isArray(input.pageIds) && input.pageIds.every(isWorkbenchPageId)
          && new Set(input.pageIds).size === input.pageIds.length);
        break;
      case 'create':
      case 'rename':
      case 'archive':
      case 'restore':
        requirePageData(operation === 'create' || isWorkbenchPageId(pageId));
        requirePageData(operation === 'archive' || (operation === 'restore' && name === undefined) || nonEmptyName(name));
        break;
      default:
        throw new WorkbenchPageError('PWB08');
    }
    if (typeof name === 'string') return { ...input, name: name.trim() } as WorkbenchPageCommand;
  }
  return input as unknown as WorkbenchPageCommand;
}

/** Keep old revision IDs and file addresses for older links. */
export function migrateWorkbenchPageRevisions(
  revisions: unknown,
  entryFile: string | undefined,
  board: unknown,
  flow: unknown,
): WorkbenchPageRevision[] {
  requirePageData((board === null || isWorkbenchPageDocument(board)) && (flow === null || isWorkbenchPageDocument(flow)));
  validatePageJson({ revisions, board, flow });
  return checkWorkbenchPageLegacyRevisions(revisions).map(({ files, ...revision }, i, history) => {
    const screens = Object.keys(files).filter(isWorkbenchPageEntry).sort().map(file => ({ id: file, file }));
    return {
      ...revision,
      snapshot: {
        files,
        entryFile: entryFile && isWorkbenchPageEntry(entryFile) && Object.hasOwn(files, entryFile) ? entryFile
          : screens.find(screen => screen.file === 'index.html')?.file ?? screens[0]?.file ?? null,
        screens,
        board: i === history.length - 1 ? board : null,
        flow: i === history.length - 1 ? flow : null,
      },
    };
  });
}
