import {
  WORKBENCH_LOCAL_CONNECTION_REQUESTS,
  WORKBENCH_LOCAL_CONNECT_PATH,
  WORKBENCH_LOCAL_PROTOCOL,
  type WorkbenchLocalConnectionPath,
  type WorkbenchLocalResponseFrame,
} from '@open-design/contracts';

export type CompanionFailure = 'popup-blocked' | 'window-closed' | 'companion-unavailable' | 'approval-timeout';
type CompanionState = 'opening' | 'waiting' | 'connected';
type CompanionSession = {
  window: Window;
  origin: string;
  state: CompanionState;
  disconnect: () => void;
  onDisconnect: Set<() => void>;
};

let session: CompanionSession | null = null;
const disconnectListeners = new Set<() => void>();

export function hasLocalCompanion() {
  return session?.state === 'connected' && !session.window.closed;
}

export function disconnectLocalCompanion() {
  session?.disconnect();
}

export function onLocalCompanionDisconnect(listener: () => void): () => void {
  disconnectListeners.add(listener);
  return () => { disconnectListeners.delete(listener); };
}

// Call from a user gesture so browsers can open a top-level tab.
export function connectLocalCompanion(
  origin: string,
  onState: (state: CompanionState) => void,
  signal?: AbortSignal,
): Promise<CompanionFailure | null> {
  if (signal?.aborted) return Promise.resolve('window-closed');
  disconnectLocalCompanion();
  const url = new URL(WORKBENCH_LOCAL_CONNECT_PATH, origin);
  url.searchParams.set('origin', window.location.origin);
  let companion: Window | null;
  try {
    companion = window.open(url, '_blank');
  } catch {
    return Promise.resolve('popup-blocked');
  }
  if (!companion) return Promise.resolve('popup-blocked');

  return new Promise(resolve => {
    let timeout: ReturnType<typeof setTimeout>;
    let ended = false;
    const current: CompanionSession = {
      window: companion,
      origin,
      state: 'opening',
      disconnect: () => end('window-closed'),
      onDisconnect: new Set(),
    };
    session = current;
    onState('opening');

    function end(reason: CompanionFailure) {
      if (ended) return;
      ended = true;
      if (session === current) session = null;
      clearTimeout(timeout);
      clearInterval(checkClosed);
      signal?.removeEventListener('abort', current.disconnect);
      window.removeEventListener('message', receive);
      window.removeEventListener('pagehide', current.disconnect);
      for (const notify of current.onDisconnect) notify();
      try { if (!current.window.closed) current.window.close(); } catch { /* ignore */ }
      resolve(reason);
      if (current.state === 'connected') {
        for (const notify of disconnectListeners) notify();
      }
    }

    function receive(event: MessageEvent) {
      if (event.origin !== origin || event.source !== companion || event.data?.protocol !== WORKBENCH_LOCAL_PROTOCOL) return;
      if (event.data.type === 'ready' && current.state === 'opening') {
        try {
          current.window.postMessage({ protocol: WORKBENCH_LOCAL_PROTOCOL, type: 'hello' }, origin);
        } catch {
          end('companion-unavailable');
          return;
        }
        clearTimeout(timeout);
        timeout = setTimeout(() => end('approval-timeout'), 120_000);
        current.state = 'waiting';
        onState('waiting');
      } else if (event.data.type === 'connected' && current.state === 'waiting') {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', current.disconnect);
        current.state = 'connected';
        onState('connected');
        resolve(null);
      } else if (event.data.type === 'disconnected') {
        end('window-closed');
      }
    }

    window.addEventListener('message', receive);
    window.addEventListener('pagehide', current.disconnect, { once: true });
    timeout = setTimeout(() => end('companion-unavailable'), 8_000);
    const checkClosed = setInterval(() => { if (companion.closed) end('window-closed'); }, 750);
    signal?.addEventListener('abort', current.disconnect, { once: true });
  });
}

export function fetchThroughLocalCompanion(
  path: WorkbenchLocalConnectionPath,
  body: string | undefined,
  signal?: AbortSignal,
): Promise<Response> {
  const current = session;
  if (!current || current.state !== 'connected' || current.window.closed) {
    return Promise.reject(new Error('Open AI accounts to reconnect Proto Local Agent.'));
  }
  if (signal?.aborted) return Promise.reject(signal.reason);

  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const port = channel.port1;
    let stream: ReadableStreamDefaultController<Uint8Array>;
    let closed = false;
    const responseBody = new ReadableStream<Uint8Array>({
      start(controller) { stream = controller; },
      cancel() { cancel(); },
    });
    // The daemon flushes prompt headers before starting the agent. Bound the
    // wait for those headers without imposing a deadline on the prompt stream.
    const responseTimeout = setTimeout(() => {
      abortRequest(new Error('Local Agent did not respond. Open AI accounts to reconnect.'));
      current.disconnect();
    }, path.endsWith('-login') && body !== undefined ? 310_000 : 20_000);

    function cleanup() {
      closed = true;
      clearTimeout(responseTimeout);
      current?.onDisconnect.delete(disconnected);
      signal?.removeEventListener('abort', cancel);
      port.close();
    }
    function fail(error: unknown) {
      if (closed) return;
      stream.error(error);
      reject(error);
      cleanup();
    }
    function disconnected() {
      fail(new Error('Local Agent tab closed. Open AI accounts to reconnect.'));
    }
    function abortRequest(error: unknown) {
      if (closed) return;
      port.postMessage('cancel');
      fail(error);
    }
    function cancel() {
      abortRequest(signal?.reason ?? new DOMException('Request canceled.', 'AbortError'));
    }

    current.onDisconnect.add(disconnected);
    signal?.addEventListener('abort', cancel, { once: true });
    port.onmessage = (event: MessageEvent<WorkbenchLocalResponseFrame>) => {
      const frame = event.data;
      switch (frame.type) {
        case 'response':
          clearTimeout(responseTimeout);
          resolve(new Response([204, 205, 304].includes(frame.status) ? null : responseBody, { status: frame.status }));
          break;
        case 'chunk': stream.enqueue(frame.bytes); break;
        case 'end': stream.close(); cleanup(); break;
        case 'error': fail(new Error('Local Agent request failed. Check that the agent is still running.')); break;
      }
    };
    port.onmessageerror = () => fail(new Error('Could not read a response from Proto Local Agent.'));
    try {
      current.window.postMessage({ protocol: WORKBENCH_LOCAL_PROTOCOL, type: 'request', path, body }, current.origin, [channel.port2]);
    } catch (error) {
      channel.port2.close();
      fail(error);
    }
  });
}

export function requestLocalBridge(
  path: WorkbenchLocalConnectionPath,
  connection: { baseUrl: string; transport?: 'direct' | 'companion' | undefined },
  { body, signal }: { body?: string; signal?: AbortSignal } = {},
): Promise<Response> {
  if (connection.transport === 'companion') return fetchThroughLocalCompanion(path, body, signal);
  const init: RequestInit = {
    method: WORKBENCH_LOCAL_CONNECTION_REQUESTS[path],
    cache: 'no-store',
    ...(body === undefined ? {} : { body, headers: { 'Content-Type': 'application/json' } }),
    ...(signal ? { signal } : {}),
  };
  if (!connection.baseUrl) return fetch(path, init);
  const request: RequestInit & { targetAddressSpace: 'loopback' } = {
    ...init,
    mode: 'cors',
    credentials: 'omit',
    redirect: 'error',
    targetAddressSpace: 'loopback',
  };
  return fetch(new URL(path, connection.baseUrl).href, request);
}
