'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { WORKBENCH_SUBSCRIPTION_PROVIDERS, type WorkbenchSubscriptionProvider } from '@open-design/contracts';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { cloudWorkbenchEnabled, isDesktopWorkbench } from '../../src/runtime/workbench-cloud';
import type { WorkbenchAgentId } from './agent-options';
import { LOCAL_AI_ONBOARDED_KEY, LocalAiOnboarding } from './local-ai-onboarding';
import { ProjectWorkbenchEntry } from './project-entry';
import { Workbench, type Tab } from './workbench';

const ProjectsApp = dynamic(() => import('../[[...slug]]/client-app').then(module => module.ClientApp), { ssr: false });

const CloudEntry = dynamic(() => import('./cloud-entry').then(module => module.CloudWorkbenchEntry), { ssr: false });
const SharedPreviewViewer = dynamic(() => import('./shared-preview-viewer').then(module => module.SharedPreviewViewer), { ssr: false });

export function WorkbenchEntry() {
  const [route, setRoute] = useState<{ project: string | null; share: string | null; invite: string | null; projects: boolean; showFiles: boolean; tab: Tab; signin: boolean; localAgent: WorkbenchSubscriptionProvider | null }>();
  const [localOnboarded, setLocalOnboarded] = useState<boolean>(false);
  const [showAiOnboarding, setShowAiOnboarding] = useState<boolean>(false);

  useEffect(() => {
    let alreadyOnboarded = false;
    try {
      alreadyOnboarded = window.localStorage.getItem(LOCAL_AI_ONBOARDED_KEY) === '1';
    } catch { /* localStorage optional */ }
    setLocalOnboarded(alreadyOnboarded);

    function readRoute() {
      const { pathname, search, hash } = window.location;
      const params = new URLSearchParams(search);
      const view = params.get('view');
      const signin = params.get('signin') === '1';
      setRoute({
        project: params.get('project'),
        share: new URLSearchParams(hash.slice(1)).get('share'),
        invite: params.get('invite'),
        projects: /^\/projects(?:\/|$)/.test(pathname),
        showFiles: view === 'files',
        tab: view === 'screens' ? 'Screens' : view === 'flow' || view === 'user-flow' ? 'User Flow' : 'Preview',
        signin,
        localAgent: signin ? WORKBENCH_SUBSCRIPTION_PROVIDERS.find(id => id === params.get('agent')) ?? null : null,
      });
      if (!cloudWorkbenchEnabled && !isDesktopWorkbench() && !new URLSearchParams(hash.slice(1)).get('share') && (signin || !alreadyOnboarded)) {
        setShowAiOnboarding(true);
      }
    }
    readRoute();
    window.addEventListener('hashchange', readRoute);
    window.addEventListener('popstate', readRoute);
    return () => {
      window.removeEventListener('hashchange', readRoute);
      window.removeEventListener('popstate', readRoute);
    };
  }, []);

  function finishLocalOnboarding(preferredAgent: WorkbenchAgentId | null) {
    try {
      window.localStorage.setItem(LOCAL_AI_ONBOARDED_KEY, '1');
      if (preferredAgent) {
        const existing = window.localStorage.getItem('proto.dsgn:model');
        if (!existing) {
          window.localStorage.setItem(
            'proto.dsgn:model',
            JSON.stringify({ agentId: preferredAgent, modelId: '', reasoning: '', serviceTier: '' }),
          );
        }
      }
    } catch { /* ignore storage errors */ }
    setLocalOnboarded(true);
    setShowAiOnboarding(false);
    const url = new URL(window.location.href);
    if (url.searchParams.has('signin')) {
      url.searchParams.delete('signin');
      window.history.replaceState(window.history.state, '', url);
    }
  }

  if (!route) return <ProtoLoadingOverlay variant="fullscreen" label="Starting proto.dsgn…" />;
  const desktop = isDesktopWorkbench();
  if (cloudWorkbenchEnabled || desktop) {
    return <CloudEntry project={route.project} share={route.share} invite={route.invite} signin={route.signin}
      showFiles={route.showFiles} desktop={desktop} initialProvider={route.localAgent} />;
  }
  if (route.share) return <SharedPreviewViewer token={route.share} />;
  if (route.projects) return <ProjectsApp />;
  if (showAiOnboarding) {
    return (
      <LocalAiOnboarding
        canGoBack={localOnboarded}
        initialProvider={route.localAgent}
        onContinue={(agent) => finishLocalOnboarding(agent)}
        onBack={() => finishLocalOnboarding(null)}
      />
    );
  }
  return route.project
    ? <ProjectWorkbenchEntry key={route.project} id={route.project} initialTab={route.tab} />
    : <Workbench initialTab={route.tab} onOpenAiAccounts={() => setShowAiOnboarding(true)} />;
}
