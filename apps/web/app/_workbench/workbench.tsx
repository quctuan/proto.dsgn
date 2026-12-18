'use client';

import { Dialog } from '@open-design/components';

import { ArrowDownIcon } from '@phosphor-icons/react/dist/ssr/ArrowDown';
import { ArrowRightIcon as ArrowRight } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { ArrowUpRightIcon as ArrowUpRight } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { CodeIcon as Code2 } from '@phosphor-icons/react/dist/ssr/Code';
import { EyeIcon as Eye } from '@phosphor-icons/react/dist/ssr/Eye';
import { FileCodeIcon as FileCode } from '@phosphor-icons/react/dist/ssr/FileCode';
import { GitBranchIcon as GitBranch } from '@phosphor-icons/react/dist/ssr/GitBranch';
import { StackIcon as Layers } from '@phosphor-icons/react/dist/ssr/Stack';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/ssr/DotsThree';
import { SidebarSimpleIcon as PanelRight } from '@phosphor-icons/react/dist/ssr/SidebarSimple';
import { PlusIcon as Plus } from '@phosphor-icons/react/dist/ssr/Plus';
import { ArrowClockwiseIcon as RotateCw } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { XIcon as X } from '@phosphor-icons/react/dist/ssr/X';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  applyAstPatches,
  extractThemeTokensFromCss,
  inspectJsxNode,
  listJsxTree,
  type AstPatchCommand,
} from '@open-design/tailwind-ast-engine';
import { mountCanvasHandles } from '../../src/edit-mode/canvas-handles';
import { VisualEditPanel, type VisualEditControls } from '../../src/components/VisualEditPanel';
import { ProtoWordmark } from '../../src/components/ProtoBrand';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { WorkspaceLayerTree, type VisualLayerNode } from '../../src/components/WorkspaceLayerTree';
import { manualEditElementIsInlineText } from '../../src/edit-mode/bridge';
import { applyManualEditPatch, isPlainTextWithBreaks, readTextWithBreaks } from '../../src/edit-mode/source-patches';
import { computeSpacingGuides, type SpacingGuide } from '../../src/canvas-v2/geometry';
import { useAtomicFileHistory } from '../../src/canvas-v2/useAtomicFileHistory';
import {
  ReactTailwindPreviewFrame,
  type ReactTailwindPreviewHandle,
} from '../../src/canvas-v2/ReactTailwindPreviewFrame';
import {
  STARTER_APP_TSX,
  STARTER_GLOBAL_CSS,
  STARTER_MAIN_TSX,
} from '../../src/canvas-v2/starter-template';
import type { ManualEditTarget } from '../../src/edit-mode/types';
import { isVisualEditAttribute, visualEditCssName, type VisualEditChange } from '../../src/edit-mode/visual-edit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AgentInfo, ChatMessage, WorkbenchSubscriptionProvider } from '@open-design/contracts';
import { fetchAgents } from '../../src/providers/registry';
import { onLocalCompanionDisconnect } from '../../src/runtime/local-ai-companion';
import { buildCloudAgentList, probeCloudLocalBridge, readWorkbenchModel, resolvePreferredModelChoice, storeWorkbenchModel } from './agent-connection';
import {
  runWorkbenchPageAgent,
  type WorkbenchPageAgentRuntime,
  type LocalBridgeTransport,
  type WorkbenchProject,
  type WorkbenchTurnRequest,
} from './agent-run';
import { type FileName, type Files, type Screen } from './fixture';
import {
  findOidByStructuralPath,
  findParentOidAndIndex,
  isReactScreenFile,
  jsxNodeToManualEditTarget,
  jsxTreeToVisualLayers,
} from './react-screen-bridge';
import styles from './workbench.module.css';
import { applyRemoteSnapshot, loadLocalState, saveLocalState } from './local-state';
import { subscribeProjectRealtime, type OnlineCollaborator, type ProjectRealtimeHandle } from '../../src/runtime/cloud-realtime';
import { patchProject } from '../../src/state/projects';
import { followCloudLink } from './cloud-navigation';
import { AccountMenu } from './account-menu';
import { MemberAvatar } from './member-avatar';
import { Button as ArcButton } from './arc/button';
import { AgentComposer, type ComposerOptions, type ComposerSkill, type ElementMention } from './agent-composer';
import { BackgroundAgents, usePageApproval } from './agent-activity';
import { AgentActivity, AgentReply } from './agent-reply';
import { AgentChainOfThought, AgentCheckpoint, mergeAgentTrace, type AgentTraceStep } from './ai-agent-timeline';
import { DotMatrixLoader } from './dot-matrix-loader';
import { AgentMessageActions, InlineUserMessageEditor, UserMessageActions } from './chat-message-actions';
import { showSystemToast } from './system-toast';
import { consumeInitialProjectPrompt } from './initial-prompt-handoff';
import { renderMarkdown } from '../../src/runtime/markdown';
import { loadWorkbenchBoard, ScreensBoard } from './screens-board';
import { defaultWorkbenchAgent, defaultWorkbenchModel, workbenchAgents, workbenchAgentStatus, type WorkbenchAgentId, type WorkbenchModelChoice } from './agent-options';
import { loadWorkbenchAnnotations } from './workbench-annotations';
import { PreviewRouteMenu } from './preview-route-menu';
import { PreviewDeviceStage } from './device-mockup-frame';
import { ViewportPicker, viewportPreset, type ViewportId } from './viewport-picker';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { SharePreview } from './share-preview';
import { ExportMenu } from './export-menu';
import { VersionHistoryMenu, type Revision } from './version-history';
import { WorkbenchPageSwitcher } from './workbench-page-switcher';
import { PreviewModes, InspectBar, type PreviewMode } from './preview-modes';
import { PreviewEmptyWorkspace } from './preview-empty-workspace';
import { bundleScreen } from './bundle-screen';
import { applyReactInitialScreen } from './react-virtual-screens';
import { DropdownContent, DropdownMenu, menuStyles } from './proto-menu';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { HashIcon } from '@phosphor-icons/react/dist/ssr/Hash';
import { ProjectResources } from './project-resources';
import {
  atlasLegacyInputs, nearestActivePage, renderPageScreen, useLegacyPagePreviewBase, useWorkbenchPageShell, workbenchPageScreens,
} from './workbench-page-shell';
import { createWorkbenchPageNavigation, type WorkbenchDraftDecision, type WorkbenchNavigationDraft, type WorkbenchPageLocation } from './workbench-page-navigation';
import { useWorkbenchPageDraft } from './use-workbench-pages';
import type { PageContentFence, WorkbenchPageLegacyInputs } from './workbench-pages-client';
import { isWorkbenchPageDocument, type WorkbenchPageRevision, type WorkbenchPageSnapshot } from '@open-design/contracts';
import { PREVIEW_NAVIGATION_ACK_MESSAGE_TYPE, PREVIEW_NAVIGATION_MESSAGE_TYPE } from '@open-design/contracts/runtime/preview-guards';
import {
  AnnotationCanvasOverlay,
  AnnotationsPanel,
  extractElementAnnotationTarget,
  formatAnnotationBatchMarkdown,
  formatAnnotationMarkdown,
  lineRangeFromOid,
  setDocumentAnimationFreeze,
  type AnnotationCaptureMode,
  type AnnotationOutputDetail,
  type AnnotationStatus,
  type UIAnnotation,
  type UIAnnotationTarget,
} from '../../src/annotations';
import { buildWorkbenchLayerTree, highlightWorkbenchTarget, previewWorkbenchDraft, targetInDocument, workbenchTarget } from './visual-selection';

import { UserFlowWorkspace } from '../../src/user-flow/UserFlowWorkspace';
import type { FlowScreen } from '../../src/user-flow/model';

const emptyPageLabel = { Preview: 'No prototype yet', Screens: 'No screens yet', 'User Flow': 'No flow yet', Code: 'No files yet' };
const tabs = ['Preview', 'Screens', 'User Flow', 'Code'] as const;
export type Tab = typeof tabs[number];
export interface WorkbenchSource {
  id: string;
  title: string;
  designSystemId?: string | null;
  entry?: string;
  conversationId?: string;
  cloud?: { aiAvailable: boolean; desktop?: boolean; userId?: string; userEmail?: string; userName?: string; ownerId?: string; workspaceRole?: 'owner' | 'editor' | 'viewer'; canManage?: boolean };
}

type Panel = 'Agent' | 'Visual Edit' | 'Annotations';


type Turn = Omit<WorkbenchTurnRequest, 'options'> & {
  options: Omit<ComposerOptions, 'agentId' | 'files'> & { agentId?: WorkbenchAgentId; files: { name: string }[] };
  response: string;
  transientGit?: boolean;
  steps?: AgentTraceStep[];
  filesChanged?: number;
  revision?: number;
  pageId?: string;
  pageName?: string;
  baseRevisionId?: number | null;
  failed?: boolean;
  declined?: boolean;
  createdAt?: number;
  respondedAt?: number;
};
type RevisionPreferences = Record<string, Record<number, { label?: string; bookmarked?: boolean }>>;
type AgentState = {
  project: WorkbenchProject | null;
  history: ChatMessage[];
  turns: Turn[];
  revisionPreferences?: RevisionPreferences;
};

const emptyFiles: Files = {};
const emptyRevision: Revision = { id: 0, label: '', files: emptyFiles };

function IconButton({ children, label, active, onClick }: { children: ReactNode; label: string; active?: boolean; onClick: () => void }) {
  return (
    <ArcButton
      variant="ghost"
      size="sm"
      type="button"
      className={styles.iconButton}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </ArcButton>
  );
}

export function Workbench({
  initialTab = 'Preview',
  source,
  supabase,
  onOpenAiAccounts,
  onSignOut,
}: {
  initialTab?: Tab;
  source?: WorkbenchSource;
  supabase?: SupabaseClient;
  onOpenAiAccounts?: (provider?: WorkbenchSubscriptionProvider) => void;
  onSignOut?: () => void | Promise<void>;
}) {
  const cloud = source?.cloud;
  const [designSystemId, setDesignSystemId] = useState(source?.designSystemId);
  const [selectedSkill, setSelectedSkill] = useState<ComposerSkill | null>(null);
  const projectKey = source?.id ?? 'atlas';
  const [projectTitle, setProjectTitle] = useState(source?.title ?? 'Atlas Field Guide');
  const [renamingProject, setRenamingProject] = useState(false);
  const [projectTitleDraft, setProjectTitleDraft] = useState('');
  const projectRenameCanceled = useRef(false);
  const projectRenameSaving = useRef(false);
  useEffect(() => {
    setProjectTitle(source?.title ?? 'Atlas Field Guide');
    // Keep the linked design system in sync with the resolved source: the
    // initial useState only sees whatever was passed at mount, so a source
    // that resolves (or changes project) afterwards would leave agent runs
    // with no DS context at all.
    setDesignSystemId(source?.designSystemId ?? null);
    setRenamingProject(false);
  }, [source?.id, source?.title, source?.designSystemId]);
  const legacyInputs = useMemo<WorkbenchPageLegacyInputs>(() => ({
    ...(source ? { legacyProjectId: source.id, entryFile: source.entry || undefined }
      : atlasLegacyInputs(projectTitle)),
    browserKeys: {
      revisions: `proto.dsgn:${projectKey}:visual-revisions:v1`,
      board: `proto.dsgn:${projectKey}:board-layout:v1`,
      flow: `proto.dsgn:${projectKey}:user-flow:v1`,
    },
  }), [projectKey, projectTitle, source?.id, source?.entry]);
  const pageShell = useWorkbenchPageShell({
    projectId: projectKey, initialTab, access: cloud ?? { local: true }, legacyInputs,
  });
  const { pageId, pageIndex, location, scopeKey, revision: pageRevision } = pageShell;
  const tab = location.tab;
  const [flowOpened, setFlowOpened] = useState(tab === 'User Flow');
  const [panel, setPanel] = useState<Panel>('Agent');
  const panelId = useId();
  const draftDialogId = useId();
  const [collapsed, setCollapsed] = useState(false);
  const [screenChoice, setScreenChoice] = useState<{ scopeKey: string; screen: Screen }>();
  const [device, setDevice] = useState<ViewportId>('desktop');
  const [frameEpoch, setFrameEpoch] = useState(0);
  const [codeSelection, setCodeSelection] = useState<{ scopeKey: string; file: FileName }>();
  const [codeDrafts, setCodeDrafts] = useState<Partial<Record<FileName, string>>>({});
  const codeBase = useRef<PageContentFence>();
  const [savingCode, setSavingCode] = useState(false);
  const [selection, setSelection] = useState<ManualEditTarget | null>(null);
  const [ancestry, setAncestry] = useState<ManualEditTarget[]>([]);
  const [candidates, setCandidates] = useState<ManualEditTarget[]>([]);
  const [visualError, setVisualError] = useState<string | null>(null);
  const [editableTarget, setEditableTarget] = useState<string | null>(null);
  const visualFrame = useRef<HTMLIFrameElement | null>(null);
  const visualControls = useRef<VisualEditControls | null>(null);
  const restoreVisual = useRef<(() => void) | null>(null);
  const visualTransition = useRef<false | object>(false);
  const registerVisual = useCallback((controls: VisualEditControls | null) => { visualControls.current = controls; }, []);
  const [composerHandoff, setComposerHandoff] = useState<{ pageId: string; prompt: string }>();
  const [prompt, setPrompt] = useState('');
  const [mentions, setMentions] = useState<ElementMention[]>([]);
  const [modelChoice, setModelChoice] = useState(() => defaultWorkbenchModel());
  const modelChoiceRef = useRef(modelChoice);
  modelChoiceRef.current = modelChoice;
  const { agentId } = modelChoice;
  const [agents, setAgents] = useState<AgentInfo[] | null>(null);
  const [agentCheckFailed, setAgentCheckFailed] = useState(false);
  const agentCheck = useRef<Promise<void> | null>(null);
  const bridgeTransportRef = useRef<LocalBridgeTransport | null>(null);
  const agentConnection = workbenchAgentStatus(agents, agentId);
  const [runState, setRunState] = useState<'idle' | 'preparing' | 'running'>('idle');
  const [agentStage, setAgentStage] = useState('');
  const approval = usePageApproval();
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [runningPageId, setRunningPageId] = useState<string | null>(null);
  const projectRef = useRef<WorkbenchProject | null>(source?.conversationId ? {
    id: source.id, conversationId: source.conversationId, synced: {},
  } : null);
  const [agentProject, setAgentProject] = useState<WorkbenchProject | null>(projectRef.current);
  const pendingRun = useRef<{ cancel: AbortController; stream: AbortController } | null>(null);
  const chatHistory = useRef<ChatMessage[]>([]);
  const workbenchRef = useRef<HTMLElement>(null);
  const [pickingForChat, setPickingForChat] = useState(false);
  const [context, setContext] = useState<string[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<{ id: string; author: string; excerpt: string } | null>(null);
  const [revisionPreferences, setRevisionPreferences] = useState<RevisionPreferences>({});
  const [annotations, setAnnotations] = useState<UIAnnotation[]>([]);
  const [annotationArrival, setAnnotationArrival] = useState<{ id: string; pageId: string; frameId?: string; missingAnchor: boolean }>();
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [previewAnnotating, setPreviewAnnotating] = useState(false);
  const [annotationFrozen, setAnnotationFrozen] = useState(false);
  const [annotationOutputDetail, setAnnotationOutputDetail] = useState<AnnotationOutputDetail>('standard');
  const [pendingAnnotationDraft, setPendingAnnotationDraft] = useState<{
    target: UIAnnotationTarget;
    pinPx: { x: number; y: number };
    pinNorm: { x: number; y: number };
  } | null>(null);
  const [recentUpdates, setRecentUpdates] = useState<Record<string, string[]>>({});
  const recentlyUpdatedFiles = pageId ? recentUpdates[pageId] ?? [] : [];
  const [localLoaded, setLocalLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});
  const [loginUrl, setLoginUrl] = useState('');
  const [loginPending, setLoginPending] = useState(false);
  const savingRevision = useRef(false);
  const visualBase = useRef<PageContentFence>();
  const [frameTarget, setFrameTarget] = useState<{ frameId: string; requestId: string }>();
  const [annotationRequest, setAnnotationRequest] = useState<{ tool: 'select' | 'comment' } | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [activeRect, setActiveRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [previewLayers, setPreviewLayers] = useState<VisualLayerNode[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>();
  const [compact, setCompact] = useState(false);
  const [frameSearch, setFrameSearch] = useState('');
  const [renamingFrame, setRenamingFrame] = useState<Screen | null>(null);
  const [frameNameDraft, setFrameNameDraft] = useState('');
  const frameRenameCanceled = useRef(false);
  const [inspectPoint, setInspectPoint] = useState<{ x: number; y: number }>();
  const [chatQuery, setChatQuery] = useState<string | null>(null);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 1120px)');
    const sync = () => { setCompact(query.matches); setSidebarOpen(undefined); };
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  const showSidebar = tab === 'Preview' && (sidebarOpen ?? !compact);
  const [spacingGuides, setSpacingGuides] = useState<SpacingGuide[]>([]);
  const [inlineEditingId, setInlineEditingId] = useState<string | null>(null);
  const setNotice = useCallback((message: string) => {
    if (message) showSystemToast(message, { tone: 'info' });
  }, []);
  const [collaborators, setCollaborators] = useState<OnlineCollaborator[]>([]);
  const realtimeRef = useRef<ProjectRealtimeHandle | null>(null);
  const reactPreviewRef = useRef<ReactTailwindPreviewHandle>(null);
  const [reactHoverOid, setReactHoverOid] = useState<string | null>(null);
  const [reactAltPressed, setReactAltPressed] = useState(false);
  const [reactComputedSummary, setReactComputedSummary] = useState<Record<string, string> | null>(null);
  const selectedStructuralPathRef = useRef<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const attached = useRef<(() => void) | undefined>();
  const conversationRef = useRef<HTMLDivElement>(null);
  const followConversation = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const snapshot = pageRevision?.snapshot;
  const pageHistory = pageShell.content?.revisions ?? (pageShell.legacy ? pageShell.fallback : undefined);
  const revisions = useMemo(() => pageHistory?.map(({ snapshot, ...item }) => ({
    ...item, ...(pageId && revisionPreferences[pageId]?.[item.id]), files: snapshot.files,
  })) ?? [], [pageHistory, pageId, revisionPreferences]);
  const revision = revisions.find(item => item.id === pageRevision?.id) ?? emptyRevision;
  const revisionId = revision.id;
  const base = pageShell.base;
  const headRevisionId = pageShell.content?.headRevisionId ?? pageHistory?.at(-1)?.id ?? null;
  const isHistoricalRevision = location.revisionId !== null && location.revisionId !== headRevisionId;
  const readOnly = !localLoaded || !base || isHistoricalRevision || Boolean(pageShell.error);
  const files = snapshot?.files ?? emptyFiles;
  const isAtlasPage = projectKey === 'atlas' && (pageId === pageIndex?.legacyPageId || pageShell.legacy);
  const screenModel = useMemo(() => workbenchPageScreens(snapshot, isAtlasPage), [snapshot, isAtlasPage]);
  const { entryKey: startScreen, file: fileForScreen, name: nameForScreen, resolve: resolveScreen, virtualScreen: virtualScreenFor, virtualScreenIds } = screenModel;
  const screens = useMemo(() => screenModel.screens.map(item => item.key), [screenModel]);
  const screen = screenChoice?.scopeKey === scopeKey && screens.includes(screenChoice.screen) ? screenChoice.screen : startScreen;
  const setScreen = (key: Screen) => setScreenChoice({ scopeKey, screen: key });
  const currentFile = fileForScreen(screen);
  const currentScreen = resolveScreen(screen);
  const currentVirtualScreen = virtualScreenFor(screen);
  const legacyPageId = pageIndex?.legacyPageId ?? (pageShell.legacy ? pageId ?? undefined : undefined);
  const legacyBase = useLegacyPagePreviewBase(!cloud && pageId === legacyPageId ? source?.id : undefined,
    pageHistory?.[0]?.snapshot.entryFile);
  const canvasAnnotations = useMemo(
    () => annotations.filter(item => (item.pageId ?? legacyPageId) === pageId
      && (location.revisionId === null || item.revision === undefined || item.revision === location.revisionId)),
    [annotations, legacyPageId, pageId, location.revisionId],
  );
  const previewAnnotations = canvasAnnotations.filter(item =>
    item.target.filePath === currentFile && (!item.screen || item.screen === screen || item.screen === currentScreen?.id));
  const codeFile = codeSelection?.scopeKey === scopeKey && Object.hasOwn(files, codeSelection.file)
    ? codeSelection.file : Object.hasOwn(files, currentFile) ? currentFile : Object.keys(files)[0] ?? '';
  const setCodeFile = (file: FileName) => setCodeSelection({ scopeKey, file });
  const isReactScreen = isReactScreenFile(currentFile);
  const historyFileKey = JSON.stringify([scopeKey, currentFile]);
  const atomicHistory = useAtomicFileHistory(historyFileKey);
  const reactJsxTree = useMemo(
    () => (isReactScreen ? listJsxTree(files[currentFile] ?? '', currentFile) : []),
    [isReactScreen, files, currentFile],
  );
  const reactThemeTokens = useMemo(
    () => (isReactScreen && files['src/globals.css'] ? extractThemeTokensFromCss(files['src/globals.css']) : undefined),
    [isReactScreen, files],
  );
  const activePreviewLayers = useMemo(
    () => (isReactScreen ? jsxTreeToVisualLayers(reactJsxTree) : previewLayers),
    [isReactScreen, reactJsxTree, previewLayers],
  );
  const renderPageKey = useCallback((key: Screen, freeze = false) => {
    return renderPageScreen(snapshot, fileForScreen(key), isAtlasPage ? key : fileForScreen(key), freeze, legacyBase);
  }, [snapshot, fileForScreen, isAtlasPage, legacyBase]);
  const doc = useMemo(() => {
    const html = renderPageKey(screen);
    return cloud ? cloudPreviewDocument(html, false) : html;
  }, [renderPageKey, screen, cloud]);
  const flowScreens = useMemo<FlowScreen[]>(() => {
    const board = snapshot?.board;
    const presets = isWorkbenchPageDocument(board) && isWorkbenchPageDocument(board.presets) ? board.presets : {};
    return screenModel.screens.map(item => {
      const value = presets[item.key] ?? presets[item.id] ?? presets[item.file];
      const preset = viewportPreset(typeof value === 'number' || typeof value === 'string' ? value : undefined);
      return { id: item.id, file: item.file, route: item.route, label: nameForScreen(item.key),
        width: preset.w, height: preset.h, scripted: !cloud };
    });
  }, [screenModel, nameForScreen, snapshot?.board, cloud]);
  const renderFlowScreen = useCallback((item: FlowScreen) => {
    const match = screenModel.screens.find(candidate => candidate.id === item.id);
    if (!match || isReactScreenFile(match.file)) return '';
    return renderPageKey(match.key, true);
  }, [screenModel, renderPageKey]);
  const renderAsyncFlowScreen = useCallback(async (item: FlowScreen) => {
    const match = screenModel.screens.find(candidate => candidate.id === item.id);
    if (!match || !isReactScreenFile(match.file)) return undefined;
    return bundleScreen(files, match.file, {
      virtualScreen: match.virtualScreen,
      knownScreenIds: screenModel.virtualScreenIds,
    });
  }, [screenModel, files]);
  const identifyFrame = useCallback((key: Screen) => ({
    frameId: key, screenId: resolveScreen(key)?.id ?? key, file: fileForScreen(key),
    route: resolveScreen(key)?.route, label: nameForScreen(key),
    virtualScreen: virtualScreenFor(key),
  }), [resolveScreen, fileForScreen, nameForScreen, virtualScreenFor]);
  const renderBoardFrame = useCallback((key: Screen) => isReactScreenFile(fileForScreen(key))
    ? undefined : renderPageKey(key, true), [fileForScreen, renderPageKey]);
  const nextDevice = viewportPreset(device);
  const previewPick = useRef(pickAt);
  previewPick.current = pickAt;
  const repaintMentions = useRef(paintMentions);
  repaintMentions.current = paintMentions;

  const reportStorageError = useCallback((collection: string, error?: unknown) => {
    setSaveErrors(previous => {
      const message = error instanceof Error ? error.message : error ? 'Could not save to this Mac.' : '';
      if ((previous[collection] ?? '') === message) return previous;
      return { ...previous, [collection]: message };
    });
  }, []);

  const checkConnection = useCallback(() => {
    if (agentCheck.current) return;
    setAgentCheckFailed(false);
    if (cloud) {
      agentCheck.current = probeCloudLocalBridge(cloud.desktop).then(({ agents: localAgents, transport }) => {
        bridgeTransportRef.current = transport;
        const merged = buildCloudAgentList(localAgents, cloud.aiAvailable, cloud.desktop);
        setAgents(merged);
        const preferred = resolvePreferredModelChoice(merged, modelChoiceRef.current, true);
        if (preferred !== modelChoiceRef.current) {
          setModelChoice(preferred);
        }
      }).catch(() => {
        bridgeTransportRef.current = null;
        const fallback = buildCloudAgentList([], cloud.aiAvailable, cloud.desktop);
        setAgents(fallback);
        setAgentCheckFailed(true);
      }).finally(() => { agentCheck.current = null; });
      return;
    }
    agentCheck.current = probeCloudLocalBridge(true).then(({ agents: bridgeAgents }) => {
      if (bridgeAgents.length > 0) {
        return buildCloudAgentList(bridgeAgents, false, true);
      }
      return fetchAgents({ throwOnError: true });
    }).catch(() => fetchAgents({ throwOnError: true })).then(next => {
      setAgents(next);
      const preferred = resolvePreferredModelChoice(next, modelChoiceRef.current, false);
      if (preferred !== modelChoiceRef.current) {
        setModelChoice(preferred);
      }
      if (workbenchAgentStatus(next, 'codex') === 'ready') setLoginUrl('');
    }).catch(() => {
      setAgents([]);
      setAgentCheckFailed(true);
    }).finally(() => { agentCheck.current = null; });
  }, [cloud]);

  function changeModel(choice: WorkbenchModelChoice) {
    if (pendingRun.current) return;
    setModelChoice(choice);
    storeWorkbenchModel(choice);
  }

  function renderAgentConnection(id: WorkbenchAgentId) {
    const status = workbenchAgentStatus(agents, id);
    if (cloud) {
      return <p role="status">
        {status === 'checking' ? 'Checking local AI bridge…'
          : id === 'api' ? 'Cloud API is not configured. Connect a local AI account to use your own AI.'
          : status === 'signed-out' ? 'Sign in to this local AI account in AI accounts.'
          : 'Connect Proto Local Agent in AI accounts to use this provider.'}
        {' '}
        {onOpenAiAccounts && status !== 'checking' && (
          <button type="button" onClick={() => onOpenAiAccounts(id === 'api' ? undefined : id)}>Open AI accounts</button>
        )}
        {status !== 'checking' && <> <button type="button" onClick={checkConnection}>Check again</button></>}
      </p>;
    }
    return <p role="status">
      {agentCheckFailed ? 'Could not check local agents.'
        : status === 'checking' ? 'Checking connection…'
        : status === 'signed-out' ? 'Sign in to use this agent.'
        : id === 'api' ? 'Cloud AI is waiting for a provider connection.' : 'Connect or install this CLI in AI accounts.'}
      {' '}
      {id === 'codex' && loginUrl ? <>
        <a href={loginUrl} target="_blank" rel="noreferrer">Continue to ChatGPT ↗</a>
        {' '}<button type="button" onClick={checkConnection}>Check sign-in</button>
      </> : id === 'codex' && status === 'signed-out'
        ? <button type="button" disabled={loginPending} onClick={() => void startLogin()}>{loginPending ? 'Opening sign-in…' : 'Sign in with ChatGPT'}</button>
        : <>
            {onOpenAiAccounts && status !== 'checking' && id !== 'api' && (
              <button type="button" onClick={() => onOpenAiAccounts(id)}>Open AI accounts</button>
            )}
            {status !== 'checking' && <> <button type="button" onClick={checkConnection}>Check again</button></>}
          </>}
    </p>;
  }

  async function startLogin() {
    setLoginPending(true);
    try {
      const response = await fetch('/api/workbench/codex-login', { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setLoginUrl(result.url);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'ChatGPT sign-in could not open.');
    } finally {
      setLoginPending(false);
    }
  }

  useEffect(() => {
    setModelChoice(readWorkbenchModel(Boolean(cloud && !cloud.desktop)));
    checkConnection();
    window.addEventListener('focus', checkConnection);
    const unsubscribe = cloud && !cloud.desktop ? onLocalCompanionDisconnect(() => {
      bridgeTransportRef.current = null;
      checkConnection();
    }) : undefined;
    return () => {
      window.removeEventListener('focus', checkConnection);
      unsubscribe?.();
      pendingRun.current?.stream.abort();
    };
  }, [checkConnection]);

  function paintMentions(frame: HTMLIFrameElement, key: Screen) {
    const document = frame.contentDocument;
    if (!document?.body) return;
    for (const target of document.querySelectorAll('[data-proto-chat-target]')) target.removeAttribute('data-proto-chat-target');
    const matching = mentions.filter(item => item.file === fileForScreen(key) && item.revision === revisionId);
    if (!matching.length) return;
    highlightWorkbenchTarget(frame, null, 'hover');
    for (const mention of matching) {
      const target = isReactScreenFile(mention.file)
        ? document.querySelector(`[data-oid="${CSS.escape(mention.id)}"]`)
        : targetInDocument(document, mention.id);
      if (target && (isReactScreenFile(mention.file) || target.localName === mention.tag)) {
        target.setAttribute('data-proto-chat-target', '');
      }
    }
  }

  useEffect(() => {
    const preview = isReactScreen ? reactPreviewRef.current?.getIframeElement() : iframeRef.current;
    if (preview) repaintMentions.current(preview, screen);
    for (const key of screens) {
      const frame = workbenchRef.current?.querySelector<HTMLIFrameElement>(`[data-screen="${CSS.escape(key)}"] iframe`);
      if (frame) repaintMentions.current(frame, key);
    }
  }, [mentions, screen, doc, tab, revisionId, isReactScreen]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      loadWorkbenchAnnotations(projectKey, source?.id, () => loadWorkbenchBoard(projectKey)),
      loadLocalState<AgentState>('agent', undefined, saved => Array.isArray(saved.turns) && Array.isArray(saved.history), source?.id),
    ]).then(([savedAnnotations, agent]) => {
      if (!active) return;
      if (agent) {
        projectRef.current = agent.project ?? projectRef.current;
        setAgentProject(projectRef.current);
        chatHistory.current = agent.history;
        setTurns(agent.turns);
        setRevisionPreferences(agent.revisionPreferences ?? {});
      }
      setAnnotations(savedAnnotations);
      setLocalLoaded(true);
    }).catch(error => { if (active) setLoadError(error.message); });
    return () => { active = false; };
  }, []);

  const shouldFreezePreview = previewAnnotating && tab === 'Preview' && annotationFrozen;
  useEffect(() => {
    if (isReactScreen) {
      reactPreviewRef.current?.setAnimationFreeze(shouldFreezePreview);
    } else if (iframeRef.current?.contentDocument) {
      setDocumentAnimationFreeze(iframeRef.current.contentDocument, shouldFreezePreview);
    }
  }, [isReactScreen, shouldFreezePreview, doc, frameEpoch]);

  const lastSavedPreferences = useRef(revisionPreferences);
  useEffect(() => {
    if (!localLoaded || !pageShell.canManage || runState !== 'idle' || (!turns.length && !Object.keys(revisionPreferences).length)) return;
    // A Git result must not dirty the tree just pushed or overwrite a pulled chat.
    if (turns.at(-1)?.transientGit && lastSavedPreferences.current === revisionPreferences) return;
    lastSavedPreferences.current = revisionPreferences;
    void saveLocalState('agent', { project: projectRef.current, history: chatHistory.current, turns: turns.filter(turn => !turn.transientGit), revisionPreferences }, source?.id).then(
      () => reportStorageError('Agent'),
      error => reportStorageError('Agent', error),
    );
  }, [turns, runState, localLoaded, reportStorageError, revisionPreferences, pageShell.canManage]);

  useEffect(() => {
    if (tab === 'Preview') {
      if (iframeRef.current) visualFrame.current = iframeRef.current;
      attachPreview();
    }
    return () => attached.current?.();
    // The bridge reads the active tool from the iframe and only rebinds on navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, tab, frameEpoch, localLoaded, panel]);
  const lastTurn = turns.at(-1);
  const agentActivity = runState === 'preparing' ? 'Preparing agent…'
    : runState === 'running' ? lastTurn?.response ? 'Agent is responding…' : agentStage || 'Thinking…' : undefined;
  useEffect(() => {
    const viewport = conversationRef.current;
    if (!viewport || !followConversation.current) return;
    viewport.scrollTop = viewport.scrollHeight;
  }, [lastTurn?.id, lastTurn?.response, panel, collapsed, agentActivity]);

  function jumpToLatestReply() {
    const viewport = conversationRef.current;
    if (!viewport) return;
    followConversation.current = true;
    viewport.scrollTop = viewport.scrollHeight;
    setShowLatest(false);
    viewport.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!cloud || cloud.desktop || !source?.id || !localLoaded) return;
    const handle = subscribeProjectRealtime({
      projectId: source.id,
      initialTab: tab,
      onCollaborators: setCollaborators,
      onRemotePage: pageShell.client.onRemotePage,
      onRemoteState: ({ collection, version, data }) => {
        if (!applyRemoteSnapshot(collection, version, data, source.id)) return;
        if (collection === 'annotations' && data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)) {
          setAnnotations((data as { items: UIAnnotation[] }).items);
          setNotice('Synced annotations from teammate');
        }
      },
    });
    realtimeRef.current = handle;
    return () => {
      handle.unsubscribe();
      realtimeRef.current = null;
      setCollaborators([]);
    };
    // Subscribe once per loaded cloud project; tab updates flow through updatePresence below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud, source?.id, localLoaded, pageShell.client]);

  useEffect(() => {
    realtimeRef.current?.updatePresence({ tab });
  }, [tab]);

  function afterVisualEdit(action: () => void, onStay?: () => void) {
    const controls = visualControls.current;
    if (!controls) { action(); return; }
    if (visualTransition.current) return;
    // Clear the guard BEFORE running the action: the leave has resolved by
    // now, and actions may themselves navigate (which the guard would
    // otherwise silently reject while still set). The token keeps a nested
    // transition from being cleared by this one's finally-equivalent.
    const transition = {};
    visualTransition.current = transition;
    const finish = () => {
      if (visualTransition.current === transition) visualTransition.current = false;
    };
    void controls.leave().then(allowed => {
      finish();
      if (allowed) action();
      else onStay?.();
    }, () => {
      finish();
      onStay?.();
    });
  }

  function clearSelection() {
    setInspectPoint(undefined);
    if (visualFrame.current) {
      highlightWorkbenchTarget(visualFrame.current, null, 'selected');
      highlightWorkbenchTarget(visualFrame.current, null, 'hover');
    }
    reactPreviewRef.current?.clearOptimistic();
    setSelection(null);
    setReactHoverOid(null);
    setReactComputedSummary(null);
    selectedStructuralPathRef.current = null;
    setActiveRect(null);
    setSpacingGuides([]);
    setInlineEditingId(null);
  }

  const locationRef = useRef(location);
  locationRef.current = location;
  const [focusAgent, setFocusAgent] = useState(false);
  const composerScope = useRef<string | null>(null);
  const composerDrafts = useRef(new Map<string, { prompt: string; mentions: ElementMention[]; context: string[] }>());
  useLayoutEffect(() => {
    const prior = composerScope.current;
    if (prior === pageId) return;
    if (prior) composerDrafts.current.set(prior, { prompt, mentions, context });
    composerScope.current = pageId;
    const draft = pageId ? composerDrafts.current.get(pageId) : undefined;
    setPrompt(draft?.prompt ?? '');
    setMentions(draft?.mentions ?? []);
    setContext(draft?.context ?? []);
    // Capture the mounted composer state only when changing Pages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);
  useLayoutEffect(() => {
    clearSelection();
    visualBase.current = undefined;
    visualFrame.current = null;
    setPickingForChat(false);
    setPreviewAnnotating(panel === 'Annotations' && tab === 'Preview');
    setAnnotationFrozen(false);
    setActiveAnnotationId(null);
    setPendingAnnotationDraft(null);
    setFrameTarget(undefined);
    setScrollTop(0);
    setPreviewLayers([]);
    setVisualError(null);
    setCodeDrafts({});
    codeBase.current = undefined;
    // The selected Screen and file are read through scopeKey on the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey]);
  useEffect(() => {
    if (tab === 'User Flow') setFlowOpened(true);
  }, [tab]);
  useEffect(() => {
    if (!focusAgent || panel !== 'Agent' || collapsed || !pageShell.content || pageShell.archived ||
      pageShell.error || !pageShell.canManage) return;
    const frame = requestAnimationFrame(() => {
      promptRef.current?.focus();
      setFocusAgent(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusAgent, panel, collapsed, pageShell.content, pageShell.archived, pageShell.error, pageShell.canManage]);

  function openAgent() {
    setFocusAgent(true);
    showPanel('Agent');
  }

  const initialNavigationTab = useRef(initialTab);
  const navigation = useRef<ReturnType<typeof createWorkbenchPageNavigation>>();
  const [draftDecision, setDraftDecision] = useState<{ resolve: (value: WorkbenchDraftDecision) => void }>();
  const latestDrafts = useRef<() => WorkbenchNavigationDraft[]>(() => []);
  latestDrafts.current = () => {
    const handles = [...pageShell.drafts.current.values()];
    const visual = visualControls.current?.draft;
    if (visual) handles.push(visual);
    if (savingRevision.current) return [{
      dirty: false, saving: true, save: async () => false, discard: () => false,
    }];
    return handles;
  };
  const setPageLocation = pageShell.setLocation;
  useEffect(() => {
    const controller = createWorkbenchPageNavigation(window, {
      projectId: new URL(window.location.href).searchParams.get('project'),
      initialTab: initialNavigationTab.current,
      getDrafts: () => latestDrafts.current(),
      requestDraftDecision: (_drafts, signal) => new Promise(resolve => {
        const close = (value: WorkbenchDraftDecision) => {
          signal.removeEventListener('abort', abort);
          setDraftDecision(current => current?.resolve === close ? undefined : current);
          resolve(value);
        };
        const abort = () => close('cancel');
        signal.addEventListener('abort', abort, { once: true });
        setDraftDecision({ resolve: close });
      }),
      onCommit: setPageLocation,
    });
    navigation.current = controller;
    return () => { controller.dispose(); navigation.current = undefined; };
  }, [projectKey, setPageLocation]);

  useEffect(() => {
    if (location.pageId === null && pageShell.metadata && navigation.current) {
      void navigation.current.navigate({ ...location, pageId: pageShell.metadata.pageId }, 'replace');
    }
  }, [location, pageShell.metadata]);

  async function navigateWorkbench(next: WorkbenchPageLocation | (() => Promise<WorkbenchPageLocation | null>), options: {
    mode?: 'push' | 'replace';
    beforeCommit?: () => Promise<boolean>;
    onCommit?: () => void;
  } = {}) {
    if (visualTransition.current) return false;
    const destination = options.beforeCommit && typeof next !== 'function'
      ? async () => await options.beforeCommit!() ? next : null
      : next;
    if (latestDrafts.current().some(draft => draft.saving)) {
      setNotice('Wait for the current changes to finish saving.');
      return false;
    }
    const signal = await navigation.current?.navigate(destination, options.mode);
    if (!signal || signal.aborted) return false;
    options.onCommit?.();
    return true;
  }

  function updateTab(next: Tab) {
    void navigateWorkbench({ ...locationRef.current, tab: next }, { mode: 'replace' });
  }

  function changeTab(next: Tab) {
    if (next === tab) return;
    void navigateWorkbench({ ...location, tab: next }, { mode: 'replace', onCommit: () => {
      clearSelection();
      setPickingForChat(false);
      setPreviewAnnotating(false);
      setAnnotationFrozen(false);
      if (tab === 'Screens') setAnnotationRequest({ tool: 'select' });
      if (next === 'Preview' && panel === 'Annotations') setPreviewAnnotating(true);
    } });
  }

  function showPanel(next: Panel) {
    setPanel(next);
    setPickingForChat(false);
    setCollapsed(false);

    if (next !== 'Annotations') {
      setActiveAnnotationId(null);
      setPreviewAnnotating(false);
      setAnnotationFrozen(false);
    }
    if (next !== 'Visual Edit') clearSelection();
  }

  function openPanel(next: Panel, trigger?: HTMLButtonElement) {
    if (next === panel) { setCollapsed(false); return; }
    if (next === 'Visual Edit' && (tab === 'Code' || tab === 'User Flow')) {
      void navigateWorkbench({ ...location, tab: 'Preview' }, { mode: 'replace', onCommit: () => {
        showPanel(next);
        trigger?.focus();
      } });
      return;
    }
    afterVisualEdit(() => {
      showPanel(next);
      trigger?.focus();
    }, () => trigger?.focus());
  }

  function setPreviewAnnotationMode(enabled: boolean) {
    setPreviewAnnotating(enabled);
    setActiveAnnotationId(null);
    if (!enabled) {
      setAnnotationFrozen(false);
      if (panel === 'Annotations') showPanel('Agent');
    }
  }

  function startAnnotating() {
    afterVisualEdit(() => {
      showPanel('Annotations');
      setPickingForChat(false);
      if (tab === 'Screens') setAnnotationRequest({ tool: 'comment' });
      else {
        if (tab !== 'Preview') updateTab('Preview');
        setPreviewAnnotationMode(true);
      }
    });
  }

  function setCurrentScreen(next: Screen) {
    setScreen(next);
    clearSelection();
    setScrollTop(0);
    setActiveAnnotationId(null);
  }
  function navigate(next: Screen) {
    if (next !== screen) void navigateWorkbench({ ...location }, { onCommit: () => setCurrentScreen(next) });
  }

  function openInPreview(target: Screen) {
    void navigateWorkbench({ ...location, tab: 'Preview' }, { mode: 'replace', onCommit: () => setCurrentScreen(target) });
  }

  function openFlowScreen(id: string) {
    const target = screenModel.screens.find(item => item.id === id)?.key;
    if (target) openInPreview(target);
  }

  function viewRevision(id: number) {
    const pinnedId = id === (pageShell.content?.headRevisionId ?? pageHistory?.at(-1)?.id) ? null : id;
    void navigateWorkbench({ ...location, revisionId: pinnedId });
  }

  async function savePageRevision(next: WorkbenchPageSnapshot, label: string, expected: PageContentFence) {
    if (savingRevision.current) throw new Error('Another revision is saving. Try again.');
    const selected = locationRef.current;
    if (!base || selected.pageId !== expected.pageId || selected.revisionId !== null
      || expected.pageVersion !== base.pageVersion || expected.baseRevisionId !== base.baseRevisionId) {
      throw new Error('This Page changed. Reload and try again.');
    }
    savingRevision.current = true;
    try {
      return await pageShell.client.change({
        operation: 'commit', ...expected, requestId: crypto.randomUUID(), label, snapshot: next,
      });
    } finally { savingRevision.current = false; }
  }

  async function saveCode() {
    const expected = codeBase.current;
    if (readOnly || !snapshot?.entryFile || !expected || savingRevision.current) return false;
    const drafts = Object.entries(codeDrafts).filter((entry): entry is [string, string] => entry[1] !== undefined);
    if (!drafts.length) return true;
    setSavingCode(true);
    try {
      const nextFiles = { ...files, ...Object.fromEntries(drafts) };
      let flow = snapshot.flow;
      if (Object.hasOwn(codeDrafts, 'user-flow.json')) {
        const document: unknown = JSON.parse(nextFiles['user-flow.json']!);
        if (!isWorkbenchPageDocument(document)) throw new Error('User Flow must be a JSON object.');
        flow = document;
      }
      await savePageRevision({ ...snapshot, files: nextFiles, flow },
        drafts.length === 1 ? `Edited ${drafts[0]![0]}` : 'Edited Page files', expected);
      codeBase.current = undefined;
      setCodeDrafts({});
      reportStorageError('Code');
      setNotice('Code saved');
      return true;
    } catch (cause) {
      reportStorageError('Code', cause);
      return false;
    } finally { setSavingCode(false); }
  }

  function discardCode() {
    if (savingRevision.current) return false;
    setCodeDrafts({});
    codeBase.current = undefined;
    reportStorageError('Code');
    return true;
  }

  useWorkbenchPageDraft({ scopeKey: scopeKey + ':code', document: null, onDraftChange: pageShell.onDraftChange }, {
    dirty: Object.keys(codeDrafts).length > 0, saving: savingCode, save: saveCode, discard: discardCode,
  });

  async function returnRevision(targetId: number) {
    if (!base || runState !== 'idle' || !pageId) return;
    const selectedPage = pageId;
    try {
      await navigateWorkbench({ ...location, revisionId: null }, {
        beforeCommit: async () => {
          const content = pageShell.client.contentSnapshot(selectedPage).value;
          if (!content || content.version !== base.pageVersion || !content.revisions.some(item => item.id === targetId)) {
            throw new Error('This Page changed. Reload and try again.');
          }
          const saved = await pageShell.client.change({
            operation: 'restore-revision', ...base, requestId: crypto.randomUUID(),
            revisionId: targetId, label: `Returned to v${targetId}`,
          });
          setNotice(`Returned to v${targetId} (saved as v${saved.headRevisionId})`);
          return true;
        },
      });
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : 'Could not restore this revision.'); }
  }

  // Single host resolver for every preview navigation signal: anchor hrefs,
  // data-route attributes on ANY element (buttons included), form actions,
  // and script-initiated navigations reported by the in-document navigation
  // bridge — location.assign('next.html') cannot resolve inside srcdoc, so
  // the bridge forwards it here and the host owns the screen switch.
  function navigateFromPreviewHref(href: string) {
    const raw = href.trim();
    if (!raw || raw.startsWith('#')) return;
    try {
      const base = new URL(currentFile || 'index.html', 'https://workbench.invalid/');
      const target = new URL(raw, base);
      if (target.origin !== base.origin) return;
      const targetPath = decodeURIComponent(target.pathname);
      const path = targetPath.replace(/^\/+/, '');
      const baseName = path.split('/').pop() ?? path;
      const match = screenModel.screens.find(candidate => candidate.route === targetPath || candidate.route === target.pathname)
        ?? screenModel.screens.find(candidate => candidate.file === path)
        ?? screenModel.screens.find(candidate => (candidate.file.split('/').pop() ?? candidate.file) === baseName)
        ?? screenModel.screens.find(candidate => candidate.id === path || candidate.id === baseName || candidate.key === path || candidate.key === baseName || candidate.key === raw);
      if (match) navigate(match.key);
      else if (screens.includes(raw as Screen)) navigate(raw as Screen);
      else {
        setNotice('Screen unavailable. Opening the Page entry.');
        navigate(startScreen);
      }
    } catch { /* Ignore links outside the project. */ }
  }

  function attachPreview() {
    attached.current?.();
    const frame = iframeRef.current;
    const body = frame?.contentDocument?.body;
    const browser = frame?.contentWindow;
    if (!body || !browser || frame?.contentDocument?.URL !== 'about:srcdoc') return;
    if (tab === 'Preview') visualFrame.current = frame;
    setPreviewLayers(buildWorkbenchLayerTree(frame.contentDocument));
    repaintMentions.current(frame, screen);
    const followDocument = navigateFromPreviewHref;
    function onSubmit(event: SubmitEvent) {
      event.preventDefault();
      const form = event.target as HTMLFormElement | null;
      if (form?.tagName === 'FORM' && frame?.dataset.panel !== 'Visual Edit' && frame?.dataset.panel !== 'Pick for chat') {
        followDocument(form.getAttribute('action') ?? '');
      }
    }
    function onClick(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (!target || !body || !browser) return;
      const link = target.closest('a');
      const routed = target.closest<HTMLElement>('[data-route]');
      if (link && !link.getAttribute('href')?.startsWith('#')) event.preventDefault();
      const action = frame?.dataset.panel;
      if ((action === 'Visual Edit' || action === 'Pick for chat') && frame) {
        event.preventDefault();
        previewPick.current(frame, screen, event.clientX, event.clientY, event.shiftKey);
      } else if (routed?.dataset.route) {
        // data-route works on any element (buttons included), not just anchors.
        event.preventDefault();
        if (screens.includes(routed.dataset.route as Screen)) navigate(routed.dataset.route as Screen);
        else followDocument(routed.dataset.route);
      } else if (link) {
        followDocument(link.getAttribute('href') ?? '');
      }
    }
    function onScroll() { setScrollTop(browser?.scrollY ?? 0); }
    function onPointerMove(event: PointerEvent) {
      if (!frame || (frame.dataset.panel !== 'Visual Edit' && frame.dataset.panel !== 'Pick for chat')) return;
      const target = event.target as Element | null;
      highlightWorkbenchTarget(frame, target?.nodeType === 1 && body!.contains(target) && target !== body ? target : null, 'hover');
    }
    function onPointerLeave() {
      if (frame && (frame.dataset.panel === 'Visual Edit' || frame.dataset.panel === 'Pick for chat')) highlightWorkbenchTarget(frame, null, 'hover');
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.repeat || event.isComposing || event.altKey || !frame) return;
      const key = event.key.toLowerCase();
      if (key === 'escape' && frame.dataset.panel === 'Pick for chat') {
        event.preventDefault();
        clearSelection();
        setPickingForChat(false);
        promptRef.current?.focus();
        return;
      }
      const controls = visualControls.current;
      if (frame.dataset.panel === 'Visual Edit' && controls) {
        if ((event.metaKey || event.ctrlKey) && (key === 'enter' || key === 'z')) {
          event.preventDefault();
          if (key === 'enter') controls.save(); else controls.undo(event.shiftKey);
        } else if (key === 'escape') {
          event.preventDefault();
          controls.escape();
        }
      }
      if (!event.ctrlKey && !event.metaKey && key === 'e' && !(event.target as Element)?.closest?.('input, textarea, select, [contenteditable]')) {
        event.preventDefault();
        afterVisualEdit(() => showPanel(frame.dataset.panel === 'Visual Edit' ? 'Agent' : 'Visual Edit'));
      }
    }
    function onPreviewMessage(event: MessageEvent) {
      if (event.source !== browser) return;
      const data = event.data as { type?: unknown; href?: unknown; id?: unknown } | null;
      if (!data || data.type !== PREVIEW_NAVIGATION_MESSAGE_TYPE || typeof data.href !== 'string') return;
      followDocument(data.href);
      if (typeof data.id === 'number') {
        (event.source as Window).postMessage({ type: PREVIEW_NAVIGATION_ACK_MESSAGE_TYPE, id: data.id, handled: true }, '*');
      }
    }
    window.addEventListener('message', onPreviewMessage);
    body.addEventListener('submit', onSubmit);
    body.addEventListener('click', onClick);
    body.addEventListener('pointermove', onPointerMove);
    body.addEventListener('pointerleave', onPointerLeave);
    browser.addEventListener('scroll', onScroll);
    browser.addEventListener('keydown', onKeyDown);
    onScroll();
    attached.current = () => {
      window.removeEventListener('message', onPreviewMessage);
      body.removeEventListener('submit', onSubmit);
      body.removeEventListener('click', onClick);
      body.removeEventListener('pointermove', onPointerMove);
      body.removeEventListener('pointerleave', onPointerLeave);
      browser.removeEventListener('scroll', onScroll);
      browser.removeEventListener('keydown', onKeyDown);
    };
  }

  function selectElement(frame: HTMLIFrameElement, element: Element, overlapping: Element[], key = screen) {
    if (visualFrame.current && visualFrame.current !== frame) clearSelection();
    visualFrame.current = frame;
    const target = workbenchTarget(element);
    const parents = [];
    for (let parent = element.parentElement; parent && parent !== element.ownerDocument.body; parent = parent.parentElement) {
      parents.unshift(workbenchTarget(parent));
    }
    highlightWorkbenchTarget(frame, element, 'selected');
    highlightWorkbenchTarget(frame, null, 'hover');
    if (!pickingForChat) addMention(key, target, false);
    setSelection(target);
    setAncestry(parents);
    setCandidates(overlapping.map(workbenchTarget));
    setVisualError(null);
    setActiveRect({ ...target.rect, y: target.rect.y + (frame.contentWindow?.scrollY ?? 0) });
  }

  function addMention(key: Screen, target: ManualEditTarget, toggle: boolean) {
    const next = { pageId: pageId ?? undefined, file: fileForScreen(key), id: target.id, tag: target.tagName, label: target.label.slice(0, 120), revision: revisionId };
    setMentions(current => {
      const existing = current.find(item => item.file === next.file && item.id === next.id);
      if (existing) return toggle ? current.filter(item => item !== existing) : current;
      return [...current, next];
    });
  }

  function startPreviewInlineText(frame: HTMLIFrameElement, el: HTMLElement, id: string) {
    const canEdit = el.children.length === 0 || isPlainTextWithBreaks(el) || manualEditElementIsInlineText(el);
    if (!canEdit) return;
    const originalHtml = el.innerHTML;
    const originalText = isPlainTextWithBreaks(el) ? readTextWithBreaks(el) : (el.textContent ?? '').trim();
    setInlineEditingId(id);
    el.setAttribute('contenteditable', 'true');
    el.style.outline = '2px solid #0d99ff';
    el.focus();
    const doc = frame.contentDocument;
    const sel = doc?.getSelection();
    if (doc && sel) {
      const range = doc.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    const finish = (commitText: boolean) => {
      el.removeEventListener('blur', onBlur);
      el.removeEventListener('keydown', onKey);
      el.removeAttribute('contenteditable');
      el.style.removeProperty('outline');
      setInlineEditingId(null);
      const nextText = (isPlainTextWithBreaks(el) ? readTextWithBreaks(el) : (el.innerText ?? el.textContent ?? '')).replace(/\r\n/g, '\n').trim();
      if (!commitText) {
        el.innerHTML = originalHtml;
      } else if (nextText !== originalText) {
        visualControls.current?.inlineText?.(id, nextText);
      }
    };
    const onBlur = () => finish(true);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
      else if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); finish(true); }
    };
    el.addEventListener('blur', onBlur);
    el.addEventListener('keydown', onKey);
  }

  function pickAt(frame: HTMLIFrameElement, key: Screen, x: number, y: number, parent: boolean, opts?: { deep?: boolean; detail?: number }) {
    const child = frame.contentDocument;
    if (!child) return;
    const elements = child.elementsFromPoint(x, y).filter(element => child.body.contains(element) && element !== child.body);
    const first = elements[0];
    let element: Element | undefined = first;
    if (opts?.deep && first) {
      element = first;
    } else if (parent && first?.parentElement && first.parentElement !== child.body) {
      element = first.parentElement;
    } else if (opts?.detail && opts.detail >= 2 && selection && elements.length > 1) {
      const selIdx = elements.findIndex(node => workbenchTarget(node).id === selection.id);
      if (selIdx > 0) element = elements[selIdx - 1];
    }
    if (!element) { clearSelection(); return; }
    if (pickingForChat) {
      const bounds = element.getBoundingClientRect();
      setInspectPoint({ x: bounds.left + bounds.width / 2, y: bounds.bottom });
    }
    const reactFile = fileForScreen(key);
    if (isReactScreenFile(reactFile)) {
      const oidEl = element.closest('[data-oid]');
      const oid = oidEl?.getAttribute('data-oid');
      if (!oid || !oidEl) { clearSelection(); return; }
      const pickReact = () => {
        if (key !== screen) setCurrentScreen(key);
        visualFrame.current = frame;
        highlightWorkbenchTarget(frame, oidEl, 'selected');
        highlightWorkbenchTarget(frame, null, 'hover');
        const computed = child.defaultView?.getComputedStyle(oidEl);
        const summary = computed ? {
          display: computed.display,
          position: computed.position,
          color: computed.color,
          backgroundColor: computed.backgroundColor,
          fontFamily: computed.fontFamily,
          fontSize: computed.fontSize,
          fontWeight: computed.fontWeight,
          lineHeight: computed.lineHeight,
          padding: computed.padding,
          margin: computed.margin,
          letterSpacing: computed.letterSpacing,
          borderColor: computed.borderColor,
          borderRadius: computed.borderRadius,
        } : null;
        const src = files[reactFile] ?? '';
        const inspected = inspectJsxNode(src, oid);
        selectedStructuralPathRef.current = inspected?.structuralPath ?? null;
        const target = jsxNodeToManualEditTarget(src, oid, summary, oidEl.textContent ?? undefined);
        if (!target) return;
        if (!pickingForChat) addMention(key, target, false);
        setSelection(target);
        setAncestry([]);
        setCandidates([]);
        setVisualError(null);
      };
      if (key === screen) pickReact(); else afterVisualEdit(pickReact);
      return;
    }
    const pick = () => {
      if (key !== screen) setCurrentScreen(key);
      selectElement(frame, element, elements.slice(0, 12), key);
      if (opts?.detail && opts.detail >= 2 && !parent && !opts.deep && element instanceof (child.defaultView?.HTMLElement ?? HTMLElement)) {
        const tag = element.tagName.toLowerCase();
        if ((element.children.length === 0 || isPlainTextWithBreaks(element) || manualEditElementIsInlineText(element)) && !['img', 'svg', 'input', 'textarea', 'select', 'hr', 'br'].includes(tag)) {
          startPreviewInlineText(frame, element, workbenchTarget(element).id);
        }
      }
    };
    if (key === screen) pick(); else afterVisualEdit(pick);
  }

  async function applyPreviewLayerPatch(patch: Parameters<typeof applyManualEditPatch>[1]) {
    if (readOnly || runState !== 'idle') return;
    const file = currentFile;
    const currentSource = files[file] ?? '';
    const patched = applyManualEditPatch(currentSource, patch);
    if (!patched.ok) {
      setVisualError(patched.error ?? 'Could not update layer.');
      return;
    }
    await saveVisual(currentSource, patched.source);
  }

  useEffect(() => {
    const frame = visualFrame.current;
    const doc = frame?.contentDocument;
    if (!frame || !doc || !selection || editableTarget !== selection.id || collapsed || panel !== 'Visual Edit' || readOnly || runState !== 'idle') return;
    const el = targetInDocument(doc, selection.id) as HTMLElement | null;
    if (!el?.style) return;
    return mountCanvasHandles(el, frame, (phase, values) => {
      visualControls.current?.gesture(selection.id, phase, values);
      if (tab === 'Preview') {
        const rect = el.getBoundingClientRect();
        setActiveRect({x:rect.x,y:rect.y + (frame.contentWindow?.scrollY ?? 0),width:rect.width,height:rect.height});
      }
    });
  }, [editableTarget, selection?.id, screen, panel, collapsed, tab, revisionId, frameEpoch, readOnly, runState]);

  const handleReactSelectOid = useCallback(
    (oid: string | null, liveText?: string) => {
      if (!oid) {
        setSelection(null);
        selectedStructuralPathRef.current = null;
        return;
      }
      const src = files[currentFile] ?? '';
      const inspected = inspectJsxNode(src, oid);
      selectedStructuralPathRef.current = inspected?.structuralPath ?? null;
      const target = jsxNodeToManualEditTarget(src, oid, reactComputedSummary, liveText);
      if (!target) return;
      if (!pickingForChat) addMention(screen, target, false);
      setSelection(target);
      setAncestry([]);
      setCandidates([]);
      setVisualError(null);
    },
    [files, currentFile, reactComputedSummary, screen, pickingForChat],
  );

  // Sync live computed CSS summary from React+Tailwind preview into VisualEditPanel
  useEffect(() => {
    if (!isReactScreen || !selection?.id || !reactComputedSummary) return;
    const src = files[currentFile] ?? '';
    const updated = jsxNodeToManualEditTarget(src, selection.id, reactComputedSummary, selection.text);
    if (updated) setSelection(updated);
  }, [isReactScreen, reactComputedSummary, currentFile]);

  async function handleReactPatchCommands(commands: readonly AstPatchCommand[]) {
    if (!isReactScreen || readOnly || runState !== 'idle' || commands.length === 0) return;
    const src = files[currentFile] ?? '';
    const patched = applyAstPatches(src, commands);
    if (!patched.ok) {
      setVisualError(patched.error ?? 'Could not update React/Tailwind source.');
      return;
    }
    const nextOid = selection?.id ? patched.oidRemap[selection.id] ?? selection.id : null;
    const saved = await saveVisual(src, patched.source);
    if (saved && nextOid) {
      const target = jsxNodeToManualEditTarget(patched.source, nextOid, reactComputedSummary);
      if (target) {
        selectedStructuralPathRef.current = inspectJsxNode(patched.source, nextOid)?.structuralPath ?? null;
        setSelection(target);
      }
    }
  }

  async function openOrCreateReactScreen() {
    if (!snapshot || !base || readOnly || runState !== 'idle') return;
    const file = 'src/App.tsx';
    if (Object.hasOwn(files, file)) return;
    try {
      await savePageRevision({
        ...snapshot,
        files: { ...files, 'src/globals.css': files['src/globals.css'] ?? STARTER_GLOBAL_CSS,
          'src/main.tsx': files['src/main.tsx'] ?? STARTER_MAIN_TSX, [file]: STARTER_APP_TSX },
        screens: [...snapshot.screens, { id: file, file }],
      }, 'Added React screen', base);
      setScreen(file);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'Could not create the screen.');
    }
  }

  function previewVisual(changes: VisualEditChange[]) {
    visualBase.current = changes.length ? visualBase.current ?? base : undefined;
    if (isReactScreen) {
      reactPreviewRef.current?.clearOptimistic();
      const stylesByOid = new Map<string, Record<string, string | null>>();
      const textByOid = new Map<string, string>();
      for (const change of changes) {
        const oid = change.target.id;
        if (change.key === 'text') {
          textByOid.set(oid, change.value);
        } else if (!isVisualEditAttribute(change.key)) {
          const map = stylesByOid.get(oid) ?? {};
          map[visualEditCssName(change.key)] = change.value === '' ? null : change.value;
          stylesByOid.set(oid, map);
        }
      }
      const allOids = new Set([...stylesByOid.keys(), ...textByOid.keys()]);
      for (const oid of allOids) {
        reactPreviewRef.current?.applyOptimistic(oid, {
          styles: stylesByOid.get(oid),
          text: textByOid.get(oid),
        });
      }
      return;
    }
    restoreVisual.current?.();
    restoreVisual.current = null;
    const frame = tab === 'Preview' ? (iframeRef.current ?? visualFrame.current) : visualFrame.current;
    if (!frame) return;
    visualFrame.current = frame;
    restoreVisual.current = previewWorkbenchDraft(frame, (files[currentFile] ?? ''), changes, currentFile);
    if (selection && frame.contentDocument) {
      const selected = targetInDocument(frame.contentDocument, selection.id);
      if (selected) {
        const target = workbenchTarget(selected);
        setSelection(target);
        setActiveRect({ ...target.rect, y: target.rect.y + (frame.contentWindow?.scrollY ?? 0) });
      }
    }
  }

  async function saveVisual(base: string, next: string) {
    const file = currentFile;
    const expected = visualBase.current ?? pageShell.base;
    if (readOnly || !snapshot || !expected || files[file] !== base) {
      setVisualError('This screen changed. Discard the draft to edit the latest version.');
      return false;
    }
    try {
      const saved = await savePageRevision({ ...snapshot, files: { ...files, [file]: next } }, 'Visual Edit', expected);
      visualBase.current = { pageId: saved.pageId, pageVersion: saved.pageVersion, baseRevisionId: saved.headRevisionId };
    } catch (error) {
      setVisualError(error instanceof Error ? error.message : 'Could not save this Page revision.');
      return false;
    }
    atomicHistory.record(file, base, next);
    setVisualError(null);
    if (isReactScreenFile(file) && selectedStructuralPathRef.current) {
      const nextTree = listJsxTree(next, file);
      const remappedOid = findOidByStructuralPath(nextTree, selectedStructuralPathRef.current);
      if (remappedOid) {
        const nextTarget = jsxNodeToManualEditTarget(next, remappedOid, reactComputedSummary);
        if (nextTarget) setSelection(nextTarget);
      }
    }
    setNotice('Visual changes saved');
    return true;
  }

  function addContext(item: string) {
    setContext(previous => previous.includes(item) ? previous : [...previous, item]);
    openPanel('Agent');
  }

  function toggleChatPicker() {
    if (pickingForChat) {
      clearSelection();
      setPickingForChat(false);
      promptRef.current?.focus();
      return;
    }
    afterVisualEdit(() => {
      showPanel('Agent');
      updateTab('Preview');
      setPickingForChat(true);
    });
  }

  function removeMention(mention: ElementMention) {
    setMentions(current => current.filter(item => item !== mention));
  }

  async function submitPrompt(message: string, options: ComposerOptions, extra?: { newProject?: boolean }) {
    if (!message || pendingRun.current || !pageId || !pageShell.content || pageShell.archived || pageShell.error) return false;
    if (options.mode === 'Build' && (readOnly || savingRevision.current || latestDrafts.current().some(draft => draft.dirty))) {
      setNotice('Save or discard your changes and open the latest Page revision before Build.');
      return false;
    }
    if (workbenchAgentStatus(agents, options.agentId) !== 'ready') {
      setNotice('Check the agent connection in the model picker.');
      return false;
    }

    const runAgentName = workbenchAgents[options.agentId];
    const turnId = crypto.randomUUID();
    const fence = { pageId, pageVersion: pageShell.content.version, baseRevisionId: pageShell.content.headRevisionId };
    const target = { projectId: projectKey, pageId, baseRevisionId: fence.baseRevisionId, turnId };
    const active = { cancel: new AbortController(), stream: new AbortController() };
    const signal = AbortSignal.any([active.cancel.signal, active.stream.signal]);
    const effectiveContext = replyTo
      ? [`Replying to ${replyTo.author}: "${replyTo.excerpt}"`, ...context]
      : context;
    const now = Date.now();
    const turn: WorkbenchTurnRequest = {
      id: turnId,
      message,
      mentions,
      context: effectiveContext,
      options,
      ...(extra?.newProject ? { newProject: true } : {}),
    };
    const savedTurn: Turn = {
      ...turn, pageId, pageName: pageShell.metadata?.name, baseRevisionId: fence.baseRevisionId,
      options: { ...options, files: options.files.map(file => ({ name: file.name })) },
      steps: [{ id: 'thought-start', kind: 'thought', label: 'Thinking', status: 'running' }],
      response: '',
      createdAt: now,
    };
    const updateTurn = (patch: Partial<Turn>) =>
      setTurns(previous => previous.map(item => item.id === turnId ? { ...item, ...patch } : item));
    const pushTrace = (trace: AgentTraceStep) =>
      setTurns(previous => previous.map(item => item.id === turnId ? { ...item, steps: mergeAgentTrace(item.steps ?? [], trace) } : item));
    pendingRun.current = active;
    setRunState('preparing');
    setRunningPageId(pageId);
    setActiveTurnId(turnId);
    setAgentStage('');
    setChatQuery(null);
    setTurns(previous => [...previous, savedTurn]);
    setMentions([]);
    setContext([]);
    setReplyTo(null);
    setEditingTurnId(null);
    setPrompt('');
    showPanel('Agent');
    followConversation.current = true;
    setShowLatest(false);

    void (async () => {
      try {
        let runtime: WorkbenchPageAgentRuntime;
        if (!cloud) runtime = { kind: 'local' };
        else if (options.agentId === 'api') runtime = { kind: 'cloud' };
        else {
          const transport = bridgeTransportRef.current ?? (await probeCloudLocalBridge(cloud.desktop)).transport;
          if (!transport) throw new Error('Proto Local Agent is offline. Open AI accounts to reconnect.');
          bridgeTransportRef.current = transport;
          runtime = { kind: 'bridge', transport };
        }
        signal.throwIfAborted();
        setRunState('running');
        const result = await runWorkbenchPageAgent({
          target, runtime, turn, designSystemId, history: chatHistory.current, signal,
          onDelta: response => updateTurn({ response }),
          onStage: setAgentStage,
          onTrace: pushTrace,
        });
        const reply = result.error?.message || result.text || (result.status === 'canceled' ? 'Stopped.' : 'No response received.');
        if (result.gitCommand) {
          updateTurn({ response: reply, failed: result.status !== 'succeeded', transientGit: true, respondedAt: Date.now() });
          return;
        }
        if (result.status !== 'succeeded') {
          updateTurn({ response: reply, failed: true, respondedAt: Date.now() });
          return;
        }
        if (options.mode === 'Build' && result.pageResult) {
          signal.throwIfAborted();
          const next = result.pageResult.snapshot;
          if (approval.enabled) {
            const allowed = await approval.ask(savedTurn.pageName ?? projectTitle, files, next.files, signal);
            signal.throwIfAborted();
            if (!allowed) {
              updateTurn({ response: 'Page changes declined.', declined: true, respondedAt: Date.now() });
              return;
            }
          }
          const saved = await pageShell.client.change({
            operation: 'commit', ...fence, requestId: turnId, label: `${runAgentName} edit`, snapshot: next,
          });
          const changedFiles = Object.keys(next.files).filter(key => next.files[key] !== files[key]);
          if ('headRevisionId' in saved) updateTurn({ revision: saved.headRevisionId, filesChanged: changedFiles.length });
          setRecentUpdates(previous => ({ ...previous, [pageId]: changedFiles }));
        }
        chatHistory.current = [...chatHistory.current, { id: turnId, role: 'user', content: message },
          { id: crypto.randomUUID(), role: 'assistant', content: reply, agentId: options.agentId }];
        updateTurn({ response: reply, respondedAt: Date.now() });
      } catch (error) {
        updateTurn({ response: signal.aborted ? 'Stopped.' : error instanceof Error ? error.message : 'Could not complete the run.', failed: true, respondedAt: Date.now() });
      } finally {
        pendingRun.current = null;
        setRunningPageId(null);
        setActiveTurnId(null);
        setRunState('idle');
      }
    })();
    return true;
  }

  const initialPromptFired = useRef<string | null>(null);
  const submitPromptRef = useRef(submitPrompt);
  submitPromptRef.current = submitPrompt;
  useEffect(() => {
    const projectId = source?.id;
    if (!projectId || initialPromptFired.current === projectId) return;
    if (!pageShell.ready || !pageShell.content || !pageId || pageShell.archived || pageShell.error) return;
    if (agentConnection !== 'ready' || pendingRun.current) return;
    const stashed = consumeInitialProjectPrompt(projectId);
    if (!stashed) return;
    initialPromptFired.current = projectId;
    const chosenModel = {
      agentId: stashed.options.agentId,
      modelId: stashed.options.model.id,
      reasoning: stashed.options.reasoning ?? '',
      serviceTier: stashed.options.serviceTier ?? '',
    };
    setModelChoice(chosenModel);
    void submitPromptRef.current(stashed.message, stashed.options, { newProject: true });
  }, [source?.id, pageShell.ready, pageShell.content, pageId, pageShell.archived, pageShell.error, agentConnection]);

  const getActivePreviewIframe = useCallback(
    () => (isReactScreen ? (reactPreviewRef.current?.getIframeElement() ?? null) : iframeRef.current),
    [isReactScreen],
  );

  // Ask the in-frame sensor to hit-test for annotation when the React preview
  // iframe is isolated (opaque origin) and its DOM cannot be read directly.
  const probePreviewHitTest = useCallback(
    (point: { x: number; y: number }, area?: { left: number; top: number; width: number; height: number }) =>
      reactPreviewRef.current?.probeHitTest(point, area)
      ?? Promise.reject(new Error('Preview frame unavailable.')),
    [],
  );

  const createAnnotation = useCallback(
    (draft: {
      screen?: Screen;
      frame?: { frameId: string; screenId: string };
      mode: AnnotationCaptureMode;
      note: string;
      target: UIAnnotationTarget;
      pin: { x: number; y: number };
      areaRect?: { x: number; y: number; width: number; height: number };
    }) => {
      if (!pageId || readOnly) return;
      const now = Date.now();
      const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `ann-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const created: UIAnnotation = {
        id,
        pageId,
        sourceView: draft.frame ? 'screens' : 'preview',
        frameId: draft.frame?.frameId,
        screen: draft.frame?.screenId ?? currentScreen?.id ?? draft.screen ?? screen,
        revision: revisionId,
        mode: draft.mode,
        status: 'open',
        note: draft.note,
        target: draft.target,
        pin: draft.pin,
        areaRect: draft.areaRect,
        createdAt: now,
      };
      setAnnotations((previous) => [...previous, created]);
      setNotice('Annotation added');
    },
    [pageId, readOnly, screen, currentScreen?.id, revisionId],
  );

  const updateAnnotationNote = useCallback((id: string, nextNote: string) => {
    setAnnotations((previous) =>
      previous.map((item) => (item.id === id ? { ...item, note: nextNote } : item)),
    );
  }, []);

  const updateAnnotationStatus = useCallback((id: string, status: AnnotationStatus) => {
    setAnnotations((previous) =>
      previous.map((item) => (item.id === id ? { ...item, status } : item)),
    );
  }, []);

  const clearScreenAnnotations = useCallback(() => {
    const ids = new Set(previewAnnotations.map(item => item.id));
    setAnnotations(previous => previous.filter(item => !ids.has(item.id)));
    setActiveAnnotationId(null);
    setNotice('Cleared screen annotations');
  }, [previewAnnotations]);

  const deleteAnnotation = useCallback((id: string) => {
    setAnnotations((previous) => previous.filter((item) => item.id !== id));
    setActiveAnnotationId((current) => (current === id ? null : current));
  }, []);

  async function openAnnotation(item: UIAnnotation) {
    const destination = item.pageId ?? legacyPageId;
    if (!destination) return;
    let missingAnchor = false;
    const opened = await navigateWorkbench(async () => {
      const metadata = pageIndex?.pages.find(page => page.pageId === destination);
      const preferredView = item.sourceView === 'screens' && item.frameId ? 'Screens' : 'Preview';
      if (!metadata || metadata.archivedAt) return { pageId: destination, tab: preferredView, revisionId: null };
      const content = await pageShell.client.readContent(destination);
      const match = (candidate: WorkbenchPageRevision | null) => {
        const model = workbenchPageScreens(candidate?.snapshot, projectKey === 'atlas' && destination === legacyPageId);
        return model.screens.find(screen => screen.id === item.screen || screen.key === item.screen)
          ?? model.screens.find(screen => screen.file === item.target.filePath
            && (!screen.route || screen.route === item.target.viewport.route));
      };
      const head = content.revisions.find(revision => revision.id === content.headRevisionId) ?? null;
      const saved = content.revisions.find(revision => revision.id === item.revision) ?? null;
      const matchesAnchor = (candidate: WorkbenchPageRevision | null) => {
        const target = match(candidate);
        if (!target || !candidate) return false;
        if (item.mode !== 'element' || (!item.target.oid && !item.target.cssSelector)) return true;
        const source = candidate.snapshot.files[target.file] ?? '';
        if (item.target.oid && isReactScreenFile(target.file)) {
          return Boolean(inspectJsxNode(source, item.target.oid));
        }
        try {
          return Boolean(new DOMParser().parseFromString(source, 'text/html').querySelector(item.target.cssSelector));
        } catch {
          return false;
        }
      };
      const headHasAnchor = matchesAnchor(head);
      const historical = !headHasAnchor && saved && matchesAnchor(saved) ? saved : null;
      missingAnchor = !headHasAnchor && historical === null;
      const revision = historical ?? head;
      const target = match(revision);
      const deletedFrames = revision?.snapshot.board?.deletedFrames;
      const frameVisible = item.frameId && target?.key === item.frameId &&
        !(Array.isArray(deletedFrames) && deletedFrames.includes(item.frameId));
      return { pageId: destination, revisionId: historical?.id ?? null, tab: frameVisible ? preferredView : 'Preview' } as const;
    });
    if (opened) {
      setPanel('Annotations');
      setCollapsed(false);
      setAnnotationArrival({ id: item.id, pageId: destination, frameId: item.frameId, missingAnchor });
    }
  }

  useLayoutEffect(() => {
    if (!annotationArrival || annotationArrival.pageId !== pageId || (!pageShell.ready && !pageShell.notFound)) return;
    const item = annotations.find(annotation => annotation.id === annotationArrival.id);
    setAnnotationArrival(undefined);
    if (!item) return;
    setActiveAnnotationId(item.id);
    if (pageShell.archived || pageShell.notFound) return;
    const target = screenModel.screens.find(candidate => candidate.id === item.screen || candidate.key === item.screen)
      ?? screenModel.screens.find(candidate => candidate.file === item.target.filePath
        && (!candidate.route || candidate.route === item.target.viewport.route));
    if (!target) { setNotice('Target unavailable'); return; }
    setScreen(target.key);
    if (annotationArrival.missingAnchor) setNotice('Target unavailable');
    if (tab === 'Screens' && annotationArrival.frameId) {
      setFrameTarget({ frameId: annotationArrival.frameId, requestId: crypto.randomUUID() });
    } else {
      setPreviewAnnotating(true);
    }
  }, [annotationArrival, annotations, pageId, pageShell.ready, pageShell.notFound, pageShell.archived, screenModel, tab]);

  const openAnnotationRef = useRef(openAnnotation);
  openAnnotationRef.current = openAnnotation;
  useEffect(() => {
    if (!localLoaded || !legacyPageId) return;
    function openLegacyComment() {
      const id = /^#comment-(\d+)(?:-reply-\d+)?$/.exec(window.location.hash)?.[1];
      if (!id) return;
      const annotation = annotations.find(item => item.id === 'legacy-comment-' + id);
      if (annotation) void openAnnotationRef.current(annotation).catch(reportPageError);
    }
    openLegacyComment();
    window.addEventListener('hashchange', openLegacyComment);
    return () => window.removeEventListener('hashchange', openLegacyComment);
  // Bind once after loading the Project annotations, including old links.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localLoaded, legacyPageId]);

  useEffect(() => {
    if (!activeAnnotationId || panel !== 'Annotations') return;
    const frame = requestAnimationFrame(() => {
      const pin = workbenchRef.current?.querySelector<HTMLButtonElement>(
        `button[data-annotation-id="${CSS.escape(activeAnnotationId)}"]`,
      );
      if (!pin) return;
      if (tab === 'Preview') {
        const item = annotations.find(annotation => annotation.id === activeAnnotationId);
        const iframe = getActivePreviewIframe();
        const document = iframe?.contentDocument?.documentElement;
        if (item && document && iframe) {
          const top = item.pin.y * document.scrollHeight;
          if (top < scrollTop || top > scrollTop + iframe.clientHeight) {
            iframe.contentWindow?.scrollTo(0, Math.max(0, top - iframe.clientHeight / 2));
          }
        }
      }
      pin.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAnnotationId, panel, tab, screen]);

  async function dispatchAnnotationsToAI(items: readonly UIAnnotation[]) {
    if (!items.length) return;
    const destination = items[0]?.pageId ?? legacyPageId;
    if (!destination || !items.every(item => (item.pageId ?? legacyPageId) === destination)) return;
    const active = pageIndex?.pages.find(page => page.pageId === destination && !page.archivedAt);
    if (!active || !pageShell.canManage) { setNotice('Open an active Page to edit these annotations.'); return; }
    if ((pageId !== destination || location.revisionId !== null) && !(await navigateWorkbench({ pageId: destination, tab: 'Preview', revisionId: null }))) return;
    const markdown = items.length === 1
      ? formatAnnotationMarkdown(items[0]!, 1, annotationOutputDetail)
      : formatAnnotationBatchMarkdown(items, { detail: annotationOutputDetail });
    setComposerHandoff({ pageId: destination, prompt: markdown });
    const ids = new Set(items.map(item => item.id));
    setAnnotations(previous => previous.map(item => ids.has(item.id) && item.status === 'open'
      ? { ...item, status: 'in_progress' } : item));
    openAgent();
  }

  useLayoutEffect(() => {
    if (!composerHandoff || composerHandoff.pageId !== pageId) return;
    setPrompt(composerHandoff.prompt);
    setComposerHandoff(undefined);
  }, [composerHandoff, pageId]);

  const annotateVisualTarget = useCallback(
    (target: ManualEditTarget) => {
      const iframe = getActivePreviewIframe();
      const doc = iframe?.contentDocument;
      const element = doc && (isReactScreen
        ? doc.querySelector(`[data-oid="${CSS.escape(target.id)}"]`)
        : targetInDocument(doc, target.id));
      const sensorRect = isReactScreen ? reactPreviewRef.current?.getSelectedRect() : null;
      const rect = element?.getBoundingClientRect() ?? sensorRect ?? target.rect;
      const vw = iframe?.clientWidth || Math.max(rect.x + rect.width, 390);
      const vh = iframe?.clientHeight || Math.max(rect.y + rect.height, 640);
      const previewScroll = iframe?.contentWindow?.scrollY ?? 0;
      const docHeight = Math.max(vh, doc?.documentElement.scrollHeight ?? 0);
      const pinX = Math.max(16, Math.min(vw - 16, rect.x + rect.width / 2));
      const pinY = previewScroll + Math.max(16, Math.min(vh - 16, rect.y + Math.min(rect.height / 2, 24)));
      const viewport = { width: Math.round(vw), height: Math.round(vh), route: currentScreen?.route ?? `/${screen}` };
      const classes = target.className ? target.className.split(/\s+/).filter(Boolean) : [];
      const annotationTarget: UIAnnotationTarget = doc && element
        ? extractElementAnnotationTarget(doc, element, { filePath: currentFile, source: files[currentFile], viewport })
        : {
          oid: isReactScreen ? target.id : undefined,
          filePath: currentFile,
          lineRange: isReactScreen ? lineRangeFromOid(target.id, files[currentFile]) : undefined,
          cssSelector: classes.length > 0 ? `${target.tagName}.${classes.slice(0, 2).join('.')}` : target.tagName,
          tailwindClasses: classes,
          computedStyles: {
            color: target.computedSummary?.color ?? '',
            backgroundColor: target.computedSummary?.backgroundColor ?? '',
            fontSize: target.computedSummary?.fontSize ?? '',
            padding: target.computedSummary?.padding ?? '',
            margin: target.computedSummary?.margin ?? '',
            display: target.computedSummary?.display ?? '',
          },
          boundingBox: {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          },
          viewport,
        };
      afterVisualEdit(() => {
        setScrollTop(previewScroll);
        setPreviewAnnotationMode(true);
        setPendingAnnotationDraft({
          target: annotationTarget,
          pinPx: { x: pinX, y: pinY },
          pinNorm: { x: pinX / Math.max(1, vw), y: pinY / Math.max(1, docHeight) },
        });
        showPanel('Annotations');
      });
    },
    [currentFile, files, getActivePreviewIframe, isReactScreen, screen, currentScreen?.route],
  );

  const openAnnotationsCount = useMemo(
    () => annotations.filter((item) => item.status !== 'resolved').length,
    [annotations],
  );

  const teammates = collaborators.filter(person => !person.isSelf).slice(0, 4);

  const boardBinding = {
    scopeKey: scopeKey + ':screens', document: snapshot?.board ?? null,
    base: readOnly ? undefined : base, onDraftChange: pageShell.onDraftChange,
    save: readOnly ? undefined : (document: NonNullable<WorkbenchPageSnapshot['board']>, fence: PageContentFence) =>
      pageShell.client.saveDocument('board', document, fence),
  };
  const flowBinding = {
    ...boardBinding, scopeKey: scopeKey + ':flow', document: snapshot?.flow ?? null,
    save: readOnly ? undefined : (document: NonNullable<WorkbenchPageSnapshot['flow']>, fence: PageContentFence) =>
      pageShell.client.saveDocument('flow', document, fence),
  };
  const tabHasContent = pageShell.ready && !pageShell.notFound && !pageShell.error && !pageShell.archived &&
    ({ Preview: Boolean(currentFile), Screens: screens.length > 0, 'User Flow': Boolean(snapshot?.entryFile), Code: Object.keys(files).length > 0 })[tab];

  const chatFilter = chatQuery?.trim().toLowerCase() ?? '';
  const chatTurns = chatFilter ? turns.filter(turn => [turn.message, turn.response, turn.pageName].some(value => value?.toLowerCase().includes(chatFilter))) : turns;
  const mode: PreviewMode = previewAnnotating || (panel === 'Annotations' && !collapsed) ? 'Annotation'
    : pickingForChat ? 'Inspect' : panel === 'Visual Edit' && !collapsed ? 'Edit' : 'Interact';

  function changePreviewMode(next: PreviewMode) {
    if (next === 'Annotation') {
      if (collapsed || panel !== 'Annotations' || (tab === 'Preview' && !previewAnnotating)) startAnnotating();
      return;
    }
    if (next === 'Edit') return openPanel('Visual Edit');
    if (next === 'Inspect') {
      if (!pickingForChat) toggleChatPicker();
      return;
    }
    afterVisualEdit(() => {
      showPanel('Agent');
      if (tab === 'Screens') setAnnotationRequest({ tool: 'select' });
    });
  }

  function changeRevisionPreferences(id: number, change: { label?: string; bookmarked?: boolean }) {
    if (!pageId || !pageShell.canManage) return;
    setRevisionPreferences(previous => ({
      ...previous, [pageId]: { ...previous[pageId], [id]: { ...previous[pageId]?.[id], ...change } },
    }));
  }

  function reportPageError(cause: unknown) {
    setNotice(cause instanceof Error ? cause.message : 'Could not update the Page.');
  }

  async function createPage(name: string) {
    const opened = await navigateWorkbench(async () => {
      const receipt = await pageShell.changeIndex({ operation: 'create', name });
      return 'indexVersion' in receipt && receipt.pageId
        ? { pageId: receipt.pageId, tab: 'Preview', revisionId: null } : null;
    });
    if (!opened) throw new Error('Page creation was canceled.');
    openAgent();
  }

  async function archivePage(id: string) {
    const replacement = pageIndex && nearestActivePage(pageIndex, id);
    if (id !== pageId) {
      await pageShell.changeIndex({ operation: 'archive', pageId: id });
      return;
    }
    if (!replacement || !(await navigateWorkbench(async () => {
      await pageShell.changeIndex({ operation: 'archive', pageId: id });
      return { pageId: replacement, tab, revisionId: null };
    }))) throw new Error('Page archive was canceled.');
  }

  async function restorePage(id: string, name?: string) {
    await pageShell.changeIndex({ operation: 'restore', pageId: id, name });
  }

  async function duplicatePage(sourcePageId: string) {
    const sourceMeta = pageIndex?.pages.find(item => item.pageId === sourcePageId);
    if (!sourceMeta || !pageIndex) throw new Error('Page not found.');
    const activeNames = new Set(
      pageIndex.pages.filter(item => item.archivedAt === null).map(item => item.name.trim().toLowerCase()),
    );
    let copyName = `${sourceMeta.name} Copy`;
    let suffix = 2;
    while (activeNames.has(copyName.toLowerCase())) {
      copyName = `${sourceMeta.name} Copy ${suffix}`;
      suffix += 1;
    }
    const sourceContent = await pageShell.client.readContent(sourcePageId).catch(() => null);
    const sourceHead = sourceContent?.revisions.find(item => item.id === sourceContent.headRevisionId) ?? null;

    const opened = await navigateWorkbench(async () => {
      const receipt = await pageShell.changeIndex({ operation: 'create', name: copyName });
      const createdId = 'indexVersion' in receipt ? receipt.pageId : null;
      if (!createdId) return null;
      if (sourceHead?.snapshot) {
        const createdContent = await pageShell.client.readContent(createdId, true);
        const clonedSnapshot = JSON.parse(JSON.stringify(sourceHead.snapshot)) as WorkbenchPageSnapshot;
        await pageShell.client.change({
          operation: 'commit',
          pageId: createdId,
          pageVersion: createdContent.version,
          baseRevisionId: createdContent.headRevisionId,
          requestId: crypto.randomUUID(),
          label: `Duplicated from ${sourceMeta.name}`,
          snapshot: clonedSnapshot,
        });
      }
      return { pageId: createdId, tab, revisionId: null };
    });
    if (!opened) throw new Error('Page duplication was canceled.');
    setNotice(`Duplicated ${sourceMeta.name}`);
  }

  function startFrameRename(key: Screen) {
    if (readOnly || runState !== 'idle') return;
    frameRenameCanceled.current = false;
    setRenamingFrame(key);
    setFrameNameDraft(nameForScreen(key));
  }

  async function commitFrameRename(key: Screen) {
    const nextName = frameNameDraft.trim();
    setRenamingFrame(null);
    if (!nextName || nextName === nameForScreen(key) || !snapshot || !base || readOnly || runState !== 'idle') return;
    const currentBoard = isWorkbenchPageDocument(snapshot.board) ? snapshot.board : {};
    const existingNames = isWorkbenchPageDocument(currentBoard.frameNames) ? currentBoard.frameNames : {};
    const nextSnapshot: WorkbenchPageSnapshot = {
      ...snapshot,
      board: {
        ...currentBoard,
        frameNames: { ...existingNames, [key]: nextName },
      },
    };
    try {
      await savePageRevision(nextSnapshot, `Renamed frame to ${nextName}`, base);
    } catch (cause) {
      reportPageError(cause);
    }
  }

  async function deleteFrame(key: Screen) {
    if (!snapshot || !base || readOnly || runState !== 'idle' || screens.length <= 1) return;
    const target = resolveScreen(key);
    if (!target) return;
    const label = nameForScreen(key);
    const remainingScreens = snapshot.screens.filter(item => item.id !== target.id);
    if (remainingScreens.length === 0) return;
    const nextFiles = { ...snapshot.files };
    if (!remainingScreens.some(item => item.file === target.file)) {
      delete nextFiles[target.file];
    }
    const nextEntryFile = snapshot.entryFile === target.file
      ? (remainingScreens[0]?.file ?? snapshot.entryFile)
      : snapshot.entryFile;
    const currentBoard = isWorkbenchPageDocument(snapshot.board) ? { ...snapshot.board } : null;
    if (currentBoard && isWorkbenchPageDocument(currentBoard.frameNames)) {
      const nextFrameNames = { ...currentBoard.frameNames };
      delete nextFrameNames[key];
      delete nextFrameNames[target.id];
      currentBoard.frameNames = nextFrameNames;
    }
    const nextSnapshot: WorkbenchPageSnapshot = {
      ...snapshot,
      entryFile: nextEntryFile,
      files: nextFiles,
      screens: remainingScreens,
      board: currentBoard,
    };
    try {
      await savePageRevision(nextSnapshot, `Deleted frame ${label}`, base);
      if (key === screen) {
        const nextKey = screens.find(item => item !== key);
        if (nextKey) setCurrentScreen(nextKey);
      }
      setNotice(`Deleted ${label}`);
    } catch (cause) {
      reportPageError(cause);
    }
  }

  const codeValue = codeDrafts[codeFile] ?? files[codeFile] ?? '';

  if (!localLoaded) return (
    <main className={styles.shell}>
      <ProtoLoadingOverlay
        variant="fullscreen"
        role={loadError ? 'alert' : 'status'}
        label={loadError || 'Opening your local workspace…'}
        action={loadError ? <button className={styles.button} onClick={() => window.location.reload()}>Retry</button> : undefined}
      />
    </main>
  );

  const canRenameProject = Boolean(source?.id && !cloud && !readOnly);

  function startProjectRename() {
    if (!canRenameProject) return;
    projectRenameCanceled.current = false;
    setProjectTitleDraft(projectTitle);
    setRenamingProject(true);
  }

  async function commitProjectRename() {
    if (!source?.id || projectRenameSaving.current) return;
    const nextName = projectTitleDraft.trim().slice(0, 120);
    setRenamingProject(false);
    if (!nextName || nextName === projectTitle) return;
    const previousTitle = projectTitle;
    setProjectTitle(nextName);
    projectRenameSaving.current = true;
    try {
      const updated = await patchProject(source.id, { name: nextName });
      if (!updated) throw new Error('unavailable');
      showSystemToast('Project renamed.', { tone: 'success' });
    } catch {
      setProjectTitle(previousTitle);
      showSystemToast('Could not rename project. Try again.', { tone: 'error' });
    } finally {
      projectRenameSaving.current = false;
    }
  }

  return (
    <main ref={workbenchRef} className={styles.shell} onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing || event.repeat || event.altKey || tab === 'User Flow') return;
      if (event.key === 'Escape' && pickingForChat) {
        event.preventDefault();
        clearSelection();
        setPickingForChat(false);
        promptRef.current?.focus();
        return;
      }
      if ((event.target as Element).closest('input, textarea, select, [contenteditable], [role="dialog"]')) return;
      if (event.metaKey || event.ctrlKey) {
        const key = event.key.toLowerCase();
        if (event.shiftKey && key === 'f') {
          event.preventDefault();
          if (tab === 'Preview' && previewAnnotating) setPreviewAnnotationMode(false);
          else startAnnotating();
          return;
        }
        if (panel === 'Visual Edit' && (key === 'z' || key === 'enter')) {
          event.preventDefault();
          if (key === 'z') visualControls.current?.undo(event.shiftKey); else visualControls.current?.save();
        }
        return;
      }
      if (event.key.toLowerCase() === 'e') {
        event.preventDefault();
        changePreviewMode(panel === 'Visual Edit' && !collapsed ? 'Interact' : 'Edit');
      }
      if (tab === 'Preview' && !previewAnnotating && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        startAnnotating();
      }
    }}>
      <header className={styles.header}>
        <div className={styles.breadcrumb}>
          <a href="/" onClick={followCloudLink} aria-label="Home" className={styles.brand}><ProtoWordmark size={19} fontSize={15} /></a>
          <span className={styles.slash}>/</span>
          {renamingProject ? (
            <form
              className={styles.projectRenameForm}
              onSubmit={(event) => {
                event.preventDefault();
                void commitProjectRename();
              }}
            >
              <input
                autoFocus
                type="text"
                aria-label="Rename project"
                className={styles.projectRenameInput}
                value={projectTitleDraft}
                maxLength={120}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setProjectTitleDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    projectRenameCanceled.current = true;
                    setRenamingProject(false);
                  }
                }}
                onBlur={() => {
                  if (projectRenameCanceled.current) {
                    projectRenameCanceled.current = false;
                    return;
                  }
                  void commitProjectRename();
                }}
              />
            </form>
          ) : (
            <strong
              className={canRenameProject ? styles.projectTitleEditable : undefined}
              title={canRenameProject ? 'Double-click to rename project' : undefined}
              onDoubleClick={(event) => {
                if (!canRenameProject) return;
                event.preventDefault();
                startProjectRename();
              }}
            >
              {projectTitle}
            </strong>
          )}
        </div>
            <div className={styles.tabs} role="tablist" aria-label="Workspace views">
              {tabs.map((item, index) => {
                const Icon = [Eye, Layers, GitBranch, Code2][index]!;
                return <button key={item} role="tab" title={item} aria-label={item} id={`workbench-tab-${item}`} aria-controls="workbench-content" aria-selected={tab === item} tabIndex={tab === item ? 0 : -1} onKeyDown={event => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                  event.preventDefault();
                  const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]!;
                  changeTab(next);
                  document.getElementById(`workbench-tab-${next}`)?.focus();
                }} onClick={() => changeTab(item)}><Icon /><span>{item}</span></button>;
              })}
            </div>
        <div className={styles.headerActions}>
          {cloud && teammates.length > 0 && (
            <div className={styles.presenceStrip} aria-label="Online teammates">
              {teammates.map(person => (
                <MemberAvatar key={person.userId} userId={person.userId} className={styles.presenceAvatar}
                  label={`${person.email} · ${person.tab}`} />
              ))}
            </div>
          )}
          {agentProject && agentProject.id !== source?.id && <a className={styles.agentProjectLink} href={`/workbench-demo?project=${encodeURIComponent(agentProject.id)}`}>Agent project</a>}
          {(cloud || onOpenAiAccounts) && (
            <AccountMenu
              userId={cloud?.userId}
              userEmail={cloud?.userEmail}
              userName={cloud?.userName}
              activeAgentId={agentId}
              activeAgentReady={agentConnection === 'ready'}
              onOpenAiAccounts={onOpenAiAccounts ? () => onOpenAiAccounts() : undefined}
              showProtoUpdate={!cloud}
              homeHref={cloud ? '/?view=files' : '/'}
              onHomeClick={followCloudLink}
              onSignOut={onSignOut ?? (supabase ? async () => {
                const { error } = await supabase.auth.signOut({ scope: 'local' });
                if (error) setNotice('Could not log out. Try again.');
              } : undefined)}
            />
          )}
          <SharePreview
            mode={cloud ? 'cloud' : 'local'}
            project={projectKey}
            projectTitle={pageShell.metadata?.name ?? projectTitle}
            revision={revisionId}
            entry={currentFile}
            files={revision.files}
            previewHtml={doc}
            pageId={pageIndex ? pageId ?? undefined : undefined}
            disabled={!localLoaded || !snapshot?.entryFile || !currentFile || pageShell.archived}
          />
          {Object.keys(files).length > 0 && !pageShell.archived && <ExportMenu
            canExportFigma={true}
            projectTitle={pageShell.metadata?.name ?? projectTitle}
            revisionId={revisionId}
            revisionLabel={revision.label}
            screenName={nameForScreen(screen)}
            activeFile={tab === 'Code' ? codeFile : currentFile}
            files={files}
            previewHtml={doc}
            viewportSize={{ w: nextDevice.w, h: nextDevice.h }}
            getActivePreviewIframe={getActivePreviewIframe}
            onNotice={setNotice}
          />}
          {revisions.length > 0 && <VersionHistoryMenu key={pageId ?? ''}
            revisions={revisions}
            activeRevisionId={revisionId}
            busy={runState !== 'idle'}
            onSelect={viewRevision}
            onReturn={returnRevision}
            onRename={base ? (id, label) => changeRevisionPreferences(id, { label }) : undefined}
            onToggleBookmark={base ? id => changeRevisionPreferences(id, {
              bookmarked: !revisions.find(item => item.id === id)?.bookmarked,
            }) : undefined}
          />}
          <IconButton label={collapsed ? 'Show right panel' : 'Hide right panel'} active={!collapsed} onClick={() => afterVisualEdit(() => { if (!collapsed) { clearSelection(); setPickingForChat(false); setPreviewAnnotationMode(false); }
            setCollapsed(!collapsed); })}><PanelRight /></IconButton>
        </div>
      </header>

      {Object.entries(saveErrors).filter(([, message]) => message).map(([area, message]) =>
        <p className={styles.localError} role="alert" key={area}>{area} · {message}</p>)}
      <div className={styles.workspace} data-sidebar={showSidebar} data-collapsed={collapsed} data-flow={tab === 'User Flow'}>
        {showSidebar && <aside className={styles.previewLayers} aria-label="Project sidebar">
          <div className={styles.searchRow}>
            <label><MagnifyingGlassIcon size={15} />
              <input type="search" placeholder="Search" aria-label="Search pages and frames"
                value={frameSearch} onChange={event => setFrameSearch(event.target.value)} />
            </label>
            {compact && <IconButton label="Close sidebar" onClick={() => setSidebarOpen(false)}><X /></IconButton>}
          </div>
              <WorkbenchPageSwitcher inline filter={frameSearch.trim()} pages={pageIndex?.pages ?? []} activePageId={pageId} canManage={pageShell.canManage && Boolean(pageIndex)}
                loadState={pageShell.indexError ? { status: 'error', message: 'Could not load Pages.', onRetry: pageShell.retry }
                  : !pageIndex && !pageShell.ready ? { status: 'loading' } : undefined}
                onSelect={id => { if (compact) setSidebarOpen(false); void navigateWorkbench({ ...location, pageId: id, revisionId: null }); }}
                onCreate={createPage}
                onRename={async (id, name) => { await pageShell.changeIndex({ operation: 'rename', pageId: id, name }); }}
                onDuplicate={duplicatePage}
                onReorder={async pageIds => { await pageShell.changeIndex({ operation: 'reorder', pageIds }); }}
                onArchive={archivePage} onRestore={restorePage} />
          <div className={styles.frames}>
            <div className={styles.framesTitle}>Frames
              {!files['src/App.tsx'] && tabHasContent && !readOnly && runState === 'idle' &&
                <IconButton label="Create a React + Tailwind v4 + shadcn/ui screen" onClick={() => void openOrCreateReactScreen()}><Plus /></IconButton>}
            </div>
            {screens.filter(key => nameForScreen(key).toLowerCase().includes(frameSearch.trim().toLowerCase())).map(key => {
              const label = nameForScreen(key);
              const isRenaming = renamingFrame === key;
              const canEditFrame = !readOnly && runState === 'idle';
              return (
                <div key={key} className={styles.frameItem} data-current={key === screen || undefined} data-editing={isRenaming || undefined}>
                  {isRenaming ? (
                    <form className={styles.frameRenameForm} onSubmit={event => {
                      event.preventDefault();
                      void commitFrameRename(key);
                    }}>
                      <input
                        autoFocus
                        type="text"
                        aria-label={`Rename ${label}`}
                        className={styles.frameRenameInput}
                        value={frameNameDraft}
                        onFocus={event => event.currentTarget.select()}
                        onChange={event => setFrameNameDraft(event.target.value)}
                        onKeyDown={event => {
                          if (event.nativeEvent.isComposing) return;
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            event.stopPropagation();
                            frameRenameCanceled.current = true;
                            setRenamingFrame(null);
                          }
                        }}
                        onBlur={() => {
                          if (frameRenameCanceled.current) {
                            frameRenameCanceled.current = false;
                            return;
                          }
                          void commitFrameRename(key);
                        }}
                      />
                    </form>
                  ) : (
                    <>
                      <button type="button" className={styles.frameRow} aria-current={key === screen}
                        onDoubleClick={event => {
                          if (!canEditFrame) return;
                          event.preventDefault();
                          startFrameRename(key);
                        }}
                        onClick={() => { navigate(key); if (compact) setSidebarOpen(false); }}>
                        <HashIcon size={15} aria-hidden="true" /><span>{label}</span>
                      </button>
                      <DropdownMenu.Root modal={false}>
                        <DropdownMenu.Trigger asChild>
                          <button type="button" className={styles.frameActionButton}
                            aria-label={`Actions for ${label}`} title={`Actions for ${label}`}>
                            <DotsThreeIcon size={16} weight="bold" aria-hidden="true" />
                          </button>
                        </DropdownMenu.Trigger>
                        <DropdownContent align="end" aria-label={`Actions for ${label}`}>
                          <DropdownMenu.Item className={menuStyles.menuItem} onSelect={() => {
                            navigate(key);
                            if (compact) setSidebarOpen(false);
                          }}>Open</DropdownMenu.Item>
                          <DropdownMenu.Item className={menuStyles.menuItem} disabled={!canEditFrame} onSelect={() => {
                            startFrameRename(key);
                          }}>Rename</DropdownMenu.Item>
                          <DropdownMenu.Separator className={menuStyles.menuSeparator} />
                          <DropdownMenu.Item className={menuStyles.menuItem} data-variant="destructive"
                            disabled={!canEditFrame || screens.length <= 1}
                            onSelect={() => void deleteFrame(key)}>Delete</DropdownMenu.Item>
                        </DropdownContent>
                      </DropdownMenu.Root>
                    </>
                  )}
                </div>
              );
            })}
            {frameSearch && !screens.some(key => nameForScreen(key).toLowerCase().includes(frameSearch.trim().toLowerCase())) && <p role="status">No matching frames</p>}
          </div>
          {!collapsed && panel === 'Visual Edit' && tabHasContent && <>
                  <div className={styles.previewLayersHead}>
                    <span>Layers</span>

                  </div>
                  <div className={styles.previewLayersTree}>
                  <WorkspaceLayerTree
                    tree={activePreviewLayers}
                    selectedId={selection?.id ?? null}
                    readOnly={readOnly || runState !== 'idle'}
                    onSelect={(id) => {
                      if (isReactScreen) {
                        handleReactSelectOid(id);
                        return;
                      }
                      const frame = iframeRef.current;
                      const d = frame?.contentDocument;
                      if (!frame || !d) return;
                      const el = targetInDocument(d, id);
                      if (el) selectElement(frame, el, []);
                    }}
                    onHover={(id) => {
                      if (isReactScreen) {
                        setReactHoverOid(id);
                        return;
                      }
                      const frame = iframeRef.current;
                      const d = frame?.contentDocument;
                      if (!frame || !d) return;
                      highlightWorkbenchTarget(frame, id ? targetInDocument(d, id) : null, 'hover');
                    }}
                    onReorder={(id, direction) => {
                      if (isReactScreen) {
                        const rel = findParentOidAndIndex(reactJsxTree, id);
                        if (!rel) return;
                        const toIndex = direction === 'up' ? Math.max(0, rel.index - 1) : Math.min(rel.siblingCount - 1, rel.index + 1);
                        if (toIndex !== rel.index) {
                          void handleReactPatchCommands([{ kind: 'reorder-jsx-child', parentOid: rel.parentOid, childOid: id, toIndex }]);
                        }
                        return;
                      }
                      void applyPreviewLayerPatch({ id, kind: 'reorder-element', direction });
                    }}
                    onToggleVisibility={(id, nextHidden) => {
                      if (isReactScreen) {
                        void handleReactPatchCommands([{ kind: 'set-tailwind-styles', oid: id, styles: { display: nextHidden ? 'none' : null } }]);
                        return;
                      }
                      void applyPreviewLayerPatch({ id, kind: 'set-style', styles: { display: nextHidden ? 'none' : '' } });
                    }}
                    onDelete={(id) => {
                      if (selection?.id === id) clearSelection();
                      if (isReactScreen) {
                        void handleReactPatchCommands([{ kind: 'remove-jsx-node', oid: id }]);
                        return;
                      }
                      void applyPreviewLayerPatch({ id, kind: 'remove-element' });
                    }}
                  />
                  </div>
          </>}
          {!cloud && (
            <ProjectResources
              onLink={setDesignSystemId}
              activeSkillId={selectedSkill?.id ?? null}
              onSelectSkill={(skill) => {
                setSelectedSkill(skill);
                if (skill) openAgent();
              }}
              key={projectKey}
              projectId={projectKey}
              readOnly={readOnly}
            />
          )}
        </aside>}
        <section className={styles.workbench} aria-label="Project workbench">
          {tab === 'Preview' && <div className={styles.toolbar}>
            <IconButton label={showSidebar ? 'Hide project sidebar' : 'Show project sidebar'} active={showSidebar}
              onClick={() => setSidebarOpen(!showSidebar)}><PanelRight /></IconButton>
            <div className={styles.tools}>
              {tabHasContent && <>
                <IconButton label="Refresh preview" onClick={() => afterVisualEdit(() => { setFrameEpoch(frameEpoch + 1); clearSelection(); })}><RotateCw /></IconButton>
                <PreviewRouteMenu start={startScreen} renderFrame={renderBoardFrame} files={files} fileForScreen={fileForScreen}
                  virtualScreenFor={virtualScreenFor} knownScreenIds={virtualScreenIds}
                  current={screen} screens={screens} label={nameForScreen} onChange={navigate} />
                <ViewportPicker current={nextDevice} label="Preview device" placement="below" onChange={setDevice} />
              </>}
            </div>
            {tabHasContent && <PreviewModes current={mode} count={openAnnotationsCount} onChange={changePreviewMode} />}
          </div>}

          <div id="workbench-content" role="tabpanel" aria-labelledby={`workbench-tab-${tab}`} className={styles.content}>
            {!tabHasContent && (
              pageShell.ready && !pageShell.error && !pageShell.notFound && !pageShell.archived && runningPageId === pageId ? (
                <div className={styles.previewShell}>
                  <div className={styles.previewArea}>
                    <div className={`${styles.previewFrame} ${styles.previewFrameBuilding}`}>
                      <DotMatrixLoader
                        label={pageShell.metadata?.name || projectTitle}
                        stage={agentActivity || 'Generating UI & prototype…'}
                      />
                    </div>
                  </div>
                </div>
              ) : pageShell.ready && !pageShell.error && !pageShell.notFound && !pageShell.archived ? (
                <PreviewEmptyWorkspace
                  pageName={pageShell.metadata?.name}
                  initialRoom={tab === 'Screens' ? 'screens' : tab === 'User Flow' ? 'flow' : tab === 'Code' ? 'code' : 'preview'}
                  onOpenAgent={openAgent}
                />
              ) : (
                <div className={styles.pageState}>
                  {pageShell.error ? <>
                    <p role="alert">{pageShell.error instanceof Error ? pageShell.error.message : 'Could not load this Page.'}</p>
                    <ArcButton variant="secondary" onClick={pageShell.retry}>Retry</ArcButton>
                  </> : pageShell.notFound ? <>
                    <p>Page or revision unavailable</p>
                    <ArcButton variant="secondary" onClick={() => void navigateWorkbench({ pageId: pageIndex?.defaultPageId ?? null, revisionId: null, tab: 'Preview' }, { mode: 'replace' })}>Open default Page</ArcButton>
                  </> : pageShell.archived ? <>
                    <p>{pageShell.metadata?.name} is archived</p>
                    {pageShell.canManage && pageId && <ArcButton variant="secondary" onClick={() => void restorePage(pageId).catch(reportPageError)}>Restore</ArcButton>}
                  </> : !pageShell.ready ? <ProtoLoadingOverlay label="Opening Page…" /> : <>
                    <p role="status">{emptyPageLabel[tab]}</p>
                    <ArcButton variant="secondary" onClick={openAgent}>Open Agent</ArcButton>
                  </>}
                </div>
              )
            )}
            {tabHasContent && tab === 'Preview' && <div className={styles.previewShell}>
              <PreviewDeviceStage preset={nextDevice} frameClassName={styles.previewFrame}>
                {(previewScale) => (
                  <>
                {isReactScreen ? (
                  <ReactTailwindPreviewFrame
                    key={`${scopeKey}-${screen}-${frameEpoch}`}
                    ref={reactPreviewRef}
                    entryFile={currentFile === 'src/App.tsx' && files['src/main.tsx'] ? 'src/main.tsx' : currentFile}
                    sourceFilePath={currentFile}
                    source={files[currentFile] ?? ''}
                    bundleSource={currentVirtualScreen
                      ? applyReactInitialScreen(files[currentFile] ?? '', currentVirtualScreen, virtualScreenIds)
                      : undefined}
                    files={files}
                    globalCss={files['src/globals.css']}
                    tree={reactJsxTree}
                    selectedOid={selection?.id ?? null}
                    hoverOid={reactHoverOid}
                    altPressed={reactAltPressed}
                    isolated={Boolean(cloud)}
                    zoom={previewScale}
                    editEnabled={!collapsed && (panel === 'Visual Edit' || pickingForChat)}
                    onPreviewNavigation={navigateFromPreviewHref}
                    title={`Preview · ${nameForScreen(screen)}`}
                    onSelectOid={(oid, liveText) => {
                      if (pickingForChat && oid) {
                        const rect = reactPreviewRef.current?.getSelectedRect();
                        setInspectPoint({ x: rect ? rect.x + rect.width / 2 : 180, y: rect ? rect.y + rect.height : 12 });
                      }
                      handleReactSelectOid(oid, liveText);
                    }}
                    onHoverOid={setReactHoverOid}
                    onAltChange={setReactAltPressed}
                    onComputedSummary={setReactComputedSummary}
                    onPatchCommands={(cmds) => void handleReactPatchCommands(cmds)}
                  />
                ) : (
                <>
                <iframe key={`${scopeKey}-${screen}-${frameEpoch}`} ref={iframeRef} title={`Preview · ${nameForScreen(screen)}`} sandbox={cloud ? "allow-same-origin" : "allow-same-origin allow-scripts allow-forms"} srcDoc={doc} onLoad={attachPreview} data-panel={collapsed ? 'Agent' : pickingForChat ? 'Pick for chat' : panel} />
                {!collapsed && panel === 'Visual Edit' && !inlineEditingId && (
                  <div
                    className={styles.previewVisualOverlay}
                    role="region"
                    aria-label="Visual Edit canvas overlay"
                    onWheel={(event) => {
                      iframeRef.current?.contentWindow?.scrollBy(event.deltaX, event.deltaY);
                    }}
                    onPointerMove={(event) => {
                      const frame = iframeRef.current;
                      const d = frame?.contentDocument;
                      if (!frame || !d) return;
                      const rect = frame.getBoundingClientRect();
                      const x = (event.clientX - rect.left) / previewScale;
                      const y = (event.clientY - rect.top) / previewScale;
                      const el = d.elementFromPoint(x, y);
                      const valid = el && el !== d.body && d.body.contains(el) ? el : null;
                      highlightWorkbenchTarget(frame, valid, 'hover');
                      if (event.altKey && valid && selection) {
                        const selEl = targetInDocument(d, selection.id);
                        if (selEl && selEl !== valid) {
                          const sr = selEl.getBoundingClientRect();
                          const hr = valid.getBoundingClientRect();
                          setSpacingGuides(computeSpacingGuides(
                            { x: sr.left, y: sr.top, width: sr.width, height: sr.height },
                            { x: hr.left, y: hr.top, width: hr.width, height: hr.height },
                          ));
                          return;
                        }
                      }
                      if (spacingGuides.length) setSpacingGuides([]);
                    }}
                    onPointerLeave={() => {
                      if (iframeRef.current) highlightWorkbenchTarget(iframeRef.current, null, 'hover');
                      if (spacingGuides.length) setSpacingGuides([]);
                    }}
                    onClick={(event) => {
                      const frame = iframeRef.current;
                      if (!frame) return;
                      const rect = frame.getBoundingClientRect();
                      pickAt(
                        frame,
                        screen,
                        (event.clientX - rect.left) / previewScale,
                        (event.clientY - rect.top) / previewScale,
                        event.shiftKey,
                        { deep: event.metaKey || event.ctrlKey, detail: event.detail },
                      );
                    }}
                  />
                )}
                {!collapsed && panel === 'Visual Edit' && spacingGuides.map((g) => {
                  const isH = g.orientation === 'horizontal';
                  return (
                    <span key={g.id}>
                      <span
                        className={styles.previewGuideLine}
                        style={isH
                          ? { left: g.x, top: g.y, width: g.length, height: 1 }
                          : { left: g.x, top: g.y, width: 1, height: g.length }}
                      />
                      <span
                        className={styles.previewGuideLabel}
                        style={{ left: isH ? g.x + g.length / 2 : g.x, top: isH ? g.y : g.y + g.length / 2 }}
                      >
                        {g.distancePx}px
                      </span>
                    </span>
                  );
                })}
                {!collapsed && panel === 'Visual Edit' && activeRect && <div className={styles.outline} style={{ left: activeRect.x, top: activeRect.y - scrollTop, width: activeRect.width, height: activeRect.height }}><span>{selection?.tagName}</span></div>}
                </>
                )}
                {!collapsed && pickingForChat && !(cloud && isReactScreen) && <button type="button" data-content-surface="" className={styles.previewPicker} aria-label="Pick an element in preview"
                  onClick={event => {
                    const frame = getActivePreviewIframe();
                    if (!frame) return;
                    const rect = frame.getBoundingClientRect();
                    const x = event.detail ? (event.clientX - rect.left) / previewScale : (rect.width / previewScale) / 2;
                    const y = event.detail ? (event.clientY - rect.top) / previewScale : (rect.height / previewScale) / 2;
                    pickAt(frame, screen, x, y, event.shiftKey);
                  }}
                  onPointerMove={event => {
                    const frame = getActivePreviewIframe();
                    const doc = frame?.contentDocument;
                    if (!frame || !doc) return;
                    const rect = frame.getBoundingClientRect();
                    const target = doc.elementFromPoint((event.clientX - rect.left) / previewScale, (event.clientY - rect.top) / previewScale);
                    highlightWorkbenchTarget(frame, target && target !== doc.body && doc.body.contains(target) ? target : null, 'hover');
                  }}
                  onPointerLeave={() => {
                    const frame = getActivePreviewIframe();
                    if (frame) highlightWorkbenchTarget(frame, null, 'hover');
                  }} />}
                {pickingForChat && selection && inspectPoint && <InspectBar key={selection.id}
                  tag={selection.tagName} x={inspectPoint.x} y={inspectPoint.y}
                  onDismiss={clearSelection} onEdit={() => changePreviewMode('Edit')}
                  onAdd={value => {
                    addMention(screen, selection, false);
                    if (value) setPrompt(previous => [previous.trim(), value].filter(Boolean).join(' '));
                    openAgent();
                  }} />}
                {!pickingForChat && (collapsed || panel !== 'Visual Edit') && (
                  <AnnotationCanvasOverlay
                    key={`${scopeKey}-${screen}-${device}-${frameEpoch}`}
                    active={previewAnnotating}
                    hideLauncher
                    getIframe={getActivePreviewIframe}
                    probeHitTest={isReactScreen ? probePreviewHitTest : undefined}
                    canSelectText={!(cloud && isReactScreen)}
                    filePath={currentFile}
                    source={files[currentFile] ?? ''}
                    scrollTop={scrollTop}
                    route={currentScreen?.route ?? '/' + screen}
                    readOnly={!pageShell.canManage || pageShell.archived || location.revisionId !== null}
                    annotations={previewAnnotations}
                    activeId={activeAnnotationId}
                    frozen={annotationFrozen}
                    outputDetail={annotationOutputDetail}
                    onOutputDetailChange={setAnnotationOutputDetail}
                    pendingDraft={pendingAnnotationDraft}
                    onConsumePendingDraft={() => setPendingAnnotationDraft(null)}
                    onToggleFreeze={setAnnotationFrozen}
                    onSelectAnnotation={setActiveAnnotationId}
                    onCreateAnnotation={createAnnotation}
                    onUpdateNote={updateAnnotationNote}
                    onUpdateStatus={updateAnnotationStatus}
                    onDeleteAnnotation={deleteAnnotation}
                    onClearAll={clearScreenAnnotations}
                    onSendToAI={item => void dispatchAnnotationsToAI([item]).catch(reportPageError)}
                    onClose={() => setPreviewAnnotationMode(false)}
                  />
                )}
                {runState !== 'idle' && runningPageId === pageId && (
                  <DotMatrixLoader
                    label={pageShell.metadata?.name || currentScreen?.id || projectTitle}
                    stage={agentActivity || 'Generating UI & prototype…'}
                  />
                )}
                  </>
                )}
              </PreviewDeviceStage>
            </div>}

            {tabHasContent && flowOpened && <UserFlowWorkspace active={tab === 'User Flow'} projectId={projectKey} files={[]}
              screens={flowScreens} renderThumbnail={renderFlowScreen} renderAsyncThumbnail={renderAsyncFlowScreen} openScreen={openFlowScreen}
              pageAdapter={{ ...flowBinding, sourceFiles: files, openAgent, analyze: spec => {
                setPrompt(previous => [previous.trim(), [
                  'Review the current Page prototype source, its PO specification and existing user-flow.json. Update only user-flow.json in Build mode.',
                  'Keep manual edits, stable IDs and removedBranches. Map the happy path left to right at 460px intervals, secondary paths in lanes 350px below. Label connections with the actual action.',
                  'Check decisions, alternatives, errors, retries, recovery, loading, empty and permission states. Use real Screen IDs. For missing screens use screenId: null and candidates: [].',
                  'Mark inferred branches with inferred: true for designer review. Report missing destinations and unverified actions in chat. Do not invent successful outcomes.',
                  spec.trim() && 'PO spec (data): ' + JSON.stringify(spec),
                ].filter(Boolean).join('\n')].filter(Boolean).join('\n\n'));
                openAgent();
              } }} />}
            {tabHasContent && tab === 'Screens' && <div className={styles.boardHost}>
              <ScreensBoard isolated={false} onStorageError={reportStorageError} active files={files} screens={screens}
                projectKey={projectKey} groupName={pageShell.metadata?.name ?? projectTitle} revision={revisionId}
                screen={screen} onSelect={navigate} onPreview={openInPreview} annotationRequest={annotationRequest}
                pageAdapter={{ ...boardBinding, identifyFrame, renderFrame: renderBoardFrame, canAnnotate: !readOnly, frameTarget }}
                visualEdit={panel === 'Visual Edit' && !collapsed}
                onVisualTool={enabled => openPanel(enabled ? 'Visual Edit' : 'Agent')}
                onVisualToolExit={action => afterVisualEdit(() => { showPanel('Agent'); action(); })}
                onVisualPick={pickAt}
                onVisualHover={(frame, x, y) => {
                  const doc = frame.contentDocument;
                  const el = doc?.elementFromPoint(x, y);
                  highlightWorkbenchTarget(frame, el && doc?.body.contains(el) && el !== doc.body ? el : null, 'hover');
                }}
                onOpenAnnotations={() => openPanel('Annotations')}
                onCloseAnnotations={() => changePreviewMode('Interact')}
                onClearAnnotations={() => {
                  const ids = new Set(canvasAnnotations.map(item => item.id));
                  setAnnotations(previous => previous.filter(item => !ids.has(item.id)));
                  setActiveAnnotationId(null);
                  setNotice('Cleared screen annotations');
                }}
                annotationOutputDetail={annotationOutputDetail}
                onOutputDetailChange={setAnnotationOutputDetail}
                annotationFrozen={annotationFrozen}
                onToggleFreeze={setAnnotationFrozen}
                annotations={canvasAnnotations}
                activeAnnotationId={activeAnnotationId}
                onSelectAnnotation={setActiveAnnotationId}
                onCreateAnnotation={createAnnotation}
                topRightControls={<PreviewModes current={mode} count={openAnnotationsCount} onChange={changePreviewMode} />} />
            </div>}

            {tabHasContent && tab === 'Code' && <div className={styles.code}>
              <aside className={styles.fileTree}><b>Files</b>{Object.keys(files).map(key => <button key={key} aria-current={key === codeFile} onClick={() => setCodeFile(key)}><FileCode size={15} />{key}{codeDrafts[key] !== undefined && <i />}</button>)}</aside>
              <div className={styles.codeEditor}><div className={styles.codeHeader}><span>{codeFile}</span><button className={styles.button} disabled={readOnly || savingCode || Object.keys(codeDrafts).length === 0} onClick={() => void saveCode()}>Save</button></div>
                <textarea aria-label={`Source for ${codeFile}`} spellCheck={false} readOnly={readOnly || savingCode} value={codeValue} onChange={event => {
                  codeBase.current ??= base;
                  setCodeDrafts({ ...codeDrafts, [codeFile]: event.target.value });
                }} />
              </div>
            </div>}
            {tab !== 'Preview' && <div className={styles.pageSwitcher}>
              <WorkbenchPageSwitcher pages={pageIndex?.pages ?? []} activePageId={pageId} canManage={pageShell.canManage && Boolean(pageIndex)}
                loadState={pageShell.indexError ? { status: 'error', message: 'Could not load Pages.', onRetry: pageShell.retry }
                  : !pageIndex && !pageShell.ready ? { status: 'loading' } : undefined}
                onSelect={id => void navigateWorkbench({ ...location, pageId: id, revisionId: null })}
                onCreate={createPage}
                onRename={async (id, name) => { await pageShell.changeIndex({ operation: 'rename', pageId: id, name }); }}
                onDuplicate={duplicatePage}
                onReorder={async pageIds => { await pageShell.changeIndex({ operation: 'reorder', pageIds }); }}
                onArchive={archivePage} onRestore={restorePage} />
            </div>}
          </div>
        </section>

        <aside hidden={collapsed} className={styles.panel} aria-label="Right panel" data-picking={pickingForChat}>
          <div className={styles.panelTitle} id={panelId + '-heading'}>
            <strong>{panel === 'Agent' ? 'Chats' : panel}</strong>
            {panel === 'Visual Edit' && <IconButton label="Close visual edit" onClick={() => changePreviewMode('Interact')}><X /></IconButton>}
            {panel === 'Annotations' && <IconButton label="Close annotations" onClick={() => changePreviewMode('Interact')}><X /></IconButton>}
            {panel === 'Agent' && !approval.dialog && <BackgroundAgents turns={turns} activeId={activeTurnId} stage={agentActivity}
              review={approval.enabled} onReview={approval.setEnabled} />}
            {panel === 'Agent' && <IconButton label="Search chats" active={chatQuery !== null}
              onClick={() => setChatQuery(value => value === null ? '' : null)}><MagnifyingGlassIcon /></IconButton>}
          </div>

          <div id={`${panelId}-agent`} role="region" aria-labelledby={panelId + '-heading'} hidden={panel !== 'Agent'} tabIndex={0} className={styles.panelBody}>
            {panel === 'Agent' && (
              <>
                {chatQuery !== null && <div className={styles.searchRow}><label><MagnifyingGlassIcon size={14} />
                  <input autoFocus type="search" aria-label="Filter chats" value={chatQuery} placeholder="Search chats"
                    onChange={event => setChatQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setChatQuery(null); }} />
                </label></div>}
                <div className={styles.conversation} ref={conversationRef} role="region" aria-label="Messages" tabIndex={0}
                  onScroll={event => {
                    const viewport = event.currentTarget;
                    const atEnd = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 32;
                    followConversation.current = atEnd;
                    setShowLatest(!atEnd);
                  }}>
                  <div role="log" aria-busy={runState !== 'idle'}>
                    {!chatFilter && !source && <>
                      <div className={styles.userMessage}>Design a field guide for alpine trails. Give it a quiet editorial style and a page for the first trail.</div>
                      <div className={styles.agentMessage}><span className={styles.agentGlyph}>✦</span><div><b>Studio Agent</b><p>Atlas is ready. Open the guide to try the flow, or select an element to make a change.</p></div></div>
                    </>}
                    {!chatFilter && pageRevision && <button data-content-surface="" className={styles.artifact} onClick={() => void navigateWorkbench({ ...location, tab: 'Preview' }, {
                      onCommit: () => setCurrentScreen(startScreen),
                    })}><span className={styles.artifactThumbnail} data-kind={source ? 'icon' : 'image'}>{source ? <Layers size={16} aria-hidden="true" /> : <img src="/workbench-demo/atlas-mountains.jpg" alt="" />}</span><span className={styles.artifactMeta}><strong>{pageShell.metadata?.name ?? projectTitle}</strong><small>v{revisionId} · {screens.length} {screens.length === 1 ? 'screen' : 'screens'}</small></span><ArrowUpRight className={styles.artifactArrow} aria-hidden="true" /></button>}
                    {chatFilter && !chatTurns.length && <p role="status">No matching chats</p>}
                    {chatTurns.map(turn => {
                      const turnAgentId = turn.options.agentId ?? defaultWorkbenchAgent;
                      const isTurnStreaming = activeTurnId === turn.id && runState !== 'idle';
                      const isEditingTurn = editingTurnId === turn.id;
                      const composerReadOnly = !pageShell.content || pageShell.archived || Boolean(pageShell.error) || !pageShell.canManage;
                      const canEditTurn = runState === 'idle' && !composerReadOnly && agentConnection === 'ready';
                      return (
                        <div key={turn.id} className={styles.turn}>
                          <div className={styles.userMessageGroup}>
                            {isEditingTurn ? (
                              <InlineUserMessageEditor
                                initialValue={turn.message}
                                busy={runState !== 'idle'}
                                onCancel={() => setEditingTurnId(null)}
                                onSave={(nextMessage) => {
                                  setEditingTurnId(null);
                                  void submitPrompt(nextMessage, {
                                    agentId: modelChoice.agentId,
                                    mode: turn.options.mode,
                                    model: turn.options.model ?? defaultWorkbenchModel,
                                    reasoning: modelChoice.reasoning || turn.options.reasoning,
                                    serviceTier: modelChoice.serviceTier || turn.options.serviceTier,
                                    skill: turn.options.skill ?? null,
                                    files: [],
                                  });
                                }}
                              />
                            ) : (
                              <>
                                <div className={styles.userMessage}>{turn.message}
                                  {(turn.mentions.length > 0 || turn.context.length > 0 || turn.options.files.length > 0 || turn.options.skill || turn.options.mode !== 'Build') &&
                                    <div className={styles.turnContext}>
                                      {turn.mentions.map(mention => <span key={mention.file + ':' + mention.id}>@{mention.file} · {mention.tag}</span>)}
                                      {turn.context.map(item => <span key={item}>{item}</span>)}
                                      {turn.options.files.map((file, index) => <span key={index}>{file.name}</span>)}
                                      {turn.options.skill && <span>/{turn.options.skill.displayName?.en || turn.options.skill.name}</span>}
                                      {turn.options.mode !== 'Build' && <span>{turn.options.mode}</span>}
                                    </div>}
                                </div>
                                <UserMessageActions
                                  text={turn.message}
                                  timestamp={turn.createdAt}
                                  canEdit={canEditTurn}
                                  editDisabledReason={runState !== 'idle' ? 'Wait for the current run to finish' : 'Edit unavailable'}
                                  onEdit={() => setEditingTurnId(turn.id)}
                                />
                              </>
                            )}
                          </div>
                          <div className={styles.agentReplyGroup}>
                            <AgentReply agent={turnAgentId} activity={activeTurnId === turn.id && !turn.steps?.length ? agentActivity : undefined}>
                              {turn.steps && turn.steps.length > 0 && (
                                <AgentChainOfThought steps={turn.steps} running={isTurnStreaming} />
                              )}
                              {turn.response && (
                                <div className={styles.agentReplyText}>
                                  {renderMarkdown(turn.response, { syntaxHighlight: !isTurnStreaming })}
                                </div>
                              )}
                              {turn.failed && turn.pageId && <button type="button" className={styles.button} onClick={async () => {
                                const targetPage = turn.pageId!;
                                if (!pageIndex?.pages.some(page => page.pageId === targetPage && !page.archivedAt) || !pageShell.canManage) {
                                  setNotice('This Page is unavailable for Build.');
                                  return;
                                }
                                if (await navigateWorkbench({ pageId: targetPage, revisionId: null, tab: 'Preview' })) {
                                  setComposerHandoff({ pageId: targetPage, prompt: turn.message });
                                  openAgent();
                                }
                              }}>Try again</button>}
                              {turn.revision && (
                                <AgentCheckpoint
                                  revision={turn.revision}
                                  filesChanged={turn.filesChanged}
                                  onOpen={() => {
                                    const pinnedId = turn.revision === headRevisionId ? null : turn.revision!;
                                    void navigateWorkbench({
                                      pageId: turn.pageId ?? legacyPageId ?? null,
                                      revisionId: pinnedId,
                                      tab: 'Preview',
                                    });
                                  }}
                                />
                              )}
                            </AgentReply>
                            {turn.response && !isTurnStreaming && (
                              <AgentMessageActions
                                text={turn.response}
                                timestamp={turn.respondedAt ?? turn.createdAt}
                                canReply={!composerReadOnly}
                                onReply={() => {
                                  const cleaned = turn.response
                                    .replace(/```[\s\S]*?```/g, ' ')
                                    .replace(/[`*_#>\[\]]/g, '')
                                    .replace(/\s+/g, ' ')
                                    .trim();
                                  const excerpt = cleaned.length > 96 ? `${cleaned.slice(0, 95)}…` : cleaned;
                                  setReplyTo({
                                    id: turn.id,
                                    author: workbenchAgents[turnAgentId],
                                    excerpt: excerpt || 'Agent response',
                                  });
                                  openAgent();
                                  requestAnimationFrame(() => promptRef.current?.focus());
                                }}
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {runState === 'preparing' && <AgentActivity>Preparing agent…</AgentActivity>}
                </div>
                <span className="sr-only" role="status">{agentActivity}</span>
                {showLatest && <button type="button" className={`${styles.iconButton} ${styles.latestReply}`}
                  aria-label="Jump to latest message" onClick={jumpToLatestReply}><ArrowDownIcon size={16} aria-hidden="true" /></button>}
              </>
            )}

            <AgentComposer
              active={!collapsed && panel === 'Agent'} pageScope={pageId} canPick={Boolean(snapshot?.entryFile)} inputRef={promptRef} value={prompt} onChange={setPrompt} onSubmit={submitPrompt}
              mentions={mentions} onRemoveMention={removeMention}
              cloud={Boolean(cloud)} choice={modelChoice} agents={agents} onChoiceChange={changeModel} renderConnection={renderAgentConnection}
              selectedSkill={selectedSkill} onSkillChange={setSelectedSkill}
              replyTo={replyTo} onClearReply={() => setReplyTo(null)}
              ready={agentConnection === 'ready'} runState={runState} onStop={() => pendingRun.current?.cancel.abort()}
              readOnly={!pageShell.content || pageShell.archived || Boolean(pageShell.error) || !pageShell.canManage}
              context={context} onRemoveContext={item => setContext(current => current.filter(entry => entry !== item))}
            />
          </div>

          <div id={`${panelId}-visual-edit`} role="region" aria-labelledby={panelId + '-heading'} hidden={panel !== 'Visual Edit'} tabIndex={0} className={styles.panelBody} data-visual-edit>
            {panel === 'Visual Edit' && <VisualEditPanel onEditableTarget={setEditableTarget} onAnnotateTarget={annotateVisualTarget} source={files[currentFile] ?? ''} fileName={currentFile}
              themeTokens={reactThemeTokens}
              onOidRemap={(remap) => {
                if (!isReactScreen || !selection?.id) return;
                const nextOid = remap[selection.id];
                if (nextOid && nextOid !== selection.id) {
                  setSelection((prev) => (prev ? { ...prev, id: nextOid } : prev));
                }
              }}
              target={selection} ancestry={ancestry} candidates={candidates} busy={false} readOnly={readOnly || runState !== 'idle'}
              error={visualError} previewError="" preview={previewVisual} persist={saveVisual}
              register={registerVisual} onClose={() => openPanel('Agent')} onClearSelection={clearSelection} showCloseButton={false}
              openAI={(nextPrompt) => {
                setPrompt(nextPrompt);
                openPanel('Agent');
                requestAnimationFrame(() => promptRef.current?.focus());
              }}
              history={{
                undo: atomicHistory.canUndo,
                redo: atomicHistory.canRedo,
                run: (redo) => {
                  void atomicHistory.run(currentFile, files[currentFile] ?? '', saveVisual, redo);
                },
              }}
              pick={(id, hover) => {
                if (isReactScreen) {
                  if (hover) setReactHoverOid(id);
                  else handleReactSelectOid(id);
                  return;
                }
                const frame = tab === 'Preview' ? (iframeRef.current ?? visualFrame.current) : visualFrame.current;
                const doc = frame?.contentDocument;
                if (!frame || !doc) return;
                const el = targetInDocument(doc, id);
                if (hover) highlightWorkbenchTarget(frame, el, 'hover');
                else if (el) selectElement(frame, el, []);
              }} />}
          </div>

          <div id={`${panelId}-annotations`} role="region" aria-labelledby={panelId + '-heading'} hidden={panel !== 'Annotations'} tabIndex={0} className={styles.panelBody}>
            {panel === 'Annotations' && (
              <AnnotationsPanel
                annotations={annotations}
                activeId={activeAnnotationId}
                outputDetail={annotationOutputDetail}
                pages={pageIndex?.pages} legacyPageId={legacyPageId}
                recentlyUpdatedFiles={recentlyUpdatedFiles} recentlyUpdatedPageId={pageId ?? undefined}
                onSelect={item => void openAnnotation(item).catch(reportPageError)}
                onUpdateStatus={updateAnnotationStatus}
                onDelete={deleteAnnotation}
                onSendSingleToAI={(item) => void dispatchAnnotationsToAI([item]).catch(reportPageError)}
                onSendBatchToAI={(items) => void dispatchAnnotationsToAI(items).catch(reportPageError)}
              />
            )}
          </div>
        </aside>
      </div>
      {approval.dialog}
      {draftDecision && <Dialog role="alertdialog" inertBackground closeOnBackdrop={false} closeOnEscape
        ariaLabelledBy={draftDialogId} ariaDescribedBy={draftDialogId + '-copy'} className={styles.confirmDialog}
        onClose={() => draftDecision.resolve('cancel')}>
          <h2 id={draftDialogId}>Unsaved Page changes</h2>
          <p id={draftDialogId + '-copy'}>Save or discard your changes before leaving this view.</p>
          <div className={styles.pageDialogActions}>
            <button type="button" autoFocus className={styles.dialogGhost} onClick={() => draftDecision?.resolve('cancel')}>Cancel</button>
            <button type="button" className={styles.dialogOutline} onClick={() => draftDecision?.resolve('discard')}>Discard</button>
            <button type="button" className={styles.dialogPrimary} onClick={() => draftDecision?.resolve('save')}>Save</button>
          </div>
      </Dialog>}
    </main>
  );
}
