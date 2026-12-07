'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { STARTER_APP_TSX, STARTER_GLOBAL_CSS, STARTER_MAIN_TSX } from '../../src/canvas-v2/starter-template';
import { ProtoWordmark } from '../../src/components/ProtoBrand';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { cloudConnection, cloudEndpoint, cloudError, cloudJson, cloudRequest } from '../../src/runtime/workbench-cloud';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { collaboratorColor, collaboratorInitials } from '../../src/runtime/cloud-realtime';
import { Button } from './arc/button';
import { loadLocalState, resetWorkbenchSnapshots } from './local-state';
import type { Revision } from './version-history';
import { Workbench, type WorkbenchSource } from './workbench';
import styles from './cloud-entry.module.css';
import shell from './workbench.module.css';

type Project = { id: string; title: string; entry_file: string; workspace_id?: string | null; updated_at: string };
type WorkspaceMember = { user_id: string; email: string; role: string };
type Workspace = { id: string; name: string; members: WorkspaceMember[] };
type Preview = { title: string; html: string; react: boolean };
type Connection = { auth: SupabaseClient; aiAvailable: boolean; session: Session | null };

const starter = {
  'src/App.tsx': STARTER_APP_TSX,
  'src/main.tsx': STARTER_MAIN_TSX,
  'src/globals.css': STARTER_GLOBAL_CSS,
};

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Could not open the cloud workspace.';
}

export function CloudWorkbenchEntry({
  project,
  share,
  invite = null,
}: {
  project: string | null;
  share: string | null;
  invite?: string | null;
}) {
  if (share) return <SharedPreview token={share} />;
  return <CloudWorkspace project={project} invite={invite} />;
}

function CloudWorkspace({ project, invite }: { project: string | null; invite: string | null }) {
  const [connection, setConnection] = useState<Connection>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    let user: string | undefined;
    void cloudConnection().then(({ auth, config }) => {
      if (!active) return;
      const { data } = auth.auth.onAuthStateChange((_event, session) => {
        if (!active) return;
        if (user !== session?.user.id) resetWorkbenchSnapshots();
        user = session?.user.id;
        setConnection({ auth, session, aiAvailable: config.aiAvailable });
      });
      unsubscribe = () => data.subscription.unsubscribe();
    }).catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; unsubscribe?.(); };
  }, []);

  if (error) return <WorkspaceShell><p role="alert">{error}</p><a href="/">Retry</a></WorkspaceShell>;
  if (!connection) return <WorkspaceShell><ProtoLoadingOverlay variant="fullscreen" label="Opening your workspace…" /></WorkspaceShell>;
  if (!connection.session) return <SignIn auth={connection.auth} hasInvite={Boolean(invite)} />;
  return project
    ? <CloudProjectEntry key={connection.session.user.id + project} id={project} aiAvailable={connection.aiAvailable} />
    : <ProjectList key={connection.session.user.id} connection={connection} invite={invite} />;
}

function WorkspaceShell({ children }: { children: React.ReactNode }) {
  return <main className={`${shell.shell} ${styles.workspace}`}>
    <header className={styles.header}><a href="/" aria-label="proto.dsgn"><ProtoWordmark size={18} fontSize={15} /></a></header>
    <div className={styles.content}>{children}</div>
  </main>;
}

function SignIn({ auth, hasInvite }: { auth: SupabaseClient; hasInvite: boolean }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const trimmed = email.trim();
      if (mode === 'signup') {
        const { data, error: problem } = await auth.auth.signUp({
          email: trimmed,
          password,
        });
        if (problem) throw problem;
        if (!data.session) {
          setStatus('Account created. Check your email or ask your admin to disable email confirmation in Supabase Auth.');
        }
      } else {
        const { error: problem } = await auth.auth.signInWithPassword({
          email: trimmed,
          password,
        });
        if (problem) throw problem;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign in. Check your email and password.');
    } finally {
      setBusy(false);
    }
  }

  return <WorkspaceShell>
    <h1>{mode === 'signin' ? 'Sign in to your team workspace' : 'Create your proto.dsgn account'}</h1>
    {hasInvite && (
      <p className={styles.inviteBanner} role="status">
        You were invited to collaborate on a shared workspace. Sign in or create an account to join.
      </p>
    )}
    <div className={styles.authTabs} role="tablist" aria-label="Authentication mode">
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'signin'}
        className={styles.authTab}
        onClick={() => { setMode('signin'); setError(''); setStatus(''); }}
      >
        Sign in
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'signup'}
        className={styles.authTab}
        onClick={() => { setMode('signup'); setError(''); setStatus(''); }}
      >
        Create account
      </button>
    </div>
    <form className={styles.form} onSubmit={event => void submit(event)}>
      <label htmlFor="workbench-email">Email address</label>
      <input
        id="workbench-email"
        type="email"
        autoComplete="email"
        required
        value={email}
        aria-describedby={error ? 'workbench-sign-in-error' : undefined}
        onChange={event => setEmail(event.target.value)}
      />
      <label htmlFor="workbench-password">Password</label>
      <input
        id="workbench-password"
        type="password"
        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
        minLength={6}
        required
        value={password}
        aria-describedby={error ? 'workbench-sign-in-error' : undefined}
        onChange={event => setPassword(event.target.value)}
      />
      <Button type="submit" disabled={busy}>
        {busy ? (mode === 'signup' ? 'Creating…' : 'Signing in…') : (mode === 'signup' ? 'Create account' : 'Sign in')}
      </Button>
      {error && <p id="workbench-sign-in-error" role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
    </form>
  </WorkspaceShell>;
}

function ProjectList({ connection, invite }: { connection: Connection; invite: string | null }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>();
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>();
  const [title, setTitle] = useState('');
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [inviteStatus, setInviteStatus] = useState('');
  const [error, setError] = useState('');

  async function loadAll(preferredWorkspaceId?: string | null, signal?: AbortSignal) {
    setError('');
    try {
      const [wsList, projList] = await Promise.all([
        cloudRequest<Workspace[]>('workspaces', {}, { signal }).catch(() => [] as Workspace[]),
        cloudRequest<Project[]>('projects', {}, { signal }),
      ]);
      if (signal?.aborted) return;
      setWorkspaces(wsList);
      setProjects(projList);
      setActiveWorkspaceId(current => {
        if (preferredWorkspaceId && wsList.some(w => w.id === preferredWorkspaceId)) return preferredWorkspaceId;
        if (current && wsList.some(w => w.id === current)) return current;
        return wsList[0]?.id ?? null;
      });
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
            cloudJson('POST', { token: invite }),
          );
          joinedWorkspaceId = joined.workspace_id;
          setInviteStatus(`Joined "${joined.name}" as ${joined.role}.`);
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
  }, [invite]);

  async function createWorkspace(event: FormEvent) {
    event.preventDefault();
    if (!newWorkspaceName.trim()) return;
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

  async function copyInviteLink() {
    if (!activeWorkspaceId) return;
    setError('');
    setInviteStatus('');
    try {
      const res = await cloudRequest<{ token: string }>(
        'invite',
        { workspace: activeWorkspaceId },
        cloudJson('POST', { role: 'editor' }),
      );
      const link = `${window.location.origin}/?invite=${encodeURIComponent(res.token)}`;
      try {
        await navigator.clipboard.writeText(link);
        setInviteStatus('Invite link copied to clipboard.');
      } catch {
        setInviteStatus(`Share invite link: ${link}`);
      }
    } catch (cause) {
      setError(message(cause));
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const project = await cloudRequest<Project>('projects', {}, cloudJson('POST', {
        title: title.trim(),
        entry: 'src/App.tsx',
        files: starter,
        ...(activeWorkspaceId ? { workspace: activeWorkspaceId } : {}),
      }));
      window.location.assign('/?project=' + encodeURIComponent(project.id));
    } catch (cause) {
      setError(message(cause));
      setBusy(false);
    }
  }

  async function signOut() {
    const { error: problem } = await connection.auth.auth.signOut({ scope: 'local' });
    if (problem) setError('Could not sign out. Try again.');
  }

  const activeWorkspace = workspaces?.find(w => w.id === activeWorkspaceId) ?? null;
  const visibleProjects = projects && activeWorkspaceId
    ? projects.filter(p => !p.workspace_id || p.workspace_id === activeWorkspaceId)
    : projects;

  return <WorkspaceShell>
    <div className={styles.heading}>
      <h1>{activeWorkspace ? activeWorkspace.name : 'Projects'}</h1>
      <div className={styles.headingActions}>
        {activeWorkspace && (
          <Button variant="ghost" onClick={() => void copyInviteLink()}>
            Invite teammate
          </Button>
        )}
        <Button variant="ghost" onClick={() => void signOut()}>Sign out</Button>
      </div>
    </div>

    {workspaces && (
      <div className={styles.workspaceBar}>
        <div className={styles.workspacePills} role="tablist" aria-label="Team workspaces">
          {workspaces.map(ws => (
            <button
              key={ws.id}
              type="button"
              role="tab"
              aria-selected={ws.id === activeWorkspaceId}
              className={styles.workspacePill}
              onClick={() => { setActiveWorkspaceId(ws.id); setInviteStatus(''); }}
            >
              {ws.name}
            </button>
          ))}
          <button
            type="button"
            className={styles.workspacePill}
            onClick={() => setCreatingWorkspace(v => !v)}
          >
            + New workspace
          </button>
        </div>

        {activeWorkspace && activeWorkspace.members.length > 0 && (
          <div className={styles.memberStrip} aria-label="Workspace members">
            {activeWorkspace.members.slice(0, 6).map(m => (
              <span
                key={m.user_id}
                className={styles.memberAvatar}
                style={{ backgroundColor: collaboratorColor(m.user_id) }}
                title={`${m.email || 'Member'} (${m.role})`}
              >
                {collaboratorInitials(m.email || m.user_id)}
              </span>
            ))}
            <span className={styles.memberCount}>
              {activeWorkspace.members.length} {activeWorkspace.members.length === 1 ? 'member' : 'members'}
            </span>
          </div>
        )}
      </div>
    )}

    {creatingWorkspace && (
      <form className={styles.create} onSubmit={event => void createWorkspace(event)}>
        <label htmlFor="workbench-workspace-name">Team workspace name</label>
        <div>
          <input
            id="workbench-workspace-name"
            required
            maxLength={80}
            placeholder="e.g. Design Team"
            value={newWorkspaceName}
            onChange={event => setNewWorkspaceName(event.target.value)}
          />
          <Button type="submit" disabled={busy}>Create workspace</Button>
        </div>
      </form>
    )}

    {inviteStatus && <p className={styles.inviteBanner} role="status">{inviteStatus}</p>}

    <form className={styles.create} onSubmit={event => void create(event)}>
      <label htmlFor="workbench-project-title">New project in {activeWorkspace?.name ?? 'workspace'}</label>
      <div>
        <input id="workbench-project-title" required maxLength={100} value={title} onChange={event => setTitle(event.target.value)} />
        <Button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create project'}</Button>
      </div>
    </form>

    {error && <p role="alert">{error} {!projects && <button type="button" onClick={() => void loadAll()}>Retry</button>}</p>}
    {!visibleProjects && !error && <p role="status">Loading projects…</p>}
    {visibleProjects?.length === 0 && <p>Create a project to start with a React and Tailwind prototype.</p>}
    {!!visibleProjects?.length && <ul className={styles.projects}>{visibleProjects.map(project =>
      <li key={project.id}><a href={`/?project=${encodeURIComponent(project.id)}`}>{project.title}</a></li>
    )}</ul>}
  </WorkspaceShell>;
}

function CloudProjectEntry({ id, aiAvailable }: { id: string; aiAvailable: boolean }) {
  const [source, setSource] = useState<WorkbenchSource>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([
      cloudRequest<Project>('project', { project: id }),
      loadLocalState<Revision[]>('revisions', undefined, value => Array.isArray(value), id),
    ]).then(([project, revisions]) => {
      if (!active) return;
      const files = revisions?.[0]?.files;
      if (!files) throw new Error('This project has no saved version.');
      setSource({ id, title: project.title, entry: project.entry_file, catalog: [], files, cloud: { aiAvailable } });
    }).catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [id, aiAvailable]);
  if (source) return <Workbench source={source} />;
  return <WorkspaceShell>{error ? <><p role="alert">{error}</p><a href="/">Back to projects</a></> :
    <ProtoLoadingOverlay variant="fullscreen" label="Opening project…" />}</WorkspaceShell>;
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
  if (!state) return <WorkspaceShell>{error ? <p role="alert">{error}</p> : <ProtoLoadingOverlay variant="fullscreen" label="Loading preview…" />}</WorkspaceShell>;
  return <main className={styles.shared}>
    <header className={styles.header}><a href="/" aria-label="proto.dsgn"><ProtoWordmark size={18} fontSize={15} /></a><h1>{state.title}</h1></header>
    <iframe title={state.title} srcDoc={state.html} sandbox={state.react ? 'allow-scripts' : ''} referrerPolicy="no-referrer" />
  </main>;
}
