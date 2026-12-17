'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { parseSkillMarkdown } from '@open-design/contracts';
import { GithubLogoIcon } from '@phosphor-icons/react/dist/ssr/GithubLogo';
import { PackageIcon } from '@phosphor-icons/react/dist/ssr/Package';
import { UploadSimpleIcon } from '@phosphor-icons/react/dist/ssr/UploadSimple';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import {
  importGitHubDesignSystem,
  importLocalDesignSystem,
  importSkill,
  type DesignSystemImportProgress,
} from '../../src/providers/registry';
import { McpConnectorsPanel } from './mcp-connectors-panel';
import ui from './proto-ui.module.css';
import styles from './resource-dialog.module.css';

const sources = [
  ['github', 'GitHub', GithubLogoIcon],
  ['npm', 'npm', PackageIcon],
  ['upload', 'Upload', UploadSimpleIcon],
] as const;
export type Resource = 'design' | 'github' | 'skill' | 'connector';

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function ResourceDialog({ kind, onClose, onImported, onSkill, canLink, sync }: {
  kind: Resource;
  sync?: { title: string; url: string; branch?: string } | undefined;
  canLink: boolean;
  onClose: () => void;
  onImported: (system: { id: string; title: string; url?: string; branch?: string }) => Promise<void>;
  onSkill: (name: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const title = useId();
  const [source, setSource] = useState<typeof sources[number][0]>('github');
  const [name, setName] = useState(sync ? sync.title.replace(/ · v(\d+)$/, '') + ' · v' + (Number(sync.title.match(/ · v(\d+)$/)?.[1] ?? 1) + 1) : '');
  const [urls, setUrls] = useState({ npm: '', github: sync?.url ?? '' });
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState('');
  const [fallback, setFallback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<DesignSystemImportProgress | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [dirty, setDirty] = useState(false);
  const skill = kind === 'skill';
  const connector = kind === 'connector';
  const summary = source === 'upload' ? files.map(file => file.name) : [urls[source].trim()].filter(Boolean);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    // Native showModal() focuses the first focusable descendant (the close
    // button), which paints its :focus-visible ring on open. Focus the
    // dialog itself so the modal opens ring-free; Tab moves into controls.
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
    return () => {
      abortRef.current?.abort();
      el.close();
    };
  }, []);

  useEffect(() => {
    if (!busy) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  function cancelOrClose() {
    if (busy) {
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }
    if (dirty && !window.confirm('Discard unsaved connector changes?')) return;
    onClose();
  }

  async function submit() {
    setError('');
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress(
      skill
        ? { phase: 'saving', message: 'Validating and saving skill…', percent: 45 }
        : source === 'github'
          ? { phase: 'connecting', message: 'Connecting to GitHub repository…', percent: 8 }
          : source === 'npm'
            ? { phase: 'preparing', message: 'Downloading npm package…', percent: 20 }
            : { phase: 'preparing', message: 'Reading uploaded files…', percent: 25 },
    );
    try {
      if (skill) {
        const data = parseSkillMarkdown(text.trim(), fallback);
        if (!data.name || !data.body) throw new Error('Add a name in the frontmatter and instructions below it.');
        const result = await importSkill(data);
        if ('error' in result) throw new Error(result.error.message);
        setProgress({ phase: 'done', message: 'Skill added.', percent: 100 });
        onSkill(result.skill.name);
      } else {
        const titleValue = name.trim();
        const requestOptions = {
          signal: controller.signal,
          onProgress: (next: DesignSystemImportProgress) => {
            setProgress(prev => ({
              ...next,
              percent: Math.max(prev?.percent ?? 0, next.percent),
            }));
          },
        };
        const result = source === 'github'
          ? await importGitHubDesignSystem({ githubUrl: urls.github.trim(), name: titleValue, ...(sync?.branch ? { branch: sync.branch } : {}) }, requestOptions)
          : await importLocalDesignSystem(
            source === 'npm'
              ? { source, name: titleValue, packageSpec: urls.npm.trim() }
              : { source, name: titleValue, files: await Promise.all(files.map(async file => ({ name: file.name, content: await file.text() }))) },
            requestOptions,
          );
        if ('error' in result) {
          if (result.error.code === 'ABORTED') {
            setError('Import canceled.');
            return;
          }
          throw new Error(result.error.message);
        }
        setProgress({ phase: 'linking', message: canLink ? 'Linking design system to project…' : 'Finishing import…', percent: 98 });
        await onImported({ ...result.designSystem, ...(source === 'github' ? { url: urls.github.trim(), ...(sync?.branch ? { branch: sync.branch } : {}) } : {}) });
      }
      onClose();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Import canceled.');
      } else {
        setError(err instanceof Error ? err.message : 'Import failed. Try again.');
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      setProgress(null);
    }
  }

  const percent = progress ? Math.max(4, Math.min(100, progress.percent)) : 0;

  return <dialog className={[ui.theme, ui.dialog, styles.dialog].join(' ')} ref={dialog}
    aria-labelledby={title} data-kind={kind} onCancel={event => { event.preventDefault(); cancelOrClose(); }}
    onKeyDown={event => event.stopPropagation()}>
    <header><h2 id={title}>{skill ? 'New skill' : connector ? 'New connector' : sync ? 'Sync from GitHub' : 'Import a design system'}</h2>
      <button type="button" data-shape="square" className={[ui.button, ui.ghost, styles.close].join(' ')} aria-label="Close" onClick={cancelOrClose}><XIcon size={17} /></button>
    </header>
    {connector ? <McpConnectorsPanel onDirtyChange={setDirty} /> : <form onSubmit={event => { event.preventDefault(); if (!busy) void submit(); }}>
      <fieldset disabled={busy}>
        {skill ? <div className={styles.column}>
          <label>SKILL.md<textarea className={ui.input} spellCheck={false} value={text} required
            onChange={event => setText(event.target.value)}
            placeholder={'---\nname: my-skill\ndescription: When to use this skill\n---\n\nWrite the instructions here.'} /></label>
          <label className={styles.file}><UploadSimpleIcon size={16} /> Upload Markdown
            <input type="file" accept=".md,text/markdown" aria-label="Upload skill" onChange={async event => {
              const file = event.target.files?.[0];
              if (!file) return;
              event.target.value = '';
              if (!/\.md$/i.test(file.name) || file.size > 512 * 1024) return setError('Choose a Markdown file under 512 KB.');
              try {
                setText(await file.text());
                setFallback(/^skill\.md$/i.test(file.name) ? '' : file.name.slice(0, -3));
                setError('');
              } catch { setError('Could not read the file.'); }
            }} />
          </label>
        </div> : <div className={styles.split}>
          <div className={styles.column}>
            <div className={styles.tabs} role="group" aria-label="Import source">
              {sources.map(([id, label, Icon]) => <button type="button" key={id} disabled={!!sync && id !== 'github'}
                className={ui.button + ' ' + ui.ghost} aria-pressed={source === id}
                onClick={() => { setSource(id); setError(''); }}><Icon size={16} />{label}</button>)}
            </div>
            {source === 'upload' ? <label className={styles.file}><UploadSimpleIcon size={18} /> Choose files
              <input type="file" multiple accept=".swift,.css,.scss,.sass,.less,.jsx,.tsx,.vue,.svelte,.md,.json" aria-label="Upload design files"
                onChange={event => {
                  const next = Array.from(event.target.files ?? []);
                  event.target.value = '';
                  if (next.length > 40 || next.some(file => file.size > 524288) || next.reduce((total, file) => total + file.size, 0) > 2097152) {
                    setFiles([]); setError('Choose up to 40 files, 512 KB each and 2 MB in total.'); return;
                  }
                  setFiles(next); setError('');
                }} />
            </label> : <label>{source === 'github' ? 'GitHub repository' : 'Public npm package'}
              <input type={source === 'github' ? 'url' : 'text'} className={ui.input} required readOnly={!!sync} value={urls[source]}
                placeholder={source === 'github' ? 'https://github.com/owner/repository' : '@scope/package@version'}
                onChange={event => setUrls({ ...urls, [source]: event.target.value })} />
            </label>}
            {source === 'upload' && <span className={styles.muted}>CSS, Sass, Less, JSX, TSX, Vue, Svelte, Markdown or JSON</span>}
          </div>
          <div className={styles.column}>
            <label>Name<input className={ui.input} value={name} required maxLength={100} placeholder="Aurora Design System"
              onChange={event => setName(event.target.value)} /></label>
            <div>Sources<ul className={styles.summary}>
              {!summary.length && <li className={styles.muted}>No sources added</li>}
              {summary.map((item, index) => <li key={index}>{item}
                {source === 'upload' && <button type="button" aria-label={'Remove ' + item} onClick={() => setFiles(files.filter((_, i) => i !== index))}><XIcon size={14}/></button>}
              </li>)}
            </ul></div>
          </div>
        </div>}
      </fieldset>
      {busy && progress && (
        <div className={styles.progressPanel} role="status" aria-live="polite">
          <div className={styles.progressHeader}>
            <span className={styles.progressMessage}>{progress.message}</span>
            <span className={styles.progressMeta}>
              <span>{percent}%</span>
              <span aria-hidden="true">·</span>
              <span>{formatElapsed(elapsedSec)}</span>
            </span>
          </div>
          <div
            className={styles.progressTrack}
            role="progressbar"
            aria-label={progress.message}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div
              className={styles.progressFill}
              style={{ transform: `scaleX(${percent / 100})` }}
            />
          </div>
        </div>
      )}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <footer><button type="button" className={ui.button + ' ' + ui.ghost} onClick={cancelOrClose}>{busy ? 'Cancel import' : 'Cancel'}</button>
        <button type="submit" className={ui.button + ' ' + ui.primary}
          disabled={busy || (skill ? !text.trim() : !name.trim() || !summary.length)}>
          {busy ? 'Importing…' : skill ? 'Add skill' : sync ? 'Link new version' : canLink ? 'Import and link' : 'Import'}
        </button>
      </footer>
    </form>}
  </dialog>;
}
