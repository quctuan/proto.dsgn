import { readFile, readdir } from 'node:fs/promises';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:29576').origin;
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname)) {
  throw new Error('Use a local proto.dsgn URL.');
}
const id = 'fieldwork-checkout-user-flow-v1';
const projectPath = '/api/projects/' + id;
const fixture = new URL('../apps/web/tests/fixtures/user-flow-checkout/', import.meta.url);

async function write(path: string, payload: object) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`${path} — ${response.status} ${await response.text()}`);
}

const existing = await fetch(base + projectPath);
if (existing.status === 404) {
  await write('/api/projects', { id, name: 'Fieldwork Supply · Checkout flow', metadata: { kind: 'prototype' }, skipDiscoveryBrief: true });
} else if (!existing.ok) {
  throw new Error(`Could not check the demo project (${existing.status}).`);
}
const catalog = await fetch(base + projectPath + '/files');
if (!catalog.ok) throw new Error(`Could not list demo files (${catalog.status}).`);
const { files } = await catalog.json() as { files: { name: string }[] };
const saved = new Set(files.map(file => file.name));
for (const name of await readdir(fixture)) {
  if (saved.has(name)) continue;
  await write(projectPath + '/files', { name, content: await readFile(new URL(name, fixture), 'utf8'), versionSource: 'manual' });
}
console.log(`${base}/workbench-demo?project=${id}&view=user-flow`);
