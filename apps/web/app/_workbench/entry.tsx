'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { WORKBENCH_SUBSCRIPTION_PROVIDERS, type WorkbenchSubscriptionProvider } from '@open-design/contracts';
import { ProtoLoadingOverlay } from '../../src/components/ProtoLoadingOverlay';
import { cloudWorkbenchEnabled } from '../../src/runtime/workbench-cloud';
import type { WorkbenchAgentId } from './agent-options';
import { LOCAL_AI_ONBOARDED_KEY, LocalAiOnboarding } from './local-ai-onboarding';
import { LocalDashboard } from './local-dashboard';
import { ProjectWorkbenchEntry } from './project-entry';
import { Workbench, type Tab } from './workbench';

const ProjectsApp = dynamic(() => import('../[[...slug]]/client-app').then(module => module.ClientApp), { ssr: false });
const SharedPreviewViewer = dynamic(() => import('./shared-preview-viewer').then(module => module.SharedPreviewViewer), { ssr: false });
const ShareViewerLanding = dynamic(() => import('./shared-preview-viewer').then(module => module.ShareViewerLanding), { ssr: false });

export function WorkbenchEntry() {
  const [route, setRoute] = useState<{
    project: string | null;
    share: string | null;
    projects: boolean;
    demo: boolean;
    tab: Tab;
    signin: boolean;
    localAgent: WorkbenchSubscriptionProvider | null;
  }>();
  const [localOnboarded, setLocalOnboarded] = useState<boolean>(false);
  const localOnboardedRef = useRef<boolean>(false);
  const [showAiOnboarding, setShowAiOnboarding] = useState<boolean>(false);
  const [onboardingProvider, setOnboardingProvider] = useState<WorkbenchSubscriptionProvider | null>(null);

  function openAiAccounts(provider?: WorkbenchSubscriptionProvider) {
    setOnboardingProvider(provider ?? null);
    setShowAiOnboarding(true);
  }

  useEffect(() => {
    function isLocallyOnboarded(): boolean {
      if (localOnboardedRef.current) return true;
      try {
        return window.localStorage.getItem(LOCAL_AI_ONBOARDED_KEY) === '1';
      } catch {
        return false;
      }
    }

    const initialOnboarded = isLocallyOnboarded();
    localOnboardedRef.current = initialOnboarded;
    setLocalOnboarded(initialOnboarded);

    function readRoute() {
      const { pathname, search, hash } = window.location;
      const params = new URLSearchParams(search);
      const view = params.get('view');
      const signin = params.get('signin') === '1';
      const share = new URLSearchParams(hash.slice(1)).get('share');
      setRoute({
        project: params.get('project'),
        share,
        projects: /^\/projects(?:\/|$)/.test(pathname),
        demo: /^\/workbench-demo(?:\/|$)/.test(pathname),
        tab: view === 'screens' ? 'Screens' : view === 'flow' || view === 'user-flow' ? 'User Flow' : 'Preview',
        signin,
        localAgent: signin ? WORKBENCH_SUBSCRIPTION_PROVIDERS.find(id => id === params.get('agent')) ?? null : null,
      });
      if (!cloudWorkbenchEnabled && !share && (signin || !isLocallyOnboarded())) {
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
    localOnboardedRef.current = true;
    try {
      window.localStorage.setItem(LOCAL_AI_ONBOARDED_KEY, '1');
      if (preferredAgent) {
        const existingRaw = window.localStorage.getItem('proto.dsgn:model');
        let existingAgent: string | undefined;
        try { existingAgent = JSON.parse(existingRaw ?? 'null')?.agentId; } catch { /* ignore */ }
        if (!existingRaw || existingAgent !== preferredAgent) {
          window.localStorage.setItem(
            'proto.dsgn:model',
            JSON.stringify({ agentId: preferredAgent, modelId: '', reasoning: '', serviceTier: '' }),
          );
        }
      }
    } catch { /* ignore storage errors */ }
    setLocalOnboarded(true);
    setShowAiOnboarding(false);
    setOnboardingProvider(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('signin')) {
      url.searchParams.delete('signin');
      window.history.replaceState(window.history.state, '', url);
    }
  }

  if (!route) return <ProtoLoadingOverlay variant="fullscreen" label="Starting proto.dsgn…" />;
  if (route.share) return <SharedPreviewViewer token={route.share} />;
  // The cloud host serves shared preview links only; Proto itself runs locally.
  if (cloudWorkbenchEnabled) return <ShareViewerLanding />;
  if (route.projects) return <ProjectsApp />;
  if (showAiOnboarding) {
    return (
      <LocalAiOnboarding
        canGoBack={localOnboarded}
        initialProvider={onboardingProvider ?? route.localAgent}
        onContinue={(agent) => finishLocalOnboarding(agent)}
        onBack={() => finishLocalOnboarding(null)}
      />
    );
  }
  if (route.project === 'atlas' || (!route.project && route.demo)) {
    return <Workbench initialTab={route.tab} onOpenAiAccounts={openAiAccounts} />;
  }
  if (route.project) {
    return (
      <ProjectWorkbenchEntry
        key={route.project}
        id={route.project}
        initialTab={route.tab}
        onOpenAiAccounts={openAiAccounts}
      />
    );
  }
  return <LocalDashboard onOpenAiAccounts={() => openAiAccounts()} />;
}
