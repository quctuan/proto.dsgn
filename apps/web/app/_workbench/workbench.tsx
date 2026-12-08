'use client';

import { ArrowRightIcon as ArrowRight } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { ArrowUpRightIcon as ArrowUpRight } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { CodeIcon as Code2 } from '@phosphor-icons/react/dist/ssr/Code';
import { EyeIcon as Eye } from '@phosphor-icons/react/dist/ssr/Eye';
import { FileCodeIcon as FileCode } from '@phosphor-icons/react/dist/ssr/FileCode';
import { GitBranchIcon as GitBranch } from '@phosphor-icons/react/dist/ssr/GitBranch';
import { StackIcon as Layers } from '@phosphor-icons/react/dist/ssr/Stack';
import { ChatCircleIcon as MessageSquare } from '@phosphor-icons/react/dist/ssr/ChatCircle';
import { ChatTextIcon as MessageSquareCode } from '@phosphor-icons/react/dist/ssr/ChatText';
import { SidebarSimpleIcon as PanelRight } from '@phosphor-icons/react/dist/ssr/SidebarSimple';
import { PencilSimpleIcon as Pencil } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { PlusIcon as Plus } from '@phosphor-icons/react/dist/ssr/Plus';
import { ArrowClockwiseIcon as RotateCw } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { XIcon as X } from '@phosphor-icons/react/dist/ssr/X';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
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
import { ProtoLoader } from '../../src/components/ProtoLoader';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { WorkspaceLayerTree, type VisualLayerNode } from '../../src/components/WorkspaceLayerTree';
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
import type { ProjectFile } from '../../src/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AgentInfo, ChatMessage } from '@open-design/contracts';
import { fetchAgents, writeProjectTextFileDetailed } from '../../src/providers/registry';
import {
  fetchDirectBridgeAgents,
  getExistingBridgeChannelId,
  probeLocalBridge,
  probeRelayBridge,
} from '../../src/runtime/local-ai-bridge';
import {
  createWorkbenchProject,
  readWorkbenchFiles,
  runCloudWorkbenchAgent,
  runLocalBridgeWorkbenchAgent,
  runWorkbenchAgent,
  syncWorkbenchFiles,
  type LocalBridgeTransport,
  type WorkbenchProject,
  type WorkbenchTurnRequest,
} from './agent-run';
import { atlasScreens, initialFiles, renderScreen, screenFile, screenName, type FileName, type Files, type Screen } from './fixture';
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
import { AccountMenu } from './account-menu';
import { Button as ArcButton } from './arc/button';
import { AgentComposer, type ComposerOptions, type ElementMention } from './agent-composer';
import { loadWorkbenchBoard, ScreensBoard } from './screens-board';
import { defaultWorkbenchAgent, defaultWorkbenchModel, isWorkbenchAgent, workbenchAgents, workbenchAgentStatus, type WorkbenchAgentId, type WorkbenchModelChoice } from './agent-options';
import { loadWorkbenchAnnotations } from './workbench-annotations';
import { ViewportPicker, viewportPreset, type ViewportId } from './viewport-picker';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { SharePreview } from './share-preview';
import { ExportMenu } from './export-menu';
import { VersionHistoryMenu, type Revision } from './version-history';
import { UserFlow } from './user-flow';
import {
  AnnotationCanvasOverlay,
  AnnotationsPanel,
  extractElementAnnotationTarget,
  formatAnnotationBatchMarkdown,
  formatAnnotationMarkdown,
  lineRangeFromOid,
  setDocumentAnimationFreeze,
  toAgentAnnotationPayload,
  type AnnotationCaptureMode,
  type AnnotationOutputDetail,
  type AnnotationStatus,
  type UIAnnotation,
  type UIAnnotationTarget,
} from '../../src/annotations';
import { createLocalCliAgentAdapter } from '../../src/runtime/agent-execution-adapter';
import { buildWorkbenchLayerTree, highlightWorkbenchTarget, previewWorkbenchDraft, targetInDocument, workbenchTarget } from './visual-selection';

import { UserFlowWorkspace } from '../../src/user-flow/UserFlowWorkspace';
import type { FlowScreen } from '../../src/user-flow/model';

const tabs = ['Preview', 'Screens', 'User Flow', 'Code'] as const;
export type Tab = typeof tabs[number];
export interface WorkbenchSource {
  id: string;
  title: string;
  files: Files;
  catalog: ProjectFile[];
  entry: string;
  previewBase?: string;
  conversationId?: string;
  cloud?: { aiAvailable: boolean; userId?: string; userEmail?: string; userName?: string };
}

const LOCAL_AGENT_PLACEHOLDERS: readonly Pick<AgentInfo, 'id' | 'name' | 'bin'>[] = [
  { id: 'codex', name: 'Codex', bin: 'codex' },
  { id: 'claude', name: 'Claude Code', bin: 'claude' },
  { id: 'antigravity', name: 'Antigravity', bin: 'antigravity' },
];

function buildCloudAgentList(localAgents: AgentInfo[], aiAvailable: boolean): AgentInfo[] {
  const byId = new Map<string, AgentInfo>();
  for (const agent of localAgents) byId.set(agent.id, agent);
  const merged: AgentInfo[] = LOCAL_AGENT_PLACEHOLDERS.map((placeholder) => {
    const found = byId.get(placeholder.id);
    return found ?? { ...placeholder, available: false, models: [] };
  });
  merged.push({
    id: 'api',
    name: 'Cloud API',
    bin: '',
    available: aiAvailable,
    models: aiAvailable ? [{ id: 'gpt-5-mini', label: 'Cloud Default' }] : [],
  });
  return merged;
}

function resolvePreferredModelChoice(
  agents: AgentInfo[],
  current: WorkbenchModelChoice,
  cloud: boolean,
): WorkbenchModelChoice {
  const priority: WorkbenchAgentId[] = cloud
    ? ['codex', 'claude', 'antigravity', 'api']
    : ['codex', 'claude', 'antigravity'];
  let targetAgent = current.agentId;
  if (workbenchAgentStatus(agents, targetAgent) !== 'ready') {
    const ready = priority.find((id) => workbenchAgentStatus(agents, id) === 'ready');
    if (ready) targetAgent = ready;
  }
  const agent = agents.find((item) => item.id === targetAgent);
  const models = (agent?.models ?? []).filter((item) => item.id !== 'default' && item.enabled !== false);
  const hasCurrentModel = targetAgent === current.agentId && Boolean(current.modelId) && models.some((item) => item.id === current.modelId);
  const nextModelId = hasCurrentModel ? current.modelId : (models[0]?.id ?? '');
  if (targetAgent === current.agentId && nextModelId === current.modelId) {
    return current;
  }
  return {
    agentId: targetAgent,
    modelId: nextModelId,
    reasoning: targetAgent === current.agentId && nextModelId === current.modelId ? current.reasoning : '',
    serviceTier: targetAgent === current.agentId && nextModelId === current.modelId ? current.serviceTier : '',
  };
}
const panelTabs = [
  { id: 'agent', title: 'Agent', icon: MessageSquare },
  { id: 'visual-edit', title: 'Visual Edit', icon: Pencil },
  { id: 'annotations', title: 'Annotations', icon: MessageSquareCode },
] as const;
type Panel = typeof panelTabs[number]['title'];


type Turn = Omit<WorkbenchTurnRequest, 'options'> & {
  options: Omit<ComposerOptions, 'agentId' | 'files'> & { agentId?: WorkbenchAgentId; files: { name: string }[] };
  response: string;
  revision?: number;
};
type AgentState = { project: WorkbenchProject | null; history: ChatMessage[]; turns: Turn[] };

function isRevisionHistory(saved: Revision[], starterFiles: Files) {
  return Array.isArray(saved) && saved.length > 0 && saved.every(item => item && typeof item.id === 'number'
    && typeof item.label === 'string'
    && (item.createdAt === undefined || typeof item.createdAt === 'number')
    && (item.bookmarked === undefined || typeof item.bookmarked === 'boolean')
    && Object.keys(starterFiles).every(name => typeof item.files?.[name as FileName] === 'string'));
}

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
  onOpenAiAccounts?: () => void;
  onSignOut?: () => void | Promise<void>;
}) {
  const cloud = source?.cloud;
  const projectKey = source?.id ?? 'atlas';
  const projectTitle = source?.title ?? 'Atlas Field Guide';
  const starterFiles: Files = source?.files ?? initialFiles;
  const startScreen = source?.entry ?? 'home';
  const visualStorageKey = `proto.dsgn:${projectKey}:visual-revisions:v1`;
  const [tab, setTab] = useState<Tab>(initialTab);
  const [flowOpened, setFlowOpened] = useState(initialTab === 'User Flow');
  const [panel, setPanel] = useState<Panel>('Agent');
  const panelId = useId();
  const [collapsed, setCollapsed] = useState(false);
  const [screen, setScreen] = useState<Screen>(startScreen);
  const [device, setDevice] = useState<ViewportId>('responsive');
  const [revisions, setRevisions] = useState<Revision[]>(() => [{ id: 1, label: projectTitle, files: starterFiles, createdAt: Date.now() }]);
  const [revisionId, setRevisionId] = useState(1);
  const revisionsRef = useRef(revisions);
  revisionsRef.current = revisions;
  const [frameEpoch, setFrameEpoch] = useState(0);
  const [codeFile, setCodeFile] = useState<FileName>(screenFile(startScreen));
  const [codeDrafts, setCodeDrafts] = useState<Partial<Record<FileName, string>>>({});
  const [selection, setSelection] = useState<ManualEditTarget | null>(null);
  const [ancestry, setAncestry] = useState<ManualEditTarget[]>([]);
  const [candidates, setCandidates] = useState<ManualEditTarget[]>([]);
  const [visualError, setVisualError] = useState<string | null>(null);
  const [editableTarget, setEditableTarget] = useState<string | null>(null);
  const visualFrame = useRef<HTMLIFrameElement | null>(null);
  const visualControls = useRef<VisualEditControls | null>(null);
  const restoreVisual = useRef<(() => void) | null>(null);
  const visualTransition = useRef(false);
  const registerVisual = useCallback((controls: VisualEditControls | null) => { visualControls.current = controls; }, []);
  const [prompt, setPrompt] = useState('');
  const [mentions, setMentions] = useState<ElementMention[]>([]);
  const [modelChoice, setModelChoice] = useState(() => defaultWorkbenchModel(cloud ? 'codex' : 'codex'));
  const modelChoiceRef = useRef(modelChoice);
  modelChoiceRef.current = modelChoice;
  const { agentId } = modelChoice;
  const [agents, setAgents] = useState<AgentInfo[] | null>(null);
  const [agentCheckFailed, setAgentCheckFailed] = useState(false);
  const agentCheck = useRef<Promise<void> | null>(null);
  const bridgeTransportRef = useRef<LocalBridgeTransport | null>(null);
  const agentConnection = workbenchAgentStatus(agents, agentId);
  const [runState, setRunState] = useState<'idle' | 'preparing' | 'running'>('idle');
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const projectRef = useRef<WorkbenchProject | null>(source?.conversationId ? {
    id: source.id, conversationId: source.conversationId, synced: { ...source.files },
  } : null);
  const [agentProject, setAgentProject] = useState<WorkbenchProject | null>(projectRef.current);
  const pendingRun = useRef<{ cancel: AbortController; stream: AbortController } | null>(null);
  const chatHistory = useRef<ChatMessage[]>([]);
  const workbenchRef = useRef<HTMLElement>(null);
  const [pickingForChat, setPickingForChat] = useState(false);
  const [context, setContext] = useState<string[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [annotations, setAnnotations] = useState<UIAnnotation[]>([]);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [previewAnnotating, setPreviewAnnotating] = useState(false);
  const [annotationFrozen, setAnnotationFrozen] = useState(false);
  const [annotationOutputDetail, setAnnotationOutputDetail] = useState<AnnotationOutputDetail>('standard');
  const [pendingAnnotationDraft, setPendingAnnotationDraft] = useState<{
    target: UIAnnotationTarget;
    pinPx: { x: number; y: number };
    pinNorm: { x: number; y: number };
  } | null>(null);
  const [recentlyUpdatedFiles, setRecentlyUpdatedFiles] = useState<string[]>([]);
  const [localLoaded, setLocalLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});
  const [loginUrl, setLoginUrl] = useState('');
  const [loginPending, setLoginPending] = useState(false);
  const savingRevision = useRef(false);
  const [annotationRequest, setAnnotationRequest] = useState<{ tool: 'select' | 'comment' } | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [activeRect, setActiveRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [previewLayers, setPreviewLayers] = useState<VisualLayerNode[]>([]);
  const [previewLayersOpen, setPreviewLayersOpen] = useState(true);
  const [spacingGuides, setSpacingGuides] = useState<SpacingGuide[]>([]);
  const [inlineEditingId, setInlineEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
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
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const revision = revisions.find(item => item.id === revisionId) ?? revisions[0]!;
  const latest = revisions[revisions.length - 1]!;
  const latestRevision = useRef(latest.id);
  latestRevision.current = latest.id;
  const readOnly = !localLoaded || revision.id !== latest.id;
  const files = revision.files;
  const screens = useMemo<readonly Screen[]>(() => {
    const baseScreens: Screen[] = source
      ? Object.keys(files).filter((file) => /\.html?$/i.test(file))
      : [...atlasScreens];
    const reactScreens = Object.keys(files).filter((file) => isReactScreenFile(file));
    return Array.from(new Set([...baseScreens, ...reactScreens]));
  }, [source, files]);
  const currentFile = screenFile(screen);
  const isReactScreen = isReactScreenFile(currentFile);
  const atomicHistory = useAtomicFileHistory(currentFile);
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
  const doc = useMemo(() => {
    const html = renderScreen(files, screen, source?.previewBase);
    return cloud ? cloudPreviewDocument(html, false) : html;
  }, [files, screen, source?.previewBase, cloud]);
  const flowScreens = useMemo<FlowScreen[]>(() => screens.map(key => ({
    id: screenFile(key), label: screenName(key), width: 900, height: 600,
  })), [screens]);
  const renderFlowScreen = useCallback((item: FlowScreen) => {
    const key = screens.find(candidate => screenFile(candidate) === item.id);
    return key ? renderScreen(files, key, source?.previewBase, true) : '';
  }, [files, screens, source?.previewBase]);
  const nextDevice = viewportPreset(device);
  const fixedViewport = device !== 'responsive';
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

  const probeCloudLocalBridge = useCallback(async (): Promise<{ agents: AgentInfo[]; transport: LocalBridgeTransport | null }> => {
    const direct = await probeLocalBridge({ cloudMode: true, timeoutMs: 1_500 });
    if (direct.reachable) {
      const directAgents = await fetchDirectBridgeAgents({ origin: direct.baseUrl, timeoutMs: 4_000 });
      if (directAgents !== null) {
        return {
          agents: directAgents,
          transport: { transport: 'direct', baseUrl: direct.baseUrl },
        };
      }
    }
    if (supabase) {
      const channelId = getExistingBridgeChannelId();
      if (channelId) {
        const relay = await probeRelayBridge({ supabase, channelId, timeoutMs: 4_000 });
        if (relay.reachable) {
          return {
            agents: relay.agents ?? [],
            transport: { transport: 'relay' },
          };
        }
      }
    }
    return { agents: [], transport: null };
  }, [supabase]);

  const checkConnection = useCallback(() => {
    if (agentCheck.current) return;
    setAgentCheckFailed(false);
    if (cloud) {
      agentCheck.current = probeCloudLocalBridge().then(({ agents: localAgents, transport }) => {
        bridgeTransportRef.current = transport;
        const merged = buildCloudAgentList(localAgents, cloud.aiAvailable);
        setAgents(merged);
        const preferred = resolvePreferredModelChoice(merged, modelChoiceRef.current, true);
        if (preferred !== modelChoiceRef.current) {
          setModelChoice(preferred);
        }
      }).catch(() => {
        bridgeTransportRef.current = null;
        const fallback = buildCloudAgentList([], cloud.aiAvailable);
        setAgents(fallback);
        setAgentCheckFailed(true);
      }).finally(() => { agentCheck.current = null; });
      return;
    }
    agentCheck.current = fetchAgents({ throwOnError: true }).then(next => {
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
  }, [cloud, probeCloudLocalBridge]);

  function changeModel(choice: WorkbenchModelChoice) {
    if (pendingRun.current) return;
    setModelChoice(choice);
    try { localStorage.setItem('proto.dsgn:model', JSON.stringify(choice)); } catch { /* Session choice still works. */ }
  }

  function renderAgentConnection(id: WorkbenchAgentId) {
    const status = workbenchAgentStatus(agents, id);
    if (cloud) {
      return <p role="status">
        {status === 'checking' ? 'Checking local AI bridge…'
          : id === 'api' ? 'Cloud API is not configured. Connect a local AI account to use your own subscription.'
          : status === 'signed-out' ? 'Sign in to this local AI account in AI accounts.'
          : 'Connect Proto Local Agent in AI accounts to use this provider.'}
        {' '}
        {onOpenAiAccounts && status !== 'checking' && (
          <button type="button" onClick={onOpenAiAccounts}>Open AI accounts</button>
        )}
        {status !== 'checking' && <> <button type="button" onClick={checkConnection}>Check again</button></>}
      </p>;
    }
    return <p role="status">
      {agentCheckFailed ? 'Could not check local agents.'
        : status === 'checking' ? 'Checking connection…'
        : status === 'signed-out' ? 'Sign in to use this agent.'
        : id === 'api' ? 'Cloud AI is waiting for a provider connection.' : 'Install this CLI to connect.'}
      {' '}
      {id === 'codex' && loginUrl ? <>
        <a href={loginUrl} target="_blank" rel="noreferrer">Continue to ChatGPT ↗</a>
        {' '}<button type="button" onClick={checkConnection}>Check sign-in</button>
      </> : id === 'codex' && status === 'signed-out'
        ? <button type="button" disabled={loginPending} onClick={() => void startLogin()}>{loginPending ? 'Opening sign-in…' : 'Sign in with ChatGPT'}</button>
        : status !== 'checking' && <button type="button" onClick={checkConnection}>Check again</button>}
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
    const view = new URLSearchParams(window.location.search).get('view');
    if (view === 'screens') setTab('Screens');
    if (view === 'flow' || view === 'user-flow') updateTab('User Flow');
    try {
      const stored = JSON.parse(localStorage.getItem('proto.dsgn:model') ?? 'null');
      const storedAgent = stored?.agentId ?? localStorage.getItem('proto.dsgn:agent');
      if (isWorkbenchAgent(storedAgent) && (cloud || storedAgent !== 'api')) {
        setModelChoice({
          agentId: storedAgent,
          modelId: typeof stored?.modelId === 'string' ? stored.modelId : '',
          reasoning: typeof stored?.reasoning === 'string' ? stored.reasoning : '',
          serviceTier: typeof stored?.serviceTier === 'string' ? stored.serviceTier : '',
        });
      }
    } catch { /* Storage access is optional for this preference. */ }
    checkConnection();
    window.addEventListener('focus', checkConnection);
    return () => {
      window.removeEventListener('focus', checkConnection);
      pendingRun.current?.stream.abort();
    };
  }, [checkConnection]);

  function paintMentions(frame: HTMLIFrameElement, key: Screen) {
    const document = frame.contentDocument;
    if (!document?.body) return;
    for (const target of document.querySelectorAll('[data-proto-chat-target]')) target.removeAttribute('data-proto-chat-target');
    const matching = mentions.filter(item => item.file === screenFile(key) && item.revision === revisionId);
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

  const currentAnnotations = useRef(annotations);
  currentAnnotations.current = annotations;
  useEffect(() => {
    let active = true;
    function restoreLegacyLink(saved: UIAnnotation[]) {
      const match = /^#comment-(\d+)(?:-reply-\d+)?$/.exec(window.location.hash);
      const target = match && saved.find(item => item.id === 'legacy-comment-' + match[1]);
      if (!target?.screen) return;
      setScreen(target.screen);
      if (target.revision !== undefined) setRevisionId(target.revision);
      setTab('Screens');
      setPanel('Annotations');
      setCollapsed(false);
      setActiveAnnotationId(target.id);
    }
    void Promise.all([
      loadLocalState<Revision[]>('revisions', visualStorageKey, saved => isRevisionHistory(saved, starterFiles), source?.id),
      loadWorkbenchAnnotations(projectKey, source?.id, () => loadWorkbenchBoard(projectKey)),
      loadLocalState<AgentState>('agent', undefined, saved => Array.isArray(saved.turns) && Array.isArray(saved.history), source?.id),
    ]).then(([history, savedAnnotations, agent]) => {
      if (!active) return;
      if (history) {
        setRevisions(history);
        setRevisionId(history.at(-1)!.id);
      }
      if (agent) {
        projectRef.current = agent.project ?? projectRef.current;
        setAgentProject(projectRef.current);
        chatHistory.current = agent.history;
        setTurns(agent.turns);
      }
      setAnnotations(savedAnnotations);
      restoreLegacyLink(savedAnnotations);
      setLocalLoaded(true);
    }).catch(error => { if (active) setLoadError(error.message); });

    const onHashChange = () => restoreLegacyLink(currentAnnotations.current);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      active = false;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  useEffect(() => {
    if (!localLoaded) return;
    void saveLocalState('annotations', { items: annotations }, source?.id).then(
      () => reportStorageError('Annotations'),
      error => reportStorageError('Annotations', error),
    );
  }, [annotations, localLoaded, reportStorageError]);

  const shouldFreezePreview = previewAnnotating && tab === 'Preview' && annotationFrozen;
  useEffect(() => {
    if (isReactScreen) {
      reactPreviewRef.current?.setAnimationFreeze(shouldFreezePreview);
    } else if (iframeRef.current?.contentDocument) {
      setDocumentAnimationFreeze(iframeRef.current.contentDocument, shouldFreezePreview);
    }
  }, [isReactScreen, shouldFreezePreview, doc, frameEpoch]);

  useEffect(() => {
    if (!localLoaded || runState !== 'idle' || !turns.length) return;
    void saveLocalState('agent', { project: projectRef.current, history: chatHistory.current, turns }, source?.id).then(
      () => reportStorageError('Agent'),
      error => reportStorageError('Agent', error),
    );
  }, [turns, runState, localLoaded, reportStorageError]);

  useEffect(() => {
    if (tab === 'Preview') {
      if (iframeRef.current) visualFrame.current = iframeRef.current;
      attachPreview();
    }
    return () => attached.current?.();
    // The bridge reads the active tool from the iframe and only rebinds on navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, tab, frameEpoch, localLoaded, panel]);
  const lastTurnResponse = turns.length ? turns[turns.length - 1]!.response : '';
  useEffect(() => {
    const el = conversationRef.current;
    if (!turns.length || !el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 180 || activeTurnId !== null) {
      el.scrollTop = el.scrollHeight;
    }
  }, [turns.length, lastTurnResponse, panel, collapsed, activeTurnId]);
  useEffect(() => {
    if (!cloud || !source?.id || !localLoaded) return;
    const handle = subscribeProjectRealtime({
      projectId: source.id,
      initialTab: tab,
      onCollaborators: setCollaborators,
      onRemoteState: ({ collection, version, data }) => {
        if (!applyRemoteSnapshot(collection, version, data, source.id)) return;
        const isRevisionList = (value: unknown): value is Revision[] =>
          Array.isArray(value) &&
          value.length > 0 &&
          value.every(
            item =>
              item &&
              typeof item === 'object' &&
              typeof (item as Revision).id === 'number' &&
              Boolean((item as Revision).files) &&
              typeof (item as Revision).files === 'object',
          );
        if (collection === 'revisions' && isRevisionList(data)) {
          const wasOnLatest = revisionId === latestRevision.current;
          setRevisions(data);
          const nextLatest = data[data.length - 1];
          if (wasOnLatest && nextLatest) {
            setRevisionId(nextLatest.id);
          }
          setNotice('Synced latest changes from teammate');
        } else if (collection === 'annotations' && data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)) {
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
  }, [cloud, source?.id, localLoaded]);

  useEffect(() => {
    realtimeRef.current?.updatePresence({ tab });
  }, [tab]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 2700);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function afterVisualEdit(action: () => void, onStay?: () => void) {
    const controls = visualControls.current;
    if (!controls) { action(); return; }
    if (visualTransition.current) return;
    visualTransition.current = true;
    void controls.leave().then(allowed => {
      if (allowed) action();
      else onStay?.();
    }).finally(() => { visualTransition.current = false; });
  }

  function clearSelection() {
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

  function updateTab(next: Tab) {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === 'User Flow') { setFlowOpened(true); url.searchParams.set('view', 'user-flow'); }
    else if (url.searchParams.get('view') === 'user-flow') url.searchParams.delete('view');
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }

  function changeTab(next: Tab) {
    if (next === tab) return;
    afterVisualEdit(() => {
      clearSelection();
      setPickingForChat(false);
      setPreviewAnnotating(false);
      setAnnotationFrozen(false);
      if (tab === 'Screens') setAnnotationRequest({ tool: 'select' });
      updateTab(next);
      if (next === 'User Flow') setPanel('Agent');
      if (next === 'Code') { setCodeFile(screenFile(screen)); setPanel('Agent'); }
    });
  }

  function showPanel(next: Panel) {
    setPanel(next);
    setPickingForChat(false);
    setCollapsed(false);
    if ((next === 'Visual Edit' || next === 'Annotations') && (tab === 'Code' || tab === 'User Flow')) updateTab('Preview');
    if (next !== 'Annotations') {
      setActiveAnnotationId(null);
    }
    if (next === 'Visual Edit') {
      setPreviewAnnotating(false);
      setAnnotationFrozen(false);
    }
    if (next !== 'Visual Edit') clearSelection();
  }

  function openPanel(next: Panel, trigger?: HTMLButtonElement) {
    if (next === panel) { setCollapsed(false); return; }
    afterVisualEdit(() => {
      showPanel(next);
      trigger?.focus();
    }, () => trigger?.focus());
  }

  function setPreviewAnnotationMode(enabled: boolean) {
    setPreviewAnnotating(enabled);
    setActiveAnnotationId(null);
    if (!enabled) setAnnotationFrozen(false);
  }

  function startAnnotating() {
    afterVisualEdit(() => {
      if (panel === 'Visual Edit' && !collapsed) showPanel('Agent');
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
    if (next !== screen) afterVisualEdit(() => setCurrentScreen(next));
  }

  function openFlowScreen(id: string) {
    const target = screens.find(key => screenFile(key) === id);
    if (!target) return;
    afterVisualEdit(() => {
      setCurrentScreen(target);
      setPanel('Agent');
      updateTab('Preview');
    });
  }

  function viewRevision(id: number) {
    afterVisualEdit(() => {
      if (Object.keys(codeDrafts).length && !window.confirm('Discard unsaved code changes?')) return;
      setRevisionId(id);
      setMentions([]);
      setPickingForChat(false);
      setCodeDrafts({});
      setCurrentScreen(screen);
    });
  }

  async function persistRevisions(history: Revision[]) {
    if (savingRevision.current) throw new Error('Another revision is saving. Try again.');
    savingRevision.current = true;
    try {
      await saveLocalState('revisions', history, source?.id);
      latestRevision.current = history[history.length - 1]!.id;
      revisionsRef.current = history;
      setRevisions(history);
    } finally {
      savingRevision.current = false;
    }
  }

  async function commit(next: Files, label: string) {
    const currentList = revisionsRef.current;
    const head = currentList[currentList.length - 1]!;
    if (latestRevision.current !== head.id) {
      setNotice('The canvas changed. Try again on the latest version.');
      return;
    }
    const id = head.id + 1;
    const nextHistory: Revision[] = [...currentList, { id, label, files: next, createdAt: Date.now() }];
    try { await persistRevisions(nextHistory); } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not save the local revision.');
      return;
    }
    setRevisionId(id);
    clearSelection();
    setMentions([]);
    setPickingForChat(false);
    return id;
  }

  async function updateRevisionMetadata(
    id: number,
    updater: (item: Revision) => Revision,
    successNotice?: string,
  ) {
    const previous = revisionsRef.current;
    const nextHistory = previous.map((item) => (item.id === id ? updater(item) : item));
    revisionsRef.current = nextHistory;
    setRevisions(nextHistory);
    try {
      await saveLocalState('revisions', nextHistory, source?.id);
      if (successNotice) setNotice(successNotice);
    } catch (error) {
      revisionsRef.current = previous;
      setRevisions(previous);
      setNotice(error instanceof Error ? error.message : 'Could not update version history.');
    }
  }

  async function renameRevision(id: number, nextLabel: string) {
    const trimmed = nextLabel.trim();
    if (!trimmed) return;
    await updateRevisionMetadata(id, (item) => ({ ...item, label: trimmed }), `Renamed v${id}`);
  }

  async function toggleBookmarkRevision(id: number) {
    const target = revisionsRef.current.find((item) => item.id === id);
    if (!target) return;
    const nextBookmarked = !target.bookmarked;
    await updateRevisionMetadata(
      id,
      (item) => ({ ...item, bookmarked: nextBookmarked }),
      nextBookmarked ? `Bookmarked v${id}` : `Removed bookmark on v${id}`,
    );
  }

  function returnRevision(targetId: number) {
    if (runState !== 'idle') return;
    afterVisualEdit(() => {
      if (Object.keys(codeDrafts).length && !window.confirm('Discard unsaved code changes?')) return;
      const target = revisionsRef.current.find((item) => item.id === targetId);
      if (!target) return;
      void (async () => {
        if (source && !cloud) {
          const headFiles = revisionsRef.current[revisionsRef.current.length - 1]!.files;
          for (const [fileName, nextContent] of Object.entries(target.files)) {
            if (headFiles[fileName as FileName] === nextContent) continue;
            const result = await writeProjectTextFileDetailed(source.id, fileName, nextContent, {
              versionSource: 'manual',
              versionLabel: `Returned to v${target.id}`,
            });
            if (!result.ok) {
              setNotice(result.message);
              return;
            }
            if (projectRef.current?.id === source.id) {
              projectRef.current.synced[fileName as FileName] = nextContent;
            }
          }
        }
        const newId = await commit({ ...target.files }, `Returned to v${target.id}`);
        if (newId !== undefined) {
          setCodeDrafts({});
          setCurrentScreen(screen);
          setNotice(`Returned to v${target.id} (saved as v${newId})`);
        }
      })();
    });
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
    function followDocument(href: string) {
      if (href.startsWith('#')) return;
      try {
        const base = new URL(screenFile(screen), 'https://workbench.invalid/');
        const target = new URL(href, base);
        const path = decodeURIComponent(target.pathname.slice(1));
        const key = screens.find(candidate => screenFile(candidate) === path);
        if (target.origin === base.origin && key) navigate(key);
      } catch { /* Ignore links outside the project. */ }
    }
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
      if (link) event.preventDefault();
      const action = frame?.dataset.panel;
      if ((action === 'Visual Edit' || action === 'Pick for chat') && frame) {
        event.preventDefault();
        previewPick.current(frame, screen, event.clientX, event.clientY, event.shiftKey);
      } else if (link?.dataset.route && screens.includes(link.dataset.route)) {
        navigate(link.dataset.route);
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
    body.addEventListener('submit', onSubmit);
    body.addEventListener('click', onClick);
    body.addEventListener('pointermove', onPointerMove);
    body.addEventListener('pointerleave', onPointerLeave);
    browser.addEventListener('scroll', onScroll);
    browser.addEventListener('keydown', onKeyDown);
    onScroll();
    attached.current = () => {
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
    addMention(key, target, false);
    setSelection(target);
    setAncestry(parents);
    setCandidates(overlapping.map(workbenchTarget));
    setVisualError(null);
    setActiveRect({ ...target.rect, y: target.rect.y + (frame.contentWindow?.scrollY ?? 0) });
  }

  function addMention(key: Screen, target: ManualEditTarget, toggle: boolean) {
    const next = { file: screenFile(key), id: target.id, tag: target.tagName, label: target.label.slice(0, 120), revision: revisionId };
    setMentions(current => {
      const existing = current.find(item => item.file === next.file && item.id === next.id);
      if (existing) return toggle ? current.filter(item => item !== existing) : current;
      return [...current, next];
    });
  }

  function startPreviewInlineText(frame: HTMLIFrameElement, el: HTMLElement, id: string) {
    const canEdit = el.children.length === 0 || isPlainTextWithBreaks(el);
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
      const reactFile = screenFile(key);
      if (isReactScreenFile(reactFile)) {
        const oid = element.closest('[data-oid]')?.getAttribute('data-oid');
        const target = oid && jsxNodeToManualEditTarget(files[reactFile] ?? '', oid);
        if (target) addMention(key, target, true);
      } else {
        addMention(key, workbenchTarget(element), true);
      }
      return;
    }
    const reactFile = screenFile(key);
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
        const target = jsxNodeToManualEditTarget(src, oid, summary);
        if (!target) return;
        addMention(key, target, false);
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
        if ((element.children.length === 0 || isPlainTextWithBreaks(element)) && !['img', 'svg', 'input', 'textarea', 'select', 'hr', 'br'].includes(tag)) {
          startPreviewInlineText(frame, element, workbenchTarget(element).id);
        }
      }
    };
    if (key === screen) pick(); else afterVisualEdit(pick);
  }

  async function applyPreviewLayerPatch(patch: Parameters<typeof applyManualEditPatch>[1]) {
    if (readOnly || runState !== 'idle') return;
    const file = screenFile(screen);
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
    (oid: string | null) => {
      if (!oid) {
        setSelection(null);
        selectedStructuralPathRef.current = null;
        return;
      }
      const src = files[currentFile] ?? '';
      const inspected = inspectJsxNode(src, oid);
      selectedStructuralPathRef.current = inspected?.structuralPath ?? null;
      const target = jsxNodeToManualEditTarget(src, oid, reactComputedSummary);
      if (!target) return;
      addMention(screen, target, false);
      setSelection(target);
      setAncestry([]);
      setCandidates([]);
      setVisualError(null);
    },
    [files, currentFile, reactComputedSummary, screen],
  );

  // Sync live computed CSS summary from React+Tailwind preview into VisualEditPanel
  useEffect(() => {
    if (!isReactScreen || !selection?.id || !reactComputedSummary) return;
    const src = files[currentFile] ?? '';
    const updated = jsxNodeToManualEditTarget(src, selection.id, reactComputedSummary);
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
    if (files['src/App.tsx']) {
      navigate('src/App.tsx');
      setTab('Preview');
      return;
    }
    if (readOnly || runState !== 'idle') return;
    const nextFiles: Files = {
      ...files,
      'src/globals.css': files['src/globals.css'] ?? STARTER_GLOBAL_CSS,
      'src/main.tsx': files['src/main.tsx'] ?? STARTER_MAIN_TSX,
      'src/App.tsx': STARTER_APP_TSX,
    };
    const committed = await commit(nextFiles, 'Added React + shadcn/ui screen');
    if (committed) {
      setScreen('src/App.tsx');
      setTab('Preview');
      setNotice('Created React + Tailwind + shadcn/ui screen');
    }
  }

  function previewVisual(changes: VisualEditChange[]) {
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
    restoreVisual.current = previewWorkbenchDraft(frame, (files[screenFile(screen)] ?? ''), changes, screenFile(screen));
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
    const file = screenFile(screen);
    if (readOnly || latestRevision.current !== latest.id || latest.files[file] !== base) {
      setVisualError('This screen changed. Discard the draft to edit the latest version.');
      return false;
    }
    if (source && !cloud) {
      const result = await writeProjectTextFileDetailed(source.id, file, next, { expectedContent: base, versionSource: 'manual', versionLabel: 'Visual Edit' });
      if (!result.ok) { setVisualError(result.message); return false; }
      if (projectRef.current?.id === source.id) projectRef.current.synced[file] = next;
    }
    const saved: Revision = { id: latest.id + 1, label: `Visual edits to ${file}`, files: { ...files, [file]: next }, createdAt: Date.now() };
    const history = [...revisions, saved];
    try {
      await persistRevisions(history);
    } catch (error) {
      setVisualError(error instanceof Error ? error.message : 'Could not save this version to the local file.');
      return false;
    }
    atomicHistory.record(file, base, next);
    setVisualError(null);
    setRevisionId(saved.id);
    setMentions(current => current.map(item => ({ ...item, revision: saved.id })));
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
      setPickingForChat(false);
      promptRef.current?.focus();
      return;
    }
    afterVisualEdit(() => {
      showPanel('Agent');
      setTab('Preview');
      setPickingForChat(true);
    });
  }

  function removeMention(mention: ElementMention) {
    setMentions(current => current.filter(item => item !== mention));
  }

  async function submitPrompt(message: string, options: ComposerOptions) {
    if (!message || pendingRun.current || readOnly) return false;
    if (workbenchAgentStatus(agents, options.agentId) !== 'ready') {
      setNotice('Check the agent connection in the model picker.');
      return false;
    }
    const runAgentName = workbenchAgents[options.agentId];
    const controls = visualControls.current;
    if (controls) {
      if (visualTransition.current) return false;
      visualTransition.current = true;
      try {
        if (!(await controls.leave())) return false;
      } finally { visualTransition.current = false; }
      if (latestRevision.current !== latest.id) {
        setNotice('Visual changes saved. Send your message again when ready.');
        return false;
      }
    }
    if (pendingRun.current) return false;
    const active = { cancel: new AbortController(), stream: new AbortController() };
    pendingRun.current = active;
    setRunState('preparing');
    const turn: WorkbenchTurnRequest = { id: crypto.randomUUID(), message, mentions, context, options };
    const savedTurn: Turn = {
      ...turn,
      options: { ...options, files: options.files.map(file => ({ name: file.name })) },
      response: '',
    };
    let project: WorkbenchProject | undefined;
    let bridgeTransport: LocalBridgeTransport | null = bridgeTransportRef.current;
    try {
      if (!cloud) {
        project = projectRef.current ?? await createWorkbenchProject(projectTitle);
        projectRef.current = project;
        setAgentProject(project);
        await syncWorkbenchFiles(project, files);
        await saveLocalState('agent', {
          project: project ?? null, history: chatHistory.current,
          turns: [...turns, { ...savedTurn, response: `The conversation was interrupted before ${runAgentName} returned a response.` }],
        }, source?.id);
        reportStorageError('Agent');
      } else if (options.agentId !== 'api' && !bridgeTransport) {
        const probed = await probeCloudLocalBridge();
        bridgeTransport = probed.transport;
        bridgeTransportRef.current = probed.transport;
        if (!bridgeTransport) {
          throw new Error('Proto Local Agent is offline. Open AI accounts to reconnect.');
        }
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not prepare the agent project.');
      pendingRun.current = null;
      setRunState('idle');
      return false;
    }

    const updateTurn = (patch: Partial<Turn>) =>
      setTurns(previous => previous.map(item => item.id === turn.id ? { ...item, ...patch } : item));
    showPanel('Agent');
    setActiveTurnId(turn.id);
    setTurns(previous => [...previous, savedTurn]);
    setMentions([]);
    setContext([]);
    setRunState('running');
    if (cloud) {
      void saveLocalState('agent', {
        project: null,
        history: chatHistory.current,
        turns: [...turns, { ...savedTurn, response: `The conversation was interrupted before ${runAgentName} returned a response.` }],
      }, source?.id).then(
        () => reportStorageError('Agent'),
        error => reportStorageError('Agent', error),
      );
    }

    void (async () => {
      try {
        const onDelta = (response: string) => updateTurn({ response });
        const combinedSignal = AbortSignal.any([active.stream.signal, active.cancel.signal]);
        const result = project
          ? await runWorkbenchAgent(project, turn, chatHistory.current, active.stream.signal, active.cancel.signal, onDelta)
          : cloud && options.agentId !== 'api' && bridgeTransport
            ? await runLocalBridgeWorkbenchAgent(bridgeTransport, turn, chatHistory.current, files, combinedSignal, onDelta)
            : await runCloudWorkbenchAgent(projectKey, latest.id, turn, chatHistory.current, files, combinedSignal, onDelta);
        const reply = result.error?.message || result.text || (result.status === 'canceled' ? 'Stopped.' : `${runAgentName} returned no message.`);
        updateTurn({ response: reply });
        if (result.status === 'succeeded') {
          chatHistory.current = [...chatHistory.current, { id: turn.id, role: 'user', content: message },
            { id: crypto.randomUUID(), role: 'assistant', content: reply, agentId: options.agentId }];
        }
        const next = 'files' in result ? result.files : project ? await readWorkbenchFiles(project, Object.keys(files)) : files;
        if (project) project.synced = next;
        const changedFiles = Object.keys(next).filter(key => next[key] !== files[key]);
        if (options.mode === 'Build' && changedFiles.length > 0) {
          if (latestRevision.current === latest.id) {
            updateTurn({ revision: await commit(next, `${runAgentName} edit`) });
            setRecentlyUpdatedFiles(previous => Array.from(new Set([...previous, ...changedFiles])));
          } else {
            setNotice(cloud ? 'The canvas changed during the run. Retry from the latest version.'
              : 'The canvas changed during the run. Open the agent project to review the files.');
          }
        }
      } catch (error) {
        updateTurn({ response: error instanceof Error ? error.message : `Could not complete the ${runAgentName} run.` });
      } finally {
        pendingRun.current = null;
        setActiveTurnId(null);
        setRunState('idle');
      }
    })();
    return true;
  }

  const getActivePreviewIframe = useCallback(
    () => (isReactScreen ? (reactPreviewRef.current?.getIframeElement() ?? null) : iframeRef.current),
    [isReactScreen],
  );

  const localCliDriver = useMemo(
    () =>
      createLocalCliAgentAdapter(
        {
          dispatchPrompt: (formattedPrompt) => {
            setPrompt(formattedPrompt);
            setPanel('Agent');
            setCollapsed(false);
            requestAnimationFrame(() => promptRef.current?.focus());
          },
        },
        agentId,
      ),
    [agentId],
  );

  const createAnnotation = useCallback(
    (draft: {
      screen?: Screen;
      mode: AnnotationCaptureMode;
      note: string;
      target: UIAnnotationTarget;
      pin: { x: number; y: number };
      areaRect?: { x: number; y: number; width: number; height: number };
    }) => {
      const now = Date.now();
      const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `ann-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const created: UIAnnotation = {
        id,
        screen: draft.screen ?? screen,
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
    [screen, revisionId],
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
    setAnnotations((previous) => previous.filter((item) => item.target.filePath !== currentFile));
    setActiveAnnotationId(null);
    setNotice('Cleared screen annotations');
  }, [currentFile]);

  const deleteAnnotation = useCallback((id: string) => {
    setAnnotations((previous) => previous.filter((item) => item.id !== id));
    setActiveAnnotationId((current) => (current === id ? null : current));
  }, []);

  const resolveMatchingAnnotationFiles = useCallback((filePaths: readonly string[]) => {
    const matched = new Set(filePaths);
    setAnnotations((previous) =>
      previous.map((item) =>
        item.status !== 'resolved' && matched.has(item.target.filePath)
          ? { ...item, status: 'resolved' }
          : item,
      ),
    );
    setRecentlyUpdatedFiles((previous) => previous.filter((file) => !matched.has(file)));
    setNotice('Marked matching annotations resolved');
  }, []);

  const dispatchAnnotationsToAI = useCallback(
    async (items: readonly UIAnnotation[]) => {
      if (!items.length) return;
      const ids = new Set(items.map((item) => item.id));
      setAnnotations((previous) =>
        previous.map((item) =>
          ids.has(item.id) && item.status === 'open'
            ? { ...item, status: 'in_progress' }
            : item,
        ),
      );
      const markdown =
        items.length === 1
          ? formatAnnotationMarkdown(items[0]!, 1, annotationOutputDetail)
          : formatAnnotationBatchMarkdown(items, { detail: annotationOutputDetail });
      for await (const _event of localCliDriver.runEditTask({
        projectId: projectKey,
        prompt: markdown,
        annotations: items.map(toAgentAnnotationPayload),
      })) {
        // Stream events handled by LocalCLIDriver
      }
      setNotice(
        items.length === 1
          ? 'Annotation handed off to AI Chat'
          : `${items.length} annotations handed off to AI Chat`,
      );
    },
    [annotationOutputDetail, localCliDriver, projectKey],
  );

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
      const viewport = { width: Math.round(vw), height: Math.round(vh), route: `/${screen}` };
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
    [currentFile, files, getActivePreviewIframe, isReactScreen, screen],
  );

  const openAnnotationsCount = useMemo(
    () => annotations.filter((item) => item.status !== 'resolved').length,
    [annotations],
  );

  const self = collaborators.find(person => person.isSelf);
  const teammates = collaborators.filter(person => !person.isSelf).slice(0, 4);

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

  return (
    <main ref={workbenchRef} className={styles.shell} onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing || event.repeat || event.altKey || tab === 'User Flow') return;
      if (event.key === 'Escape' && pickingForChat) {
        event.preventDefault();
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
        openPanel(panel === 'Visual Edit' && !collapsed ? 'Agent' : 'Visual Edit');
      }
      if (tab === 'Preview' && !previewAnnotating && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        startAnnotating();
      }
    }}>
      <header className={styles.header}>
        <div className={styles.breadcrumb}>
          <a href="/" aria-label="Dashboard" className={styles.brand}><ProtoWordmark size={19} fontSize={15} /></a>
          <span className={styles.slash}>/</span><strong>{projectTitle}</strong>
        </div>
        <div className={styles.headerActions}>
          {cloud && teammates.length > 0 && (
            <div className={styles.presenceStrip} aria-label="Online teammates">
              {teammates.map(person => (
                <span
                  key={person.userId}
                  className={styles.presenceAvatar}
                  style={{ backgroundColor: person.color }}
                  title={`${person.email} · ${person.tab}`}
                >
                  {person.initials}
                </span>
              ))}
            </div>
          )}
          {agentProject && agentProject.id !== source?.id && <a className={styles.agentProjectLink} href={`/workbench-demo?project=${encodeURIComponent(agentProject.id)}`}>Agent project</a>}
          {(cloud || onOpenAiAccounts) && (
            <AccountMenu
              userId={cloud?.userId}
              userEmail={cloud?.userEmail}
              userName={cloud?.userName}
              avatarColor={self?.color}
              avatarInitials={self?.initials}
              activeAgentId={agentId}
              activeAgentReady={agentConnection === 'ready'}
              onOpenAiAccounts={onOpenAiAccounts}
              onSignOut={onSignOut ?? (supabase ? async () => {
                const { error } = await supabase.auth.signOut({ scope: 'local' });
                if (error) setNotice('Could not log out. Try again.');
              } : undefined)}
            />
          )}
          {cloud && <SharePreview project={projectKey} revision={revisionId} entry={currentFile}
            disabled={!localLoaded || runState !== 'idle'} />}
          <ExportMenu
            canExportFigma={true}
            projectTitle={projectTitle}
            revisionId={revisionId}
            revisionLabel={revision.label}
            screenName={screenName(screen)}
            activeFile={tab === 'Code' ? codeFile : currentFile}
            files={files}
            previewHtml={doc}
            viewportSize={device === 'responsive' ? { w: 1280, h: 860 } : { w: nextDevice.w, h: nextDevice.h }}
            getActivePreviewIframe={getActivePreviewIframe}
            onNotice={setNotice}
          />
          <VersionHistoryMenu
            revisions={revisions}
            activeRevisionId={revisionId}
            busy={runState !== 'idle'}
            onSelect={viewRevision}
            onReturn={returnRevision}
            onRename={renameRevision}
            onToggleBookmark={toggleBookmarkRevision}
          />
          <IconButton label={collapsed ? 'Show right panel' : 'Hide right panel'} active={!collapsed} onClick={() => afterVisualEdit(() => { clearSelection(); setCollapsed(!collapsed); })}><PanelRight /></IconButton>
        </div>
      </header>

      {Object.entries(saveErrors).filter(([, message]) => message).map(([area, message]) =>
        <p className={styles.localError} role="alert" key={area}>{area} · {message}</p>)}
      <div className={styles.workspace} data-collapsed={collapsed} data-flow={tab === 'User Flow'}>
        <section className={styles.workbench} aria-label="Project workbench">
          <div className={styles.toolbar}>
            <div className={styles.tabs} role="tablist" aria-label="Workspace views">
              {tabs.map((item, index) => {
                const Icon = [Eye, Layers, GitBranch, Code2][index]!;
                return <button key={item} role="tab" id={`workbench-tab-${item}`} aria-controls="workbench-content" aria-selected={tab === item} tabIndex={tab === item ? 0 : -1} onKeyDown={event => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                  event.preventDefault();
                  const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]!;
                  changeTab(next);
                  document.getElementById(`workbench-tab-${next}`)?.focus();
                }} onClick={() => changeTab(item)}><Icon /><span>{item}</span></button>;
              })}
            </div>
            <div className={styles.tools}>
              {tab === 'Preview' && <>
                <IconButton label="Refresh preview" onClick={() => afterVisualEdit(() => { setFrameEpoch(frameEpoch + 1); clearSelection(); })}><RotateCw /></IconButton>
                <select className={styles.routePicker} aria-label="Preview route" value={screen} onChange={event => navigate(event.target.value as Screen)}>{screens.map(key => <option key={key} value={key}>{key === 'home' ? '/overview' : key === 'guide' ? '/trail' : screenName(key)}</option>)}</select>
                {!files['src/App.tsx'] && !readOnly && runState === 'idle' && (
                  <ArcButton variant="secondary" size="sm" className={styles.button} title="Create a React + Tailwind v4 + shadcn/ui screen" onClick={() => void openOrCreateReactScreen()}>
                    <Plus size={13} /> <span>React + UI</span>
                  </ArcButton>
                )}
                <ViewportPicker current={nextDevice} label="Preview device" placement="below" onChange={setDevice} />
              </>}
              {tab === 'Preview' && !collapsed && panel === 'Visual Edit' && (
                <IconButton label={previewLayersOpen ? 'Hide layers' : 'Show layers'} active={previewLayersOpen} onClick={() => setPreviewLayersOpen(v => !v)}><Layers /></IconButton>
              )}
            </div>
          </div>

          <div id="workbench-content" role="tabpanel" aria-labelledby={`workbench-tab-${tab}`} className={styles.content}>
            {tab === 'Preview' && <div className={styles.previewShell}>
              {!collapsed && panel === 'Visual Edit' && previewLayersOpen && (
                <aside className={styles.previewLayers} aria-label="Preview layers">
                  <div className={styles.previewLayersHead}>
                    <span>Layers</span>
                    <IconButton label="Hide layers" onClick={() => setPreviewLayersOpen(false)}><X size={13} /></IconButton>
                  </div>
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
                </aside>
              )}
              <div className={styles.previewArea} data-fixed={fixedViewport || undefined} tabIndex={fixedViewport ? 0 : undefined} role={fixedViewport ? 'region' : undefined} aria-label={fixedViewport ? 'Preview viewport' : undefined}>
              <div className={styles.previewFrame} style={fixedViewport ? { width: nextDevice.w, height: nextDevice.h } : undefined}>
                {isReactScreen ? (
                  <ReactTailwindPreviewFrame
                    key={`${currentFile}-${frameEpoch}`}
                    ref={reactPreviewRef}
                    entryFile={currentFile === 'src/App.tsx' && files['src/main.tsx'] ? 'src/main.tsx' : currentFile}
                    sourceFilePath={currentFile}
                    source={files[currentFile] ?? ''}
                    files={files}
                    globalCss={files['src/globals.css']}
                    tree={reactJsxTree}
                    selectedOid={selection?.id ?? null}
                    hoverOid={reactHoverOid}
                    altPressed={reactAltPressed}
                    isolated={false}
                    editEnabled={!collapsed && (panel === 'Visual Edit' || pickingForChat)}
                    title={`Preview · ${screenName(screen)}`}
                    onSelectOid={oid => {
                      if (pickingForChat && oid) {
                        const target = jsxNodeToManualEditTarget(files[currentFile] ?? '', oid);
                        if (target) addMention(screen, target, true);
                        return;
                      }
                      handleReactSelectOid(oid);
                    }}
                    onHoverOid={setReactHoverOid}
                    onAltChange={setReactAltPressed}
                    onComputedSummary={setReactComputedSummary}
                    onPatchCommands={(cmds) => void handleReactPatchCommands(cmds)}
                  />
                ) : (
                <>
                <iframe key={frameEpoch} ref={iframeRef} title={`Preview · ${screenName(screen)}`} sandbox={cloud ? "allow-same-origin" : "allow-same-origin allow-forms"} srcDoc={doc} onLoad={attachPreview} data-panel={collapsed ? 'Agent' : pickingForChat ? 'Pick for chat' : panel} />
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
                      const x = event.clientX - rect.left;
                      const y = event.clientY - rect.top;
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
                        event.clientX - rect.left,
                        event.clientY - rect.top,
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
                {!collapsed && pickingForChat && !(cloud && isReactScreen) && <button type="button" className={styles.previewPicker} aria-label="Pick an element in preview"
                  onClick={event => {
                    const frame = getActivePreviewIframe();
                    if (!frame) return;
                    const rect = frame.getBoundingClientRect();
                    const x = event.detail ? event.clientX - rect.left : rect.width / 2;
                    const y = event.detail ? event.clientY - rect.top : rect.height / 2;
                    pickAt(frame, screen, x, y, event.shiftKey);
                  }}
                  onPointerMove={event => {
                    const frame = getActivePreviewIframe();
                    const doc = frame?.contentDocument;
                    if (!frame || !doc) return;
                    const rect = frame.getBoundingClientRect();
                    const target = doc.elementFromPoint(event.clientX - rect.left, event.clientY - rect.top);
                    highlightWorkbenchTarget(frame, target && target !== doc.body && doc.body.contains(target) ? target : null, 'hover');
                  }}
                  onPointerLeave={() => {
                    const frame = getActivePreviewIframe();
                    if (frame) highlightWorkbenchTarget(frame, null, 'hover');
                  }} />}
                {!pickingForChat && (collapsed || panel !== 'Visual Edit') && (
                  <AnnotationCanvasOverlay
                    key={`${currentFile}-${device}-${frameEpoch}`}
                    active={previewAnnotating}
                    onActivate={startAnnotating}
                    getIframe={getActivePreviewIframe}
                    canSelectText={!(cloud && isReactScreen)}
                    filePath={currentFile}
                    source={files[currentFile] ?? ''}
                    scrollTop={scrollTop}
                    annotations={annotations}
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
                    onSendToAI={(item) => void dispatchAnnotationsToAI([item])}
                    onClose={() => setPreviewAnnotationMode(false)}
                  />
                )}
              </div>
              </div>
            </div>}

            {source && flowOpened && <UserFlowWorkspace active={tab === 'User Flow'} projectId={projectKey} files={source.catalog} screens={flowScreens}
              renderThumbnail={renderFlowScreen} openScreen={openFlowScreen} />}
            <div className={styles.boardHost} hidden={tab !== 'Screens'}>
              <ScreensBoard isolated={false} onStorageError={reportStorageError} active={tab === 'Screens'} files={files} screens={screens} projectKey={projectKey} groupName={source ? projectTitle : 'Field guide'} baseHref={source?.previewBase} revision={revisionId} screen={screen} onSelect={navigate} onPreview={key => {
                navigate(key);
                setTab('Preview');
              }} annotationRequest={annotationRequest}
                visualEdit={tab === 'Screens' && panel === 'Visual Edit' && !collapsed}
                onVisualTool={enabled => openPanel(enabled ? 'Visual Edit' : 'Agent')}
                onVisualToolExit={action => afterVisualEdit(() => { showPanel('Agent'); action(); })}
                onVisualPick={pickAt}
                onVisualHover={(frame, x, y) => {
                  const doc = frame.contentDocument;
                  const el = doc?.elementFromPoint(x, y);
                  highlightWorkbenchTarget(frame, el && doc?.body.contains(el) && el !== doc.body ? el : null, 'hover');
                }}
                onOpenAnnotations={() => openPanel('Annotations')}
                annotationOutputDetail={annotationOutputDetail}
                annotations={annotations}
                activeAnnotationId={activeAnnotationId}
                onSelectAnnotation={setActiveAnnotationId}
                onCreateAnnotation={createAnnotation} />
            </div>

            {!source && tab === 'User Flow' && <UserFlow files={files} onOpen={key => {
              setCurrentScreen(key);
              setTab('Preview');
              showPanel('Visual Edit');
            }} />}

            {tab === 'Code' && <div className={styles.code}>
              <aside className={styles.fileTree}><b>Files</b>{(Object.keys(files) as FileName[]).map(key => <button key={key} aria-current={key === codeFile} onClick={() => setCodeFile(key)}><FileCode size={15} />{key}{codeDrafts[key] !== undefined && <i />}</button>)}</aside>
              <div className={styles.codeEditor}><div className={styles.codeHeader}><span>{codeFile}</span><button className={styles.button} disabled={readOnly || runState !== 'idle' || codeDrafts[codeFile] === undefined} onClick={async () => {
                if (!(await commit({ ...files, [codeFile]: codeValue }, `Edited ${codeFile}`))) return;
                setCodeDrafts(previous => {
                  if (previous[codeFile] !== codeValue) return previous;
                  const next = { ...previous };
                  delete next[codeFile];
                  return next;
                });
                setNotice('Code saved');
              }}>Save</button></div>
                <textarea aria-label={`Source for ${codeFile}`} spellCheck={false} readOnly={readOnly || runState !== 'idle'} value={codeValue} onChange={event => setCodeDrafts({ ...codeDrafts, [codeFile]: event.target.value })} />
              </div>
            </div>}
          </div>
        </section>

        {!collapsed && <aside className={styles.panel} aria-label="Right panel" data-picking={pickingForChat}>
          <div className={styles.panelTabs} role="tablist" aria-label="Right panel views">
            {panelTabs.map(({ id, title, icon: Icon }, index) => {
              const count = title === 'Annotations' ? openAnnotationsCount : 0;
              return (
                <button
                  key={id}
                  id={`${panelId}-${id}-tab`}
                  type="button"
                  role="tab"
                  aria-selected={panel === title}
                  aria-controls={`${panelId}-${id}`}
                  aria-description={count > 0 ? `${count} unresolved ${count === 1 ? 'annotation' : 'annotations'}` : undefined}
                  tabIndex={panel === title ? 0 : -1}
                  onClick={event => openPanel(title, event.currentTarget)}
                  onKeyDown={event => {
                    // Keep focus movement separate from the switch that can prompt for unsaved edits.
                    const last = panelTabs.length - 1;
                    let next: number;
                    switch (event.key) {
                      case 'ArrowLeft': next = index === 0 ? last : index - 1; break;
                      case 'ArrowRight': next = index === last ? 0 : index + 1; break;
                      case 'Home': next = 0; break;
                      case 'End': next = last; break;
                      default: return;
                    }
                    event.preventDefault();
                    document.getElementById(`${panelId}-${panelTabs[next]!.id}-tab`)?.focus();
                  }}
                >
                  <Icon aria-hidden="true" />
                  <span>{title}</span>
                  {count > 0 && <span className={styles.annotationBadge} aria-hidden="true">{count > 99 ? '99+' : count}</span>}
                </button>
              );
            })}
          </div>

          <div id={`${panelId}-agent`} role="tabpanel" aria-labelledby={`${panelId}-agent-tab`} hidden={panel !== 'Agent'} tabIndex={0} className={styles.panelBody}>
            {panel === 'Agent' && (
              <div className={styles.conversation} ref={conversationRef}>
                {!source && <>
                  <div className={styles.userMessage}>Design a field guide for alpine trails. Give it a quiet editorial style and a page for the first trail.</div>
                  <div className={styles.agentMessage}><span className={styles.agentGlyph}>✦</span><div><b>Studio Agent</b><p>Atlas is ready. Open the guide to try the flow, or select an element to make a change.</p></div></div>
                </>}
                <button className={styles.artifact} onClick={() => { viewRevision(1); navigate(startScreen); changeTab('Preview'); }}><span className={styles.artifactThumbnail}>{source ? <Layers size={18} /> : <img src="/workbench-demo/atlas-mountains.jpg" alt="" />}</span><span><strong>{projectTitle}</strong><small>v1 · {screens.length} {screens.length === 1 ? 'screen' : 'screens'}</small></span><ArrowUpRight /></button>
                {turns.map(turn => <div key={turn.id} className={styles.turn}><div className={styles.userMessage}>{turn.message}
                  {(turn.mentions.length > 0 || turn.context.length > 0 || turn.options.files.length > 0 || turn.options.skill || turn.options.model.id || turn.options.mode !== 'Build') &&
                    <div className={styles.turnContext}>
                      {turn.mentions.map(mention => <span key={mention.file + ':' + mention.id}>@{mention.file} · {mention.tag}</span>)}
                      {turn.context.map(item => <span key={item}>{item}</span>)}
                      {turn.options.files.map((file, index) => <span key={index}>{file.name}</span>)}
                      {turn.options.skill && <span>/{turn.options.skill.displayName?.en || turn.options.skill.name}</span>}
                      {turn.options.model.id && <span>{turn.options.model.label}</span>}
                      {turn.options.mode !== 'Build' && <span>{turn.options.mode}</span>}
                    </div>}
                </div><div className={styles.agentMessage}><span className={styles.agentGlyph}>{activeTurnId === turn.id || !turn.response ? <ProtoLoader size={14} decorative /> : '✦'}</span><div><b>{workbenchAgents[turn.options.agentId ?? defaultWorkbenchAgent]}</b><p aria-live="polite">{turn.response || "Working…"}</p>{turn.revision && <button className={styles.button} onClick={() => { viewRevision(turn.revision!); changeTab('Preview'); }}>Open v{turn.revision} <ArrowRight size={14} /></button>}</div></div></div>)}
              </div>
            )}

            {panel === 'Agent' && <AgentComposer
              inputRef={promptRef} value={prompt} onChange={setPrompt} onSubmit={submitPrompt}
              mentions={mentions} onRemoveMention={removeMention}
              cloud={Boolean(cloud)} choice={modelChoice} agents={agents} onChoiceChange={changeModel} renderConnection={renderAgentConnection}
              ready={agentConnection === 'ready'} runState={runState} onStop={() => pendingRun.current?.cancel.abort()}
              picking={pickingForChat} onPick={toggleChatPicker} readOnly={readOnly}
              context={context} onRemoveContext={item => setContext(current => current.filter(entry => entry !== item))}
              onComment={startAnnotating}
            />}
          </div>

          <div id={`${panelId}-visual-edit`} role="tabpanel" aria-labelledby={`${panelId}-visual-edit-tab`} hidden={panel !== 'Visual Edit'} tabIndex={0} className={styles.panelBody} data-visual-edit>
            {panel === 'Visual Edit' && <VisualEditPanel onEditableTarget={setEditableTarget} onAnnotateTarget={annotateVisualTarget} source={files[screenFile(screen)] ?? ''} fileName={screenFile(screen)}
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

          <div id={`${panelId}-annotations`} role="tabpanel" aria-labelledby={`${panelId}-annotations-tab`} hidden={panel !== 'Annotations'} tabIndex={0} className={styles.panelBody}>
            {panel === 'Annotations' && (
              <AnnotationsPanel
                annotations={annotations}
                activeId={activeAnnotationId}
                outputDetail={annotationOutputDetail}
                recentlyUpdatedFiles={recentlyUpdatedFiles}
                onSelect={(item) => {
                  const targetScreen = screens.find((candidate) => screenFile(candidate) === item.target.filePath);
                  if (!targetScreen) return;
                  if (targetScreen !== screen) navigate(targetScreen);
                  if (tab !== 'Preview') changeTab('Preview');
                  if (tab !== 'Preview' || !previewAnnotating) setPreviewAnnotationMode(true);
                  setActiveAnnotationId(item.id);
                }}
                onUpdateStatus={updateAnnotationStatus}
                onDelete={deleteAnnotation}
                onSendSingleToAI={(item) => void dispatchAnnotationsToAI([item])}
                onSendBatchToAI={(items) => void dispatchAnnotationsToAI(items)}
                onResolveMatchingFiles={resolveMatchingAnnotationFiles}
              />
            )}
          </div>
        </aside>}
      </div>
      <div className={styles.notice} role="status">{notice}</div>
    </main>
  );
}
