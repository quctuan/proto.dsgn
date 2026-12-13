'use client';

import { ArrowDownIcon } from '@phosphor-icons/react/dist/ssr/ArrowDown';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowLeft';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentInfo } from '@open-design/contracts';
import { STARTER_GLOBAL_CSS, STARTER_MAIN_TSX } from '../../src/canvas-v2/starter-template';
import { ProtoLogoMark } from '../../src/components/ProtoBrand';
import { writeProjectTextFile } from '../../src/providers/registry';
import { renderMarkdown } from '../../src/runtime/markdown';
import { createProject } from '../../src/state/projects';
import { AgentComposer, type ComposerOptions } from './agent-composer';
import { AgentReply } from './agent-reply';
import { PredictiveArc } from './predictive-arc';
import { GlassSurface } from './proto-menu';
import { buildCloudAgentList, probeCloudLocalBridge, readWorkbenchModel, resolvePreferredModelChoice, storeWorkbenchModel } from './agent-connection';
import { defaultWorkbenchAgent, workbenchAgents, workbenchAgentStatus } from './agent-options';
import { runLocalBridgeWorkbenchAgent, type LocalBridgeTransport, type WorkbenchTurnRequest } from './agent-run';
import { followCloudLink } from './cloud-navigation';
import type { Files } from './fixture';
import { LocalAiOnboarding } from './local-ai-onboarding';
import { recordProjectVisit } from './project-recents';
import styles from './cloud-entry.module.css';

const entry = 'src/App.tsx';
const starter: Files = {
  [entry]: "import React from 'react';\nexport default function App() { return <main />; }\n",
  'src/main.tsx': STARTER_MAIN_TSX,
  'src/globals.css': STARTER_GLOBAL_CSS,
};
const attachmentPrompt = 'Build the UI described in the attached files.';
type Turn = Omit<WorkbenchTurnRequest, 'options'> & {
  options: Omit<ComposerOptions, 'files'> & { files: { name: string }[] };
  response: string;
  error?: boolean;
};

function getProjectTitle(text: string, files: File[]) {
  const label = text.trim().split('\n')[0] || files[0]?.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') || 'Untitled project';
  return label.replace(/^#+\s*/, '').trim().split(/\s+/).slice(0, 8).join(' ').slice(0, 100).trim() || 'Untitled project';
}

export function NewLocalProject({ onBack }: {
  onBack: (created: boolean) => void;
}) {
  const [choice, setChoice] = useState(() => readWorkbenchModel(false));
  const [agents, setAgents] = useState<AgentInfo[] | null>(null);
  const [checking, setChecking] = useState(true);
  const [showAccounts, setShowAccounts] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [phase, setPhase] = useState<'idle' | 'building' | 'saving'>('idle');
  const [agentStage, setAgentStage] = useState('');
  const [savedProject, setSavedProject] = useState<string>();
  const openProject = useRef<HTMLAnchorElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const lastTurnElement = useRef<HTMLElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const shouldFollow = useRef(true);
  const run = useRef<AbortController | null>(null);
  const project = useRef<string>();
  const transport = useRef<LocalBridgeTransport | null>(null);
  const lastTurn = turns.at(-1);
  const ready = workbenchAgentStatus(agents, choice.agentId) === 'ready';
  const activity = phase === 'saving' ? 'Saving project…'
    : phase === 'building' ? lastTurn?.response ? 'Agent is responding…' : agentStage || 'Building your project…' : undefined;

  const connectionCheck = useRef<Promise<void> | null>(null);
  const checkConnection = useCallback(() => {
    if (connectionCheck.current) return connectionCheck.current;
    setChecking(true);
    setAgents(null);
    connectionCheck.current = probeCloudLocalBridge(true).then(local => {
      transport.current = local.transport;
      const available = buildCloudAgentList(local.agents, false, true);
      setAgents(available);
      setChoice(current => resolvePreferredModelChoice(available, current, false));
    }).catch(() => {
      transport.current = null;
      setAgents(buildCloudAgentList([], false, true));
    }).finally(() => {
      connectionCheck.current = null;
      setChecking(false);
    });
    return connectionCheck.current;
  }, []);

  useEffect(() => {
    void checkConnection();
    heading.current?.focus();
    return () => {
      run.current?.abort();
    };
  }, [checkConnection]);

  useEffect(() => {
    if (savedProject) openProject.current?.focus();
  }, [savedProject]);

  const lastTurnId = lastTurn?.id;
  useEffect(() => {
    if (!lastTurnId || !scroller.current || !lastTurnElement.current) return;
    const viewport = scroller.current;
    thread.current?.style.setProperty('--thread-spacer', `${Math.max(0, viewport.clientHeight - lastTurnElement.current.offsetHeight - 48)}px`);
    viewport.scrollTop += lastTurnElement.current.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 24;
    shouldFollow.current = true;
  }, [lastTurnId]);

  useEffect(() => {
    const viewport = scroller.current;
    if (!viewport || !lastTurnElement.current) return;
    const height = lastTurnElement.current.offsetHeight;
    thread.current?.style.setProperty('--thread-spacer', `${Math.max(0, viewport.clientHeight - height - 48)}px`);
    const overflow = lastTurnElement.current.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom;
    if (shouldFollow.current && overflow > 0) viewport.scrollTop += overflow + 24;
    setAtEnd(shouldFollow.current || overflow <= 0);
  }, [lastTurn?.response, phase, agentStage]);

  function updateTurn(id: string, patch: Partial<Turn>) {
    setTurns(previous => previous.map(turn => turn.id === id ? { ...turn, ...patch } : turn));
  }

  async function writeFiles(projectId: string, files: Files) {
    for (const [path, content] of Object.entries(files)) {
      const written = await writeProjectTextFile(projectId, path, content);
      if (!written) throw new Error(`Could not save ${path}.`);
    }
  }

  async function ensureProject(title: string, signal: AbortSignal) {
    if (project.current) return project.current;
    const created = await createProject({
      name: title,
      skillId: null,
      designSystemId: null,
      metadata: { kind: 'prototype', entryFile: entry, nameSource: 'generated' },
    });
    project.current = created.project.id;
    signal.throwIfAborted();
    await writeFiles(created.project.id, starter);
    recordProjectVisit('local', created.project.id);
    return created.project.id;
  }

  async function saveBuild(files: Files, signal: AbortSignal) {
    setPhase('saving');
    const id = project.current ?? await ensureProject('Untitled project', signal);
    signal.throwIfAborted();
    await writeFiles(id, files);
    signal.throwIfAborted();
    setSavedProject(id);
  }

  function reportTurnError(id: string, error: unknown, signal: AbortSignal) {
    updateTurn(id, {
      response: signal.aborted ? 'Stopped.' : error instanceof Error ? error.message : 'Could not create the project. Try again.',
      error: !signal.aborted,
    });
  }

  async function submit(text: string, options: ComposerOptions) {
    if (run.current || savedProject || !ready) return false;
    const controller = new AbortController();
    const signal = controller.signal;
    run.current = controller;
    const title = getProjectTitle(text, options.files);
    const request: WorkbenchTurnRequest = {
      id: crypto.randomUUID(), message: text || attachmentPrompt, options,
      mentions: [], context: [], newProject: true,
    };
    const turn: Turn = {
      ...request, options: { ...options, files: options.files.map(file => ({ name: file.name })) }, response: '',
    };
    setTurns(previous => [...previous, turn]);
    setAgentStage('');
    setPhase('building');
    try {
      const local = transport.current;
      if (!local) throw new Error('Reconnect Proto Local Agent in AI accounts.');
      const onDelta = (response: string) => updateTurn(turn.id, { response });
      // The project must exist before the agent runs, so its files land in
      // the daemon project directory the agent works against.
      await ensureProject(title, signal);
      signal.throwIfAborted();
      const result = await runLocalBridgeWorkbenchAgent(local, request, [], starter, signal, onDelta, setAgentStage);
      signal.throwIfAborted();
      if (result.status !== 'succeeded') throw result.error ?? new Error('The agent could not build the project. Try again.');
      if (result.files[entry] === starter[entry]) {
        throw new Error('The agent did not build the main screen. Try adding more detail to the request.');
      }
      updateTurn(turn.id, { response: result.text || 'Your project is ready.', error: false });
      await saveBuild(result.files, signal);
      return true;
    } catch (error) {
      reportTurnError(turn.id, error, signal);
      return false;
    } finally {
      run.current = null;
      setPhase('idle');
    }
  }

  function scrollToLatest() {
    const viewport = scroller.current;
    if (!viewport || !lastTurnElement.current) return;
    shouldFollow.current = true;
    viewport.scrollTop += Math.max(0, lastTurnElement.current.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom + 24);
    viewport.focus({ preventScroll: true });
  }

  function closeAccounts() {
    setChoice(readWorkbenchModel(false));
    setShowAccounts(false);
    void checkConnection();
  }

  return (<>
    {showAccounts && <LocalAiOnboarding canGoBack onBack={closeAccounts}
      onContinue={id => {
        if (id) storeWorkbenchModel({ agentId: id, modelId: '', reasoning: '', serviceTier: '' });
        closeAccounts();
      }} />}
    <main hidden={showAccounts} className={`${styles.workspace} ${styles.dashboardTheme} ${styles.creation}`} aria-label="New project">
      <header className={styles.creationHeader}>
        <button type="button" className={styles.ghostCta} disabled={phase !== 'idle'} onClick={() => onBack(Boolean(project.current))}>
          <ArrowLeftIcon size={16} aria-hidden="true" /> Projects
        </button>
        {savedProject && <a ref={openProject} onClick={followCloudLink} className={styles.projectCta} href={`/?project=${encodeURIComponent(savedProject)}`}>
          <span>Open project <ArrowUpRightIcon size={16} /></span>
        </a>}
      </header>
      <div className={styles.creationBody} data-started={turns.length > 0}>
        {turns.length === 0 ? <>
          {!showAccounts && <PredictiveArc className={styles.creationBackdrop} />}
          <div className={styles.creationIntro}>
            <GlassSurface className={styles.creationMark} aria-hidden="true"><ProtoLogoMark size={28} /></GlassSurface>
            <h1 ref={heading} tabIndex={-1}>What do you want to build?</h1>
          </div>
        </> : (
          <div className={styles.creationScroll} ref={scroller} tabIndex={0} role="region" aria-label="Messages" onScroll={event => {
            const viewport = event.currentTarget;
            const tail = lastTurnElement.current?.getBoundingClientRect().bottom ?? 0;
            const nearEnd = tail <= viewport.getBoundingClientRect().bottom + 32;
            shouldFollow.current = nearEnd;
            setAtEnd(nearEnd);
          }}>
            <div className={styles.creationThread} ref={thread} role="log" aria-live="polite" aria-busy={phase !== 'idle'}>
              {turns.map((turn, index) => (
                <article className={styles.creationTurn} ref={index === turns.length - 1 ? lastTurnElement : null} key={turn.id}>
                  <div className={styles.creationUser}>
                    {turn.message}
                    {turn.options.files.length > 0 && <ul aria-label="Attached files">{turn.options.files.map((file, i) => <li key={i}>{file.name}</li>)}</ul>}
                  </div>
                  <AgentReply agent={turn.options.agentId ?? defaultWorkbenchAgent}
                    activity={index === turns.length - 1 ? activity : undefined} saving={phase === 'saving'}>
                    {turn.response && (turn.error ? <p className={styles.alertBox} role="alert">{turn.response}</p>
                      : renderMarkdown(turn.response, { syntaxHighlight: phase === 'idle' }))}
                  </AgentReply>
                </article>
              ))}
            </div>
          </div>
        )}
        <div className={styles.creationInput}>
          {!atEnd && <button type="button" className={`${styles.ghostCta} ${styles.jumpToLatest}`} onClick={scrollToLatest} aria-label="Jump to latest message"><ArrowDownIcon size={16} /></button>}
          <span className="sr-only" role="status">{activity}</span>
          {!savedProject && <AgentComposer newProject inputRef={input} value={phase === 'idle' ? prompt : ''} onChange={setPrompt} onSubmit={submit}
            mentions={[]} onRemoveMention={() => {}} context={[]} onRemoveContext={() => {}}
            choice={choice} agents={agents} ready={ready && phase !== 'saving'} runState={phase === 'building' ? 'running' : phase === 'saving' ? 'preparing' : 'idle'}
            readOnly={phase !== 'idle'} onStop={() => run.current?.abort()}
            onChoiceChange={next => { setChoice(next); storeWorkbenchModel(next); }}
            renderConnection={id => <p role="status">{checking ? 'Checking connection…' : `${workbenchAgents[id]} is unavailable. `}
              {!checking && <><button type="button" onClick={() => setShowAccounts(true)}>Open AI accounts</button>{' '}
                <button type="button" onClick={() => void checkConnection()}>Check again</button></>}
            </p>} />}
          {!ready && !savedProject && <p className={styles.creationStatus} role="status">{checking ? 'Checking AI accounts…' : <>
            Connect an AI account to build. <button type="button" onClick={() => setShowAccounts(true)}>AI accounts</button>{' '}
            <button type="button" onClick={() => void checkConnection()}>Check again</button>
          </>}</p>}
        </div>
      </div>
    </main>
  </>);
}
