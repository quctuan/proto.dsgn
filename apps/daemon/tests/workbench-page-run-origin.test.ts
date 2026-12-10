import type { Server } from 'node:http';
import { expect, it } from 'vitest';
import { startServer } from '../src/server.js';

it('authorizes the Desktop origin for Page runs through the daemon', async () => {
  const started = await startServer({ port: 0, returnServer: true }) as {
    url: string;
    server: Server;
    shutdown: () => void | Promise<void>;
  };
  try {
    const url = `${started.url}/api/workbench/page-run`;
    const body = JSON.stringify({
      agentId: 'codex', mode: 'Build', prompt: 'Build a prototype',
      target: {
        projectId: 'atlas', pageId: 'a71a5000-0000-4000-8000-000000000001',
        baseRevisionId: null, turnId: 'a71a5000-0000-4000-8000-000000000002',
      },
    });
    const send = (origin: string) => fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json', origin }, body,
    });

    const desktop = await send('od://app');
    expect(desktop.status).toBe(404);
    await expect(desktop.json()).resolves.toMatchObject({ code: 'PAGE_NOT_FOUND' });
    expect((await send('https://untrusted.example')).status).toBe(403);
  } finally {
    await started.shutdown();
    started.server.closeAllConnections();
    await new Promise<void>((resolve, reject) => started.server.close(error => error ? reject(error) : resolve()));
  }
}, 60_000);
