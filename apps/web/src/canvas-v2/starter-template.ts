/**
 * Built-in React + Tailwind v4 + shadcn/ui starter screen used for live local
 * preview testing and creating new React+Tailwind screens inside proto.dsgn.
 */

import {
  getShadcnVirtualFiles,
  SHADCN_UI_THEME_CSS,
  type VirtualFileMap,
} from '@open-design/tailwind-ast-engine';

export const STARTER_GLOBAL_CSS = `${SHADCN_UI_THEME_CSS}
@theme {
  --color-brand: #2563eb;
  --color-brand-hover: #1d4ed8;
}
`;

export const STARTER_APP_TSX = `import React from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const METRICS = [
  { id: 'm1', label: 'Active users', value: '12,480', delta: '+14.2%' },
  { id: 'm2', label: 'Conversion', value: '4.86%', delta: '+0.9%' },
  { id: 'm3', label: 'Avg. latency', value: '38ms', delta: '-6ms' },
];

export default function App() {
  const [liveSync, setLiveSync] = React.useState(true);

  return (
    <main className="min-h-dvh bg-background text-foreground p-8">
      <div className="max-w-4xl mx-auto flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-4 bg-card p-6 rounded-xl border border-border shadow-xs">
          <div className="flex items-center gap-3.5">
            <Avatar className="size-10">
              <AvatarFallback>PD</AvatarFallback>
            </Avatar>
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Badge variant="secondary">shadcn/ui · Tailwind v4</Badge>
                <span className="text-xs text-muted-foreground">Workspace Overview</span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-balance">Product Analytics</h1>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Button variant="outline">Export CSV</Button>
            <Button>Create report</Button>
          </div>
        </header>

        <Tabs defaultValue="overview" className="gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
              <TabsTrigger value="settings">Settings</TabsTrigger>
            </TabsList>
            <div className="flex items-center gap-2.5">
              <Input placeholder="Filter metrics..." className="w-48" />
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={liveSync} onCheckedChange={setLiveSync} aria-label="Live sync" />
                <span>Live sync</span>
              </div>
            </div>
          </div>

          <TabsContent value="overview" className="flex flex-col gap-6">
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Card className="py-5 gap-3">
                <CardHeader className="gap-1">
                  <CardDescription>Weekly revenue</CardDescription>
                  <CardTitle className="text-3xl font-bold tabular-nums">$48,920</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <Progress value={78} />
                  <span className="text-xs font-medium text-emerald-700">+18.4% vs last week</span>
                </CardContent>
              </Card>

              <Card className="py-5 gap-3">
                <CardHeader className="gap-1">
                  <CardDescription>Trial signups</CardDescription>
                  <CardTitle className="text-3xl font-bold tabular-nums">1,284</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <Progress value={64} />
                  <span className="text-xs font-medium text-emerald-700">+9.1% vs last week</span>
                </CardContent>
              </Card>

              <Card className="py-5 gap-3">
                <CardHeader className="gap-1">
                  <CardDescription>Retention (D30)</CardDescription>
                  <CardTitle className="text-3xl font-bold tabular-nums">68.5%</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <Progress value={68.5} />
                  <Badge variant="outline">Steady</Badge>
                </CardContent>
              </Card>
            </section>

            <Card className="py-5 gap-4">
              <CardHeader>
                <CardTitle className="text-base">Dynamic Loop Sample (.map)</CardTitle>
                <CardDescription>
                  Click any shadcn/ui component to edit classes directly, or Cmd+Click to deep-select.
                </CardDescription>
              </CardHeader>
              <Separator />
              <CardContent>
                <ul className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {METRICS.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-col gap-1 p-4 rounded-lg bg-muted/50 border border-border"
                    >
                      <span className="text-xs text-muted-foreground">{item.label}</span>
                      <strong className="text-xl font-bold tabular-nums">{item.value}</strong>
                      <span className="text-xs font-medium text-emerald-700">{item.delta}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="activity">
            <Card className="py-6">
              <CardHeader>
                <CardTitle className="text-base">Recent Workspace Events</CardTitle>
                <CardDescription>No anomalies detected in the last 24 hours.</CardDescription>
              </CardHeader>
            </Card>
          </TabsContent>

          <TabsContent value="settings">
            <Card className="py-6">
              <CardHeader>
                <CardTitle className="text-base">Preview Preferences</CardTitle>
                <CardDescription>
                  All shadcn/ui components are pre-installed under @/components/ui/*.
                </CardDescription>
              </CardHeader>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </main>
  );
}
`;

export const STARTER_MAIN_TSX = `import React from 'react';
import { createRoot } from 'react-dom/client';
import './globals.css';
import App from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<App />);
}
`;

export function createStarterShadcnProjectFiles(): VirtualFileMap {
  return {
    ...getShadcnVirtualFiles(),
    'src/globals.css': STARTER_GLOBAL_CSS,
    'src/App.tsx': STARTER_APP_TSX,
    'src/main.tsx': STARTER_MAIN_TSX,
  };
}
