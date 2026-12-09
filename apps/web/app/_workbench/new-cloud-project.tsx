'use client';

import { ArrowDownIcon } from '@phosphor-icons/react/dist/ssr/ArrowDown';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowLeft';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentInfo, ChatMessage } from '@open-design/contracts';
import { STARTER_GLOBAL_CSS, STARTER_MAIN_TSX } from '../../src/canvas-v2/starter-template';
import { ProtoLogoMark } from '../../src/components/ProtoBrand';
import { onLocalCompanionDisconnect } from '../../src/runtime/local-ai-companion';
import { renderMarkdown } from '../../src/runtime/markdown';
import { cloudJson, cloudRequest } from '../../src/runtime/workbench-cloud';
import { AgentComposer, type ComposerOptions } from './agent-composer';
import { AgentReply } from './agent-reply';
import { PredictiveArc } from './predictive-arc';
import { GlassSurface } from './proto-menu';
import { buildCloudAgentList, probeCloudLocalBridge, readWorkbenchModel, resolvePreferredModelChoice, storeWorkbenchModel } from './agent-connection';
import { defaultWorkbenchAgent, workbenchAgents, workbenchAgentStatus } from './agent-options';
import { runCloudWorkbenchAgent, runLocalBridgeWorkbenchAgent, type LocalBridgeTransport, type WorkbenchTurnRequest } from './agent-run';
import type { Files } from './fixture';
import { followCloudLink } from './cloud-navigation';
import { LocalAiOnboarding } from './local-ai-onboarding';
import { loadLocalState, saveLocalState, syncDesktopProject } from './local-state';
import type { Revision } from './version-history';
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
  revision?: number;
};
type Build = { turn: Turn; files: Files; title: string; revision?: number };

function getProjectTitle(text: string, files: File[]) {
  const label = text.trim().split('\n')[0] || files[0]?.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') || 'Untitled project';
  return label.replace(/^#+\s*/, '').trim().split(/\s+/).slice(0, 8).join(' ').slice(0, 100).trim() || 'Untitled project';
}

export function NewCloudProject({ workspace, aiAvailable, desktop = false, onBack }: {
  workspace: string | null;
  aiAvailable: boolean;
  desktop?: boolean;
  onBack: (created: boolean) => void;
}) {
  const [choice, setChoice] = useState(() => readWorkbenchModel(!desktop));
  const [agents, setAgents] = useState<AgentInfo[] | null>(null);
  const [checking, setChecking] = useState(true);
  const [showAccounts, setShowAccounts] = useState(false);
  const [savePending, setSavePending] = useState(false);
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
  const generated = useRef<Build>();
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
    connectionCheck.current = probeCloudLocalBridge(desktop).catch(() => ({ agents: [], transport: null })).then(local => {
      transport.current = local.transport;
      const available = buildCloudAgentList(local.agents, aiAvailable, desktop);
      setAgents(available);
      setChoice(current => resolvePreferredModelChoice(available, current, !desktop));
    }).finally(() => {
      connectionCheck.current = null;
      setChecking(false);
    });
    return connectionCheck.current;
  }, [aiAvailable, desktop]);

  useEffect(() => {
    void checkConnection();
    heading.current?.focus();
    const unsubscribe = !desktop ? onLocalCompanionDisconnect(() => {
      transport.current = null;
      void checkConnection();
    }) : undefined;
    return () => {
      unsubscribe?.();
      run.current?.abort();
    };
  }, [checkConnection, desktop]);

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

  async function ensureProject(title: string, files: Files) {
    if (project.current) return project.current;
    const created = await cloudRequest<{ id: string }>('projects', {}, cloudJson('POST', {
      title, entry, files, ...(workspace ? { workspace } : {}),
    }));
    project.current = created.id;
    return created.id;
  }

  async function saveBuild(build: Build, signal: AbortSignal) {
    setPhase('saving');
    const id = await ensureProject(build.title, build.files);
    signal.throwIfAborted();
    const [revisions] = await Promise.all([
      loadLocalState<Revision[]>('revisions', undefined, Array.isArray, id),
      loadLocalState('agent', undefined, undefined, id),
    ]);
    signal.throwIfAborted();
    const head = revisions?.at(-1);
    if (!revisions || !head) throw new Error('Could not load the project versions.');
    if (!build.revision) {
      if (Object.keys(build.files).every(key => head.files[key] === build.files[key])) {
        build.revision = head.id;
      } else {
        if (head.id !== 1) throw new Error('This project changed in another window. Open it to continue editing.');
        const revision: Revision = { id: 2, label: 'First design', files: build.files, createdAt: Date.now() };
        await saveLocalState('revisions', [...revisions, revision], id);
        build.revision = revision.id;
      }
    }
    signal.throwIfAborted();
    const turn = { ...build.turn, revision: build.revision };
    const history: ChatMessage[] = [
      { id: turn.id, role: 'user', content: turn.message },
      { id: crypto.randomUUID(), role: 'assistant', content: turn.response, agentId: turn.options.agentId },
    ];
    await saveLocalState('agent', { project: null, history, turns: [turn] }, id);
    if (desktop) {
      const metadata = await cloudRequest<Parameters<typeof syncDesktopProject>[0]>('project', { project: id }, { signal });
      await syncDesktopProject(metadata, signal);
    }
    signal.throwIfAborted();
    updateTurn(turn.id, { revision: build.revision, response: turn.response, error: false });
    setSavePending(false);
    setSavedProject(id);
  }

  function reportTurnError(id: string, error: unknown, signal: AbortSignal) {
    updateTurn(id, {
      response: signal.aborted ? 'Stopped.' : error instanceof Error ? error.message : 'Could not create the project. Try again.',
      error: !signal.aborted,
    });
  }

  async function retrySave() {
    const build = generated.current;
    if (!build || run.current) return;
    const controller = new AbortController();
    run.current = controller;
    try {
      await saveBuild(build, controller.signal);
    } catch (error) {
      reportTurnError(build.turn.id, error, controller.signal);
    } finally {
      run.current = null;
      setPhase('idle');
    }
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
      const onDelta = (response: string) => updateTurn(turn.id, { response });
      const result = options.agentId === 'api' && !desktop
        ? await runCloudWorkbenchAgent(() => ensureProject(title, starter), 1, request, [], starter, signal, onDelta)
        : local
          ? await runLocalBridgeWorkbenchAgent(local, request, [], starter, signal, onDelta, setAgentStage)
          : null;
      signal.throwIfAborted();
      if (!result) throw new Error(desktop ? 'Reconnect your provider in AI accounts.' : 'Reconnect Proto Local Agent in AI accounts, or choose Cloud API.');
      if (result.status !== 'succeeded') throw result.error ?? new Error('The agent could not build the project. Try again.');
      if (result.files[entry] === starter[entry]) {
        throw new Error('The agent did not build the main screen. Try adding more detail to the request.');
      }
      const build = { turn: { ...turn, response: result.text || 'Your project is ready.' }, files: result.files, title };
      generated.current = build;
      await saveBuild(build, signal);
      return true;
    } catch (error) {
      if (generated.current) setSavePending(true);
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
    const stored = readWorkbenchModel(true);
    setChoice(stored);
    setShowAccounts(false);
    void checkConnection();
  }

  return (<>
    {showAccounts && <LocalAiOnboarding cloudMode={!desktop} canGoBack onBack={closeAccounts}
      onContinue={id => {
        if (id) storeWorkbenchModel({ agentId: id, modelId: '', reasoning: '', serviceTier: '' });
        closeAccounts();
      }} />}
    <main hidden={showAccounts} className={`${styles.workspace} ${styles.dashboardTheme} ${styles.creation}`} aria-label="New project">
      <header className={styles.creationHeader}>
        <button type="button" className={styles.ghostCta} disabled={phase !== 'idle'} onClick={() => onBack(Boolean(project.current))}>
          <ArrowLeftIcon size={16} aria-hidden="true" /> Projects
        </button>
        {savedProject && <a ref={openProject} onClick={followCloudLink} className={styles.starfieldButton} href={`/?project=${encodeURIComponent(savedProject)}`}>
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
          {savePending && phase === 'idle' && <button type="button" className={styles.ghostCta} onClick={() => void retrySave()}>Retry save</button>}
          {!savedProject && !savePending && <AgentComposer newProject cloud inputRef={input} value={phase === 'idle' ? prompt : ''} onChange={setPrompt} onSubmit={submit}
            mentions={[]} onRemoveMention={() => {}} context={[]} onRemoveContext={() => {}}
            choice={choice} agents={agents} ready={ready && phase !== 'saving'} runState={phase === 'building' ? 'running' : phase === 'saving' ? 'preparing' : 'idle'}
            readOnly={phase !== 'idle'} onStop={() => run.current?.abort()}
            onChoiceChange={next => { setChoice(next); storeWorkbenchModel(next); }}
            renderConnection={id => <p role="status">{checking ? 'Checking connection…' : `${workbenchAgents[id]} is unavailable. `}
              {!checking && <><button type="button" onClick={() => setShowAccounts(true)}>Open AI accounts</button>{' '}
                <button type="button" onClick={() => void checkConnection()}>Check again</button></>}
            </p>} />}
          {!ready && !savedProject && !savePending && <p className={styles.creationStatus} role="status">{checking ? 'Checking AI accounts…' : <>
            Connect an AI account to build. <button type="button" onClick={() => setShowAccounts(true)}>AI accounts</button>{' '}
            <button type="button" onClick={() => void checkConnection()}>Check again</button>
          </>}</p>}
        </div>
      </div>
    </main>
  </>);
}
