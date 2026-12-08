import { WORKBENCH_COMPANION_ENDPOINTS } from '@open-design/contracts';

export function renderWorkbenchCompanion(origin: string, nonce: string): string {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connect Proto Local Agent</title>
<style nonce="${nonce}">
  :root { color-scheme: dark; font: 1rem/1.5 system-ui, sans-serif; color: #fafafa; background: #0a0a0a; }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; }
  main { width: min(100% - 40px, 380px); padding-block: 24px; }
  h1 { font-size: 1.5rem; line-height: 1.25; margin: 0; text-wrap: balance; }
  p { color: #a3a3a3; overflow-wrap: anywhere; }
  button { padding: 10px 14px; min-height: 44px; border: 0; border-radius: 8px; font: inherit; font-weight: 600; color: #0a0a0a; background: #fafafa; cursor: pointer; }
  button:focus-visible { outline: 2px solid #9abaff; outline-offset: 3px; }
</style>
<main>
  <h1>Connect Proto Local Agent</h1>
  <p id="description"></p>
  <button id="connect" type="button" aria-describedby="description">Connect</button>
  <p id="status" role="status"></p>
</main>
<script nonce="${nonce}">
  const cloudOrigin = ${JSON.stringify(origin)};
  const endpoints = ${JSON.stringify(WORKBENCH_COMPANION_ENDPOINTS)};
  const session = location.hash.slice(1);
  const cloud = window.opener;
  const status = document.getElementById('status');
  const button = document.getElementById('connect');
  const requests = new Set();
  let approved = false;

  document.getElementById('description').textContent =
    'Allow ' + new URL(cloudOrigin).hostname + ' to use the AI accounts on this Mac.';
  if (!cloud || !/^[a-f0-9-]{36}$/.test(session)) {
    button.disabled = true;
    status.textContent = 'Open this window from AI accounts in Proto Cloud.';
  }

  function announce() {
    if (cloud.closed) {
      disconnect();
      return;
    }
    cloud.postMessage({ type: 'proto-local-companion-ready', session }, cloudOrigin);
  }

  let heartbeat;
  function disconnect() {
    approved = false;
    clearInterval(heartbeat);
    for (const controller of requests) controller.abort();
    button.hidden = false;
    status.textContent = 'Disconnected.';
  }

  button.addEventListener('click', () => {
    approved = true;
    button.hidden = true;
    status.textContent = 'Connected. Return to Proto Cloud and keep this window open.';
    announce();
    heartbeat = setInterval(announce, 1000);
    cloud.focus();
  });
  window.addEventListener('pagehide', disconnect);

  window.addEventListener('message', async event => {
    if (!approved || event.origin !== cloudOrigin || event.source !== cloud) return;
    const { type, session: requestSession, path, method, body } = event.data || {};
    if (type !== 'proto-local-companion-fetch' || requestSession !== session) return;
    const [port] = event.ports;
    if (!port) return;
    const allowedPath = Object.hasOwn(endpoints, path) && endpoints[path] === method;
    if (!allowedPath || (body !== undefined && (path !== '/api/workbench/bridge-run' ||
        typeof body !== 'string' || new Blob([body]).size > 4 * 1024 * 1024))) {
      port.postMessage({ type: 'error' });
      port.close();
      return;
    }
    const controller = new AbortController();
    requests.add(controller);
    port.onmessage = message => { if (message.data === 'cancel') controller.abort(); };
    try {
      const response = await fetch(path, {
        method, body, credentials: 'omit', redirect: 'error', cache: 'no-store',
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        signal: controller.signal,
      });
      port.postMessage({ type: 'response', status: response.status, contentType: response.headers.get('content-type') });
      if (response.body) {
        const reader = response.body.getReader();
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            port.postMessage({ type: 'chunk', data: value }, [value.buffer]);
          }
        } finally { reader.releaseLock(); }
      }
      port.postMessage({ type: 'done' });
    } catch {
      port.postMessage({ type: 'error' });
    } finally {
      requests.delete(controller);
      port.close();
    }
  });
</script>
</html>`;
}
