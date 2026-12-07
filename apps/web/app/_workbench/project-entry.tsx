'use client';

import { useEffect, useState } from 'react';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { fetchProjectFiles, fetchProjectFileText, fetchProjectPreviewBaseHref } from '../../src/providers/registry';
import { getProject, listConversations } from '../../src/state/projects';
import { Workbench, type Tab, type WorkbenchSource } from './workbench';
import styles from './workbench.module.css';

export function ProjectWorkbenchEntry({ id, initialTab }: { id: string; initialTab: Tab }) {
  const [source, setSource] = useState<WorkbenchSource>();
  const [error, setError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const [project, catalog, conversations] = await Promise.all([
          getProject(id), fetchProjectFiles(id, { signal: abort.signal, fresh: true, requireAuthoritative: true }), listConversations(id),
        ]);
        if (!project) throw new Error('Could not open this project.');
        const editable = catalog.filter(file => file.type !== 'dir' && /\.(?:html?|css)$/i.test(file.name));
        const entry = editable.find(file => file.name === 'index.html') ?? editable.find(file => /\.html?$/i.test(file.name));
        if (!entry) throw new Error('This project has no HTML screens yet.');
        const [documents, preview] = await Promise.all([
          Promise.all(editable.map(async file => {
            const text = await fetchProjectFileText(id, file.name, { signal: abort.signal, cache: 'no-store' });
            if (text === null) throw new Error('Could not load ' + file.name + '.');
            return [file.name, text] as const;
          })),
          fetchProjectPreviewBaseHref(id, entry.name),
        ]);
        if (!abort.signal.aborted) setSource({ id, title: project.name, files: Object.fromEntries(documents), catalog,
          conversationId: conversations[0]?.id, entry: entry.name, previewBase: preview?.href && new URL('../'.repeat(entry.name.split('/').length - 1) || './', preview.href).href });
      } catch (cause) {
        if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not open the project.');
      }
    }
    void load();
    return () => abort.abort();
  }, [id]);

  useEffect(() => {
    if (!source) return;
    const previous = document.title;
    document.title = source.title + ' · proto.dsgn';
    return () => { document.title = previous; };
  }, [source]);

  return source ? (
    <Workbench key={source.id} source={source} initialTab={initialTab} />
  ) : (
    <main className={styles.shell}>
      <ProtoLoadingOverlay
        variant="fullscreen"
        role={error ? 'alert' : 'status'}
        label={error || 'Opening project…'}
      />
    </main>
  );
}
