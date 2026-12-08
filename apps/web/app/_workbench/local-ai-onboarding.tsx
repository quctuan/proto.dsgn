'use client';

import { ArrowCounterClockwiseIcon as RefreshCw } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { ArrowUpRightIcon as ArrowUpRight } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CopyIcon as Copy } from '@phosphor-icons/react/dist/ssr/Copy';
import { PlugsConnectedIcon as PlugsConnected } from '@phosphor-icons/react/dist/ssr/PlugsConnected';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AgentIcon } from '../../src/components/AgentIcon';
import { ProtoWordmark } from '../../src/components/ProtoBrand';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { SvgParticles } from '../../src/components/SvgParticles';
import { fetchAgents } from '../../src/providers/registry';
import {
  bridgeUrl,
  buildBridgePairUrl,
  getOrCreateBridgeChannelId,
  LOCAL_BRIDGE_INSTALL_COMMAND,
  pairRelayBridge,
  probeLocalBridge,
  probeRelayBridge,
  requestRelayLogin,
  type BridgeProvidersPayload,
} from '../../src/runtime/local-ai-bridge';
import { workbenchAgentStatus, type WorkbenchAgentId } from './agent-options';
import styles from './local-ai-onboarding.module.css';

export const LOCAL_AI_ONBOARDED_KEY = 'proto.dsgn:local-ai-onboarded:v1';

interface ProviderState {
  status: 'checking' | 'ready' | 'signed-out' | 'unavailable';
  installed: boolean;
}

export interface LocalAiOnboardingProps {
  /** True when opened from inside the Workbench (shows "Back"); false on initial launch (shows "Skip for now"). */
  canGoBack?: boolean;
  /** True when rendered on Cloud — connects to the teammate's local daemon at 127.0.0.1:29576 or via Supabase Realtime relay. */
  cloudMode?: boolean;
  /** Authenticated Supabase client for Cloud Realtime relay pairing (bypasses browser loopback blocks). */
  supabase?: SupabaseClient;
  onContinue: (preferredAgent: WorkbenchAgentId | null) => void;
  onBack: () => void;
}

type BridgeTransport = 'direct' | 'relay';

export function LocalAiOnboarding({
  canGoBack = false,
  cloudMode = false,
  supabase,
  onContinue,
  onBack,
}: LocalAiOnboardingProps) {
  const [bridgeState, setBridgeState] = useState<'checking' | 'connected' | 'offline'>(
    cloudMode ? 'checking' : 'connected',
  );
  const [bridgeReason, setBridgeReason] = useState<'permission-denied' | 'offline' | null>(null);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const bridgeBaseRef = useRef<string>('');
  const bridgeTransportRef = useRef<BridgeTransport>('direct');
  const bridgeChannelRef = useRef<string>('');
  const [claude, setClaude] = useState<ProviderState>({ status: 'checking', installed: false });
  const [codex, setCodex] = useState<ProviderState>({ status: 'checking', installed: false });
  const [antigravity, setAntigravity] = useState<ProviderState>({ status: 'checking', installed: false });
  const [signingIn, setSigningIn] = useState<'claude' | 'codex' | 'antigravity' | null>(null);
  const [codexAuthUrl, setCodexAuthUrl] = useState<string | null>(null);
  const [helper, setHelper] = useState<{
    tone: 'info' | 'error';
    message: string;
    command?: string;
    url?: string;
    urlLabel?: string;
  } | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const pollRef = useRef<number | null>(null);

  const applyRelayProviders = useCallback((providers?: BridgeProvidersPayload) => {
    const codexInfo = providers?.codex ?? { installed: false, connected: false };
    const claudeInfo = providers?.claude ?? { installed: false, connected: false };
    const agyInfo = providers?.antigravity ?? { installed: false, connected: false };

    setCodex({
      installed: codexInfo.installed,
      status: codexInfo.connected ? 'ready' : codexInfo.installed ? 'signed-out' : 'unavailable',
    });
    if (codexInfo.connected) {
      setCodexAuthUrl(null);
    }
    setClaude({
      installed: claudeInfo.installed,
      status: claudeInfo.connected ? 'ready' : claudeInfo.installed ? 'signed-out' : 'unavailable',
    });
    setAntigravity({
      installed: agyInfo.installed,
      status: agyInfo.connected ? 'ready' : agyInfo.installed ? 'signed-out' : 'unavailable',
    });
  }, []);

  const checkProviders = useCallback(async (options?: { allowPairPopup?: boolean; userInitiated?: boolean }) => {
    const allowPairPopup = options?.allowPairPopup === true;
    const userInitiated = options?.userInitiated === true || allowPairPopup;
    if (userInitiated) {
      setCheckingConnection(true);
    }

    try {
      // When the user explicitly clicks Connect/Sign in while offline, open the pairing
      // popup synchronously on tick 0 of the click gesture so browsers never block it.
      if (cloudMode && allowPairPopup && supabase) {
        const channelId = bridgeChannelRef.current || getOrCreateBridgeChannelId();
        bridgeChannelRef.current = channelId;
        const paired = await pairRelayBridge({ supabase, channelId });
        if (paired.reachable) {
          bridgeTransportRef.current = 'relay';
          setBridgeState('connected');
          setBridgeReason(null);
          setHelper(null);
          applyRelayProviders(paired.providers);
          return paired;
        }
        if (paired.popupBlocked) {
          setBridgeState('offline');
          setHelper({
            tone: 'error',
            message: 'Your browser blocked the pairing window. Open the local pairing link below, then click Check connection.',
            url: buildBridgePairUrl(channelId),
            urlLabel: 'Open local agent pairing',
          });
          return paired;
        }
        setBridgeState('offline');
        setCodex({ installed: false, status: 'unavailable' });
        setClaude({ installed: false, status: 'unavailable' });
        setAntigravity({ installed: false, status: 'unavailable' });
        setHelper({
          tone: 'error',
          message: 'Could not reach Proto Local Agent on 127.0.0.1:29576. Make sure it is running on this Mac, then click Connect local agent.',
          command: LOCAL_BRIDGE_INSTALL_COMMAND,
        });
        return paired;
      }

      const bridge = await probeLocalBridge({ cloudMode });
      bridgeBaseRef.current = bridge.baseUrl;

      if (cloudMode && !bridge.reachable) {
        // Check already-paired Supabase Realtime relay (no popup, works in all browsers).
        if (supabase) {
          const channelId = bridgeChannelRef.current || getOrCreateBridgeChannelId();
          bridgeChannelRef.current = channelId;

          const relay = await probeRelayBridge({ supabase, channelId });
          if (relay.reachable) {
            bridgeTransportRef.current = 'relay';
            setBridgeState('connected');
            setBridgeReason(null);
            setHelper(null);
            applyRelayProviders(relay.providers);
            return relay;
          }
        }

        setBridgeState('offline');
        setBridgeReason(bridge.reason ?? 'offline');
        setCodex({ installed: false, status: 'unavailable' });
        setClaude({ installed: false, status: 'unavailable' });
        setAntigravity({ installed: false, status: 'unavailable' });
        if (userInitiated && !allowPairPopup && bridge.reason !== 'permission-denied') {
          setHelper({
            tone: 'error',
            message: supabase
              ? 'Local agent did not respond yet. Click Connect local agent to pair, or start Proto Local Agent on this Mac first.'
              : 'Could not reach Proto Local Agent on 127.0.0.1:29576. Make sure it is running, then try again.',
            command: LOCAL_BRIDGE_INSTALL_COMMAND,
          });
        } else if (allowPairPopup) {
          setHelper({
            tone: 'error',
            message: 'Could not reach Proto Local Agent on 127.0.0.1:29576. Make sure it is running on this Mac, then click Connect local agent.',
            command: LOCAL_BRIDGE_INSTALL_COMMAND,
          });
        }
        return bridge;
      }

      bridgeTransportRef.current = 'direct';
      setBridgeState('connected');
      setBridgeReason(null);
      if (userInitiated) {
        setHelper(null);
      }
      const base = bridge.baseUrl;
      const [agents, codexRes, claudeRes, agyRes] = await Promise.all([
        cloudMode ? Promise.resolve([]) : fetchAgents({ throwOnError: false }),
        fetch(bridgeUrl('/api/workbench/codex-login', base), { cache: 'no-store' })
          .then(async (r) => (r.ok ? ((await r.json()) as { installed?: boolean; connected?: boolean }) : null))
          .catch(() => null),
        fetch(bridgeUrl('/api/workbench/claude-login', base), { cache: 'no-store' })
          .then(async (r) => (r.ok ? ((await r.json()) as { installed?: boolean; connected?: boolean }) : null))
          .catch(() => null),
        fetch(bridgeUrl('/api/workbench/antigravity-login', base), { cache: 'no-store' })
          .then(async (r) => (r.ok ? ((await r.json()) as { installed?: boolean; connected?: boolean }) : null))
          .catch(() => null),
      ]);

      const codexAgentStatus = cloudMode ? 'unavailable' : workbenchAgentStatus(agents, 'codex');
      const codexConnected = codexRes?.connected === true || codexAgentStatus === 'ready';
      const codexInstalled = codexRes?.installed === true || codexAgentStatus !== 'unavailable';
      setCodex({
        installed: codexInstalled,
        status: codexConnected ? 'ready' : codexInstalled ? 'signed-out' : 'unavailable',
      });
      if (codexConnected) {
        setCodexAuthUrl(null);
      }

      const claudeAgentStatus = cloudMode ? 'unavailable' : workbenchAgentStatus(agents, 'claude');
      const claudeConnected = claudeRes?.connected === true || claudeAgentStatus === 'ready';
      const claudeInstalled = claudeRes?.installed === true || claudeAgentStatus !== 'unavailable';
      setClaude({
        installed: claudeInstalled,
        status: claudeConnected ? 'ready' : claudeInstalled ? 'signed-out' : 'unavailable',
      });

      const agyAgentStatus = cloudMode ? 'unavailable' : workbenchAgentStatus(agents, 'antigravity');
      const agyConnected = agyRes?.connected === true || agyAgentStatus === 'ready';
      const agyInstalled = agyRes?.installed === true || agyAgentStatus !== 'unavailable';
      setAntigravity({
        installed: agyInstalled,
        status: agyConnected ? 'ready' : agyInstalled ? 'signed-out' : 'unavailable',
      });
      return {
        reachable: true,
        baseUrl: base,
        transport: 'direct' as const,
        providers: {
          codex: { installed: codexInstalled, connected: codexConnected },
          claude: { installed: claudeInstalled, connected: claudeConnected },
          antigravity: { installed: agyInstalled, connected: agyConnected },
        },
      };
    } catch {
      if (cloudMode) setBridgeState('offline');
      setCodex((prev) => (prev.status === 'checking' ? { installed: false, status: 'unavailable' } : prev));
      setClaude((prev) => (prev.status === 'checking' ? { installed: false, status: 'unavailable' } : prev));
      setAntigravity((prev) => (prev.status === 'checking' ? { installed: false, status: 'unavailable' } : prev));
      return null;
    } finally {
      if (userInitiated) {
        setCheckingConnection(false);
      }
    }
  }, [applyRelayProviders, cloudMode, supabase]);

  useEffect(() => {
    void checkProviders();
  }, [checkProviders]);

  // Re-check automatically when returning from browser OAuth tab or Terminal
  useEffect(() => {
    const onFocus = () => void checkProviders();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [checkProviders]);

  // Poll every 2.5s while a ChatGPT OAuth tab is open until connected
  useEffect(() => {
    if (!codexAuthUrl || codex.status === 'ready') {
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
      return;
    }
    pollRef.current = window.setInterval(() => {
      void checkProviders();
    }, 2500);
    return () => {
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [codexAuthUrl, codex.status, checkProviders]);

  async function ensureBridgeReady(provider: 'codex' | 'claude' | 'antigravity'): Promise<{
    ready: boolean;
    alreadyConnected: boolean;
    transport: BridgeTransport;
    baseUrl: string;
    channelId: string;
  }> {
    if (!cloudMode) {
      return { ready: true, alreadyConnected: false, transport: 'direct', baseUrl: '', channelId: '' };
    }
    if (bridgeState === 'connected') {
      return {
        ready: true,
        alreadyConnected: false,
        transport: bridgeTransportRef.current,
        baseUrl: bridgeBaseRef.current,
        channelId: bridgeChannelRef.current,
      };
    }

    const result = await checkProviders({ allowPairPopup: Boolean(supabase), userInitiated: true });
    if (!result?.reachable) {
      return { ready: false, alreadyConnected: false, transport: 'direct', baseUrl: '', channelId: '' };
    }

    const alreadyConnected = result.providers?.[provider]?.connected === true;
    return {
      ready: true,
      alreadyConnected,
      transport: result.transport ?? 'direct',
      baseUrl: result.baseUrl,
      channelId: result.channelId ?? bridgeChannelRef.current,
    };
  }

  async function postProviderLogin(
    provider: 'codex' | 'claude' | 'antigravity',
    bridge: { transport: BridgeTransport; baseUrl: string; channelId: string },
  ): Promise<{ ok: boolean; data: Record<string, unknown> }> {
    if (bridge.transport === 'relay' && supabase && bridge.channelId) {
      const rpc = await requestRelayLogin({ supabase, channelId: bridge.channelId, provider });
      return { ok: rpc.ok, data: rpc.data };
    }
    const response = await fetch(bridgeUrl(`/api/workbench/${provider}-login`, bridge.baseUrl), { method: 'POST' });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: response.ok, data };
  }

  async function handleSignInCodex() {
    setSigningIn('codex');
    setHelper(null);
    try {
      const bridge = await ensureBridgeReady('codex');
      if (!bridge.ready || bridge.alreadyConnected) return;
      const { ok, data } = await postProviderLogin('codex', bridge);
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
      const bridge = await ensureBridgeReady('claude');
      if (!bridge.ready || bridge.alreadyConnected) return;
      const { ok, data } = await postProviderLogin('claude', bridge);
      const installed = data.installed !== false;
      const error = typeof data.error === 'string' ? data.error : undefined;
      const message = typeof data.message === 'string' ? data.message : undefined;
      const command = typeof data.command === 'string' ? data.command : undefined;
      if (!ok || !installed) {
        setHelper({
          tone: 'info',
          message:
            error ||
            'Install Claude Code CLI and sign in with your Claude subscription, then click Check sign-in.',
          command: command || 'npm install -g @anthropic-ai/claude-code && claude',
        });
        return;
      }
      setHelper({
        tone: 'info',
        message:
          message ||
          'Run this command in Terminal to authenticate with your Claude subscription, then click Check sign-in.',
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
      const bridge = await ensureBridgeReady('antigravity');
      if (!bridge.ready || bridge.alreadyConnected) return;
      const { ok, data } = await postProviderLogin('antigravity', bridge);
      const installed = data.installed !== false;
      const error = typeof data.error === 'string' ? data.error : undefined;
      const message = typeof data.message === 'string' ? data.message : undefined;
      const command = typeof data.command === 'string' ? data.command : undefined;
      if (!ok || !installed) {
        setHelper({
          tone: 'info',
          message:
            error ||
            'Install Antigravity CLI (`agy`) and sign in with your account, then click Check sign-in.',
          command: command || 'agy login',
        });
        return;
      }
      setHelper({
        tone: 'info',
        message:
          message ||
          'Run `agy login` in Terminal to authenticate with Antigravity, then click Check sign-in.',
        command: command || 'agy login',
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
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      setCopiedCmd(false);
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
      <section className={styles.left} aria-label="Connect your AI subscription">
        <header className={styles.topBar}>
          <div className={styles.brand}>
            <ProtoWordmark size={20} fontSize={15} />
          </div>
          <div className={styles.statusPill} role="status">
            <span className={styles.statusDot} data-connected={hasConnected} aria-hidden="true" />
            <span>
              {hasConnected
                ? 'Subscription connected'
                : cloudMode
                  ? checkingConnection || bridgeState === 'checking'
                    ? 'Connecting local agent…'
                    : bridgeState === 'offline'
                      ? 'Local agent offline'
                      : 'Local agent ready'
                  : 'Local mode'}
            </span>
          </div>
        </header>

        <div className={styles.main}>
          <div className={styles.headingBlock}>
            <h1 className={styles.title}>Use your own AI</h1>
          </div>

          <div className={styles.providerCard} role="list" aria-label="AI subscription providers">
            {checkingInitial && (
              <ProtoLoadingOverlay variant="panel" loaderSize={24} label="Checking local AI subscriptions…" />
            )}
            {/* Row 1: Claude subscription */}
            <div className={styles.providerRow} role="listitem">
              <div className={styles.providerInfo}>
                <span className={styles.iconTile} aria-hidden="true">
                  <AgentIcon id="claude" size={18} />
                </span>
                <div className={styles.providerMeta}>
                  <span className={styles.providerName}>Claude subscription</span>
                  {claude.status === 'ready' && (
                    <span className={styles.providerHint}>Claude Code CLI authenticated</span>
                  )}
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
                    disabled={signingIn !== null || checkingConnection || claude.status === 'checking'}
                    onClick={() => void handleSignInClaude()}
                  >
                    {signingIn === 'claude' ? 'Checking…' : 'Sign in'}
                  </button>
                )}
              </div>
            </div>

            {/* Row 2: ChatGPT subscription */}
            <div className={styles.providerRow} role="listitem">
              <div className={styles.providerInfo}>
                <span className={styles.iconTile} aria-hidden="true">
                  <AgentIcon id="codex" size={18} />
                </span>
                <div className={styles.providerMeta}>
                  <span className={styles.providerName}>ChatGPT subscription</span>
                  {codex.status === 'ready' && (
                    <span className={styles.providerHint}>Codex CLI authenticated</span>
                  )}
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
                    disabled={signingIn !== null || checkingConnection || codex.status === 'checking'}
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
                  {antigravity.status === 'ready' && (
                    <span className={styles.providerHint}>Antigravity CLI authenticated</span>
                  )}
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
                    disabled={signingIn !== null || checkingConnection || antigravity.status === 'checking'}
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
            const activeHelper = helper ?? (
              isBridgeOffline
                ? bridgeReason === 'permission-denied'
                  ? {
                      tone: 'error' as const,
                      message:
                        'In Chrome Site settings, set Apps on device (or Local network access) to Allow, or click Connect local agent.',
                    }
                  : {
                      tone: 'info' as const,
                      message: supabase
                        ? 'Click Connect local agent to pair with Proto Local Agent on this Mac.'
                        : 'Start Proto Local Agent on this Mac, then click Check connection.',
                      command: supabase ? undefined : LOCAL_BRIDGE_INSTALL_COMMAND,
                    }
                : null
            );
            if (!activeHelper) return null;
            return (
              <div
                className={styles.helperBox}
                data-tone={activeHelper.tone}
                role={activeHelper.tone === 'error' ? 'alert' : 'status'}
              >
                <span>{activeHelper.message}</span>
                {activeHelper.command && (
                  <div className={styles.commandRow}>
                    <code>{activeHelper.command}</code>
                    <button
                      type="button"
                      className={styles.helperButton}
                      aria-label="Copy terminal command"
                      onClick={() => void copyCommand(activeHelper.command!)}
                    >
                      {copiedCmd ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedCmd ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
                <div className={styles.helperActions}>
                  {isBridgeOffline && supabase && (
                    <button
                      type="button"
                      className={styles.helperPrimaryButton}
                      disabled={checkingConnection}
                      onClick={() => void checkProviders({ allowPairPopup: true, userInitiated: true })}
                    >
                      <PlugsConnected size={13} />
                      <span>{checkingConnection ? 'Connecting…' : 'Connect local agent'}</span>
                    </button>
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
                  <button
                    type="button"
                    className={styles.helperButton}
                    disabled={checkingConnection}
                    onClick={() => void checkProviders({ userInitiated: true })}
                  >
                    <RefreshCw size={12} />
                    <span>
                      {checkingConnection
                        ? 'Checking…'
                        : isBridgeOffline
                          ? 'Check connection'
                          : 'Check sign-in'}
                    </span>
                  </button>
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
