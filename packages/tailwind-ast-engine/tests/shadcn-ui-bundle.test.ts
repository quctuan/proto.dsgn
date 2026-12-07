import * as esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';
import {
  bundlePreviewProject,
  SHADCN_UI_COMPONENT_NAMES,
  SHADCN_UI_PROMPT_GUIDE,
  SHADCN_UI_VIRTUAL_FILES,
} from '../src';

describe('shadcn/ui built-in preview template & bundler integration', () => {
  it('exposes the curated shadcn/ui component registry and AI prompt guide', () => {
    expect(SHADCN_UI_COMPONENT_NAMES.length).toBeGreaterThanOrEqual(17);
    expect(SHADCN_UI_VIRTUAL_FILES['src/lib/utils.ts']).toContain('export function cn');
    expect(SHADCN_UI_VIRTUAL_FILES['src/components/ui/button.tsx']).toContain('export const Button');
    expect(SHADCN_UI_VIRTUAL_FILES['src/components/ui/card.tsx']).toContain('export function Card');
    expect(SHADCN_UI_PROMPT_GUIDE).toContain('@/components/ui/*');
    expect(SHADCN_UI_PROMPT_GUIDE).toContain('@phosphor-icons/react');
  });

  it('bundles a user TSX screen importing shadcn/ui components and injects theme + React 18 importmap', async () => {
    const appTsx = `
import React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogTrigger, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Checkbox } from '@/components/ui/checkbox';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { SparkleIcon } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';

export default function App() {
  return (
    <main className={cn('min-h-dvh bg-background text-foreground p-6')}>
      <Card>
        <CardHeader>
          <Badge variant="secondary">Live</Badge>
          <CardTitle>Dashboard</CardTitle>
          <CardDescription>Composed with shadcn/ui</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Avatar><AvatarFallback>TV</AvatarFallback></Avatar>
            <Input placeholder="Search..." />
            <Button><SparkleIcon />Generate</Button>
          </div>
          <Tabs defaultValue="a">
            <TabsList>
              <TabsTrigger value="a">Tab A</TabsTrigger>
            </TabsList>
            <TabsContent value="a">
              <Switch defaultChecked />
              <Checkbox defaultChecked />
              <Progress value={60} />
              <Separator />
              <Skeleton className="h-4 w-32" />
            </TabsContent>
          </Tabs>
          <Alert>
            <AlertTitle>Ready</AlertTitle>
            <AlertDescription>All components bundled cleanly.</AlertDescription>
          </Alert>
          <Dialog>
            <DialogTrigger asChild><Button variant="outline">Open</Button></DialogTrigger>
            <DialogContent><DialogTitle>Modal</DialogTitle></DialogContent>
          </Dialog>
          <Select defaultValue="one">
            <SelectTrigger><SelectValue placeholder="Pick" /></SelectTrigger>
            <SelectContent><SelectItem value="one">One</SelectItem></SelectContent>
          </Select>
          <Table>
            <TableHeader><TableRow><TableHead>Metric</TableHead></TableRow></TableHeader>
            <TableBody><TableRow><TableCell>99.9%</TableCell></TableRow></TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
`;
    const mainTsx = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
createRoot(document.getElementById('root')!).render(<App />);
`;

    const result = await bundlePreviewProject({
      entryFile: 'src/main.tsx',
      files: {
        'src/main.tsx': mainTsx,
        'src/App.tsx': appTsx,
      },
      esbuild: esbuild as never,
    });

    expect(result.ok).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.jsCode).toContain('data-slot');
    // Non-react bare imports pin react/react-dom as external to avoid duplicate React instances
    expect(result.jsCode).toContain('https://esm.sh/@phosphor-icons/react@2.1.10?external=react,react-dom');
    // Only user files are AST-instrumented (not virtual shadcn internals)
    expect(result.instrumentedFiles).toHaveProperty('src/App.tsx');
    expect(result.instrumentedFiles).not.toHaveProperty('src/components/ui/button.tsx');
    // Preview HTML includes importmap + shadcn Tailwind v4 theme variables
    expect(result.html).toContain('<script type="importmap">');
    expect(result.html).toContain('--color-background');
    expect(result.html).toContain('--primary:');
  });

  it('allows user files to override built-in shadcn/ui components', async () => {
    const result = await bundlePreviewProject({
      entryFile: 'src/App.tsx',
      files: {
        'src/components/ui/button.tsx': `export function Button() { return <button data-custom-override="yes">Custom</button>; }`,
        'src/App.tsx': `import { Button } from '@/components/ui/button'; export default function App() { return <Button />; }`,
      },
      esbuild: esbuild as never,
    });

    expect(result.ok).toBe(true);
    expect(result.jsCode).toContain('data-custom-override');
    expect(result.instrumentedFiles).toHaveProperty('src/components/ui/button.tsx');
  });
});
