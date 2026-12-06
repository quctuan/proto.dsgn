'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { ProjectWorkbenchEntry } from './project-entry';
import { Workbench, type Tab } from './workbench';

const ProjectsApp = dynamic(() => import('../[[...slug]]/client-app').then(module => module.ClientApp), { ssr: false });

export function WorkbenchEntry() {
  const [route, setRoute] = useState<{ project: string | null; projects: boolean; tab: Tab }>();
  useEffect(() => {
    const { pathname, search } = window.location;
    const params = new URLSearchParams(search);
    const view = params.get('view');
    setRoute({
      project: params.get('project'),
      projects: /^\/projects(?:\/|$)/.test(pathname),
      tab: view === 'screens' ? 'Screens' : view === 'flow' || view === 'user-flow' ? 'User Flow' : 'Preview',
    });
  }, []);
  if (!route) return null;
  if (route.projects) return <ProjectsApp />;
  return route.project ? <ProjectWorkbenchEntry key={route.project} id={route.project} initialTab={route.tab} /> :
    <Workbench initialTab={route.tab} />;
}
