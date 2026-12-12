'use client';

import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { PlusIcon as Plus } from '@phosphor-icons/react/dist/ssr/Plus';
import { ClockIcon as Clock } from '@phosphor-icons/react/dist/ssr/Clock';
import { FileIcon } from '@phosphor-icons/react/dist/ssr/File';
import { FolderIcon as Folder } from '@phosphor-icons/react/dist/ssr/Folder';
import { MagnifyingGlassIcon as MagnifyingGlass } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { UsersIcon as Users } from '@phosphor-icons/react/dist/ssr/Users';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isOpenDesignHostAvailable } from '@open-design/host';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { WORKBENCH_SUBSCRIPTION_PROVIDERS, type WorkbenchProjectSummary as Project, type WorkbenchProjectMutation, type WorkbenchProjectMutationResponse, type WorkbenchSubscriptionProvider } from '@open-design/contracts';
import { ProtoWordmark } from '../../src/components/ProtoBrand';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { SvgParticles } from '../../src/components/SvgParticles';
import { cloudConnection, cloudEndpoint, cloudError, cloudJson, cloudRequest, finishPasswordRecovery, passwordRecoveryUrl, protoCloudOrigin } from '../../src/runtime/workbench-cloud';
import { disconnectLocalCompanion, onLocalCompanionDisconnect } from '../../src/runtime/local-ai-companion';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { probeCloudLocalBridge, readWorkbenchModel, storeWorkbenchModel } from './agent-connection';
import { defaultWorkbenchModel, type WorkbenchAgentId } from './agent-options';
import { followCloudLink, navigateCloudLink } from './cloud-navigation';
import { AccountMenu } from './account-menu';
import { NewCloudProject } from './new-cloud-project';
import { WorkspaceMenu, type DashboardMenuItem } from './dashboard-menu';
import { DashboardProjectCard, projectHref } from './dashboard-project-card';
import { ProjectMutationDialog } from './project-mutation-dialog';
import { SharePreview } from './share-preview';
import { copyTextToClipboard } from './export-utils';
import { StarfieldButton } from './starfield-button';
import { readProjectRecents, recordProjectVisit } from './project-recents';
import { LOCAL_AI_ONBOARDED_KEY, LocalAiOnboarding } from './local-ai-onboarding';
import { loadLocalState, resetWorkbenchSnapshots, syncDesktopProject } from './local-state';
import type { Revision } from './version-history';
import { Workbench, type WorkbenchSource } from './workbench';
import styles from './cloud-entry.module.css';

type Workspace = { id: string; name: string; members?: { user_id: string; role: 'owner' | 'editor' | 'viewer' }[] };
type Preview = { title: string; html: string; react: boolean };
type Connection = { auth: SupabaseClient; aiAvailable: boolean; session: Session | null };
const UpdateDialog = dynamic(() => import('../../src/components/UpdateDialog').then(module => module.UpdateDialog), { ssr: false });
const UpdaterPopup = dynamic(() => import('../../src/components/UpdaterPopup').then(module => module.UpdaterPopup), { ssr: false });

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Could not open the cloud workspace.';
}

export function CloudWorkbenchEntry({
  project,
  share,
  invite = null,
  signin = false,
  showFiles = false,
  desktop = false,
  initialProvider,
}: {
  project: string | null;
  share: string | null;
  invite?: string | null;
  signin?: boolean;
  showFiles?: boolean;
  desktop?: boolean;
  initialProvider?: WorkbenchSubscriptionProvider | null | undefined;
}) {
  if (share) return <SharedPreview token={share} />;
  return <>
    <CloudWorkspace project={project} invite={invite} signin={signin} showFiles={showFiles}
      desktop={desktop} initialProvider={initialProvider} />
    {desktop && isOpenDesignHostAvailable() && <>
      <div className={styles.desktopUpdate}><UpdaterPopup /></div>
      <UpdateDialog />
    </>}
  </>;
}

function readAiOnboarded(): boolean {
  try {
    return window.localStorage.getItem(LOCAL_AI_ONBOARDED_KEY) === '1';
  } catch {
    return false;
  }
}

function desktopAgentKey(userId: string) {
  return `${LOCAL_AI_ONBOARDED_KEY}:${userId}`;
}

function readDesktopAgent(userId: string): WorkbenchSubscriptionProvider | undefined {
  try {
    const saved = window.localStorage.getItem(desktopAgentKey(userId));
    return WORKBENCH_SUBSCRIPTION_PROVIDERS.find(provider => provider === saved);
  } catch { /* ignore storage errors */ }
}

type AiStep = 'checking' | 'gate' | 'menu';

function readSessionUserName(session: Session | null): string | undefined {
  const meta = session?.user.user_metadata as Record<string, unknown> | undefined;
  if (typeof meta?.full_name === 'string' && meta.full_name.trim()) return meta.full_name.trim();
  if (typeof meta?.name === 'string' && meta.name.trim()) return meta.name.trim();
  return undefined;
}

function CloudWorkspace({
  project,
  invite,
  signin,
  showFiles,
  desktop,
  initialProvider,
}: {
  project: string | null;
  invite: string | null;
  signin: boolean;
  showFiles: boolean;
  desktop: boolean;
  initialProvider: WorkbenchSubscriptionProvider | null | undefined;
}) {
  const [connection, setConnection] = useState<Connection>();
  const [recovery, setRecovery] = useState<{ userId: string | null }>();
  const [error, setError] = useState('');
  const [aiStep, setAiStep] = useState<AiStep | null>(signin ? 'gate' : null);
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    let user: string | undefined;
    let initialized = false;
    let agentCheck = 0;
    void cloudConnection().then(({ auth, config, recovery }) => {
      if (!active) return;
      setRecovery(recovery);
      const { data } = auth.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        // Supabase may emit SIGNED_IN while recovering its persisted session.
        if (desktop && !initialized && event !== 'INITIAL_SESSION') return;
        initialized = true;
        const next = session?.user.id;
        if (user !== next) {
          const check = ++agentCheck;
          if (user) disconnectLocalCompanion();
          resetWorkbenchSnapshots(desktop ? next : undefined);
          if (!next) {
            setAiStep(null);
          } else if (desktop) {
            const preferred = readDesktopAgent(next);
            if (event !== 'INITIAL_SESSION' || signin || !preferred) {
              setAiStep('gate');
            } else {
              setAiStep('checking');
              void probeCloudLocalBridge(true).then(({ agents }) => {
                if (!active || check !== agentCheck) return;
                const ready = agents.some(agent => agent.id === preferred && agent.available && agent.authStatus === 'ok');
                setAiStep(ready ? null : 'gate');
              }, () => {
                if (active && check === agentCheck) setAiStep('gate');
              });
            }
          }
        }
        user = next;
        setConnection({ auth, session, aiAvailable: !desktop && config.aiAvailable });
      });
      unsubscribe = () => data.subscription.unsubscribe();
    }).catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; unsubscribe?.(); };
  }, [desktop, signin]);

  function finishAiOnboarding(preferredAgent: WorkbenchAgentId | null) {
    try {
      if (desktop && connection?.session && preferredAgent && preferredAgent !== 'api') {
        window.localStorage.setItem(desktopAgentKey(connection.session.user.id), preferredAgent);
      } else if (!desktop) {
        window.localStorage.setItem(LOCAL_AI_ONBOARDED_KEY, '1');
      }
      if (preferredAgent) {
        if (readWorkbenchModel(!desktop).agentId !== preferredAgent || !window.localStorage.getItem('proto.dsgn:model')) {
          storeWorkbenchModel(defaultWorkbenchModel(preferredAgent));
        }
      }
    } catch { /* ignore storage errors */ }
    setAiStep(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('signin')) {
      url.searchParams.delete('signin');
      url.searchParams.delete('agent');
      window.history.replaceState(window.history.state, '', url);
    }
  }

  if (error) {
    return (
      <WorkspaceShell>
        <p className={styles.alertBox} role="alert">{error}</p>
        <a href="/" className={styles.textLink}>Retry</a>
      </WorkspaceShell>
    );
  }
  if (!connection) {
    return (
      <main className={styles.workspace}>
        <ProtoLoadingOverlay variant="fullscreen" label="Opening your workspace…" />
      </main>
    );
  }
  if (recovery) {
    const valid = Boolean(connection.session && connection.session.user.id === recovery.userId);
    return <SignIn key={String(valid)} auth={connection.auth} hasInvite={false} recovery={valid ? 'reset' : 'invalid'} onCloseRecovery={() => {
      finishPasswordRecovery();
      setRecovery(undefined);
    }} />;
  }
  // Step 1: Email + Password Sign in / Create account
  if (!connection.session) return <SignIn auth={connection.auth} hasInvite={Boolean(invite)} desktop={desktop} />;

  const authClient = connection.auth;
  const userName = readSessionUserName(connection.session);
  async function handleSignOut() {
    await authClient.auth.signOut({ scope: 'local' });
  }

  const sessionUser = connection.session.user;
  if (aiStep === 'checking') {
    return (
      <main className={styles.workspace}>
        <ProtoLoadingOverlay variant="fullscreen" label="Checking your AI agent…" />
      </main>
    );
  }

  // Step 2: Choose AI Agent ("Use your own AI"). On desktop it follows every
  // sign-in and Back returns to sign-in, like Onlook.
  const onboarded = !desktop && readAiOnboarded();
  if (aiStep || (!desktop && !project && !onboarded && !showFiles)) {
    const required = desktop && aiStep === 'gate';
    return (
      <LocalAiOnboarding
        key={sessionUser.id}
        cloudMode={!desktop}
        initialProvider={required ? initialProvider ?? null : null}
        preferredAgent={desktop ? readDesktopAgent(sessionUser.id) : undefined}
        canGoBack={desktop || aiStep === 'menu' || onboarded || showFiles}
        profile={desktop ? { userId: sessionUser.id, label: userName ?? sessionUser.email ?? 'Account' } : undefined}
        onContinue={(agent) => finishAiOnboarding(agent)}
        onBack={required ? () => void handleSignOut() : () => finishAiOnboarding(null)}
      />
    );
  }

  // Step 4: Project detail (Workbench) vs Step 3: Team Workspaces & Projects hub
  return project
    ? (
      <CloudProjectEntry
        key={connection.session.user.id + project}
        id={project}
        desktop={desktop}
        aiAvailable={connection.aiAvailable}
        supabase={connection.auth}
        userId={connection.session.user.id}
        userEmail={connection.session.user.email}
        userName={userName}
        onOpenAiAccounts={() => setAiStep('menu')}
        onSignOut={handleSignOut}
      />
    )
    : (
      <ProjectList
        key={connection.session.user.id}
        connection={connection}
        desktop={desktop}
        invite={invite}
        showFiles={showFiles}
        onOpenAiAccounts={() => setAiStep('menu')}
      />
    );
}

function WorkspaceShell({ children }: { children: React.ReactNode }) {
  return (
    <main className={styles.workspace}>
      <header className={styles.header}>
        <a href="/" aria-label="proto.dsgn" className={styles.brandLink}>
          <ProtoWordmark size={19} fontSize={15} />
        </a>
      </header>
      <div className={styles.content}>{children}</div>
    </main>
  );
}

type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset' | 'invalid' | 'updated';

const authTitles: Record<AuthMode, string> = {
  signin: 'Sign in to your workspace',
  signup: 'Create your account',
  forgot: 'Reset your password',
  reset: 'Set a new password',
  invalid: 'This reset link is unavailable',
  updated: 'Password updated',
};

function SignIn({ auth, hasInvite, recovery, onCloseRecovery, desktop = false }: {
  auth: SupabaseClient;
  hasInvite: boolean;
  recovery?: 'reset' | 'invalid';
  onCloseRecovery?: () => void;
  desktop?: boolean;
}) {
  const [mode, setMode] = useState<AuthMode>(() => recovery ??
    (!desktop && new URLSearchParams(window.location.search).has('forgot') ? 'forgot' : 'signin'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const showAuthTabs = mode === 'signin' || mode === 'signup';
  const showForm = showAuthTabs || mode === 'forgot' || mode === 'reset';
  const action = mode === 'signup' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : mode === 'reset' ? 'Update password' : 'Sign in';
  const pending = mode === 'signup' ? 'Creating account…' : mode === 'forgot' ? 'Sending reset link…' : mode === 'reset' ? 'Updating password…' : 'Signing in…';

  useEffect(() => {
    if (!showAuthTabs) heading.current?.focus({ preventScroll: true });
  }, [mode, showAuthTabs]);

  function switchMode(next: AuthMode) {
    setMode(next);
    setPassword('');
    setConfirmPassword('');
    setStatus('');
    setError('');
  }

  function backToSignIn() {
    switchMode('signin');
    onCloseRecovery?.();
    heading.current?.focus({ preventScroll: true });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !showForm) return;
    if (mode === 'reset' && password !== confirmPassword) {
      setError('The passwords don’t match.');
      return;
    }
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const trimmed = email.trim();
      if (mode === 'forgot') {
        const { error: problem } = await auth.auth.resetPasswordForEmail(trimmed, { redirectTo: passwordRecoveryUrl() });
        if (problem && problem.code !== 'user_not_found') {
          throw new Error(problem.status === 429
            ? 'Wait a minute before requesting another link.'
            : 'Could not send a reset link. Try again later.');
        }
        setStatus('If an account exists for this email, check your inbox for the reset link. Open it in this browser.');
      } else if (mode === 'reset') {
        const { error: problem } = await auth.auth.updateUser({ password });
        if (problem) throw problem;
        switchMode('updated');
      } else if (mode === 'signup') {
        const { data, error: problem } = await auth.auth.signUp({
          email: trimmed,
          password,
        });
        if (problem) throw problem;
        if (!data.session) {
          setStatus('Account created. Sign in with your email and password to continue.');
        }
      } else {
        const { error: problem } = await auth.auth.signInWithPassword({
          email: trimmed,
          password,
        });
        if (problem) throw problem;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not complete the request. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.authPage}>
      {busy && showAuthTabs && (
        <ProtoLoadingOverlay
          variant="fullscreen"
          label={mode === 'signup' ? 'Creating your account…' : 'Signing in to your workspace…'}
        />
      )}
      <section className={styles.authLeft} aria-labelledby="workbench-auth-title">
        <header className={styles.topBar}>
          <a href="/" aria-label="proto.dsgn" className={styles.brandLink}>
            <ProtoWordmark size={20} fontSize={15} />
          </a>
          <div className={styles.statusPill} role="status">
            <span className={styles.statusDot} aria-hidden="true" />
            <span>{hasInvite ? 'Workspace invite' : 'Team Cloud'}</span>
          </div>
        </header>

        <div className={styles.authMain}>
          <h1 ref={heading} id="workbench-auth-title" tabIndex={-1} className={styles.title}>{authTitles[mode]}</h1>

          {hasInvite && showAuthTabs && (
            <p className={styles.inviteBanner} role="status">
              <span className={styles.statusDot} aria-hidden="true" />
              <span>You were invited to a shared workspace. Sign in or create an account to join automatically.</span>
            </p>
          )}

          <div className={styles.authCard}>
            {showAuthTabs && <div className={styles.authTabs} role="tablist" aria-label="Authentication mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                className={styles.authTab}
                onClick={() => switchMode('signin')}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={styles.authTab}
                onClick={() => switchMode('signup')}
              >
                Create account
              </button>
            </div>}

            {showForm && <form className={styles.authForm} aria-busy={busy} onSubmit={event => void submit(event)}>
              {mode !== 'reset' && <div className={styles.fieldGroup}>
                <label htmlFor="workbench-email" className={styles.fieldLabel}>Email address</label>
                <input
                  id="workbench-email"
                  className={styles.input}
                  type="email"
                  autoComplete="email"
                  placeholder="you@team.com"
                  required
                  readOnly={busy}
                  value={email}
                  aria-describedby={error ? 'workbench-sign-in-error' : undefined}
                  onChange={event => setEmail(event.target.value)}
                />
              </div>}

              {mode !== 'forgot' && <div className={styles.fieldGroup}>
                <label htmlFor="workbench-password" className={styles.fieldLabel}>{mode === 'reset' ? 'New password' : 'Password'}</label>
                <input
                  id="workbench-password"
                  className={styles.input}
                  type="password"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  minLength={mode === 'signin' ? undefined : 6}
                  required
                  readOnly={busy}
                  value={password}
                  aria-describedby={error ? 'workbench-sign-in-error' : undefined}
                  onChange={event => setPassword(event.target.value)}
                />
              </div>}

              {mode === 'reset' && <div className={styles.fieldGroup}>
                <label htmlFor="workbench-confirm-password" className={styles.fieldLabel}>Confirm new password</label>
                <input id="workbench-confirm-password" className={styles.input} type="password" autoComplete="new-password"
                  required readOnly={busy} value={confirmPassword} aria-invalid={Boolean(error && password !== confirmPassword)}
                  aria-describedby={error ? 'workbench-sign-in-error' : undefined}
                  onChange={event => setConfirmPassword(event.target.value)} />
              </div>}

              <button type="submit" className={styles.primaryCta} disabled={busy}>
                {busy ? pending : action}
              </button>

              {error && <p id="workbench-sign-in-error" className={styles.alertBox} role="alert">{error}</p>}
              {status && <p className={styles.statusBox} role="status">{status}</p>}
            </form>}
            {mode === 'signin' && (desktop
              ? <a href={protoCloudOrigin + '/?forgot=1'} target="_blank" rel="noreferrer" className={styles.authTextButton}>Forgot password?</a>
              : <button type="button" className={styles.authTextButton} disabled={busy} onClick={() => switchMode('forgot')}>Forgot password?</button>)}
            {mode === 'invalid' && <button type="button" className={styles.primaryCta} onClick={() => switchMode('forgot')}>Request a new link</button>}
            {(mode === 'forgot' || mode === 'invalid') && <button type="button" className={styles.authTextButton} disabled={busy} onClick={backToSignIn}>Back to sign in</button>}
            {mode === 'updated' && <button type="button" className={styles.primaryCta} onClick={onCloseRecovery}>Continue to workspace</button>}
          </div>
        </div>

      </section>

      <aside className={styles.authRight} aria-label="Proto.dsgn interactive brand canvas">
        <div className={styles.showcaseFrame} data-testid="cloud-showcase-frame">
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

async function loadProjectPages(signal?: AbortSignal, trash = false) {
  const projects = new Map<string, Project>();
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const page = await cloudRequest<Project[]>('projects', {
      ...(offset ? { offset: String(offset) } : {}), ...(trash ? { trash: '1' } : {}),
    }, { signal });
    const previousCount = projects.size;
    for (const project of page) projects.set(project.id, project);
    if (page.length < pageSize || projects.size === previousCount) return Array.from(projects.values());
  }
}

type DashboardView = 'recents' | 'shared' | 'files' | 'trash';

function ProjectList({
  connection,
  desktop,
  invite,
  showFiles,
  onOpenAiAccounts,
}: {
  connection: Connection;
  desktop: boolean;
  invite: string | null;
  showFiles: boolean;
  onOpenAiAccounts: () => void;
}) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>();
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>();
  const [projects, setProjects] = useState<Project[]>();
  const [trash, setTrash] = useState<Project[]>();
  const [trashLoad, setTrashLoad] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [mutationDialog, setMutationDialog] = useState<{ project: Project; operation: 'rename' | 'delete'; anchor: HTMLElement }>();
  const [share, setShare] = useState<{ project: Project; revision: Revision; anchor: HTMLElement }>();
  const actionInFlight = useRef(false);
  const [projectBusy, setProjectBusy] = useState(false);
  const [projectStatus, setProjectStatus] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [localAgentReady, setLocalAgentReady] = useState(false);
  const activeAgentId = readWorkbenchModel(!desktop).agentId;
  useEffect(() => {
    if (activeAgentId === 'api') return;
    let latest: ReturnType<typeof probeCloudLocalBridge> | undefined;
    const check = () => {
      const pending = probeCloudLocalBridge(desktop);
      latest = pending;
      void pending.then(({ agents }) => {
        if (latest === pending) {
          setLocalAgentReady(agents.some(agent => agent.id === activeAgentId && agent.available && agent.authStatus === 'ok'));
        }
      }).catch(() => {
        if (latest === pending) setLocalAgentReady(false);
      });
    };
    check();
    const unsubscribe = !desktop ? onLocalCompanionDisconnect(() => {
      setLocalAgentReady(false);
      check();
    }) : undefined;
    window.addEventListener('focus', check);
    return () => {
      latest = undefined;
      unsubscribe?.();
      window.removeEventListener('focus', check);
    };
  }, [activeAgentId, desktop]);
  const searchInput = useRef<HTMLInputElement>(null);
  const newProjectButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!creatingProject && restoreFocus.current) {
      restoreFocus.current = false;
      newProjectButton.current?.focus();
    }
  }, [creatingProject]);
  const [searchText, setSearchText] = useState('');
  const [recentIds] = useState(() => connection.session ? readProjectRecents(connection.session.user.id) : []);
  const [view, setView] = useState<DashboardView>(() => !showFiles && recentIds.length ? 'recents' : 'files');
  const [inviteStatus, setInviteStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (view !== 'trash') return;
    const controller = new AbortController();
    void loadProjectPages(controller.signal, true).then(result => {
      if (!controller.signal.aborted) setTrash(result.filter(project => project.trashed_at));
    }).catch(cause => {
      if (!controller.signal.aborted) setError(message(cause));
    });
    return () => controller.abort();
  }, [view, trashLoad]);

  async function loadAll(preferredWorkspaceId?: string | null, signal?: AbortSignal) {
    try {
      const [wsList, projList] = await Promise.all([
        cloudRequest<Workspace[]>('workspaces', {}, { signal }),
        loadProjectPages(signal),
      ]);
      if (signal?.aborted) return;
      setWorkspaces(wsList);
      setProjects(projList);
      setActiveWorkspaceId(current => {
        if (preferredWorkspaceId && wsList.some(w => w.id === preferredWorkspaceId)) return preferredWorkspaceId;
        if (current === null) return null;
        if (current && wsList.some(w => w.id === current)) return current;
        return wsList[0]?.id ?? null;
      });
      if (desktop) {
        for (const project of projList) {
          if (signal?.aborted) break;
          await syncDesktopProject(project, signal).catch(() => {
            if (!signal?.aborted) setError('Some projects could not be copied to this Mac. Reopen Files to try again.');
          });
        }
      }
    } catch (cause) {
      if (!signal?.aborted) setError(message(cause));
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      let joinedWorkspaceId: string | null = null;
      if (invite) {
        try {
          const joined = await cloudRequest<{ workspace_id: string; name: string; role: string }>(
            'join',
            {},
            { ...cloudJson('POST', { token: invite }), signal: controller.signal },
          );
          if (controller.signal.aborted) return;
          joinedWorkspaceId = joined.workspace_id;
          setInviteStatus(`Joined "${joined.name}" as ${joined.role}.`);
          setView('files');
          const url = new URL(window.location.href);
          url.searchParams.delete('invite');
          window.history.replaceState(window.history.state, '', url);
        } catch (cause) {
          if (!controller.signal.aborted) setError(message(cause));
        }
      }
      await loadAll(joinedWorkspaceId, controller.signal);
    })();
    return () => controller.abort();
  }, [desktop, invite]);

  async function createWorkspace(event: FormEvent) {
    event.preventDefault();
    if (!newWorkspaceName.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const ws = await cloudRequest<{ id: string }>('workspaces', {}, cloudJson('POST', { name: newWorkspaceName.trim() }));
      setNewWorkspaceName('');
      setCreatingWorkspace(false);
      await loadAll(ws.id);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    const { error: problem } = await connection.auth.auth.signOut({ scope: 'local' });
    if (problem) setError('Could not sign out. Try again.');
  }

  const activeWorkspace = workspaces?.find(w => w.id === activeWorkspaceId) ?? null;
  const userId = connection.session?.user.id;
  const userEmail = connection.session?.user.email;
  const userName = readSessionUserName(connection.session);
  const workspaceName = activeWorkspace?.name ?? 'All workspaces';
  const search = searchText.trim();
  const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
  const recentProjects = recentIds.flatMap(id => {
    const project = projects?.find(item => item.id === id);
    return project ? [project] : [];
  });
  const visibleProjects = view === 'trash' ? trash?.filter(project => !search || normalize(project.title).includes(normalize(search))) : search
    ? projects?.filter(project => normalize(project.title).includes(normalize(search)))
    : view === 'recents' ? recentProjects
    : view === 'shared' ? projects?.filter(project => project.owner_id && project.owner_id !== userId)
    : projects?.filter(project => !activeWorkspaceId || project.workspace_id === activeWorkspaceId);
  const heading = view === 'trash' ? 'Trash' : search ? 'Search results' : view === 'recents' ? 'Recently viewed' : view === 'shared' ? 'Shared with me' : 'Files';
  const currentProjects = view === 'trash' ? trash : projects;

  function navigate(next: DashboardView) {
    setSearchText('');
    setSelected(undefined);
    setError('');
    setView(next);
  }

  function selectWorkspace(id: string | null) {
    setActiveWorkspaceId(id);
    setCreatingWorkspace(false);
    navigate('files');
  }

  async function manageProject(project: Project, mutation: WorkbenchProjectMutation) {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setProjectBusy(true);
    setProjectStatus('');
    setError('');
    try {
      const result = await cloudRequest<WorkbenchProjectMutationResponse>('project-manage', { project: project.id }, cloudJson('POST', mutation));
      if ('deleted' in result) {
        setTrash(list => list?.filter(item => item.id !== result.id));
        setSelected(undefined);
        setProjectStatus('Project permanently deleted.');
        return;
      }
      if (mutation.operation === 'trash') {
        setProjects(list => list?.filter(item => item.id !== result.id));
        setTrash(list => list && [result, ...list.filter(item => item.id !== result.id)]);
        setSelected(undefined);
        setProjectStatus('Project moved to Trash.');
        document.getElementById('files-tab')?.focus();
        return;
      }
      if (mutation.operation === 'restore') {
        setTrash(list => list?.filter(item => item.id !== result.id));
        setSelected(undefined);
        document.getElementById('trash-tab')?.focus();
      } else {
        setSelected(result.id);
      }
      if (mutation.operation === 'duplicate') {
        setActiveWorkspaceId(result.workspace_id ?? null);
        setSearchText('');
        setView('files');
      }
      setProjects(list => [result, ...(list ?? []).filter(item => item.id !== result.id)]
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at)));
      setNow(Date.now());
      setProjectStatus(mutation.operation === 'duplicate' ? 'Project duplicated.' : mutation.operation === 'restore' ? 'Project restored.' : 'Project renamed.');
      if (desktop) void syncDesktopProject(result).catch(() => setError('Could not copy the project to this Mac. Reopen Files to try again.'));
    } finally {
      actionInFlight.current = false;
      setProjectBusy(false);
    }
  }

  async function openShare(project: Project, anchor: HTMLElement) {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setProjectBusy(true);
    setError('');
    try {
      const { data } = await cloudRequest<{ data: Revision[] | null }>('state', { project: project.id, collection: 'revisions' });
      const revision = data?.at(-1);
      if (!revision?.files[project.entry_file]) throw new Error('This project has no saved preview to share.');
      setShare({ project, revision, anchor });
    } catch (cause) {
      setError(message(cause));
    } finally {
      actionInFlight.current = false;
      setProjectBusy(false);
    }
  }

  function projectActions(project: Project): DashboardMenuItem[][] {
    const role = workspaces?.find(workspace => workspace.id === project.workspace_id)?.members?.find(member => member.user_id === userId)?.role;
    const owner = Boolean(userId && project.owner_id === userId);
    const canEdit = owner || role === 'owner' || role === 'editor';
    const mutate = (mutation: WorkbenchProjectMutation) => { void manageProject(project, mutation).catch(cause => setError(message(cause))); };
    if (project.trashed_at) return [[
      { label: 'Restore', action: () => mutate({ operation: 'restore' }), disabled: !canEdit },
      { label: 'Permanently delete', action: anchor => setMutationDialog({ project, operation: 'delete', anchor }), disabled: !owner && role !== 'owner', danger: true },
    ]];
    return [
      [{ label: 'Open', action: () => navigateCloudLink(projectHref(project.id)) }],
      [
        { label: 'Copy link', action: () => {
          const url = new URL(projectHref(project.id), desktop ? protoCloudOrigin : window.location.origin);
          void copyTextToClipboard(url.href).then(() => setProjectStatus('Project link copied.'), () => setError('Could not copy the project link. Try again.'));
        } },
        { label: 'Share', action: anchor => void openShare(project, anchor), disabled: !canEdit },
        { label: 'Duplicate', action: () => mutate({ operation: 'duplicate' }) },
      ],
      [
        { label: 'Rename', action: anchor => setMutationDialog({ project, operation: 'rename', anchor }), disabled: !canEdit },
        { label: 'Move to trash', action: () => mutate({ operation: 'trash' }), disabled: !canEdit, danger: true },
      ],
    ];
  }

  if (creatingProject) {
    return <NewCloudProject workspace={activeWorkspaceId ?? null} aiAvailable={connection.aiAvailable} desktop={desktop}
      onBack={created => {
        restoreFocus.current = true;
        setCreatingProject(false);
        if (created) void loadAll();
      }} />;
  }

  return (
    <div className={`${styles.workspace} ${styles.dashboardTheme} ${styles.dashboard}`}>
      <aside className={styles.sidebar} aria-label="Project sidebar">
        <a href="/?view=files" onClick={followCloudLink} aria-label="Proto home" className={`${styles.brandLink} ${styles.sidebarBrand}`}>
          <ProtoWordmark size={20} fontSize={16} />
        </a>
        <nav className={styles.dashboardNav} aria-label="Projects">
          <div className={styles.projectSearch} role="search">
            <MagnifyingGlass size={16} aria-hidden="true" />
            <input ref={searchInput} type="search" aria-label="Search projects" placeholder="Search projects" value={searchText}
              onChange={event => setSearchText(event.target.value)} onKeyDown={event => {
                if (event.key === 'Escape' && searchText) { event.preventDefault(); setSearchText(''); }
              }} />
            {searchText && <button className={styles.clearSearch} type="button" aria-label="Clear search" onClick={() => {
              setSearchText('');
              searchInput.current?.focus();
            }}><XIcon size={14} /></button>}
          </div>
          <button type="button" className={styles.navItem} aria-current={!search && view === 'recents' ? 'page' : undefined}
            onClick={() => navigate('recents')}><Clock size={17} aria-hidden="true" /> Recents</button>
          <button type="button" className={styles.navItem} aria-current={!search && view === 'shared' ? 'page' : undefined}
            onClick={() => navigate('shared')}><Users size={17} aria-hidden="true" /> Shared with me</button>
          <button id="trash-tab" type="button" className={styles.navItem} aria-current={view === 'trash' ? 'page' : undefined}
            onClick={() => navigate('trash')}><TrashIcon size={17} aria-hidden="true" /> Trash</button>
        </nav>
        <nav className={styles.workspaceNav} aria-label="Workspace">
          <WorkspaceMenu name={workspaceName} selected={activeWorkspaceId} workspaces={workspaces}
            onSelect={selectWorkspace} onCreate={() => { navigate('files'); setCreatingWorkspace(true); }} />
          <button id="files-tab" type="button" className={styles.navItem} aria-current={!search && view === 'files' ? 'page' : undefined}
            onClick={() => navigate('files')}><FileIcon size={17} aria-hidden="true" /> Files</button>
        </nav>
        <div className={styles.sidebarAccount}>
          <AccountMenu placement="sidebar" userId={userId} userEmail={userEmail} userName={userName}
            activeAgentId={activeAgentId} activeAgentReady={activeAgentId === 'api' ? connection.aiAvailable : localAgentReady}
            onOpenAiAccounts={onOpenAiAccounts} onSignOut={signOut} />
        </div>
      </aside>
      <main className={styles.dashboardContent} aria-labelledby="dashboard-projects-heading">
        <header className={styles.dashboardTopbar}>
          <span><Folder size={16} aria-hidden="true" />{workspaceName}</span>
          {view !== 'trash' && <StarfieldButton ref={newProjectButton} disabled={!workspaces || busy || projectBusy}
            onClick={() => { setCreatingWorkspace(false); setCreatingProject(true); }}>
            <Plus size={17} aria-hidden="true" /> New project
          </StarfieldButton>}
        </header>
        <div className={styles.dashboardBody}>
          <h1 id="dashboard-projects-heading" className={styles.headingTitle}>{heading}</h1>

          {creatingWorkspace && view === 'files' && (
            <form className={styles.createCard} onSubmit={event => void createWorkspace(event)}>
              <label htmlFor="workbench-workspace-name" className={styles.fieldLabel}>Workspace name</label>
              <div className={styles.createRow}>
                <input id="workbench-workspace-name" className={styles.input} required autoFocus maxLength={80}
                  value={newWorkspaceName} onChange={event => setNewWorkspaceName(event.target.value)} />
                <button type="submit" className={styles.primaryCta} disabled={busy}>{busy ? 'Creating…' : 'Create workspace'}</button>
                <button type="button" className={styles.ghostCta} disabled={busy} onClick={() => setCreatingWorkspace(false)}>Cancel</button>
              </div>
            </form>
          )}
          {inviteStatus && <p className={styles.statusBox} role="status">{inviteStatus}</p>}
          {projectStatus && <p className={styles.statusBox} role="status">{projectStatus}</p>}
          {error && <p className={styles.alertBox} role="alert">{error}{' '}
            {!currentProjects && <button type="button" className={styles.ghostCta} onClick={() => {
              setError('');
              if (view === 'trash') setTrashLoad(value => value + 1);
              else void loadAll();
            }}>Retry</button>}
          </p>}
          {!currentProjects && !error && (
            <div className={styles.projectsGrid} role="status" aria-label="Loading projects">
              {[0, 1, 2].map(key => <div key={key} className={styles.projectCard} aria-hidden="true">
                <div className={styles.projectCover} /><div className={styles.projectSkeleton} />
              </div>)}
            </div>
          )}
          {currentProjects && !visibleProjects?.length && (
            <div className={styles.emptyCard} role="status">
              {search ? 'No matching projects.' : view === 'recents' ? 'No recently viewed projects.'
                : view === 'shared' ? 'No projects shared with you.' : view === 'trash' ? 'Trash is empty.' : 'No projects in this workspace.'}
            </div>
          )}
          {!!visibleProjects?.length && (
            <ul className={styles.projectsGrid} aria-label={heading}>
              {visibleProjects.map(project => (
                <DashboardProjectCard key={project.id} project={project} now={now} userId={userId ?? ''}
                  selected={selected === project.id} sections={projectActions(project)}
                  onSelect={() => setSelected(project.id)} />
              ))}
            </ul>
          )}
        </div>
      </main>
      {mutationDialog && <ProjectMutationDialog project={mutationDialog.project} operation={mutationDialog.operation}
        onSubmit={mutation => manageProject(mutationDialog.project, mutation)} onClose={() => {
          setMutationDialog(undefined);
          if (mutationDialog.anchor.isConnected) mutationDialog.anchor.focus();
          else document.getElementById('trash-tab')?.focus();
        }} />}
      {share && <SharePreview project={share.project.id} revision={share.revision.id} entry={share.project.entry_file}
        files={share.revision.files} disabled={false} onClose={() => { setShare(undefined); share.anchor.focus(); }} />}
    </div>
  );
}

function CloudProjectEntry({
  id,
  desktop,
  aiAvailable,
  supabase,
  userId,
  userEmail,
  userName,
  onOpenAiAccounts,
  onSignOut,
}: {
  id: string;
  desktop: boolean;
  aiAvailable: boolean;
  supabase: SupabaseClient;
  userId: string;
  userEmail?: string;
  userName?: string;
  onOpenAiAccounts: () => void;
  onSignOut: () => Promise<void>;
}) {
  const [source, setSource] = useState<WorkbenchSource>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void Promise.all([
      cloudRequest<Project>('project', { project: id }, { signal: controller.signal }),
      cloudRequest<Workspace[]>('workspaces', {}, { signal: controller.signal }).catch(() => []),
    ]).then(([project, workspaces]) => {
      if (!active) return;
      const workspaceRole = workspaces.find(item => item.id === project.workspace_id)
        ?.members?.find(member => member.user_id === userId)?.role;
      recordProjectVisit(userId, id);
      setSource({
        id, title: project.title, entry: project.entry_file,
        cloud: { aiAvailable, desktop, userId, userEmail, userName, ownerId: project.owner_id, workspaceRole, canManage: project.can_manage },
      });
      if (desktop) void syncDesktopProject(project, controller.signal).catch(cause => {
        if (!controller.signal.aborted) console.warn('Could not copy the project to this Mac.', cause);
      });
    }).catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; controller.abort(); };
  }, [id, aiAvailable, desktop, userId, userEmail, userName]);
  if (source) return <Workbench key={source.id} source={source} supabase={supabase} onOpenAiAccounts={onOpenAiAccounts} onSignOut={onSignOut} />;
  return (
    <WorkspaceShell>
      {error ? (
        <>
          <p className={styles.alertBox} role="alert">{error}</p>
          <a href="/" onClick={followCloudLink} className={styles.textLink}>Back to projects</a>
        </>
      ) : (
        <ProtoLoadingOverlay variant="fullscreen" label="Opening project…" />
      )}
    </WorkspaceShell>
  );
}

function SharedPreview({ token }: { token: string }) {
  const [state, setState] = useState<{ html: string; title: string; react: boolean }>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch(cloudEndpoint('preview', { token }), { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw await cloudError(response);
      const preview = await response.json() as Preview;
      if (!controller.signal.aborted) {
        setState({ ...preview, html: cloudPreviewDocument(preview.html, preview.react) });
      }
    }
    void load().catch(cause => { if (!controller.signal.aborted) setError(message(cause)); });
    return () => controller.abort();
  }, [token]);
  if (!state) {
    return (
      <WorkspaceShell>
        {error ? <p className={styles.alertBox} role="alert">{error}</p> : <ProtoLoadingOverlay variant="fullscreen" label="Loading preview…" />}
      </WorkspaceShell>
    );
  }
  return (
    <main className={styles.shared}>
      <header className={styles.header}>
        <a href="/" aria-label="proto.dsgn" className={styles.brandLink}>
          <ProtoWordmark size={18} fontSize={15} />
        </a>
        <h1>{state.title}</h1>
      </header>
      <iframe title={state.title} srcDoc={state.html} sandbox={state.react ? 'allow-scripts' : ''} referrerPolicy="no-referrer" />
    </main>
  );
}
