'use client';

import { ArrowCounterClockwiseIcon as RefreshCw } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { ArrowUpRightIcon as ArrowUpRight } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CopyIcon as Copy } from '@phosphor-icons/react/dist/ssr/Copy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AgentIcon } from '../../src/components/AgentIcon';
import { ProtoWordmark } from '../../src/components/ProtoBrand';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { fetchAgents } from '../../src/providers/registry';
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
  onContinue: (preferredAgent: WorkbenchAgentId | null) => void;
  onBack: () => void;
}

export function LocalAiOnboarding({ canGoBack = false, onContinue, onBack }: LocalAiOnboardingProps) {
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
  } | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const pollRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Respect prefers-reduced-motion for ambient showcase video
  useEffect(() => {
    const video = videoRef.current;
    if (!video || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      video.pause();
    }
  }, []);

  const checkProviders = useCallback(async () => {
    try {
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

      const codexAgentStatus = workbenchAgentStatus(agents, 'codex');
      const codexConnected = codexRes?.connected === true || codexAgentStatus === 'ready';
      const codexInstalled = codexRes?.installed === true || codexAgentStatus !== 'unavailable';
      setCodex({
        installed: codexInstalled,
        status: codexConnected ? 'ready' : codexInstalled ? 'signed-out' : 'unavailable',
      });
      if (codexConnected) {
        setCodexAuthUrl(null);
      }

      const claudeAgentStatus = workbenchAgentStatus(agents, 'claude');
      const claudeConnected = claudeRes?.connected === true || claudeAgentStatus === 'ready';
      const claudeInstalled = claudeRes?.installed === true || claudeAgentStatus !== 'unavailable';
      setClaude({
        installed: claudeInstalled,
        status: claudeConnected ? 'ready' : claudeInstalled ? 'signed-out' : 'unavailable',
      });

      const agyAgentStatus = workbenchAgentStatus(agents, 'antigravity');
      const agyConnected = agyRes?.connected === true || agyAgentStatus === 'ready';
      const agyInstalled = agyRes?.installed === true || agyAgentStatus !== 'unavailable';
      setAntigravity({
        installed: agyInstalled,
        status: agyConnected ? 'ready' : agyInstalled ? 'signed-out' : 'unavailable',
      });
    } catch {
      setCodex((prev) => (prev.status === 'checking' ? { installed: false, status: 'unavailable' } : prev));
      setClaude((prev) => (prev.status === 'checking' ? { installed: false, status: 'unavailable' } : prev));
      setAntigravity((prev) => (prev.status === 'checking' ? { installed: false, status: 'unavailable' } : prev));
    }
  }, []);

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

  async function handleSignInCodex() {
    setSigningIn('codex');
    setHelper(null);
    try {
      const response = await fetch('/api/workbench/codex-login', { method: 'POST' });
      const data = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!response.ok || !data.url) {
        setHelper({
          tone: 'error',
          message:
            data.error ||
            'Codex CLI was not found on this machine. Install it and sign in with your ChatGPT account, then click Check sign-in.',
          command: 'npm install -g @openai/codex && codex login',
        });
        return;
      }
      setCodexAuthUrl(data.url);
      window.open(data.url, '_blank', 'noopener,noreferrer');
      setHelper({
        tone: 'info',
        message: 'Complete ChatGPT sign-in in your browser tab. This page detects your session automatically.',
        url: data.url,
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
      const response = await fetch('/api/workbench/claude-login', { method: 'POST' });
      const data = (await response.json().catch(() => ({}))) as {
        installed?: boolean;
        command?: string;
        message?: string;
        error?: string;
      };
      if (!response.ok || data.installed === false) {
        setHelper({
          tone: 'info',
          message:
            data.error ||
            'Install Claude Code CLI and sign in with your Claude subscription, then click Check sign-in.',
          command: data.command || 'npm install -g @anthropic-ai/claude-code && claude',
        });
        return;
      }
      setHelper({
        tone: 'info',
        message:
          data.message ||
          'Run this command in Terminal to authenticate with your Claude subscription, then click Check sign-in.',
        command: data.command || 'claude auth login',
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
      const response = await fetch('/api/workbench/antigravity-login', { method: 'POST' });
      const data = (await response.json().catch(() => ({}))) as {
        installed?: boolean;
        command?: string;
        message?: string;
        error?: string;
      };
      if (!response.ok || data.installed === false) {
        setHelper({
          tone: 'info',
          message:
            data.error ||
            'Install Antigravity CLI (`agy`) and sign in with your account, then click Check sign-in.',
          command: data.command || 'agy login',
        });
        return;
      }
      setHelper({
        tone: 'info',
        message:
          data.message ||
          'Run `agy login` in Terminal to authenticate with Antigravity, then click Check sign-in.',
        command: data.command || 'agy login',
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
      ? 'Opening ChatGPT sign-in…'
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
            <span>{hasConnected ? 'Subscription connected' : 'Local mode'}</span>
          </div>
        </header>

        <div className={styles.main}>
          <div className={styles.headingBlock}>
            <h1 className={styles.title}>Use your own AI</h1>
            <p className={styles.subtitle}>
              Bring the subscription you already pay for. No API keys, no extra fees for usage.
            </p>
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
                    disabled={signingIn !== null || claude.status === 'checking'}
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
                    disabled={signingIn !== null || codex.status === 'checking'}
                    onClick={() => void handleSignInCodex()}
                  >
                    {signingIn === 'codex' ? 'Opening…' : 'Sign in'}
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
                    disabled={signingIn !== null || antigravity.status === 'checking'}
                    onClick={() => void handleSignInAntigravity()}
                  >
                    {signingIn === 'antigravity' ? 'Checking…' : 'Sign in'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {helper && (
            <div
              className={styles.helperBox}
              data-tone={helper.tone}
              role={helper.tone === 'error' ? 'alert' : 'status'}
            >
              <span>{helper.message}</span>
              {helper.command && (
                <div className={styles.commandRow}>
                  <code>{helper.command}</code>
                  <button
                    type="button"
                    className={styles.helperButton}
                    aria-label="Copy terminal command"
                    onClick={() => void copyCommand(helper.command!)}
                  >
                    {copiedCmd ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedCmd ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
              <div className={styles.helperActions}>
                {helper.url && (
                  <a
                    href={helper.url}
                    target="_blank"
                    rel="noreferrer"
                    className={styles.helperLink}
                  >
                    <span>Open sign-in page</span>
                    <ArrowUpRight size={12} />
                  </a>
                )}
                <button
                  type="button"
                  className={styles.helperButton}
                  onClick={() => void checkProviders()}
                >
                  <RefreshCw size={12} />
                  <span>Check sign-in</span>
                </button>
              </div>
            </div>
          )}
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

      <aside className={styles.right} aria-hidden="true">
        <video
          ref={videoRef}
          className={styles.showcaseVideo}
          src="/workbench-demo/onboarding-showcase.mp4"
          poster="/workbench-demo/onboarding-showcase-poster.jpg"
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          data-testid="onboarding-showcase-video"
        />
      </aside>
    </main>
  );
}
