'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { parseSkillMarkdown } from '@open-design/contracts';
import { GithubLogoIcon } from '@phosphor-icons/react/dist/ssr/GithubLogo';
import { PackageIcon } from '@phosphor-icons/react/dist/ssr/Package';
import { UploadSimpleIcon } from '@phosphor-icons/react/dist/ssr/UploadSimple';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { importGitHubDesignSystem, importLocalDesignSystem, importSkill } from '../../src/providers/registry';
import { McpConnectorsPanel } from './mcp-connectors-panel';
import ui from './proto-ui.module.css';
import styles from './resource-dialog.module.css';

const sources = [
  ['github', 'GitHub', GithubLogoIcon],
  ['npm', 'npm', PackageIcon],
  ['upload', 'Upload', UploadSimpleIcon],
] as const;
export type Resource = 'design' | 'github' | 'skill' | 'connector';

export function ResourceDialog({ kind, onClose, onImported, onSkill, canLink }: {
  kind: Resource;
  canLink: boolean;
  onClose: () => void;
  onImported: (system: { id: string; title: string }) => Promise<void>;
  onSkill: (name: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [source, setSource] = useState<typeof sources[number][0]>('github');
  const [name, setName] = useState('');
  const [urls, setUrls] = useState({ npm: '', github: '' });
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState('');
  const [fallback, setFallback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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
    return () => el.close();
  }, []);
  function close() {
    if (busy || (dirty && !window.confirm('Discard unsaved connector changes?'))) return;
    onClose();
  }
  async function submit() {
    setError('');
    setBusy(true);
    try {
      if (skill) {
        const data = parseSkillMarkdown(text.trim(), fallback);
        if (!data.name || !data.body) throw new Error('Add a name in the frontmatter and instructions below it.');
        const result = await importSkill(data);
        if ('error' in result) throw new Error(result.error.message);
        onSkill(result.skill.name);
      } else {
        const title = name.trim();
        const result = source === 'github'
          ? await importGitHubDesignSystem({ githubUrl: urls.github.trim(), name: title })
          : await importLocalDesignSystem(source === 'npm'
            ? { source, name: title, packageSpec: urls.npm.trim() }
            : { source, name: title, files: await Promise.all(files.map(async file => ({ name: file.name, content: await file.text() }))) });
        if ('error' in result) throw new Error(result.error.message);
        await onImported(result.designSystem);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed. Try again.');
    } finally { setBusy(false); }
  }
  return <dialog className={[ui.theme, ui.dialog, styles.dialog].join(' ')} ref={dialog}
    aria-labelledby={title} data-kind={kind} onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => event.stopPropagation()}>
    <header><h2 id={title}>{skill ? 'New skill' : connector ? 'New connector' : 'Import a design system'}</h2>
      <button type="button" data-shape="square" className={[ui.button, ui.ghost, styles.close].join(' ')} aria-label="Close" disabled={busy} onClick={close}><XIcon size={17} /></button>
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
              {sources.map(([id, label, Icon]) => <button type="button" key={id}
                className={ui.button + ' ' + ui.ghost} aria-pressed={source === id}
                onClick={() => { setSource(id); setError(''); }}><Icon size={16} />{label}</button>)}
            </div>
            {source === 'upload' ? <label className={styles.file}><UploadSimpleIcon size={18} /> Choose files
              <input type="file" multiple accept=".css,.scss,.sass,.less,.jsx,.tsx,.vue,.svelte,.md,.json" aria-label="Upload design files"
                onChange={event => {
                  const next = Array.from(event.target.files ?? []);
                  event.target.value = '';
                  if (next.length > 40 || next.some(file => file.size > 524288) || next.reduce((total, file) => total + file.size, 0) > 2097152) {
                    setFiles([]); setError('Choose up to 40 files, 512 KB each and 2 MB in total.'); return;
                  }
                  setFiles(next); setError('');
                }} />
            </label> : <label>{source === 'github' ? 'Public GitHub repository' : 'Public npm package'}
              <input type={source === 'github' ? 'url' : 'text'} className={ui.input} required value={urls[source]}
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
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <footer><button type="button" className={ui.button + ' ' + ui.ghost} disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className={ui.button + ' ' + ui.primary}
          disabled={busy || (skill ? !text.trim() : !name.trim() || !summary.length)}>
          {busy ? 'Importing…' : skill ? 'Add skill' : canLink ? 'Import and link' : 'Import'}
        </button>
      </footer>
    </form>}
  </dialog>;
}
