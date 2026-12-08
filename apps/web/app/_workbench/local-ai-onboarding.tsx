'use client';

import { ArrowCounterClockwiseIcon as RefreshCw } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { ArrowUpRightIcon as ArrowUpRight } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CopyIcon as Copy } from '@phosphor-icons/react/dist/ssr/Copy';
import { PlugsConnectedIcon as PlugsConnected } from '@phosphor-icons/react/dist/ssr/PlugsConnected';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { workbenchAgentStatus, type WorkbenchAgentId } from './agent-options';
import styles from './local-ai-onboarding.module.css';

export const LOCAL_AI_ONBOARDED_KEY = 'proto.dsgn:local-ai-onboarded:v1';

interface ProviderState {
  status: 'checking' | 'ready' | 'signed-out' | 'unavailable';
}

export interface LocalAiOnboardingProps {
  /** True when opened from inside the Workbench (shows "Back"); false on initial launch (shows "Skip for now"). */
  canGoBack?: boolean;
  /** True when rendered on Cloud — connects to the teammate's local daemon on this device. */
  cloudMode?: boolean;
  onContinue: (preferredAgent: WorkbenchAgentId | null) => void;
  onBack: () => void;
}

function offlineHelper(reason: LocalBridgeStatus['reason'], checking: boolean, attempted: boolean) {
  if (checking) {
    return { tone: 'info', message: 'Allow access to apps on your device if your browser asks.' } as const;
  }
  if (reason === 'permission-denied') {
    return { tone: 'error', message: 'Open this link in a browser tab. In site settings, allow Apps on device, Loopback network, or Local network access, then try again.' } as const;
  }
  if (reason === 'unresponsive') {
    return { tone: 'error', message: 'Proto Local Agent did not finish checking your AI accounts. Try again or run setup to restart it.', command: LOCAL_BRIDGE_INSTALL_COMMAND } as const;
  }
  return {
    tone: reason === 'update-required' || attempted ? 'error' : 'info',
    message: reason === 'update-required'
      ? 'Run setup to update Proto Local Agent, then try again.'
      : reason === 'timeout'
        ? 'Connection timed out. Check for a browser permission prompt, then try again.'
        : attempted
          ? 'Could not reach Proto Local Agent. Run setup on this Mac or open the local Workbench to check that it is running.'
          : 'Connect to Proto Local Agent on this Mac. For first-time setup, run the command below in Terminal.',
    command: LOCAL_BRIDGE_INSTALL_COMMAND,
  } as const;
}

export function LocalAiOnboarding({
  canGoBack = false,
  cloudMode = false,
  onContinue,
  onBack,
}: LocalAiOnboardingProps) {
  const [bridgeState, setBridgeState] = useState<'checking' | 'connected' | 'offline'>(
    cloudMode ? 'checking' : 'connected',
  );
  const [bridgeReason, setBridgeReason] = useState<LocalBridgeStatus['reason']>(undefined);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [attemptedConnection, setAttemptedConnection] = useState(false);
  const bridgeBaseRef = useRef<string>('');
  const activeCheck = useRef<{ userInitiated: boolean } | null>(null);
  const [claude, setClaude] = useState<ProviderState>({ status: 'checking' });
  const [codex, setCodex] = useState<ProviderState>({ status: 'checking' });
  const [antigravity, setAntigravity] = useState<ProviderState>({ status: 'checking' });
  const [signingIn, setSigningIn] = useState<'claude' | 'codex' | 'antigravity' | null>(null);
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

  const checkProviders = useCallback(async (userInitiated = false) => {
    if (activeCheck.current && (!userInitiated || activeCheck.current.userInitiated)) return;
    const check = { userInitiated };
    activeCheck.current = check;
    if (userInitiated) {
      setCheckingConnection(true);
      if (cloudMode) setAttemptedConnection(true);
    }
    try {
      if (cloudMode) {
        const bridge = await discoverLocalBridge({ userInitiated });
        if (activeCheck.current !== check) return;
        const provider = (id: WorkbenchAgentId): ProviderState => {
          const agent = bridge.agents?.find(item => item.id === id);
          return {
            status: !agent?.available ? 'unavailable' : agent.authStatus === 'ok' ? 'ready' : 'signed-out',
          };
        };
        bridgeBaseRef.current = bridge.baseUrl;
        setBridgeState(bridge.reachable ? 'connected' : 'offline');
        setBridgeReason(bridge.reason);
        const detectedCodex = provider('codex');
        setCodex(detectedCodex);
        setClaude(provider('claude'));
        setAntigravity(provider('antigravity'));
        if (detectedCodex.status === 'ready') {
          setCodexAuthUrl(null);
          setHelper(current => current?.urlLabel === 'Open sign-in page' ? null : current);
        }
        return;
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

      if (activeCheck.current !== check) return;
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
      if (activeCheck.current !== check) return;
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
    return () => { activeCheck.current = null; };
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

  async function postProviderLogin(provider: 'codex' | 'claude' | 'antigravity') {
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
        message: 'Complete ChatGPT sign-in in your browser tab. This page detects your session automatically.',
        url,
        urlLabel: 'Open sign-in page',
      });
    } catch {
      setHelper({
        tone: 'error',
        message: 'Could not reach the local daemon to start ChatGPT sign-in. Make sure proto.dsgn is running locally.',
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
        message: 'Could not check Claude Code CLI on the local daemon.',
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
        message: 'Could not check Antigravity CLI on the local daemon.',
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

  const connectedAgent: WorkbenchAgentId | null =
    claude.status === 'ready'
      ? 'claude'
      : codex.status === 'ready'
        ? 'codex'
        : antigravity.status === 'ready'
          ? 'antigravity'
          : null;
  const hasConnected = connectedAgent !== null;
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

  return (
    <main className={styles.page}>
      {signInLabel && <ProtoLoadingOverlay variant="fullscreen" label={signInLabel} />}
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
                  ? checkingConnection || bridgeState === 'checking'
                    ? 'Connecting local agent…'
                    : bridgeState === 'offline'
                      ? bridgeReason === 'permission-required' ? 'Local agent not connected' : 'Local agent offline'
                      : 'Local agent ready'
                  : 'Local mode'}
            </span>
          </div>
        </header>

        <div className={styles.main}>
          <div className={styles.headingBlock}>
            <h1 className={styles.title}>Use your own AI</h1>
          </div>

          <div className={styles.providerCard} role="list" aria-label="AI account providers">
            {checkingInitial && (
              <ProtoLoadingOverlay variant="panel" loaderSize={24} label="Checking local AI accounts…" />
            )}
            {/* Row 1: Claude */}
            <div className={styles.providerRow} role="listitem">
              <div className={styles.providerInfo}>
                <span className={styles.iconTile} aria-hidden="true">
                  <AgentIcon id="claude" size={18} />
                </span>
                <div className={styles.providerMeta}>
                  <span className={styles.providerName}>Claude</span>
                </div>
              </div>
              <div className={styles.providerActions}>
                {claude.status === 'ready' ? (
                  <span className={styles.connectedBadge} data-testid="claude-connected">
                    <Check size={13} weight="bold" />
                    Connected
                  </span>
                ) : (
                  <button
                    type="button"
                    className={styles.signInButton}
                    disabled={signingIn !== null || checkingConnection || claude.status === 'checking' || bridgeState === 'offline'}
                    aria-describedby={bridgeState === 'offline' ? 'local-agent-help' : undefined}
                    onClick={() => void handleSignInClaude()}
                  >
                    {signingIn === 'claude' ? 'Checking…' : 'Sign in'}
                  </button>
                )}
              </div>
            </div>

            {/* Row 2: ChatGPT */}
            <div className={styles.providerRow} role="listitem">
              <div className={styles.providerInfo}>
                <span className={styles.iconTile} aria-hidden="true">
                  <AgentIcon id="codex" size={18} />
                </span>
                <div className={styles.providerMeta}>
                  <span className={styles.providerName}>ChatGPT</span>
                </div>
              </div>
              <div className={styles.providerActions}>
                {codex.status === 'ready' ? (
                  <span className={styles.connectedBadge} data-testid="codex-connected">
                    <Check size={13} weight="bold" />
                    Connected
                  </span>
                ) : (
                  <button
                    type="button"
                    className={styles.signInButton}
                    disabled={signingIn !== null || checkingConnection || codex.status === 'checking' || bridgeState === 'offline'}
                    aria-describedby={bridgeState === 'offline' ? 'local-agent-help' : undefined}
                    onClick={() => void handleSignInCodex()}
                  >
                    {signingIn === 'codex' ? 'Connecting…' : 'Sign in'}
                  </button>
                )}
              </div>
            </div>

            {/* Row 3: Antigravity */}
            <div className={styles.providerRow} role="listitem">
              <div className={styles.providerInfo}>
                <span className={styles.iconTile} aria-hidden="true">
                  <AgentIcon id="antigravity" size={18} />
                </span>
                <div className={styles.providerMeta}>
                  <span className={styles.providerName}>Antigravity</span>
                </div>
              </div>
              <div className={styles.providerActions}>
                {antigravity.status === 'ready' ? (
                  <span className={styles.connectedBadge} data-testid="antigravity-connected">
                    <Check size={13} weight="bold" />
                    Connected
                  </span>
                ) : (
                  <button
                    type="button"
                    className={styles.signInButton}
                    disabled={signingIn !== null || checkingConnection || antigravity.status === 'checking' || bridgeState === 'offline'}
                    aria-describedby={bridgeState === 'offline' ? 'local-agent-help' : undefined}
                    onClick={() => void handleSignInAntigravity()}
                  >
                    {signingIn === 'antigravity' ? 'Checking…' : 'Sign in'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {(helper || (cloudMode && bridgeState === 'offline')) && (() => {
            const isBridgeOffline = cloudMode && bridgeState === 'offline';
            const activeHelper: typeof helper = isBridgeOffline ? offlineHelper(bridgeReason, checkingConnection, attemptedConnection) : helper;
            if (!activeHelper) return null;
            return (
              <div
                className={styles.helperBox}
                data-tone={activeHelper.tone}
              >
                <span id="local-agent-help" role={activeHelper.tone === 'error' ? 'alert' : 'status'}>{activeHelper.message}</span>
                {activeHelper.command && (
                  <div className={styles.commandRow}>
                    {isBridgeOffline ? <details ref={setupDetails} className={styles.setupCommand}>
                      <summary>Setup command for macOS</summary>
                      <span>Requires <a href="https://nodejs.org/en/download" target="_blank" rel="noreferrer">Node.js 24</a>.</span>
                      <code>{activeHelper.command}</code>
                    </details> : <code>{activeHelper.command}</code>}
                    <button
                      type="button"
                      className={styles.helperButton}
                      aria-label="Copy terminal command"
                      onClick={() => void copyCommand(activeHelper.command!)}
                    >
                      {copyState === 'copied' ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copyState === 'copied' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
                {activeHelper.command && copyState === 'failed' && <span role="status">Select and copy the command manually.</span>}
                <div className={styles.helperActions}>
                  {isBridgeOffline && (
                    <button
                      type="button"
                      className={styles.helperPrimaryButton}
                      disabled={checkingConnection}
                      onClick={() => void checkProviders(true)}
                    >
                      <PlugsConnected size={13} />
                      <span>{checkingConnection ? 'Connecting…' : attemptedConnection ? 'Try again' : 'Connect local agent'}</span>
                    </button>
                  )}
                  {isBridgeOffline && attemptedConnection && !checkingConnection && bridgeReason !== 'permission-denied' && (
                    <a href={LOCAL_BRIDGE_ORIGIN} target="_blank" rel="noreferrer" className={styles.helperLink}>
                      Open local Workbench <ArrowUpRight size={12} aria-hidden="true" />
                    </a>
                  )}
                  {activeHelper.url && (
                    <a
                      href={activeHelper.url}
                      target="_blank"
                      rel="noreferrer"
                      className={styles.helperLink}
                    >
                      <span>{activeHelper.urlLabel || 'Open sign-in page'}</span>
                      <ArrowUpRight size={12} />
                    </a>
                  )}
                  {!isBridgeOffline && <button
                    type="button"
                    className={styles.helperButton}
                    disabled={checkingConnection}
                    onClick={() => void checkProviders(true)}
                  >
                    <RefreshCw size={12} />
                    <span>
                      {checkingConnection
                        ? 'Checking…'
                        : 'Check sign-in'}
                    </span>
                  </button>}
                </div>
              </div>
            );
          })()}
        </div>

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
