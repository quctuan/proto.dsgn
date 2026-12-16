import { FlowOverview } from './FlowOverview';
import { arrange, journey, route, stateOf } from './journey';
import { reviewSources } from './source-review';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { ArrowClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { useEffect, useMemo, useRef, useState, createContext, useContext } from 'react';
import {
  Background, Handle, MarkerType, Position, ReactFlow,
  type Connection, type EdgeProps, type Node, type NodeChange, type NodeProps, type NodePositionChange, type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ArrowUpRightIcon as ArrowUpRight } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { CornersOutIcon as ScanLine } from '@phosphor-icons/react/dist/ssr/CornersOut';
import { GitBranchIcon as GitBranch } from '@phosphor-icons/react/dist/ssr/GitBranch';
import { MinusIcon as Minus } from '@phosphor-icons/react/dist/ssr/Minus';
import { StackIcon as Layers } from '@phosphor-icons/react/dist/ssr/Stack';
import { PlusIcon as Plus } from '@phosphor-icons/react/dist/ssr/Plus';
import { SparkleIcon as Sparkles } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { TrashIcon as Trash2 } from '@phosphor-icons/react/dist/ssr/Trash';
import { isWorkbenchPageDocument, type WorkspaceCollabContext } from '@open-design/contracts';
import { atlasScreens, screenFile, screenName } from '../../app/_workbench/fixture';
import { useWorkbenchPageDraft } from '../../app/_workbench/use-workbench-pages';
import type { PageContentFence, WorkbenchPageDocumentBinding } from '../../app/_workbench/workbench-pages-client';
import type { ProjectFile } from '../types';
import { fetchProjectFileText, writeProjectTextFileDetailed } from '../providers/registry';
import { emptyFlow, flowChanges, proposeFlow, readUserFlow, USER_FLOW_FILE, type FlowBranch, type FlowScreen, type FlowStep, type UserFlow } from './model';
import styles from './user-flow.module.css';

interface Props {
  active: boolean;
  projectId: string;
  files: ProjectFile[];
  browserStorageKey?: string;
  renderThumbnail: (screen: FlowScreen) => string;
  renderAsyncThumbnail?: (screen: FlowScreen) => Promise<string | undefined>;
  screens: FlowScreen[];
  workspaceContext?: WorkspaceCollabContext | null;
  openScreen: (id: string) => void;
  pageAdapter?: UserFlowPageAdapter;
}

export interface UserFlowPageAdapter extends WorkbenchPageDocumentBinding {
  sourceFiles: Readonly<Record<string, string>>;
  openAgent?: () => void;
  analyze?: (spec: string) => void;
}

function readPageFlow(projectId: string, raw: string, screens: FlowScreen[]): UserFlow {
  if (projectId === 'atlas') {
    const graph: unknown = JSON.parse(raw);
    if (isWorkbenchPageDocument(graph) && isWorkbenchPageDocument(graph.positions)
      && Array.isArray(graph.decisions) && Array.isArray(graph.links)) {
      const { positions, decisions, links } = graph;
      const steps = atlasScreens.map((key, index) => {
        const file = screenFile(key);
        const screenId = screens.find(screen => screen.id === file || screen.id === key)?.id ?? file;
        return { id: key, kind: 'screen', label: screenName(key), hint: file, screenId, candidates: [screenId],
          position: positions[key] ?? { x: index * 545, y: 0 } };
      });
      const decisionSteps = decisions.map(decision => {
        if (!isWorkbenchPageDocument(decision)) throw new Error('Invalid Atlas flow.');
        return { ...decision, kind: 'business', hint: '', screenId: null, candidates: [] };
      });
      return readUserFlow(JSON.stringify({ ...emptyFlow, steps: [...steps, ...decisionSteps], branches: links }));
    }
  }
  return readUserFlow(raw);
}

type StepNode = Node<{ step: FlowStep; options: FlowBranch[]; decision: boolean; folded: Set<string>; toggle: (id: string) => void }, 'step'>;
const thumbnailWidth = 218;
const thumbnailHeight = 128;
const ScreenContext = createContext<{
  screens: FlowScreen[];
  openScreen: Props['openScreen'];
  renderThumbnail: Props['renderThumbnail'];
  renderAsyncThumbnail?: Props['renderAsyncThumbnail'];
} | null>(null);

function resolveStepScreen(step: FlowStep, screens: readonly FlowScreen[]): FlowScreen | undefined {
  return screens.find(item => item.id === step.screenId)
    ?? (step.kind === 'screen' ? screens.find(item => item.id === step.id) : undefined);
}

function ScreenThumbnail({ screen, large = false }: { screen: FlowScreen; large?: boolean }) {
  const { openScreen, renderThumbnail, renderAsyncThumbnail } = useContext(ScreenContext)!;
  const syncHtml = useMemo(() => renderThumbnail(screen), [renderThumbnail, screen]);
  const [asyncHtml, setAsyncHtml] = useState<string | null>(null);
  useEffect(() => {
    if (syncHtml || !renderAsyncThumbnail) {
      setAsyncHtml(null);
      return;
    }
    let active = true;
    setAsyncHtml(null);
    void renderAsyncThumbnail(screen).then(doc => {
      if (active) setAsyncHtml(doc ?? '');
    });
    return () => { active = false; };
  }, [syncHtml, renderAsyncThumbnail, screen]);
  const html = syncHtml || asyncHtml;
  const isScripted = !syncHtml && Boolean(asyncHtml);
  const [size, setSize] = useState({ width: thumbnailWidth, height: thumbnailHeight });
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!large || !frame.current) return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setSize(entry.contentRect); });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [large]);
  const scale = Math.min(size.width / screen.width, size.height / screen.height);
  return <div ref={frame} className={styles.thumbnail}>
    {html ? <iframe
      title={`${screen.label} thumbnail`} srcDoc={html} sandbox={isScripted ? 'allow-scripts' : ''} referrerPolicy="no-referrer" tabIndex={-1} aria-hidden="true"
      style={{ width: screen.width, height: screen.height, transform: `scale(${scale})` }}
    /> : asyncHtml === null && !syncHtml && renderAsyncThumbnail ? <span>Loading preview…</span> : <span>Thumbnail unavailable</span>}
    <button type="button" className={`${styles.openScreen} nodrag nopan`} aria-label={`Open ${screen.label} in Preview`} onClick={event => {
      event.stopPropagation();
      openScreen(screen.id);
    }}><ArrowUpRight size={16} aria-hidden="true" /></button>
  </div>;
}

function StepCard({ data: { step, options, decision, folded, toggle }, selected }: NodeProps<StepNode>) {
  const { screens } = useContext(ScreenContext)!;
  const screen = resolveStepScreen(step, screens);
  const subtitle = step.kind === 'business'
    ? 'Decision & routing'
    : screen
      ? 'Interactive screen'
      : step.candidates.length > 1
        ? 'Select matching screen'
        : 'Unlinked screen';
  const state = stateOf(step.label) || (decision ? 'Decision' : '');
  const StateIcon = state === 'Error' ? WarningCircleIcon : state === 'Success' ? CheckCircleIcon
    : state === 'Retry' ? ArrowClockwiseIcon : decision || step.kind === 'business' ? GitBranch : Layers;
  const footerStatus = step.kind === 'business'
    ? 'Status: Logic branch'
    : screen
      ? `Status: Ready · ${screen.width}×${screen.height}`
      : 'Status: Needs design';
  return (
    <article className={styles.step} data-selected={selected} data-kind={step.kind} data-state={state}>
      <Handle type="target" position={Position.Left} />
      <header className={`${styles.stepHeader} flow-step-drag`}>
        <div className={styles.stepTitleRow}>
          <StateIcon size={15} aria-hidden="true" />
          <strong>{step.label}</strong>
        </div>
        <small data-status={!screen && step.kind === 'screen' ? 'missing' : undefined}>{state && state + ' · '}{subtitle}</small>
      </header>
      <div className={styles.stepContent}>
        {screen ? (
          <ScreenThumbnail screen={screen} />
        ) : (
          <p className={styles.stepDescription}>
            {step.hint && step.hint !== step.label ? step.hint : step.kind === 'business' ? 'Route user based on state or condition' : 'Connect this step to a prototype screen'}
          </p>
        )}
      </div>
      <footer className={styles.stepFooter}>
        <span>{options.length ? null : footerStatus}</span>
        {options.map(edge => <button type="button" className="nodrag nopan" key={edge.id}
          aria-expanded={!folded.has(edge.id)} title={edge.label} onClick={event => { event.stopPropagation(); toggle(edge.id); }}>
          {folded.has(edge.id) ? <Plus size={12} /> : <Minus size={12} />}<span>{edge.label || 'Branch'}</span>
        </button>)}
      </footer>
      <Handle type="source" position={Position.Right} />
    </article>
  );
}

function FlowCanvasEdge({
  id, data, markerEnd,
  sourceX,
  sourceY,
  targetX,
  targetY,
  label,
  selected,
}: EdgeProps) {
  const labelText = typeof label === 'string' && label.trim() ? label.trim() : 'Continue';
  const { boxes, lane, secondary, state, inferred } = data as {
    boxes: import('./journey').Box[]; lane: number; secondary: boolean; state: string; inferred: boolean;
  };
  const { path: edgePath, x: labelX, y: labelY } = route(sourceX, sourceY, targetX, targetY, boxes, lane);
  const displayLabel = labelText.length > 22 ? `${labelText.slice(0, 21)}…` : labelText;
  const pillWidth = Math.min(156, Math.max(46, displayLabel.length * 6.4 + 18));

  return (
    <g data-state={state} className={styles.canvasEdge} data-selected={selected || undefined} data-secondary={secondary || undefined}>
      <path
        id={id}
        d={edgePath}
        fill="none"
        className={styles.edgeHit}
      />
      <path
        d={edgePath}
        fill="none"
        markerEnd={markerEnd} className={styles.edgePath}
        strokeDasharray={secondary ? '5 5' : undefined}
      />
      {!secondary && (
        <circle r="3" className={styles.edgeDot}>
          <animateMotion dur="2.6s" repeatCount="indefinite" path={edgePath} />
        </circle>
      )}
      {displayLabel && (
        <g transform={`translate(${labelX}, ${labelY})`}>
          <title>{labelText}</title>
          {inferred && <text y={-17} textAnchor="middle" className={styles.edgeLabelText}>Needs review</text>}
          <rect
            x={-pillWidth / 2}
            y={-11}
            width={pillWidth}
            height={22}
            rx={6}
            className={styles.edgeLabelBg}
          />
          <text textAnchor="middle" dominantBaseline="central" className={styles.edgeLabelText}>
            {displayLabel}
          </text>
        </g>
      )}
    </g>
  );
}

const nodeTypes = { step: StepCard };
const edgeTypes = { canvas: FlowCanvasEdge };

function autoFlowFromScreens(screens: FlowScreen[]): UserFlow {
  const steps: FlowStep[] = screens.map((screen, index) => ({
    id: `screen-${index + 1}`,
    label: screen.label || `Screen ${index + 1}`,
    hint: screen.id,
    kind: 'screen',
    screenId: screen.id,
    candidates: [screen.id],
    position: { x: index * 360, y: 0 },
  }));
  const branches: FlowBranch[] = steps.slice(1).map((step, index) => ({
    id: `${steps[index]!.id}:${step.id}:0`,
    source: steps[index]!.id,
    target: step.id,
    label: '',
  }));
  return { ...emptyFlow, steps, branches };
}

export function UserFlowWorkspace(props: Props) {
  return <UserFlowWorkspaceContent key={props.pageAdapter?.scopeKey} {...props} />;
}

function UserFlowWorkspaceContent({ active, projectId, files, browserStorageKey, renderThumbnail, renderAsyncThumbnail, screens, workspaceContext, openScreen, pageAdapter }: Props) {
  const [flow, setFlow] = useState<UserFlow>(emptyFlow);
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [measurements, setMeasurements] = useState<Record<string, StepNode['measured']>>({});
  const [selection, setSelection] = useState<{ type: 'step' | 'branch'; id: string }>();
  const [spec, setSpec] = useState('');
  const [specFile, setSpecFile] = useState('');
  const [loadingSpec, setLoadingSpec] = useState(false);
  const [specError, setSpecError] = useState('');
  const [folded, setFolded] = useState(new Set<string>());
  const [inspect, setInspect] = useState<FlowScreen>();
  const [scan, setScan] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const preview = useRef<HTMLDialogElement>(null);
  const [excluded, setExcluded] = useState(new Set<string>());
  const [proposal, setProposal] = useState<UserFlow>();
  const [nextTarget, setNextTarget] = useState('');
  const [nextLabel, setNextLabel] = useState('');
  const baseline = useRef<string>();
  const pageBase = useRef<PageContentFence>();
  const lastPageWrite = useRef<{ from: string; to: string }>();
  const writeInProgress = useRef(false);
  const editCount = useRef(0);
  const specRequest = useRef(0);
  const specDialog = useRef<HTMLDialogElement>(null);
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const storedFile = files.some(file => file.name === USER_FLOW_FILE);
  const [unreadableFlow, setUnreadableFlow] = useState(false);
  const [canvasVersion, setCanvasVersion] = useState(0);
  const [zoomLevel, setZoomLevel] = useState(1);
  const flowInstance = useRef<ReactFlowInstance<StepNode> | null>(null);
  const viewportControlUsed = useRef(false);
  const readOnly = pageAdapter !== undefined && (!pageAdapter.save || !pageAdapter.base);
  const context = useMemo(() => ({ screens, openScreen, renderThumbnail, renderAsyncThumbnail }), [screens, openScreen, renderThumbnail, renderAsyncThumbnail]);
  const selectedStep = selection?.type === 'step' ? flow.steps.find(step => step.id === selection.id) : undefined;
  const selectedBranch = selection?.type === 'branch' ? flow.branches.find(branch => branch.id === selection.id) : undefined;
  const changes = useMemo(() => proposal ? flowChanges(flow, {
    ...proposal, branches: proposal.branches.filter(edge => !excluded.has(edge.id)),
  }) : [], [flow, proposal, excluded]);

  useEffect(() => {
    if (pageAdapter || !active || ready) return;
    const abort = new AbortController();
    async function load() {
      try {
        const raw = browserStorageKey ? localStorage.getItem(browserStorageKey) : storedFile
          ? await fetchProjectFileText(projectId, USER_FLOW_FILE, { cache: 'no-store', signal: abort.signal, workspaceContext })
          : null;
        if (abort.signal.aborted) return;
        if (raw === null && storedFile) throw new Error('Missing flow.');
        if (raw !== null) {
          const saved = readUserFlow(raw);
          baseline.current = raw;
          setFlow(saved);
        }
      } catch {
        setUnreadableFlow(true);
        setError('Could not read the saved flow. Reload the project to retry.');
      } finally {
        if (!abort.signal.aborted) setReady(true);
      }
    }
    void load();
    return () => abort.abort();
  }, [active, browserStorageKey, projectId, ready, storedFile, workspaceContext, pageAdapter]);

  function pageSource(adapter: UserFlowPageAdapter) {
    if (adapter.document !== null) return JSON.stringify(adapter.document, null, 2) + '\n';
    return Object.hasOwn(adapter.sourceFiles, USER_FLOW_FILE) ? adapter.sourceFiles[USER_FLOW_FILE] : undefined;
  }

  function hydratePageFlow(raw: string | undefined) {
    setFolded(new Set());
    baseline.current = raw;
    viewportControlUsed.current = false;
    setNotice('');
    setSelection(undefined);
    setMeasurements({});
    setCanvasVersion(value => value + 1);
    try {
      setFlow(raw === undefined ? emptyFlow : readPageFlow(projectId, raw, screens));
      setUnreadableFlow(false);
      setError('');
    } catch {
      setFlow(emptyFlow);
      setUnreadableFlow(true);
      setError('Could not read the saved flow. Reload the Page to retry.');
    }
    setReady(true);
  }

  useEffect(() => {
    if (!pageAdapter || dirty || saving) return;
    const incoming = pageAdapter.base;
    const ownWrite = lastPageWrite.current;
    if (incoming && incoming.pageVersion === ownWrite?.from) return;
    pageBase.current = incoming;
    if (incoming && incoming.pageVersion === ownWrite?.to) {
      lastPageWrite.current = undefined;
      return;
    }
    const raw = pageSource(pageAdapter);
    if (ready && raw === baseline.current) return;
    hydratePageFlow(raw);
  }, [pageAdapter, dirty, saving, ready]);

  function edit(change: (previous: UserFlow) => UserFlow) {
    if (readOnly) return;
    editCount.current++;
    setFlow(previous => change(previous.steps.length > 0 ? previous : effectiveFlow));
    setDirty(true);
    setNotice('');
  }

  function moveNodes(changes: NodeChange<StepNode>[]) {
    for (const change of changes) {
      if (change.type === 'select' && change.selected && selectedStep?.id !== change.id) select('step', change.id);
    }
    const resized = changes.filter(change => change.type === 'dimensions' && change.dimensions !== undefined);
    if (resized.length) setMeasurements(previous => {
      const next = { ...previous };
      for (const change of resized) {
        if (change.type === 'dimensions' && change.dimensions) next[change.id] = change.dimensions;
      }
      return next;
    });
    const moved = changes.filter((change): change is NodePositionChange => change.type === 'position' && change.position !== undefined);
    if (!moved.length) return;
    edit(previous => ({ ...previous, steps: previous.steps.map(step => {
      const position = moved.find(change => change.id === step.id)?.position;
      return position ? { ...step, position } : step;
    }) }));
  }

  function select(type: 'step' | 'branch', id: string) {
    setSelection({ type, id });
    setNextTarget('');
    setNextLabel('');
  }

  function addBranch(source: string, target: string, label = 'Continue') {
    if (!source || !target || source === target || flow.branches.some(edge => edge.source === source && edge.target === target)) return;
    if (flow.branches.length >= 240) { setError('This flow has reached the 240 connection limit.'); return; }
    const branch = { id: `manual:${crypto.randomUUID()}`, source, target, label, manual: true };
    edit(previous => ({ ...previous, branches: [...previous.branches, branch] }));
    select('branch', branch.id);
  }

  function removeBranch(branch: FlowBranch) {
    edit(previous => ({
      ...previous,
      branches: previous.branches.filter(edge => edge.id !== branch.id),
      removedBranches: branch.manual ? previous.removedBranches : [...previous.removedBranches, branch.id],
    }));
    setSelection(undefined);
  }

  function updateStep(id: string, transform: (step: FlowStep) => FlowStep) {
    edit(previous => ({ ...previous, steps: previous.steps.map(step => step.id === id ? transform(step) : step) }));
  }

  async function save() {
    if (writeInProgress.current || readOnly || unreadableFlow) return false;
    if (!dirty) return true;
    writeInProgress.current = true;
    setSaving(true);
    setError('');
    const savedEditCount = editCount.current;
    const serialized = JSON.stringify(flow, null, 2) + '\n';
    try {
      if (pageAdapter?.save && pageBase.current) {
        const base = pageBase.current;
        // The model is serialized to keep the existing document format.
        const receipt = await pageAdapter.save(JSON.parse(serialized), base);
        lastPageWrite.current = { from: base.pageVersion, to: receipt.pageVersion };
        pageBase.current = { pageId: receipt.pageId, pageVersion: receipt.pageVersion, baseRevisionId: receipt.headRevisionId };
      } else if (pageAdapter) throw new Error('Could not verify the Page version. Reload and try again.');
      else if (browserStorageKey) localStorage.setItem(browserStorageKey, serialized);
      else {
        const result = await writeProjectTextFileDetailed(projectId, USER_FLOW_FILE, serialized, {
          expectedContent: baseline.current,
          overwrite: baseline.current === undefined ? false : undefined,
          versionSource: 'manual',
        }, workspaceContext);
        if (!result.ok) throw new Error(result.message);
      }
      baseline.current = serialized;
      const saved = editCount.current === savedEditCount;
      setDirty(!saved);
      setNotice(pageAdapter ? 'Flow saved to this Page.' : 'Flow saved to this project.');
      return saved;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the flow.');
      return false;
    } finally {
      writeInProgress.current = false;
      setSaving(false);
    }
  }

  function discard() {
    if (!pageAdapter || writeInProgress.current) return false;
    pageBase.current = pageAdapter.base;
    lastPageWrite.current = undefined;
    setDirty(false);
    hydratePageFlow(pageSource(pageAdapter));
    return true;
  }

  useWorkbenchPageDraft(pageAdapter, { dirty, saving, save, discard });

  function apply(next: UserFlow) {
    setFolded(new Set());
    edit(previous => ({ ...next, viewport: previous.viewport }));
    requestAnimationFrame(() => void flowInstance.current?.fitView({ padding: .2, maxZoom: 1 }));
    setSelection(undefined);
    setProposal(undefined);
  }

  function generate() {
    try {
      const base = spec.trim() ? proposeFlow(spec, screens, flow) : flow;
      const review = scan && pageAdapter ? reviewSources(base, screens, pageAdapter.sourceFiles) : { flow: base, notes: [] };
      const next = review.flow;
      if (!next.steps.length) throw new Error('No linked screens found. Add a spec or use Agent for dynamic navigation.');
      setNotes([...review.notes, ...next.steps.filter(step => step.kind === 'screen' && !resolveStepScreen(step, screens))
        .map(step => step.label + (step.candidates.length > 1 ? ' · Choose a matching screen' : ' · Missing screen'))]);
      setSpecError('');
      specDialog.current?.close();
      if (flow.steps.length || scan || next.steps.some(step => step.kind === 'screen' && !resolveStepScreen(step, screens))) {
        setExcluded(new Set());
        setProposal(next);
        reviewDialog.current?.showModal();
      } else {
        apply(next);
        buttonRef.current?.focus();
      }
    } catch (cause) {
      setSpecError(cause instanceof Error ? cause.message : 'Could not generate this flow.');
    }
  }

  async function loadSpec(path: string) {
    setSpecFile(path);
    setSpecError('');
    const request = ++specRequest.current;
    setLoadingSpec(Boolean(path));
    if (!path) return;
    const source = pageAdapter ? Object.hasOwn(pageAdapter.sourceFiles, path) ? pageAdapter.sourceFiles[path] ?? null : null
      : await fetchProjectFileText(projectId, path, { cache: 'no-store', workspaceContext });
    if (request !== specRequest.current) return;
    setLoadingSpec(false);
    if (source === null) { setSpecError('Could not read this spec. You can paste it below.'); return; }
    setSpec(source);
  }

  const effectiveFlow = useMemo(() => {
    if (flow.steps.length > 0 || !ready || unreadableFlow || screens.length === 0) return flow;
    return autoFlowFromScreens(screens);
  }, [flow, ready, unreadableFlow, screens]);

  const effectiveSelectedStep = selection?.type === 'step'
    ? effectiveFlow.steps.find(step => step.id === selection.id)
    : undefined;
  const effectiveSelectedBranch = selection?.type === 'branch'
    ? effectiveFlow.branches.find(branch => branch.id === selection.id)
    : undefined;

  function addManualNode() {
    if (readOnly) return;
    const base = flow.steps.length > 0 ? flow : effectiveFlow;
    const count = base.steps.length + 1;
    const maxX = base.steps.reduce((acc, s) => Math.max(acc, s.position.x), -300);
    const id = `step-${crypto.randomUUID().slice(0, 8)}`;
    const nextStep: FlowStep = {
      id,
      label: `Step ${count}`,
      hint: 'Describe step behavior or link to a screen',
      kind: 'business',
      screenId: null,
      candidates: [],
      position: { x: maxX + 300, y: 0 },
    };
    edit(() => ({
      ...base,
      steps: [...base.steps, nextStep],
    }));
    setSelection({ type: 'step', id });
  }

  const graph = useMemo(() => journey(effectiveFlow, folded), [effectiveFlow, folded]);
  const nodes = useMemo<StepNode[]>(() => effectiveFlow.steps.filter(step => graph.visible.has(step.id)).map(step => {
    const exits = graph.exits.get(step.id) ?? [];
    return {
      id: step.id, type: 'step', data: { step, folded, decision: exits.length > 1,
        options: exits.length > 1 ? exits.filter(edge => !graph.primary.has(edge.id)) : [], toggle(id) {
          setSelection(undefined);
          setFolded(prior => {
            const next = new Set(prior);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
          });
        } }, position: step.position, dragHandle: '.flow-step-drag',
      selected: effectiveSelectedStep?.id === step.id, ariaLabel: step.label, measured: measurements[step.id],
    };
  }), [effectiveFlow.steps, graph, folded, effectiveSelectedStep?.id, measurements]);
  const boxes = useMemo(() => nodes.map(n => ({ ...n.position, width: n.measured?.width ?? 244, height: n.measured?.height ?? 250 })), [nodes]);
  const edges = useMemo(() => {
    const positions = new Map(nodes.map((n, i) => [n.id, boxes[i]!]));
    const lanes = new Map<string, number>();
    return graph.branches.map(branch => {
      const a = positions.get(branch.source)!, b = positions.get(branch.target)!;
      const key = a.x >= b.x ? 'return:' + (a.y + b.y) : [a.x, b.x, a.y + b.y].join(':');
      const lane = lanes.get(key) ?? 0;
      lanes.set(key, lane + 1);
      const path = route(a.x + a.width, a.y + a.height / 2, b.x, b.y + b.height / 2, boxes, lane).path;
      const state = stateOf(branch.label) || stateOf(nodes.find(node => node.id === branch.target)?.data.step.label ?? '');
      return { ...branch, type: 'canvas', selected: effectiveSelectedBranch?.id === branch.id,
        data: { boxes, lane, path, secondary: !graph.primary.has(branch.id), state, inferred: branch.inferred },
        interactionWidth: 22, markerEnd: { type: MarkerType.ArrowClosed, color: "var(--flow-edge)" },
        ariaLabel: branch.label };
    });
  }, [graph, boxes, nodes, effectiveSelectedBranch?.id]);
  function enlarge(step: FlowStep) {
    const screen = resolveStepScreen(step, screens);
    if (!screen) return;
    setInspect(screen);
    preview.current?.showModal();
  }
  function validConnection(connection: Pick<Connection, 'source' | 'target'>) {
    return connection.source !== connection.target && !effectiveFlow.branches.some(edge => edge.source === connection.source && edge.target === connection.target);
  }
  return <section id="workspace-user-flow" aria-label="User Flow" hidden={!active} className={styles.workspace} aria-busy={saving || !ready}>
    <header className={styles.toolbar}>
      <div className={styles.identity}><GitBranch size={19} aria-hidden="true" /><div><h2>User Flow</h2>{nodes.length > 0 && <span>{nodes.length} steps · {edges.length} connections</span>}</div></div>
      <div className={styles.toolbarActions}>
        {!readOnly && nodes.length > 1 && <button type="button" disabled={saving || unreadableFlow} onClick={() => {
          apply(arrange(effectiveFlow));
        }}>Auto layout</button>}
        {dirty && <span className={styles.unsaved}>Unsaved changes</span>}
        {pageAdapter && error && dirty && <button type="button" disabled={saving} onClick={discard}>Discard changes</button>}
        {!readOnly && <button ref={buttonRef} type="button" disabled={!ready || saving || unreadableFlow} onClick={() => {
          setSpec(flow.spec);
          setSpecFile('');
          setSpecError('');
          specDialog.current?.showModal();
        }}><Sparkles size={15} aria-hidden="true" />{nodes.length ? 'Regenerate' : 'Generate user flow'}</button>}
        {!readOnly && (nodes.length > 0 || dirty) && <button type="button" className={styles.primary} disabled={!dirty || saving || unreadableFlow} onClick={() => void save()}>{saving ? 'Saving…' : 'Save flow'}</button>}
      </div>
    </header>
    {(error || notice) && <p className={styles.status} role={error ? 'alert' : 'status'}>{error || notice}</p>}
    <div className={styles.body}>
      <div className={styles.canvas}>
        {active && nodes.length > 0 ? <ScreenContext.Provider value={context}>
          {!readOnly && (
            <button type="button" className={styles.addNodeButton} onClick={addManualNode}>
              <Plus size={14} aria-hidden="true" />
              <span>Add node</span>
            </button>
          )}
          <ReactFlow<StepNode>
            key={canvasVersion}
            nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} colorMode="dark"
            proOptions={{ hideAttribution: true }}
            onInit={(instance) => {
              flowInstance.current = instance;
              setZoomLevel(instance.getViewport().zoom);
            }}
            onMove={(_, viewport) => setZoomLevel(viewport.zoom)}
            onNodeDoubleClick={(_, node) => enlarge(node.data.step)}
            onNodesChange={moveNodes}
            onEdgesChange={changes => {
              for (const change of changes) {
                if (change.type === 'select' && change.selected && effectiveSelectedBranch?.id !== change.id) select('branch', change.id);
              }
            }}
            onPaneClick={() => setSelection(undefined)}
            onConnect={({ source, target }) => addBranch(source, target)} isValidConnection={validConnection}
            onDelete={({ edges: removed }) => { const branch = effectiveFlow.branches.find(edge => edge.id === removed[0]?.id); if (branch) removeBranch(branch); }}
            onBeforeDelete={async ({ nodes: removed }) => !readOnly && removed.length === 0}
            nodesDraggable={!readOnly} nodesConnectable={!readOnly}
            onMoveEnd={(event, viewport) => {
              setZoomLevel(viewport.zoom);
              const fromControl = viewportControlUsed.current;
              viewportControlUsed.current = false;
              if (pageAdapter && !event && !fromControl) return;
              if (flow.viewport?.x === viewport.x && flow.viewport?.y === viewport.y && flow.viewport?.zoom === viewport.zoom) return;
              edit(previous => ({ ...(previous.steps.length > 0 ? previous : effectiveFlow), viewport }));
            }}
            defaultViewport={flow.viewport} fitView={!flow.viewport} fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
            minZoom={0.1} maxZoom={2} multiSelectionKeyCode={null} onlyRenderVisibleElements
          >
            <FlowOverview boxes={boxes} paths={edges.map(edge => edge.data.path)} />
            <Background gap={22} size={1.3} color="var(--flow-grid)" />
          </ReactFlow>
          <div className={styles.zoom} role="group" aria-label="Zoom controls">
            <button
              type="button"
              className={styles.zoomTool}
              aria-label="Zoom out"
              title="Zoom out"
              disabled={zoomLevel <= 0.11}
              onClick={() => {
                viewportControlUsed.current = true;
                void flowInstance.current?.zoomOut();
              }}
            >
              <Minus size={15} aria-hidden="true" />
            </button>
            <details className={styles.zoomPicker}>
              <summary aria-label="Zoom options">{Math.round(zoomLevel * 100)}%</summary>
              <div className={styles.zoomMenu}>
                <button
                  type="button"
                  onClick={event => {
                    viewportControlUsed.current = true;
                    void flowInstance.current?.fitView({ padding: 0.2, maxZoom: 1 });
                    event.currentTarget.closest('details')?.removeAttribute('open');
                  }}
                >
                  Fit flow
                </button>
                <button
                  type="button"
                  onClick={event => {
                    viewportControlUsed.current = true;
                    void flowInstance.current?.zoomTo(1);
                    event.currentTarget.closest('details')?.removeAttribute('open');
                  }}
                >
                  100%
                </button>
              </div>
            </details>
            <button
              type="button"
              className={styles.zoomTool}
              aria-label="Zoom in"
              title="Zoom in"
              disabled={zoomLevel >= 1.99}
              onClick={() => {
                viewportControlUsed.current = true;
                void flowInstance.current?.zoomIn();
              }}
            >
              <Plus size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.zoomTool}
              aria-label="Fit flow"
              title="Fit flow"
              onClick={() => {
                viewportControlUsed.current = true;
                void flowInstance.current?.fitView({ padding: 0.2, maxZoom: 1 });
              }}
            >
              <ScanLine size={15} aria-hidden="true" />
            </button>
          </div>
        </ScreenContext.Provider> : ready && !unreadableFlow && <div className={styles.empty}>
          <GitBranch size={25} aria-hidden="true" />
          <h3>{pageAdapter ? 'No flow yet' : 'Build a flow from a spec'}</h3>
          {pageAdapter?.openAgent && <button type="button" onClick={pageAdapter.openAgent}>Open Agent</button>}
          {!pageAdapter && <p>Choose a project spec or paste its steps and decisions. Matched screens appear on the canvas.</p>}
        </div>}
      </div>
      {!readOnly && (effectiveSelectedStep || effectiveSelectedBranch) && <aside className={styles.inspector} aria-label="Flow properties">
        <div className={styles.inspectorTitle}><h3>{effectiveSelectedStep ? 'Step' : 'Connection'}</h3><button type="button" onClick={() => setSelection(undefined)}>Close</button></div>
        {effectiveSelectedStep && <div className={styles.fields}>
          {resolveStepScreen(effectiveSelectedStep, screens) && <button type="button" onClick={() => enlarge(effectiveSelectedStep)}>Enlarge screen</button>}
          <label>Step label<input key={effectiveSelectedStep.id} defaultValue={effectiveSelectedStep.label} maxLength={120} onBlur={event => {
            const label = event.currentTarget.value.trim() || effectiveSelectedStep.label;
            event.currentTarget.value = label;
            if (label !== effectiveSelectedStep.label) updateStep(effectiveSelectedStep.id, step => ({ ...step, label, manual: { ...step.manual, label: true } }));
          }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} /></label>
          {effectiveSelectedStep.kind === 'screen' && <label>Screen<select value={resolveStepScreen(effectiveSelectedStep, screens)?.id ?? ''} onChange={event => {
            const screenId = event.target.value || null;
            updateStep(effectiveSelectedStep.id, step => ({ ...step, screenId, manual: { ...step.manual, screen: true } }));
          }}>
            <option value="">{effectiveSelectedStep.candidates.length > 1 ? 'Choose a matching screen' : 'Needs design'}</option>
            {effectiveSelectedStep.candidates.length > 1 && <optgroup label="Suggested screens">{screens.filter(screen => effectiveSelectedStep.candidates.includes(screen.id)).map(screen => <option key={screen.id} value={screen.id}>{screen.label || screen.id}</option>)}</optgroup>}
            <optgroup label="Project screens">{screens.filter(screen => effectiveSelectedStep.candidates.length <= 1 || !effectiveSelectedStep.candidates.includes(screen.id)).map(screen => <option key={screen.id} value={screen.id}>{screen.label || screen.id}</option>)}</optgroup>
          </select></label>}
          <form key={effectiveSelectedStep.id} className={styles.fields} onSubmit={event => {
            event.preventDefault();
            addBranch(effectiveSelectedStep.id, nextTarget, nextLabel.trim() || 'Continue');
          }}>
            <label>Connect to<select value={nextTarget} onChange={event => setNextTarget(event.target.value)}><option value="">Choose a step</option>{effectiveFlow.steps.filter(step => validConnection({ source: effectiveSelectedStep.id, target: step.id })).map(step => <option key={step.id} value={step.id}>{step.label}</option>)}</select></label>
            {nextTarget && <label>Connection label<input value={nextLabel} maxLength={120} placeholder="Continue" onChange={event => setNextLabel(event.target.value)} /></label>}
            <button type="submit" disabled={!nextTarget}><Plus size={15} aria-hidden="true" /> Add connection</button>
          </form>
        </div>}
        {effectiveSelectedBranch && <div className={styles.fields}>
          {effectiveSelectedBranch.inferred && <button type="button" onClick={() => edit(previous => ({
            ...previous, branches: previous.branches.map(edge => edge.id === effectiveSelectedBranch.id
              ? { ...edge, inferred: false, manual: true } : edge),
          }))}>Confirm suggested connection</button>}
          <p>{effectiveFlow.steps.find(step => step.id === effectiveSelectedBranch.source)?.label} → {effectiveFlow.steps.find(step => step.id === effectiveSelectedBranch.target)?.label}</p>
          <label>Connection label<input key={effectiveSelectedBranch.id} defaultValue={effectiveSelectedBranch.label} maxLength={120} onBlur={event => {
            const label = event.currentTarget.value.trim() || effectiveSelectedBranch.label;
            event.currentTarget.value = label;
            if (label !== effectiveSelectedBranch.label) edit(previous => ({ ...previous, branches: previous.branches.map(edge => edge.id === effectiveSelectedBranch.id ? { ...edge, label, labelEdited: true } : edge) }));
          }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} /></label>
          <button type="button" className={styles.danger} onClick={() => removeBranch(effectiveSelectedBranch)}><Trash2 size={15} aria-hidden="true" /> Remove connection</button>
        </div>}
      </aside>}
    </div>
    <dialog ref={preview} className={styles.dialog + ' ' + styles.large} aria-label="Screen preview" onClose={() => setInspect(undefined)}>
      <div className={styles.inspectorTitle}><h3>{inspect?.label}</h3><button type="button" onClick={() => preview.current?.close()}>Close</button></div>
      {inspect && <ScreenContext.Provider value={context}><ScreenThumbnail screen={inspect} large /></ScreenContext.Provider>}
    </dialog>
    <dialog ref={specDialog} className={styles.dialog} aria-labelledby="user-flow-spec-title" onClose={() => {
      specRequest.current++;
      setLoadingSpec(false);
    }}>
      <form className={styles.fields} onSubmit={event => { event.preventDefault(); generate(); }}>
        <h3 id="user-flow-spec-title">Generate user flow</h3>
        <label>{pageAdapter ? 'Page spec' : 'Project spec'}<select value={specFile} onChange={event => void loadSpec(event.target.value)}><option value="">Paste a spec</option>{(pageAdapter
          ? Object.keys(pageAdapter.sourceFiles) : files.filter(file => file.type !== 'dir').map(file => file.name))
          .filter(name => /\.(?:md|txt)$/i.test(name)).map(name => <option key={name}>{name}</option>)}</select></label>
        <label>Spec<textarea autoFocus disabled={loadingSpec} value={spec} onChange={event => setSpec(event.target.value)} rows={10} maxLength={30000} placeholder={'## Checkout\nCheckout -> Order confirmed : Payment accepted\nCheckout -> Payment failed : Card declined'} aria-describedby="user-flow-spec-help" /></label>
        <p id="user-flow-spec-help">Use headings or a numbered list for steps. Write branches as <code>Step → Next step : Condition</code>. Use <code>Screen: path.html</code> for a specific state or <code>Type: business</code> for a step without UI.</p>
        {pageAdapter && <label className={styles.check}><input type="checkbox" checked={scan} onChange={event => setScan(event.target.checked)} />Check prototype links and missing destinations</label>}
        {pageAdapter?.analyze && <button type="button" disabled={loadingSpec || dirty} onClick={() => {
          specDialog.current?.close();
          pageAdapter.analyze?.(spec);
        }}>Analyze with Agent</button>}
        {specError && <p role="alert" className={styles.danger}>{specError}</p>}
        <div className={styles.dialogActions}><button type="button" onClick={() => specDialog.current?.close()}>Cancel</button><button className={styles.primary} disabled={loadingSpec || (!scan && !spec.trim())} type="submit">{loadingSpec ? 'Loading spec…' : 'Generate'}</button></div>
      </form>
    </dialog>
    <dialog ref={reviewDialog} className={styles.dialog} aria-labelledby="user-flow-review-title" onClose={() => { setProposal(undefined); buttonRef.current?.focus(); }}>
      <div className={styles.fields}>
        <h3 id="user-flow-review-title">Review flow changes</h3>
        {notes.length > 0 && <details open><summary>Needs review ({notes.length})</summary><ul className={styles.changes}>{notes.map((note, i) => <li key={i}>{note}</li>)}</ul></details>}
        {proposal?.branches.some(edge => edge.inferred) && <fieldset className={styles.suggestions}><legend>Suggested connections</legend>
          {proposal.branches.filter(edge => edge.inferred).map(edge => <label key={edge.id} className={styles.check}>
            <input type="checkbox" checked={!excluded.has(edge.id)} onChange={event => {
              const checked = event.target.checked;
              setExcluded(previous => {
                const next = new Set(previous);
                if (checked) next.delete(edge.id); else next.add(edge.id);
                return next;
              });
            }} />{proposal.steps.find(step => step.id === edge.source)?.label} → {proposal.steps.find(step => step.id === edge.target)?.label} · {edge.label}
          </label>)}
        </fieldset>}
        {changes.length ? <ul className={styles.changes}>{changes.map((change, index) => <li key={index}>{change}</li>)}</ul> : <p>No steps or connections changed. Apply to keep the updated spec.</p>}
        <div className={styles.dialogActions}><button type="button" onClick={() => reviewDialog.current?.close()}>Cancel</button><button type="button" className={styles.primary} onClick={() => {
          if (proposal) {
            const accepted = { ...proposal, branches: proposal.branches.filter(edge => !excluded.has(edge.id)).map(edge =>
              edge.inferred ? { id: edge.id, source: edge.source, target: edge.target, label: edge.label, manual: true } : edge) };
            apply(arrange(accepted, flow.steps));
          }
          reviewDialog.current?.close();
        }}>Apply changes</button></div>
      </div>
    </dialog>
  </section>;
}
