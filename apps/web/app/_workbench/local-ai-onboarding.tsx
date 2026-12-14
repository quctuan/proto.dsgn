'use client';

import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { StarIcon } from '@phosphor-icons/react/dist/ssr/Star';
import { FolderIcon } from '@phosphor-icons/react/dist/ssr/Folder';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  type AgentInfo,
  type WorkbenchSubscriptionAction,
  type WorkbenchSubscriptionProvider,
  type WorkbenchSubscriptionReply,
} from '@open-design/contracts';
import { AgentIcon } from '../../src/components/AgentIcon';
import { ProtoWordmark } from '../../src/components/ProtoBrand';
import { MemberAvatar } from './member-avatar';
import { SvgParticles } from '../../src/components/SvgParticles';
import {
  discoverLocalBridge,
  LOCAL_BRIDGE_INSTALL_COMMAND,
  LOCAL_BRIDGE_ORIGIN,
  type LocalBridgeStatus,
} from '../../src/runtime/local-ai-bridge';
import { connectLocalCompanion, onLocalCompanionDisconnect, requestLocalBridge } from '../../src/runtime/local-ai-companion';
import {
  fetchProjectLocations,
  openProjectLocationFolderDialog,
  scanProjectLocations,
  updateProjectLocations,
} from '../../src/state/project-locations';
import type { WorkbenchAgentId } from './agent-options';
import styles from './local-ai-onboarding.module.css';

export const LOCAL_AI_ONBOARDED_KEY = 'proto.dsgn:local-ai-onboarded:v1';

interface LocalAiOnboardingProps {
  canGoBack?: boolean;
  cloudMode?: boolean;
  /** Signed-in Proto account, shown in the top bar like Onlook. */
  profile?: { userId: string; label: string } | undefined;
  initialProvider?: WorkbenchSubscriptionProvider | null;
  preferredAgent?: WorkbenchSubscriptionProvider | undefined;
  // The projects-folder card always sits above the agent list on this
  // screen: it shows the folder projects are saved in (the default Project
  // Location, typically `Proto Projects/` inside the team repo just cloned)
  // and lets the user change it any time — picking a folder registers it as
  // a Project Location AND makes it the default, so the flow stays
  // folder → local agent → app with no Settings detour.
  onContinue: (preferredAgent: WorkbenchAgentId | null) => void;
  onBack: () => void;
}

const providers = {
  codex: { title: 'ChatGPT', label: 'ChatGPT subscription' },
  claude: { title: 'Claude', label: 'Claude subscription' },
  antigravity: { title: 'Antigravity', label: 'Antigravity' },
} as const;

const defaultProviders = ['claude', 'codex', 'antigravity'] as const satisfies readonly WorkbenchSubscriptionProvider[];
const disconnected: LocalBridgeStatus = { reachable: false, baseUrl: LOCAL_BRIDGE_ORIGIN };
type Phase = 'setup' | 'connecting' | 'installing' | 'checking' | 'sign-in' | 'waiting' | 'connected';

function isConnected(id: WorkbenchSubscriptionProvider, target: LocalBridgeStatus | null) {
  return target?.reachable === true && target.agents?.some(item => item.id === id && item.available && item.authStatus === 'ok') === true;
}

async function request(
  id: WorkbenchSubscriptionProvider, action: WorkbenchSubscriptionAction, target: LocalBridgeStatus, signal?: AbortSignal,
): Promise<WorkbenchSubscriptionReply> {
  const timeout = AbortSignal.timeout(action === 'install' ? 300_000 : 30_000);
  const res = await requestLocalBridge(`/api/workbench/${id}-login`, target, {
    ...(target.subscriptionSetup ? { body: JSON.stringify({ action }) } : {}),
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  const reply = await res.json() as WorkbenchSubscriptionReply;
  if (!res.ok || reply.error) throw new Error(typeof reply.error === 'string' ? reply.error : 'Could not reach the agent. Try again.');
  return reply;
}

function planLabel(provider: WorkbenchSubscriptionProvider, plan: string) {
  const name = plan.replaceAll('_', ' ');
  return providers[provider].title + ' ' + name.charAt(0).toUpperCase() + name.slice(1) + ' plan';
}

export function LocalAiOnboarding({ canGoBack = false, cloudMode = false, profile, initialProvider, preferredAgent, onContinue, onBack }: LocalAiOnboardingProps) {
  const [bridge, setBridge] = useState<LocalBridgeStatus | null>(null);
  const connection = useRef<LocalBridgeStatus | null>(null);
  const discovery = useRef(0);
  const [provider, setProvider] = useState<WorkbenchSubscriptionProvider | null>(null);
  const [selected, setSelected] = useState(preferredAgent ?? null);
  const [phase, setPhase] = useState<Phase>('setup');
  const [account, setAccount] = useState<WorkbenchSubscriptionReply>({});
  const [error, setError] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [openedLauncher, setOpenedLauncher] = useState(false);
  const [copyState, setCopyState] = useState('Copy');
  const [folderPath, setFolderPath] = useState<string | null>(null);
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderError, setFolderError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const active = useRef<AbortController | null>(null);
  const openedInitial = useRef(false);
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const showProfile = Boolean(profile);

  useEffect(() => {
    if (showProfile && !initialProvider) heading.current?.focus({ preventScroll: true });
  }, [showProfile, initialProvider]);

  const discover = useCallback(async (userInitiated = false): Promise<LocalBridgeStatus> => {
    const id = ++discovery.current;
    const next = cloudMode ? await discoverLocalBridge({ userInitiated }) : await requestLocalBridge(
      '/api/workbench/bridge-agents', { baseUrl: '' }, { signal: AbortSignal.timeout(15_000) },
    ).then(async res => {
      const body = res.ok ? await res.json() as { ok?: boolean; agents?: AgentInfo[]; subscriptionSetup?: boolean } : null;
      return { baseUrl: '', reachable: body?.ok === true, agents: body?.agents ?? [], subscriptionSetup: body?.subscriptionSetup === true };
    }).catch((): LocalBridgeStatus => ({ baseUrl: '', reachable: false }));
    if (id === discovery.current) {
      connection.current = next;
      setBridge(next);
    }
    return next;
  }, [cloudMode]);

  // Show where projects currently land (the default Project Location) so the
  // folder card is never empty — even when returning to this screen later.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [locations, configResp] = await Promise.all([
          fetchProjectLocations(),
          fetch('/api/app-config').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);
        const defaultId =
          (configResp as { config?: { defaultProjectLocationId?: string } } | null)?.config
            ?.defaultProjectLocationId ?? 'default';
        const current =
          locations.find((loc) => loc.id === defaultId) ??
          locations.find((loc) => !loc.builtIn) ??
          null;
        if (!cancelled && current) setFolderPath(current.path);
      } catch {
        // Folder display is informational; the picker still works without it.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void discover();
    const focus = () => { if (!active.current) void discover(); };
    window.addEventListener('focus', focus);
    const unsubscribe = cloudMode ? onLocalCompanionDisconnect(() => {
      if (connection.current?.transport !== 'companion') return;
      discovery.current += 1;
      connection.current = disconnected;
      setBridge(disconnected);
      active.current?.abort();
      active.current = null;
      setPhase('setup');
      setAccount({});
      setRecovery(true);
      setError('The Local Agent tab closed. Reconnect to continue.');
      void discover();
    }) : undefined;
    return () => {
      discovery.current += 1;
      active.current?.abort();
      unsubscribe?.();
      window.removeEventListener('focus', focus);
    };
  }, [cloudMode, discover]);

  const showReply = useCallback((id: WorkbenchSubscriptionProvider, reply: WorkbenchSubscriptionReply) => {
    setAccount(reply);
    if (reply.state === 'connected') {
      // Opening an already connected account to inspect it should keep the current default.
      if (!showProfile) setSelected(id);
      setPhase('connected');
    } else if (reply.state === 'signing-in' || reply.url || reply.command) {
      setPhase('waiting');
    } else {
      setPhase(reply.state === 'missing' ? 'setup' : 'sign-in');
    }
  }, [showProfile]);

  const perform = useCallback(async (work: (signal: AbortSignal) => Promise<void>, failurePhase: Phase) => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setError('');
    try {
      await work(controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Could not set up the agent. Try again.');
        setPhase(failurePhase);
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, []);

  const inspect = useCallback((id: WorkbenchSubscriptionProvider, target: LocalBridgeStatus, signal: AbortSignal) => {
    if (!target.subscriptionSetup) {
      showReply(id, { state: isConnected(id, target) ? 'connected' : target.agents?.some(agent => agent.id === id && agent.available) ? 'signed-out' : 'missing' });
      return Promise.resolve();
    }
    return request(id, 'status', target, signal).then(reply => {
      if (!signal.aborted) showReply(id, reply);
    });
  }, [showReply]);

  const open = useCallback((id: WorkbenchSubscriptionProvider, button: HTMLButtonElement | null) => {
    trigger.current = button;
    setProvider(id);
    setError('');
    setRecovery(false);
    setOpenedLauncher(false);
    setAccount({});
    setCopyState('Copy');
    const target = connection.current;
    setPhase(isConnected(id, target) ? 'connected' : target?.reachable ? 'checking' : 'setup');
    if (target?.reachable) void perform(signal => inspect(id, target, signal), 'setup');
  }, [inspect, perform]);

  useEffect(() => {
    const modal = dialog.current;
    if (!provider || !modal) return;
    const opening = !modal.open;
    if (opening) modal.showModal();
    if (opening || document.activeElement === modal || document.activeElement === document.body) {
      // Keep focus on the dialog itself so no control paints a focus ring
      // when the modal opens or the phase advances underneath the user.
      // Tab from the dialog reaches the primary control.
      modal.focus({ preventScroll: true });
    }
  }, [phase, provider]);

  useEffect(() => {
    if (!initialProvider || !bridge || openedInitial.current) return;
    openedInitial.current = true;
    open(initialProvider, null);
  }, [bridge, initialProvider, open]);

  function connect(id: WorkbenchSubscriptionProvider, method: 'tab' | 'browser') {
    setPhase('connecting');
    void perform(async signal => {
      if (method === 'tab') {
        const failure = await connectLocalCompanion(LOCAL_BRIDGE_ORIGIN, () => {}, signal);
        if (signal.aborted) return;
        if (failure) {
          setRecovery(true);
          throw new Error(failure === 'popup-blocked'
            ? 'Your browser blocked the Local Agent tab. Try browser access or allow the tab.'
            : 'Could not open a connection to Proto Local Agent. Try again or run setup on this Mac.');
        }
      }
      const target = await discover(true);
      if (signal.aborted) return;
      if (!target.reachable) {
        setRecovery(true);
        throw new Error(target.reason === 'permission-denied'
          ? 'Browser access was denied. Choose Open Local Agent to connect in a separate tab.'
          : 'Proto Local Agent did not respond. Run setup on this Mac and try again.');
      }
      await inspect(id, target, signal);
    }, 'setup');
  }

  function start(id: WorkbenchSubscriptionProvider, installFirst: boolean) {
    const target = connection.current;
    if (!target?.reachable) return;
    setPhase(installFirst ? 'installing' : 'checking');
    void perform(async signal => {
      if (installFirst) {
        const installed = await request(id, 'install', target, signal);
        if (signal.aborted) return;
        if (installed.state === 'missing') throw new Error('The downloaded agent could not be opened. Try again.');
        setPhase('checking');
      }
      const reply = await request(id, 'start', target, signal);
      if (signal.aborted) return;
      if (reply.url && !cloudMode) {
        const host = window as Window & { webkit?: { messageHandlers?: { openSubscriptionSignIn?: { postMessage: (url: string) => void } } } };
        host.webkit?.messageHandlers?.openSubscriptionSignIn?.postMessage(reply.url);
      }
      if (reply.state === 'connected') {
        await discover();
        if (!signal.aborted) setSelected(id);
      }
      if (!signal.aborted) showReply(id, reply);
    }, installFirst ? 'setup' : 'sign-in');
  }

  const checkSignIn = useCallback((id: WorkbenchSubscriptionProvider) => {
    const target = connection.current;
    if (!target?.reachable || active.current) return;
    void perform(async signal => {
      if (target.subscriptionSetup) {
        const reply = await request(id, 'status', target, signal);
        if (reply.state !== 'connected' || signal.aborted) return;
        await discover();
        if (!signal.aborted) {
          setSelected(id);
          showReply(id, reply);
        }
      } else {
        const fresh = await discover();
        if (!signal.aborted && isConnected(id, fresh)) showReply(id, { state: 'connected' });
      }
    }, 'sign-in');
  }, [discover, perform, showReply]);

  useEffect(() => {
    if (phase !== 'waiting' || !provider) return;
    const id = provider;
    const check = () => checkSignIn(id);
    const interval = window.setInterval(check, 2_500);
    const expiry = window.setTimeout(() => {
      active.current?.abort();
      setPhase('sign-in');
      setError('Sign-in expired. Select Sign in to try again.');
    }, 300_000);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(expiry);
    };
  }, [checkSignIn, phase, provider]);

  function close() {
    dialog.current?.close();
  }

  function afterClose() {
    active.current?.abort();
    active.current = null;
    const target = connection.current;
    if (provider && target?.subscriptionSetup && (phase === 'waiting' || phase === 'checking')) {
      void request(provider, 'cancel', target).catch(() => {});
    }
    setProvider(null);
    trigger.current?.focus();
  }

  async function chooseProjectsFolder() {
    setFolderBusy(true);
    setFolderError(false);
    try {
      const picked = await openProjectLocationFolderDialog();
      if (!picked) return;
      const normalize = (p: string) => p.replace(/[\\/]+$/, '');
      const current = await fetchProjectLocations();
      const external = current.filter((loc) => !loc.builtIn);
      const existing = external.find((loc) => normalize(loc.path) === normalize(picked));
      let locationId = existing?.id ?? null;
      if (!existing) {
        const saved = await updateProjectLocations([
          ...external.map((loc) => ({ id: loc.id, name: loc.name, path: loc.path })),
          { path: picked },
        ]);
        if (!saved) {
          setFolderError(true);
          return;
        }
        locationId =
          saved.find((loc) => !loc.builtIn && normalize(loc.path) === normalize(picked))?.id ??
          null;
      }
      if (locationId) {
        try {
          await fetch('/api/app-config', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ defaultProjectLocationId: locationId }),
          });
        } catch {
          // Best effort: the location is registered either way, and the
          // daemon config read-back converges on the next load.
        }
      }
      await scanProjectLocations({ includeBuiltIn: true }).catch(() => null);
      setFolderPath(picked);
    } catch {
      setFolderError(true);
    } finally {
      setFolderBusy(false);
    }
  }

  async function copyCommand(command: string) {
    try {
      await navigator.clipboard.writeText(command);
      setCopyState('Copied');
    } catch {
      setCopyState('Select and copy the command.');
    }
  }

  const readyAgents = defaultProviders.filter(id => isConnected(id, bridge));
  const connectedAgent = selected && readyAgents.includes(selected) ? selected : readyAgents[0] ?? null;
  const hasConnected = connectedAgent !== null;
  const busy = phase === 'installing' || phase === 'connecting' || phase === 'checking';
  const agent = provider ? providers[provider] : null;
  const agentMissing = account.state === 'missing';

  return (
    <main className={styles.page}>
      <section className={styles.left} aria-label="Connect your AI account">
        <header className={styles.topBar}>
          <div className={styles.brand}>
            <ProtoWordmark size={20} fontSize={15} />
          </div>
          {profile && !cloudMode
            ? <MemberAvatar userId={profile.userId} label={profile.label} className={styles.accountAvatar} />
            : <div className={styles.statusPill} role="status">
              <span className={styles.statusDot} data-connected={hasConnected} aria-hidden="true" />
              <span>
                {hasConnected ? 'AI connected' : cloudMode
                  ? !bridge || phase === 'connecting' ? 'Connecting local agent…'
                    : bridge.reachable ? 'Local agent ready' : 'Local agent not connected'
                  : 'Local mode'}
              </span>
            </div>}
        </header>


        <div className={styles.main}>
          <div className={styles.headingBlock}>
            <h1 ref={heading} tabIndex={profile ? -1 : undefined} className={styles.title}>Use your own AI</h1>
          </div>
          <section className={styles.folderCard} aria-label="Projects folder">
            <div className={styles.folderHeading}>
              <span className={styles.iconTile} aria-hidden="true"><FolderIcon size={18} /></span>
              <div className={styles.folderMeta}>
                <span className={styles.providerName}>Projects folder</span>
                <span className={styles.folderHint}>
                  Pick the folder in the team repo you cloned. Proto saves every project there.
                </span>
              </div>
            </div>
            <div className={styles.folderActions}>
              <button
                type="button"
                className={styles.helperAction}
                onClick={() => void chooseProjectsFolder()}
                disabled={folderBusy}
              >
                {folderPath ? 'Change folder…' : 'Choose folder…'}
              </button>
              {folderPath ? (
                <span role="status" data-testid="onboarding-folder-saved" className={styles.folderSaved}>
                  Projects will be saved in {folderPath}
                </span>
              ) : null}
              {folderError ? (
                <span role="alert" className={styles.folderError}>
                  Couldn&apos;t use that folder. Pick another folder or continue with the default.
                </span>
              ) : null}
            </div>
          </section>
          <ul className={styles.providerCard} aria-label="AI account providers">
            {defaultProviders.map(id => {
              const ready = readyAgents.includes(id);
              return (
                <li className={styles.providerRow} key={id}>
                  <div className={styles.providerInfo}>
                    <span className={styles.iconTile} aria-hidden="true"><AgentIcon id={id} size={18} /></span>
                    <div className={styles.providerMeta}>
                      <span className={styles.providerName}>{providers[id].label}</span>
                      {ready && <span className={styles.providerConnected} data-testid={id + '-connected'}>Connected</span>}
                    </div>
                  </div>
                  <div className={styles.providerActions}>
                    {profile && ready && readyAgents.length > 1 && <button type="button" className={styles.preferredButton}
                      aria-label={`${providers[id].title} default agent`} aria-pressed={connectedAgent === id}
                      title={connectedAgent === id ? 'Default agent' : 'Set as default agent'} onClick={() => setSelected(id)}>
                      <StarIcon size={16} weight={connectedAgent === id ? 'fill' : 'regular'} aria-hidden="true" />
                    </button>}
                    <button type="button" className={ready ? styles.helperAction : styles.signInButton}
                      aria-label={`${ready ? 'Manage' : 'Sign in to'} ${providers[id].title}`}
                      disabled={!cloudMode && !bridge}
                      onClick={event => open(id, event.currentTarget)}>
                      {ready ? 'Manage' : 'Sign in'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {!cloudMode && !bridge?.reachable && <div className={styles.connectionNotice}>
            <span role="status">{bridge ? 'Proto Local Agent is unavailable.' : 'Checking local agents…'}</span>
            {bridge && <button type="button" className={styles.helperAction} onClick={() => {
              setBridge(null);
              void discover();
            }}>Check again</button>}
          </div>}
        </div>

        <dialog ref={dialog} className={styles.subscriptionDialog} aria-labelledby={titleId} onClose={afterClose}>
          {provider && agent && <>
            <header className={styles.dialogHeader}>
              <AgentIcon id={provider} size={20} />
              <h2 id={titleId}>{phase === 'connected' ? agent.title : `Sign in with ${agent.title}${provider === 'antigravity' ? '' : ' Subscription'}`}</h2>
              <button type="button" className={styles.dialogClose} aria-label="Close" onClick={close}><XIcon size={18} /></button>
            </header>
            <div className={styles.dialogContent}>
              {error && <p role="alert" className={styles.dialogError}>{error}</p>}
              {busy && <div role="status">
                <h3>{phase === 'installing' ? `Downloading the ${agent.title} agent` : phase === 'connecting' ? 'Connecting to Proto Local Agent' : 'Checking the local agent'}</h3>
                {phase === 'connecting' ? <p>Choose Allow connection if the Local Agent tab opens.</p> : <progress aria-label={phase === 'installing' ? 'Downloading agent' : 'Checking agent'} />}
              </div>}
              {phase === 'setup' && !bridge?.reachable && cloudMode && <>
                <h3>Open Proto Local Agent</h3>
                <p>{openedLauncher ? 'Finish sign-in in Proto Local Agent, then connect this browser.' : 'Choose Open to set up the agent and sign in on this Mac.'}</p>
                {(openedLauncher || recovery) && <details className={styles.setupCommand}>
                  <summary>Set up Proto Local Agent on macOS</summary>
                  <p>Run this command in Terminal with Node.js 24 installed.</p>
                  <div className={styles.commandRow}><code>{LOCAL_BRIDGE_INSTALL_COMMAND}</code></div>
                  <button type="button" className={styles.helperAction} onClick={() => void copyCommand(LOCAL_BRIDGE_INSTALL_COMMAND)}>{copyState}</button>
                </details>}
              </>}
              {phase === 'setup' && !bridge?.reachable && !cloudMode && <h3>{bridge ? 'Could not reach the local agent' : 'Checking the local agent'}</h3>}
              {phase === 'setup' && bridge?.reachable && <>
                <h3>Set up the {agent.title} agent</h3>
                <p>{provider === 'antigravity' ? 'Install the Antigravity CLI from Google, then return to sign in.'
                  : bridge.subscriptionSetup ? `Proto installs its own copy of the ${agent.title} agent on this Mac.`
                    : 'Update Proto Local Agent to install this provider from Proto.'}</p>
                {!bridge.subscriptionSetup && provider !== 'antigravity' && <details className={styles.setupCommand}>
                  <summary>Update Proto Local Agent on macOS</summary>
                  <div className={styles.commandRow}><code>{LOCAL_BRIDGE_INSTALL_COMMAND}</code></div>
                  <button type="button" className={styles.helperAction} onClick={() => void copyCommand(LOCAL_BRIDGE_INSTALL_COMMAND)}>{copyState}</button>
                </details>}
              </>}
              {phase === 'sign-in' && <h3>Sign in to {agent.title} to continue</h3>}
              {phase === 'waiting' && <>
                <h3>{account.url ? `Finish signing in to ${agent.title} in your browser` : `Finish signing in to ${agent.title}`}</h3>
                {account.command && <><p>Run this command in Terminal and complete sign-in.</p><div className={styles.commandRow}><code>{account.command}</code></div></>}
              </>}
              {phase === 'connected' && <>
                <h3>{account.email ? `Signed in as ${account.email}` : `${agent.title} connected`}</h3>
                {account.plan && <p>{planLabel(provider, account.plan)}</p>}
              </>}
            </div>
            <footer className={styles.dialogActions}>
              {busy ? <button type="button" className={styles.helperAction} onClick={close}>Cancel</button> : null}
              {phase === 'setup' && !bridge?.reachable && cloudMode && <>
                <button type="button" className={styles.helperAction} onClick={() => connect(provider, 'tab')}>Connect in browser tab</button>
                {(openedLauncher || recovery) && <button type="button" className={styles.helperAction} onClick={() => connect(provider, 'browser')}>Use browser access</button>}
                <a className={styles.signInButton} data-dialog-primary href={`proto-local-agent://open/${provider}`}
                  onClick={() => setOpenedLauncher(true)}>Open Proto Local Agent</a>
              </>}
              {phase === 'setup' && !bridge?.reachable && !cloudMode &&
                <button type="button" className={styles.signInButton} data-dialog-primary onClick={() => {
                  setPhase('checking');
                  void perform(async signal => {
                    const target = await discover();
                    if (signal.aborted) return;
                    if (!target.reachable) throw new Error('Proto Local Agent is unavailable. Reopen Proto and try again.');
                    await inspect(provider, target, signal);
                  }, 'setup');
                }}>Check again</button>}
              {phase === 'setup' && bridge?.reachable && agentMissing && provider === 'antigravity' &&
                <a className={styles.helperAction} href="https://antigravity.google/docs/cli-getting-started" target="_blank" rel="noreferrer">Install Antigravity CLI</a>}
              {phase === 'setup' && bridge?.reachable &&
                <button type="button" className={styles.helperAction} onClick={() => void perform(signal => inspect(provider, bridge, signal), 'setup')}>Check again</button>}
              {phase === 'setup' && bridge?.reachable && bridge.subscriptionSetup && provider !== 'antigravity' && agentMissing &&
                <button type="button" className={styles.signInButton} data-dialog-primary onClick={() => start(provider, true)}>
                  Sign in with {agent.title} Subscription
                </button>}
              {phase === 'sign-in' && <button type="button" className={styles.signInButton} data-dialog-primary onClick={() => start(provider, false)}>
                Sign in with {agent.title}{provider !== 'antigravity' ? ' Subscription' : ''}
              </button>}
              {phase === 'waiting' && <>
                <button type="button" className={styles.helperAction} onClick={() => checkSignIn(provider)}>Check sign-in</button>
                {account.url && <a className={styles.helperAction} data-dialog-primary href={account.url} target="_blank" rel="noreferrer">Open {agent.title} sign-in</a>}
              </>}
              {phase === 'connected' && <button type="button" className={styles.signInButton} data-dialog-primary onClick={close}>Done</button>}
            </footer>
          </>}
        </dialog>
        <footer className={styles.footer}>
          <button type="button" className={styles.secondaryBtn} onClick={onBack}>
            {canGoBack ? 'Back' : 'Skip for now'}
          </button>
          <button
            type="button"
            className={styles.continueBtn}
            disabled={!hasConnected}
            onClick={() => onContinue(connectedAgent)}
          >
            Continue
          </button>
        </footer>
      </section>

      <aside className={styles.right} aria-label="Proto.dsgn interactive brand canvas">
        <div className={styles.showcaseFrame} data-testid="onboarding-showcase-frame">
          <div className={styles.showcaseMesh} aria-hidden="true">
            <span className={styles.meshOrbA} />
            <span className={styles.meshOrbB} />
            <span className={styles.meshOrbC} />
          </div>
          <div className={styles.showcaseGlass}>
            <SvgParticles />
          </div>
        </div>
      </aside>
    </main>
  );
}
