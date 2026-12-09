import { randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { WORKBENCH_LOCAL_CONNECTION_REQUESTS, WORKBENCH_LOCAL_PROTOCOL } from '@open-design/contracts';

export function sendWorkbenchLocalConnection(res: Response, origin: string) {
  const nonce = randomBytes(24).toString('base64');
  res.set({
    'Cache-Control': 'no-store',
    'Content-Security-Policy': `default-src 'none'; connect-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
  });
  // Escape the script context even though the caller passes a canonical, allowlisted origin.
  const config = JSON.stringify({ origin, protocol: WORKBENCH_LOCAL_PROTOCOL, requests: WORKBENCH_LOCAL_CONNECTION_REQUESTS })
    .replaceAll('<', '\\u003c');
  res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Proto Local Agent</title>
  <style nonce="${nonce}">
    :root { color-scheme: dark; font: 16px/1.5 system-ui, sans-serif; background: #0a0a0a; color: #fafafa; }
    body { min-height: 100vh; min-height: 100dvh; margin: 0; padding: 16px; box-sizing: border-box; display: grid; place-items: center; }
    main { max-width: 400px; padding: 24px; border: 1px solid #303030; border-radius: 14px; background: #141414; }
    h1 { margin: 0; font-size: 1.25rem; line-height: 1.3; }
    p { margin: 12px 0 20px; color: #c4c4c7; overflow-wrap: anywhere; }
    button { min-height: 44px; padding: 8px 16px; border: 1px solid transparent; border-radius: 8px; background: #fafafa; color: #141414; font: inherit; cursor: pointer; }
    @media (hover: hover) { button:hover:not(:disabled) { background: #e5e5e5; } }
    button:active:not(:disabled) { background: #d4d4d4; }
    button:focus-visible { outline: 2px solid #d4d4d4; outline-offset: 3px; }
    button:disabled { opacity: .55; cursor: default; }
  </style>
</head>
<body>
  <main>
    <h1>Connect Proto Local Agent</h1>
    <p id="status" role="status">Return to Proto Cloud and select Connect local agent.</p>
    <button id="connect" type="button" disabled>Allow connection</button>
  </main>
  <script nonce="${nonce}">
    const config = ${config};
    ${connectionScript}
  </script>
</body>
</html>`);
}

const connectionScript = String.raw`
(() => {
  const opener = window.opener;
  if (!opener || window.top !== window) return;
  const button = document.getElementById('connect');
  const status = document.getElementById('status');
  const active = new Set();
  let approved = false;

  function notify(type) {
    opener.postMessage({ protocol: config.protocol, type }, config.origin);
  }

  function disconnect() {
    approved = false;
    for (const controller of active) controller.abort();
    notify('disconnected');
  }

  async function relay(path, body, port) {
    const method = config.requests[path];
    const controller = new AbortController();
    active.add(controller);
    port.onmessage = (event) => {
      if (event.data === 'cancel') controller.abort();
    };
    try {
      const response = await fetch(path, {
        method, body, signal: controller.signal, cache: 'no-store', redirect: 'error',
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      });
      port.postMessage({ type: 'response', status: response.status });
      const reader = response.body?.getReader();
      if (reader) {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          const bytes = value.byteOffset === 0 && value.byteLength === value.buffer.byteLength ? value : value.slice();
          port.postMessage({ type: 'chunk', bytes }, [bytes.buffer]);
        }
      }
      port.postMessage({ type: 'end' });
    } catch {
      port.postMessage({ type: 'error' });
    } finally {
      active.delete(controller);
      port.close();
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== opener || event.origin !== config.origin || event.data?.protocol !== config.protocol) return;
    if (event.data.type === 'hello' && !approved) {
      status.textContent = 'Allow ' + config.origin + ' to use your local AI accounts and run prompts.';
      button.disabled = false;
      return;
    }
    if (!approved || event.data.type !== 'request') return;
    const { path, body } = event.data;
    const port = event.ports[0];
    if (!port) return;
    if (!Object.prototype.hasOwnProperty.call(config.requests, path) ||
        (path === '/api/workbench/bridge-run' && typeof body !== 'string') ||
        (body !== undefined && (config.requests[path] !== 'POST' || typeof body !== 'string'))) {
      port.postMessage({ type: 'error' });
      port.close();
      return;
    }
    void relay(path, body, port);
  });

  button.addEventListener('click', () => {
    if (approved) {
      disconnect();
      window.close();
      return;
    }
    approved = true;
    status.textContent = 'Connected. Keep this tab open while you use Proto Cloud.';
    button.textContent = 'Disconnect';
    notify('connected');
  });
  window.addEventListener('pagehide', disconnect, { once: true });
  notify('ready');
})();`;
