import { afterEach, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { importLocalDesignSystemProject } from '../../src/design-systems/import.js';
const temporary: string[] = [];
afterEach(async () => {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});
async function imported(files: Record<string, string>) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'import-profile-'));
  temporary.push(tmp);
  const root = path.join(tmp, 'input');
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
  }
  const before = await readdir(root, { recursive: true });
  const { dir } = await importLocalDesignSystemProject(root, path.join(tmp, 'output'));
  expect(await readdir(root, { recursive: true })).toEqual(before);
  for (const [name, body] of Object.entries(files))
    expect(await readFile(path.join(root, name), 'utf8')).toEqual(body);
  return {
    profile: JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')).importProfile,
    brief: await readFile(path.join(dir, 'DS-CONTEXT.md'), 'utf8'),
  };
}
it('keeps the token-only path and original guidance', async () => {
  const { profile, brief } = await imported({ 'tokens.css': ':root { --brand: #008877; }' });
  expect(profile.kind).toBe('design-system');
  expect(brief).not.toContain('## Frontend application');
  expect(brief).toContain('--brand');
});
it('uses story states without taking a documentation app for the product', async () => {
  const { profile, brief } = await imported({
    'docsite/src/main.tsx': 'createRoot(root).render(<Docs/>)',
    'Button.stories.tsx': 'export const Disabled={args:{disabled:true}};',
    'src/index.ts': 'export * from "./Button"',
  });
  expect(profile.kind).toBe('storybook');
  expect(brief).toContain('States: Disabled disabled=true');
});
it('prefers the actual app and preserves component composition without leaking screen content', async () => {
  const { profile, brief } = await imported({
    'apps/shop/src/main.tsx': 'createRoot(root).render(<App/>)',
    'apps/shop/src/pages/Orders.tsx': `import { Panel, Action } from '@shop/ui';export function Orders(){ return <Panel><Action variant="compact" onClick={()=>fetch('/private')}>private data</Action></Panel> }`,
    'packages/ui/Action.stories.tsx': 'export const Busy={};',
    '.env': 'TOKEN=hidden',
  });
  expect(profile.kind).toBe('frontend');
  expect(brief).toContain('Action ← @shop/ui');
  expect(brief).toContain('Panel\n  Action variant="compact"');
  expect(brief).toContain('States: Busy');
  expect(JSON.stringify(profile)).not.toMatch(/private|hidden/);
});
it.each(['src/app/orders/page.tsx', 'pages/index.tsx'])(
  'detects Next entry %s even if another page has unsupported syntax',
  async (file) => {
    const { profile } = await imported({
      'package.json': '{"dependencies":{"next":"16"}}',
      [file]: 'export default ()=><main/>',
      'src/pages/Bad.tsx': '<',
    });
    expect(profile.entries).toContain(file);
  },
);
