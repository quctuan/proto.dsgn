'use client';

import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  useReactFlow,
  useStore,
  type Edge,
  type Node,
  type NodeProps,
  type XYPosition,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ArrowUpRightIcon as ArrowUpRight } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { FileArrowDownIcon as FileInput } from '@phosphor-icons/react/dist/ssr/FileArrowDown';
import { GitBranchIcon as GitBranch } from '@phosphor-icons/react/dist/ssr/GitBranch';
import { CornersOutIcon as Maximize } from '@phosphor-icons/react/dist/ssr/CornersOut';
import { MinusIcon as Minus } from '@phosphor-icons/react/dist/ssr/Minus';
import { PlusIcon as Plus } from '@phosphor-icons/react/dist/ssr/Plus';
import { ArrowClockwiseIcon as RotateCw } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { useEffect, useMemo, useState } from 'react';
import { atlasScreens, renderScreen, screenFile, screenName, type Files, type Screen } from './fixture';
import styles from './user-flow.module.css';
import { loadLocalState, saveLocalState } from './local-state';

const flowKey = 'proto.dsgn:atlas:user-flow:v1';
const screens = atlasScreens;
const startPositions: Record<(typeof atlasScreens)[number], XYPosition> = { home: { x: 0, y: 0 }, guide: { x: 545, y: 0 } };
const minZoom = 0.2;
const maxZoom = 2;
const fitOptions = { padding: 0.25, maxZoom: 1.05 };
const arrow = { type: MarkerType.ArrowClosed, color: '#9abaff' };

type Decision = { id: string; label: string; position: XYPosition };
type Link = {
  id: string;
  source: string;
  target: string;
  label: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
};
type Graph = { positions: Record<string, XYPosition>; decisions: Decision[]; links: Link[] };
type ScreenNode = Node<{ label: string; html: string; open: () => void }, 'screen'>;
type DecisionNode = Node<{ label: string }, 'decision'>;
type FlowNode = ScreenNode | DecisionNode;

function ScreenCard({ data }: NodeProps<ScreenNode>) {
  return (
    <div className={styles.screen}>
      <Handle id="in" type="target" position={Position.Left} />
      <div className={styles.screenTitle}>{data.label}</div>
      <button
        type="button"
        className={`nodrag ${styles.openScreen}`}
        onClick={data.open}
        aria-label={`Open ${data.label} in Preview`}
      >
        <ArrowUpRight size={15} className={styles.openIcon} />
      </button>
      <div className={styles.thumbnail}>
        <iframe title={`${data.label} screen thumbnail`} srcDoc={data.html} sandbox="" tabIndex={-1} />
      </div>
      <Handle id="out" type="source" position={Position.Right} />
      <Handle id="return-in" type="target" position={Position.Bottom} style={{ left: '33%' }} />
      <Handle id="return-out" type="source" position={Position.Bottom} style={{ left: '66%' }} />
    </div>
  );
}

function DecisionCard({ data }: NodeProps<DecisionNode>) {
  return (
    <div className={styles.decision}>
      <Handle type="target" position={Position.Left} />
      <GitBranch size={16} />
      <span>{data.label}</span>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { screen: ScreenCard, decision: DecisionCard };

function screenLinks(files: Files): Link[] {
  return screens.flatMap((source) => {
    const doc = new DOMParser().parseFromString(files[screenFile(source)] ?? '', 'text/html');
    const links = new Map<Screen, Link>();
    for (const anchor of doc.querySelectorAll('a[href]')) {
      const href = anchor.getAttribute('href')?.trim().replace(/^\.\//, '');
      const target = screens.find((id) => href === '#' + id || href === screenFile(id));
      if (!target || target === source) continue;
      const label = anchor.textContent?.trim().replace(/\s+/g, ' ') ?? '';
      if (!links.has(target) || anchor.closest('main')) {
        links.set(target, {
          id: `screen-${source}-${target}`,
          source,
          target,
          label,
          sourceHandle: source === 'guide' ? 'return-out' : 'out',
          targetHandle: source === 'guide' ? 'return-in' : 'in',
        });
      }
    }
    return [...links.values()];
  });
}

function importFlowSteps(graph: Graph, spec: string): Graph {
  const decisions = [...graph.decisions];
  const links = [...graph.links];
  function findEndpoint(value: string, line: number) {
    const name = value.trim().toLowerCase();
    const screen = screens.find((id) => [id, screenName(id).toLowerCase(), screenFile(id)].includes(name));
    if (screen) return screen;
    const label = value.trim().replace(/^\?\s*/, '');
    const existing = decisions.find((item) => item.label.toLowerCase() === label.toLowerCase());
    if (existing) return existing.id;
    if (!name.startsWith('?') || !label)
      throw new Error(`Line ${line}: unknown screen “${value.trim()}”. Prefix a decision with ?.`);
    const id = crypto.randomUUID();
    decisions.push({ id, label, position: { x: 285, y: 310 + decisions.length * 90 } });
    return id;
  }

  spec.split(/\r?\n/).forEach((raw, index) => {
    if (!raw.trim()) return;
    const transition = raw.match(/^\s*(?:-\s+)?(.+?)\s*(?:->|→)\s*([^|]+?)(?:\s*\|\s*(.*))?\s*$/);
    const line = index + 1;
    if (!transition) throw new Error(`Line ${line}: use Start -> End | Action.`);
    const source = findEndpoint(transition[1]!, line);
    const target = findEndpoint(transition[2]!, line);
    if (source === target) throw new Error(`Line ${line}: choose two different nodes.`);
    const label = transition[3]?.trim() ?? '';
    if (!links.some((link) => link.source === source && link.target === target && link.label === label)) {
      links.push({ id: crypto.randomUUID(), source, target, label });
    }
  });
  return { ...graph, decisions, links };
}

function FlowZoom() {
  const zoom = useStore((state) => state.transform[2]);
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  return (
    <Panel position="bottom-right" className={styles.zoom} role="group" aria-label="User Flow zoom">
      <button
        type="button"
        aria-label="Zoom out"
        title="Zoom out"
        disabled={zoom <= minZoom + 0.001}
        onClick={() => void zoomOut()}
      >
        <Minus size={15} />
      </button>
      <span aria-label="Zoom level">{Math.round(zoom * 100)}%</span>
      <button
        type="button"
        aria-label="Zoom in"
        title="Zoom in"
        disabled={zoom >= maxZoom - 0.001}
        onClick={() => void zoomIn()}
      >
        <Plus size={15} />
      </button>
      <button
        type="button"
        aria-label="Fit flow to view"
        title="Fit flow to view"
        onClick={() => void fitView(fitOptions)}
      >
        <Maximize size={14} />
      </button>
    </Panel>
  );
}

export function UserFlow({ files, onOpen }: { files: Files; onOpen: (screen: Screen) => void }) {
  const [graph, setGraph] = useState<Graph>(() => ({ positions: {}, decisions: [], links: screenLinks(files) }));
  const [selected, setSelected] = useState<string[]>([]);
  const [selectedLink, setSelectedLink] = useState<string | null>(null);
  const [decisionLabel, setDecisionLabel] = useState('');
  const [tool, setTool] = useState<'decision' | 'spec' | null>(null);
  const [spec, setSpec] = useState('');
  const [importError, setImportError] = useState('');
  const [graphLoaded, setGraphLoaded] = useState(false);
  const [storageError, setStorageError] = useState('');
  const edge = graph.links.find((link) => link.id === selectedLink);
  const decision = graph.decisions.find((item) => selected.includes(item.id));
  const nodes: FlowNode[] = useMemo(
    () => [
      ...screens.map(
        (id): ScreenNode => ({
          id,
          type: 'screen',
          position: graph.positions[id] ?? startPositions[id],
          data: { label: screenName(id), html: renderScreen(files, id), open: () => onOpen(id) },
          selected: selected.includes(id),
          deletable: false,
          dragHandle: '.' + styles.screenTitle,
        }),
      ),
      ...graph.decisions.map(
        (item): DecisionNode => ({
          id: item.id,
          type: 'decision',
          position: item.position,
          data: { label: item.label },
          selected: selected.includes(item.id),
        }),
      ),
    ],
    [files, graph.positions, graph.decisions, onOpen, selected],
  );
  const edges: Edge[] = graph.links.map((link) => ({
    ...link,
    type: link.sourceHandle === 'out' && link.id.startsWith('screen-') ? 'straight' : 'smoothstep',
    markerEnd: arrow,
    labelStyle: { fill: '#f0f0f2', fontSize: 11 },
    labelBgStyle: { fill: '#202022' },
    labelBgPadding: [6, 4],
    selected: selectedLink === link.id,
  }));

  useEffect(() => {
    let active = true;
    void loadLocalState<Graph>('flow', flowKey, saved => Boolean(
      saved.positions && Array.isArray(saved.decisions) && Array.isArray(saved.links)
    )).then(saved => {
      if (!active) return;
      if (saved) setGraph(saved);
      setGraphLoaded(true);
    }).catch(error => { if (active) setStorageError(error.message); });
    return () => { active = false; };
  }, []);

  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!graphLoaded || dragging) return;
    void saveLocalState('flow', graph).then(
      () => setStorageError(''),
      error => setStorageError(error.message),
    );
  }, [graph, graphLoaded, dragging]);

  function syncLinks() {
    const inferred = screenLinks(files);
    setGraph((current) => ({
      ...current,
      links: [
        ...current.links,
        ...inferred.filter(
          (link) =>
            !current.links.some((existing) => existing.source === link.source && existing.target === link.target),
        ),
      ],
    }));
  }

  if (!graphLoaded) return <p className={styles.error} role="status">{storageError || 'Opening the local user flow…'}</p>;

  return (
    <section className={styles.flow} aria-label="User Flow canvas">
      <div className={styles.toolbar}>
        <button
          type="button"
          onClick={() => setTool(tool === 'decision' ? null : 'decision')}
          aria-expanded={tool === 'decision'}
        >
          <GitBranch size={15} /> Add decision
        </button>
        <button type="button" onClick={syncLinks}>
          <RotateCw size={15} /> Sync screen links
        </button>
        <button
          type="button"
          onClick={() => setTool(tool === 'spec' ? null : 'spec')}
          aria-expanded={tool === 'spec'}
        >
          <FileInput size={15} /> Import flow steps
        </button>
        {tool === 'spec' && (
          <form
            className={styles.importForm}
            onSubmit={(event) => {
              event.preventDefault();
              try {
                setGraph(importFlowSteps(graph, spec));
                setTool(null);
                setSpec('');
                setImportError('');
              } catch (error) {
                setImportError(error instanceof Error ? error.message : 'Could not import flow steps.');
              }
            }}
          >
            <label>
              One transition per line
              <textarea
                autoFocus
                rows={5}
                value={spec}
                onChange={(event) => {
                  setSpec(event.target.value);
                  setImportError('');
                }}
                placeholder={'Overview -> ?Trail open | Check status\n?Trail open -> Trail detail | Yes'}
              />
            </label>
            {importError && <span role="alert">{importError}</span>}
            <button type="submit" disabled={!spec.trim()}>
              Add to flow
            </button>
          </form>
        )}
        {tool === 'decision' && (
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              const label = decisionLabel.trim();
              if (!label) return;
              const id = crypto.randomUUID();
              setGraph((current) => ({
                ...current,
                decisions: [
                  ...current.decisions,
                  { id, label, position: { x: 285, y: 310 + current.decisions.length * 90 } },
                ],
              }));
              setSelected([id]);
              setSelectedLink(null);
              setDecisionLabel('');
              setTool(null);
            }}
          >
            <input
              autoFocus
              aria-label="Decision label"
              placeholder="e.g. Is the trail open?"
              value={decisionLabel}
              onChange={(event) => setDecisionLabel(event.target.value)}
            />
            <button type="submit" disabled={!decisionLabel.trim()}>
              Add
            </button>
          </form>
        )}
      </div>
      {storageError && (
        <p className={styles.error} role="status">
          {storageError}
        </p>
      )}
      <ReactFlow
        onNodeDragStart={() => setDragging(true)}
        onNodeDragStop={() => setDragging(false)}
        colorMode="dark"
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        defaultEdgeOptions={{ markerEnd: arrow }}
        fitView
        fitViewOptions={fitOptions}
        minZoom={minZoom}
        maxZoom={maxZoom}
        proOptions={{ hideAttribution: true }}
        onPaneClick={() => {
          setSelected([]);
          setSelectedLink(null);
        }}
        onNodesChange={(changes) => {
          const next = applyNodeChanges(changes, nodes);
          const removed = changes.flatMap((change) => (change.type === 'remove' ? [change.id] : []));
          if (changes.some((change) => change.type === 'select' || change.type === 'remove')) {
            setSelected(next.filter((node) => node.selected).map((node) => node.id));
          }
          if (changes.some((change) => change.type === 'position' || change.type === 'remove')) {
            setGraph((current) => ({
              ...current,
              positions: Object.fromEntries(
                next.filter((node) => node.type === 'screen').map((node) => [node.id, node.position]),
              ),
              decisions: current.decisions.flatMap((item) => {
                const node = next.find((candidate) => candidate.id === item.id);
                return node ? [{ ...item, position: node.position }] : [];
              }),
              links: current.links.filter(
                (link) => !removed.includes(link.source) && !removed.includes(link.target),
              ),
            }));
          }
        }}
        onEdgesChange={(changes) => {
          const next = applyEdgeChanges(changes, edges);
          if (changes.some((change) => change.type === 'select' || change.type === 'remove')) {
            setSelectedLink(next.find((link) => link.selected)?.id ?? null);
          }
          if (changes.some((change) => change.type === 'remove')) {
            const remaining = new Set(next.map((link) => link.id));
            setGraph((current) => ({ ...current, links: current.links.filter((link) => remaining.has(link.id)) }));
          }
        }}
        isValidConnection={(connection) => connection.source !== connection.target}
        onConnect={(connection) => {
          const id = crypto.randomUUID();
          setGraph((current) => ({
            ...current,
            links: addEdge({ ...connection, id, label: '' }, current.links).map(
              ({ id, source, target, label, sourceHandle, targetHandle }) => ({
                id,
                source,
                target,
                sourceHandle,
                targetHandle,
                label: typeof label === 'string' ? label : '',
              }),
            ),
          }));
        }}
      >
        <Background gap={20} size={1.3} color="#353538" />
        <FlowZoom />
      </ReactFlow>
      {(edge || decision) && (
        <div className={styles.properties}>
          {edge ? (
            <label>
              Connection label
              <input
                value={edge.label}
                onChange={(event) => {
                  const label = event.target.value;
                  setGraph((current) => ({
                    ...current,
                    links: current.links.map((link) => (link.id === edge.id ? { ...link, label } : link)),
                  }));
                }}
              />
            </label>
          ) : (
            decision && (
              <label>
                Decision label
                <input
                  value={decision.label}
                  onChange={(event) => {
                    const label = event.target.value;
                    setGraph((current) => ({
                      ...current,
                      decisions: current.decisions.map((item) =>
                        item.id === decision.id ? { ...item, label } : item,
                      ),
                    }));
                  }}
                />
              </label>
            )
          )}
        </div>
      )}
    </section>
  );
}
