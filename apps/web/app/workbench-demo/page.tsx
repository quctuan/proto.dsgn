import type { Metadata, Viewport } from 'next';
import '@xyflow/react/dist/style.css';
import { WorkbenchDemo } from './workbench';
import { ProjectWorkbenchEntry } from './project-entry';

export const metadata: Metadata = { title: 'Atlas Field Guide · proto.dsgn' };
export const viewport: Viewport = { themeColor: '#17181d' };

export default async function WorkbenchDemoPage({ searchParams }: { searchParams: Promise<{ view?: string; project?: string }> }) {
  const { view, project } = await searchParams;
  const initialTab = view === 'screens' ? 'Screens' : view === 'user-flow' ? 'User Flow' : 'Preview';
  return project ? <ProjectWorkbenchEntry key={project} id={project} initialTab={initialTab} /> : <WorkbenchDemo initialTab={initialTab} />;
}
