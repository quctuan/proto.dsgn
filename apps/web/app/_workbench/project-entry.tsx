'use client';

import { useEffect, useState } from 'react';
import type { WorkbenchSubscriptionProvider } from '@open-design/contracts';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { getProject, listConversations } from '../../src/state/projects';
import { Workbench, type Tab, type WorkbenchSource } from './workbench';
import styles from './workbench.module.css';

export function ProjectWorkbenchEntry({
  id,
  initialTab,
  onOpenAiAccounts,
}: {
  id: string;
  initialTab: Tab;
  onOpenAiAccounts?: (provider?: WorkbenchSubscriptionProvider) => void;
}) {
  const [source, setSource] = useState<WorkbenchSource>();
  const [error, setError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const [project, conversations] = await Promise.all([getProject(id), listConversations(id)]);
        if (!project) throw new Error('Could not open this project.');
        if (!abort.signal.aborted) setSource({
          id, title: project.name, designSystemId: project.designSystemId, conversationId: conversations[0]?.id,
        });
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
    <Workbench key={source.id} source={source} initialTab={initialTab} onOpenAiAccounts={onOpenAiAccounts} />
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
