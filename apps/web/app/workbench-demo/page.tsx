import type { Metadata, Viewport } from 'next';
import { WorkbenchDemo } from './workbench';

export const metadata: Metadata = { title: 'Atlas Field Guide · proto.dsgn' };
export const viewport: Viewport = { themeColor: '#17181d' };

export default async function WorkbenchDemoPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  return <WorkbenchDemo initialTab={view === 'screens' ? 'Screens' : 'Preview'} />;
}
