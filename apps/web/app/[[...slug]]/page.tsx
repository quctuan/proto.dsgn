import type { Metadata, Viewport } from 'next';
import { WorkbenchEntry } from '../_workbench/entry';

export const metadata: Metadata = { title: 'Atlas Field Guide · proto.dsgn' };
export const viewport: Viewport = { themeColor: '#101011' };

// Export one shell for the daemon's static fallback. Existing local URLs
// resolve to this same workbench in server builds.
export function generateStaticParams() {
  return [{ slug: [] }];
}

export default function Page() {
  return <WorkbenchEntry />;
}
