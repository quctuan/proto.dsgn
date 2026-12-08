'use client';

import { ArrowCounterClockwiseIcon as RefreshCw } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { ArrowUpRightIcon as ArrowUpRight } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CopyIcon as Copy } from '@phosphor-icons/react/dist/ssr/Copy';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AgentIcon } from '../../src/components/AgentIcon';
import { ProtoWordmark } from '../../src/components/ProtoBrand';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { SvgParticles } from '../../src/components/SvgParticles';
import { fetchAgents } from '../../src/providers/registry';
import {
  discoverLocalBridge,
  fetchLocalBridge,
  LOCAL_BRIDGE_ORIGIN,
  LOCAL_BRIDGE_INSTALL_COMMAND,
  type LocalBridgeStatus,
} from '../../src/runtime/local-ai-bridge';
import { LocalCompanionError, openLocalCompanion } from '../../src/runtime/local-ai-companion';
import { workbenchAgentStatus, type WorkbenchAgentId } from './agent-options';
import styles from './local-ai-onboarding.module.css';

export const LOCAL_AI_ONBOARDED_KEY = 'proto.dsgn:local-ai-onboarded:v1';

interface ProviderState {
  status: 'checking' | 'ready' | 'signed-out' | 'unavailable';
}

type LocalAgentId = 'claude' | 'codex' | 'antigravity';

const connectionMessages = {
  'permission-denied': 'Browser access was blocked. Select Try again to connect through the local Workbench.',
  'permission-required': 'Browser access wasn’t granted. Select Try again to connect through the local Workbench.',
  'offline': 'Proto Cloud couldn’t reach the agent directly. Select Try again to open the local Workbench.',
  'timeout': 'The connection timed out. Select Try again to open the local Workbench.',
  'update-required': 'Update Proto Local Agent using setup below, then select Try again.',
  'unresponsive': 'The agent didn’t return your AI accounts. Select Try again or run setup below to restart it.',
} satisfies Record<NonNullable<LocalBridgeStatus['reason']>, string>;

export interface LocalAiOnboardingProps {
  /** True when opened from inside the Workbench (shows "Back"); false on initial launch (shows "Skip for now"). */
  canGoBack?: boolean;
  /** True when rendered on Cloud — connects to the teammate's local daemon on this device. */
  cloudMode?: boolean;
  preferredAgent?: WorkbenchAgentId;
  onContinue: (preferredAgent: WorkbenchAgentId | null) => void;
  onBack: () => void;
}

function cloudOnboardingUrl() {
  const url = new URL(window.location.href);
  url.searchParams.set('signin', '1');
  return url.href;
}

export function LocalAiOnboarding({
  canGoBack = false,
  cloudMode = false,
  preferredAgent,
  onContinue,
  onBack,
}: LocalAiOnboardingProps) {
  const [bridgeState, setBridgeState] = useState<'checking' | 'connected' | 'offline'>(
    cloudMode ? 'checking' : 'connected',
  );
  const [bridgeReason, setBridgeReason] = useState<LocalBridgeStatus['reason']>(undefined);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [activeProvider, setActiveProvider] = useState<LocalAgentId>();
  const [preferCompanion, setPreferCompanion] = useState(false);
  const [openingCompanion, setOpeningCompanion] = useState(false);
  const [companionError, setCompanionError] = useState<LocalCompanionError>();
  const bridgeBaseRef = useRef<string>('');
  const connectionAttempt = useRef<AbortController | null>(null);
  const activeCheck = useRef<{ userInitiated: boolean } | null>(null);
  const [claude, setClaude] = useState<ProviderState>({ status: 'checking' });
  const [codex, setCodex] = useState<ProviderState>({ status: 'checking' });
  const [antigravity, setAntigravity] = useState<ProviderState>({ status: 'checking' });
  const [signingIn, setSigningIn] = useState<LocalAgentId | null>(null);
  const [codexAuthUrl, setCodexAuthUrl] = useState<string | null>(null);
  const [helper, setHelper] = useState<{
    tone: 'info' | 'error';
    message: string;
    command?: string;
    url?: string;
    urlLabel?: string;
  } | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const setupDetails = useRef<HTMLDetailsElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const providerListRef = useRef<HTMLDivElement>(null);
  const providerGroupId = useId();
  const [selectedAgent, setSelectedAgent] = useState(preferredAgent);
  const needsBridge = cloudMode && bridgeState !== 'connected';
  const bridgeChecking = openingCompanion || checkingConnection || bridgeState === 'checking';
  const wasDisconnected = useRef(needsBridge);

  useEffect(() => {
    if (cloudMode) headingRef.current?.focus({ preventScroll: true });
  }, [cloudMode]);

  async function activateProvider(id: LocalAgentId, signIn: () => Promise<void>) {
    setCompanionError(undefined);
    const rechecking = activeProvider === id && Boolean(helper?.command || helper?.url);
    setActiveProvider(id);
    setSelectedAgent(id);
    if (needsBridge) {
      setHelper(null);
      const attempt = new AbortController();
      connectionAttempt.current = attempt;
      try {
        if (preferCompanion) {
          setOpeningCompanion(true);
          await openLocalCompanion(LOCAL_BRIDGE_ORIGIN, attempt.signal);
          setOpeningCompanion(false);
        }
        const bridge = await checkProviders(true, attempt.signal);
        if (attempt.signal.aborted || !bridge?.reachable ||
            bridge.agents?.some(agent => agent.id === id && agent.available && agent.authStatus === 'ok')) {
          return;
        }
      } catch (error) {
        if (!attempt.signal.aborted) {
          setCompanionError(error instanceof LocalCompanionError ? error
            : new LocalCompanionError('Could not open the local Workbench. Select Try again or run setup below.', true));
        }
        return;
      } finally {
        if (connectionAttempt.current === attempt) {
          connectionAttempt.current = null;
          setOpeningCompanion(false);
        }
      }
    } else if (rechecking) {
      const bridge = await checkProviders(true);
      if (bridge?.reachable && !bridge.agents?.some(agent => agent.id === id && agent.available && agent.authStatus === 'ok')) {
        setHelper(current => current && {
          ...current,
          tone: 'error',
          message: 'This account is still signed out. Finish the steps below, then select Check sign-in again.',
        });
      }
      return;
    }
    await signIn();
  }

  useEffect(() => {
    if (wasDisconnected.current && activeProvider && !needsBridge) {
      providerListRef.current?.focus({ preventScroll: true });
    }
    wasDisconnected.current = needsBridge;
  }, [activeProvider, needsBridge]);

  const checkProviders = useCallback(async (userInitiated = false, signal?: AbortSignal) => {
    if (activeCheck.current && (!userInitiated || activeCheck.current.userInitiated)) return;
    const check = { userInitiated };
    activeCheck.current = check;
    if (userInitiated) {
      setCheckingConnection(true);
    }
    try {
      if (cloudMode) {
        const bridge = await discoverLocalBridge({ userInitiated, signal });
        if (signal?.aborted || activeCheck.current !== check) return;
        const provider = (id: WorkbenchAgentId): ProviderState => {
          const agent = bridge.agents?.find(item => item.id === id);
          return {
            status: !agent?.available ? 'unavailable' : agent.authStatus === 'ok' ? 'ready' : 'signed-out',
          };
        };
        bridgeBaseRef.current = bridge.baseUrl;
        setBridgeState(bridge.reachable ? 'connected' : 'offline');
        setBridgeReason(bridge.reason);
        setPreferCompanion(previous => !bridge.reachable && (
          bridge.preferCompanion === true || bridge.reason === 'permission-denied' || bridge.reason === 'offline' ||
          ((userInitiated || previous) && (bridge.reason === 'permission-required' || bridge.reason === 'timeout'))
        ));
        const detectedCodex = provider('codex');
        setCodex(detectedCodex);
        setClaude(provider('claude'));
        setAntigravity(provider('antigravity'));
        if (detectedCodex.status === 'ready') {
          setCodexAuthUrl(null);
          setHelper(current => current?.urlLabel === 'Open sign-in page' ? null : current);
        }
        return bridge;
      }

      const [agents, codexRes, claudeRes, agyRes] = await Promise.all([
        fetchAgents({ throwOnError: false }),
        fetch('/api/workbench/codex-login', { cache: 'no-store' })
          .then(async (r) => (r.ok ? ((await r.json()) as { installed?: boolean; connected?: boolean }) : null))
          .catch(() => null),
        fetch('/api/workbench/claude-login', { cache: 'no-store' })
          .then(async (r) => (r.ok ? ((await r.json()) as { installed?: boolean; connected?: boolean }) : null))
          .catch(() => null),
        fetch('/api/workbench/antigravity-login', { cache: 'no-store' })
          .then(async (r) => (r.ok ? ((await r.json()) as { installed?: boolean; connected?: boolean }) : null))
          .catch(() => null),
      ]);

      if (signal?.aborted || activeCheck.current !== check) return;
      if (userInitiated) setHelper(null);
      const codexAgentStatus = workbenchAgentStatus(agents, 'codex');
      const codexConnected = codexRes?.connected === true || codexAgentStatus === 'ready';
      const codexInstalled = codexRes?.installed === true || codexAgentStatus !== 'unavailable';
      setCodex({
        status: codexConnected ? 'ready' : codexInstalled ? 'signed-out' : 'unavailable',
      });
      if (codexConnected) {
        setCodexAuthUrl(null);
      }

      const claudeAgentStatus = workbenchAgentStatus(agents, 'claude');
      const claudeConnected = claudeRes?.connected === true || claudeAgentStatus === 'ready';
      const claudeInstalled = claudeRes?.installed === true || claudeAgentStatus !== 'unavailable';
      setClaude({
        status: claudeConnected ? 'ready' : claudeInstalled ? 'signed-out' : 'unavailable',
      });

      const agyAgentStatus = workbenchAgentStatus(agents, 'antigravity');
      const agyConnected = agyRes?.connected === true || agyAgentStatus === 'ready';
      const agyInstalled = agyRes?.installed === true || agyAgentStatus !== 'unavailable';
      setAntigravity({
        status: agyConnected ? 'ready' : agyInstalled ? 'signed-out' : 'unavailable',
      });
    } catch {
      if (signal?.aborted || activeCheck.current !== check) return;
      setCodex({ status: 'unavailable' });
      setClaude({ status: 'unavailable' });
      setAntigravity({ status: 'unavailable' });
      if (cloudMode) {
        setBridgeState('offline');
        setBridgeReason('unresponsive');
      }
    } finally {
      if (activeCheck.current === check) {
        activeCheck.current = null;
        setCheckingConnection(false);
      }
    }
  }, [cloudMode]);

  useEffect(() => {
    void checkProviders();
    return () => {
      connectionAttempt.current?.abort();
      connectionAttempt.current = null;
      activeCheck.current = null;
    };
  }, [checkProviders]);

  // Re-check automatically when returning from browser OAuth tab or Terminal
  useEffect(() => {
    const onFocus = () => void checkProviders();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [checkProviders]);

  // Poll every 2.5s while a ChatGPT OAuth tab is open until connected
  useEffect(() => {
    if (!codexAuthUrl || codex.status === 'ready') return;
    const poll = window.setInterval(() => void checkProviders(), 2500);
    const expire = window.setTimeout(() => {
      window.clearInterval(poll);
      setCodexAuthUrl(null);
      setHelper(current => current?.url === codexAuthUrl
        ? { tone: 'error', message: 'ChatGPT sign-in expired. Select Sign in to start again.' }
        : current);
    }, 5 * 60_000);
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(expire);
    };
  }, [codexAuthUrl, codex.status, checkProviders]);

  async function postProviderLogin(provider: LocalAgentId) {
    const response = await fetchLocalBridge(`/api/workbench/${provider}-login`, bridgeBaseRef.current, {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: response.ok, data };
  }

  async function handleSignInCodex() {
    setSigningIn('codex');
    setHelper(null);
    try {
      const { ok, data } = await postProviderLogin('codex');
      const url = typeof data.url === 'string' ? data.url : undefined;
      const error = typeof data.error === 'string' ? data.error : undefined;
      if (!ok || !url) {
        setHelper({
          tone: 'error',
          message:
            error ||
            'Codex CLI was not found on this machine. Install it and sign in with your ChatGPT account, then click Check sign-in.',
          command: 'npm install -g @openai/codex && codex login',
        });
        return;
      }
      setCodexAuthUrl(url);
      window.open(url, '_blank', 'noopener,noreferrer');
      setHelper({
        tone: 'info',
        message: 'Finish ChatGPT sign-in in your browser. Select Open sign-in page if the tab didn’t open.',
        url,
        urlLabel: 'Open sign-in page',
      });
    } catch {
      setHelper({
        tone: 'error',
        message: 'Could not start ChatGPT sign-in. Check that Proto Local Agent is running and select Sign in again.',
      });
    } finally {
      setSigningIn(null);
    }
  }

  async function handleSignInClaude() {
    setSigningIn('claude');
    setHelper(null);
    try {
      const { ok, data } = await postProviderLogin('claude');
      const installed = data.installed !== false;
      const error = typeof data.error === 'string' ? data.error : undefined;
      const message = typeof data.message === 'string' ? data.message : undefined;
      const command = typeof data.command === 'string' ? data.command : undefined;
      if (!ok || !installed) {
        setHelper({
          tone: 'info',
          message:
            error ||
            'Install Claude Code CLI and sign in with your Claude, then click Check sign-in.',
          command: command || 'npm install -g @anthropic-ai/claude-code && claude',
        });
        return;
      }
      setHelper({
        tone: 'info',
        message:
          message ||
          'Run this command in Terminal to sign in to Claude, then click Check sign-in.',
        command: command || 'claude auth login',
      });
    } catch {
      setHelper({
        tone: 'error',
        message: 'Could not start Claude sign-in. Check that Proto Local Agent is running and select Sign in again.',
      });
    } finally {
      setSigningIn(null);
    }
  }

  async function handleSignInAntigravity() {
    setSigningIn('antigravity');
    setHelper(null);
    try {
      const { ok, data } = await postProviderLogin('antigravity');
      const installed = data.installed !== false;
      if (!ok || !installed) {
        setHelper({
          tone: 'info',
          message:
            'Install the latest Antigravity CLI, run `agy` in Terminal to sign in, then select Check sign-in.',
          url: 'https://antigravity.google/docs/cli-getting-started',
          urlLabel: 'Install Antigravity CLI',
        });
        return;
      }
      setHelper({
        tone: 'info',
        message:
          'Run `agy` in Terminal to sign in, then select Check sign-in. Update the CLI if Proto still asks you to sign in.',
        command: 'agy',
      });
    } catch {
      setHelper({
        tone: 'error',
        message: 'Could not start Antigravity sign-in. Check that Proto Local Agent is running and select Sign in again.',
      });
    } finally {
      setSigningIn(null);
    }
  }

  async function copyCommand(cmd: string) {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopyState('copied');
      window.setTimeout(() => setCopyState(current => current === 'copied' ? 'idle' : current), 1800);
    } catch {
      if (setupDetails.current) setupDetails.current.open = true;
      setCopyState('failed');
    }
  }

  const providers = [
    { id: 'claude', label: 'Claude', state: claude, signIn: handleSignInClaude },
    { id: 'codex', label: 'ChatGPT', state: codex, signIn: handleSignInCodex },
    { id: 'antigravity', label: 'Antigravity', state: antigravity, signIn: handleSignInAntigravity },
  ] as const;
  const readyProviders = providers.filter(provider => provider.state.status === 'ready');
  const selectedProvider = readyProviders.find(provider => provider.id === selectedAgent);
  const connectedAgent = selectedProvider?.id
    ?? (!cloudMode || (!activeProvider && readyProviders.length === 1) ? readyProviders[0]?.id ?? null : null);
  const hasConnected = readyProviders.length > 0;
  const checkingInitial =
    claude.status === 'checking' && codex.status === 'checking' && antigravity.status === 'checking';
  const signInLabel =
    signingIn === 'codex'
      ? 'Connecting ChatGPT…'
      : signingIn === 'claude'
        ? 'Checking Claude Code CLI…'
        : signingIn === 'antigravity'
          ? 'Checking Antigravity CLI…'
          : null;

  const bridgeFeedback: typeof helper = !activeProvider || !needsBridge ? null
    : bridgeChecking
      ? { tone: 'info', message: openingCompanion
        ? 'Select Connect in the local Workbench window. If it can’t open, run setup below.'
        : 'Allow access to apps on your device if asked.',
        command: openingCompanion ? LOCAL_BRIDGE_INSTALL_COMMAND : undefined } as const
      : { tone: 'error', message: companionError?.message || connectionMessages[bridgeReason ?? 'offline'],
        command: companionError ? (companionError.suggestSetup ? LOCAL_BRIDGE_INSTALL_COMMAND : undefined)
          : bridgeReason === 'update-required' || bridgeReason === 'unresponsive' || bridgeReason === 'offline'
            ? LOCAL_BRIDGE_INSTALL_COMMAND : undefined } as const;

  function renderHelp(content: NonNullable<typeof helper>, setup: boolean, inline: boolean) {
    return (
      <div className={inline ? styles.providerHelp : styles.helperBox} data-tone={content.tone}>
        <span id="local-agent-help" role={content.tone === 'error' ? 'alert' : 'status'}>{content.message}</span>
        {content.command && (
          <div className={styles.commandRow}>
            {setup ? <details ref={setupDetails} className={styles.setupCommand}>
              <summary>Setup command for macOS</summary>
              <span>Requires <a href="https://nodejs.org/en/download" target="_blank" rel="noreferrer">Node.js 24</a>.</span>
              <code>{content.command}</code>
            </details> : <code>{content.command}</code>}
            <button type="button" className={styles.helperButton} aria-label="Copy terminal command"
              onClick={() => void copyCommand(content.command!)}>
              {copyState === 'copied' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              <span>{copyState === 'copied' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}
        {content.command && copyState === 'failed' && <span role="status">Select and copy the command manually.</span>}
        {content.url && (
          <a href={content.url} target="_blank" rel="noreferrer" className={styles.helperLink}>
            <span>{content.urlLabel || 'Open sign-in page'}</span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </a>
        )}
        {!inline && (
          <button type="button" className={styles.helperButton} disabled={checkingConnection}
            onClick={() => void checkProviders(true)}>
            <RefreshCw size={12} aria-hidden="true" />
            <span>{checkingConnection ? 'Checking…' : 'Check sign-in'}</span>
          </button>
        )}
        {inline && setup && !bridgeChecking && window.self !== window.top && (
          <a className={styles.helperLink} href={cloudOnboardingUrl()} target="_blank" rel="noreferrer">
            Open Proto in browser <ArrowUpRight size={12} aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  return (
    <main className={styles.page}>
      {!cloudMode && signInLabel && <ProtoLoadingOverlay variant="fullscreen" label={signInLabel} />}
      <section className={styles.left} aria-label="Connect your AI account">
        <header className={styles.topBar}>
          <div className={styles.brand}>
            <ProtoWordmark size={20} fontSize={15} />
          </div>
          <div className={styles.statusPill} role="status">
            <span className={styles.statusDot} data-connected={hasConnected} aria-hidden="true" />
            <span>
              {hasConnected
                ? 'AI connected'
                : cloudMode
                  ? bridgeChecking
                    ? 'Connecting local agent…'
                    : bridgeState === 'offline'
                      ? bridgeReason === 'permission-required' || bridgeReason === 'offline' ? 'Local agent not connected'
                        : bridgeReason === 'permission-denied' ? 'Browser access blocked' : 'Local agent offline'
                      : 'Local agent ready'
                  : 'Local mode'}
            </span>
          </div>
        </header>

        <div className={styles.main}>
          <div className={styles.headingBlock}>
            <h1 ref={headingRef} tabIndex={-1} className={styles.title}>Use your own AI</h1>
          </div>

          <div ref={providerListRef} className={styles.providerCard} role="list" aria-label="AI account providers" tabIndex={-1}>
            {!cloudMode && checkingInitial && (
              <ProtoLoadingOverlay variant="panel" loaderSize={24} label="Checking local AI accounts…" />
            )}
            {providers.map(({ id, label, state, signIn }) => {
              const active = activeProvider === id;
              const inlineHelp = cloudMode && active && state.status !== 'ready' ? bridgeFeedback ?? helper : null;
              const canceling = active && needsBridge && bridgeChecking && connectionAttempt.current !== null;
              const action = canceling ? 'Cancel'
                : signingIn === id && id === 'codex' ? 'Connecting…'
                : signingIn === id || (active && checkingConnection) ? 'Checking…'
                : needsBridge ? active && inlineHelp?.tone === 'error' ? 'Try again' : 'Connect'
                : inlineHelp?.command || inlineHelp?.url ? 'Check sign-in' : 'Sign in';
              return (
                <div className={styles.providerItem} role="listitem" key={id}>
                  <div className={styles.providerRow} data-selected={cloudMode && connectedAgent === id}>
                    <div className={styles.providerInfo}>
                      <span className={styles.iconTile} aria-hidden="true">
                        <AgentIcon id={id} size={18} />
                      </span>
                      <div className={styles.providerMeta}>
                        <span id={`${providerGroupId}-${id}`} className={styles.providerName}>{label}</span>
                      </div>
                    </div>
                    <div className={styles.providerActions}>
                      {state.status === 'ready' ? (
                        <>
                          <span className={styles.connectedBadge} data-testid={`${id}-connected`}>
                            <Check size={13} weight="bold" aria-hidden="true" />
                            Connected
                          </span>
                          {cloudMode && (
                            <label className={styles.providerChoice}>
                              <input type="radio" name={providerGroupId} value={id}
                                aria-labelledby={`${providerGroupId}-${id}`} checked={connectedAgent === id}
                                onChange={() => setSelectedAgent(id)} />
                            </label>
                          )}
                        </>
                      ) : (
                        <button type="button" className={styles.signInButton}
                          aria-label={cloudMode ? `${action} ${label}` : undefined}
                          disabled={!canceling && (signingIn !== null || bridgeChecking || state.status === 'checking')}
                          aria-describedby={inlineHelp ? 'local-agent-help' : undefined}
                          onClick={() => {
                            if (canceling) {
                              connectionAttempt.current?.abort();
                              setActiveProvider(undefined);
                            } else {
                              void (cloudMode ? activateProvider(id, signIn) : signIn());
                            }
                          }}>
                          {action}
                        </button>
                      )}
                    </div>
                  </div>
                  {inlineHelp && renderHelp(inlineHelp, needsBridge, true)}
                </div>
              );
            })}
          </div>

          {!cloudMode && helper && renderHelp(helper, false, false)}
        </div>

        <footer className={styles.footer}>
          <button type="button" className={styles.secondaryBtn} onClick={onBack}>
            {canGoBack ? 'Back' : 'Skip for now'}
          </button>
          <button
            type="button"
            className={styles.continueBtn}
            disabled={!connectedAgent || bridgeChecking || signingIn !== null}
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
