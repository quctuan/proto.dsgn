'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { STARTER_APP_TSX, STARTER_GLOBAL_CSS, STARTER_MAIN_TSX } from '../../src/canvas-v2/starter-template';
import { ProtoWordmark } from '../../src/components/ProtoBrand';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { cloudConnection, cloudEndpoint, cloudError, cloudJson, cloudRequest } from '../../src/runtime/workbench-cloud';
import { cloudPreviewDocument } from '../../src/runtime/cloud-preview';
import { Button } from './arc/button';
import { loadLocalState, resetWorkbenchSnapshots } from './local-state';
import type { Revision } from './version-history';
import { Workbench, type WorkbenchSource } from './workbench';
import styles from './cloud-entry.module.css';
import shell from './workbench.module.css';

type Project = { id: string; title: string; entry_file: string; updated_at: string };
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

export function CloudWorkbenchEntry({ project, share }: { project: string | null; share: string | null }) {
  if (share) return <SharedPreview token={share} />;
  return <CloudWorkspace project={project} />;
}

function CloudWorkspace({ project }: { project: string | null }) {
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
  if (!connection.session) return <SignIn auth={connection.auth} />;
  return project
    ? <CloudProjectEntry key={connection.session.user.id + project} id={project} aiAvailable={connection.aiAvailable} />
    : <ProjectList key={connection.session.user.id} connection={connection} />;
}

function WorkspaceShell({ children }: { children: React.ReactNode }) {
  return <main className={`${shell.shell} ${styles.workspace}`}>
    <header className={styles.header}><a href="/" aria-label="proto.dsgn"><ProtoWordmark size={18} fontSize={15} /></a></header>
    <div className={styles.content}>{children}</div>
  </main>;
}

function SignIn({ auth }: { auth: SupabaseClient }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  async function signIn(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const { error: problem } = await auth.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: window.location.origin + '/' },
      });
      if (problem) throw problem;
      setStatus('Check your email for a sign-in link.');
    } catch {
      setError('Could not send a sign-in link. Check your email address and try again.');
    } finally {
      setBusy(false);
    }
  }
  return <WorkspaceShell>
    <h1>Sign in to your workspace</h1>
    <form className={styles.form} onSubmit={event => void signIn(event)}>
      <label htmlFor="workbench-email">Email address</label>
      <input id="workbench-email" type="email" autoComplete="email" required value={email}
        aria-describedby={error ? 'workbench-sign-in-error' : undefined}
        onChange={event => setEmail(event.target.value)} />
      <Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send sign-in link'}</Button>
      {error && <p id="workbench-sign-in-error" role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
    </form>
  </WorkspaceShell>;
}

function ProjectList({ connection }: { connection: Connection }) {
  const [projects, setProjects] = useState<Project[]>();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function load(signal?: AbortSignal) {
    setError('');
    void cloudRequest<Project[]>('projects', {}, { signal }).then(setProjects)
      .catch(cause => { if (!signal?.aborted) setError(message(cause)); });
  }
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, []);
  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const project = await cloudRequest<Project>('projects', {}, cloudJson('POST', {
        title: title.trim(), entry: 'src/App.tsx', files: starter,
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
  return <WorkspaceShell>
    <div className={styles.heading}><h1>Projects</h1><Button variant="ghost" onClick={() => void signOut()}>Sign out</Button></div>
    <form className={styles.create} onSubmit={event => void create(event)}>
      <label htmlFor="workbench-project-title">Project name</label>
      <div><input id="workbench-project-title" required maxLength={100} value={title} onChange={event => setTitle(event.target.value)} />
        <Button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create project'}</Button></div>
    </form>
    {error && <p role="alert">{error} {!projects && <button type="button" onClick={() => load()}>Retry</button>}</p>}
    {!projects && !error && <p role="status">Loading projects…</p>}
    {projects?.length === 0 && <p>Create a project to start with a React and Tailwind prototype.</p>}
    {!!projects?.length && <ul className={styles.projects}>{projects.map(project =>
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
