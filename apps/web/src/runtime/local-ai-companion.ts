import { WORKBENCH_COMPANION_PATH, type WorkbenchCompanionFrame } from '@open-design/contracts';

const sessionKey = 'proto.dsgn:local-companion';
let session: string | null = null;
let expectedWindow: Window | null = null;
let companion: Window | null = null;
let initialized = false;

function listenForCompanion(origin: string) {
  if (initialized) return;
  initialized = true;
  try { session ??= sessionStorage.getItem(sessionKey); } catch { /* Optional. */ }
  window.addEventListener('message', event => {
    if (!session || event.origin !== origin || !event.source) return;
    if (expectedWindow && event.source !== expectedWindow) return;
    if (event.data?.type !== 'proto-local-companion-ready' || event.data.session !== session) return;
    companion = event.source as Window;
  });
}

function waitForWindow(origin: string, timeout: number, signal?: AbortSignal): Promise<Window | null> {
  if (signal?.aborted) return Promise.resolve(null);
  const ready = getLocalCompanion();
  if (ready || !session) return Promise.resolve(ready);
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      clearInterval(closeCheck);
      window.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', done);
      resolve(getLocalCompanion());
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin === origin && getLocalCompanion()) done();
    };
    const timer = window.setTimeout(done, timeout);
    const closeCheck = window.setInterval(() => {
      if (expectedWindow?.closed) done();
    }, 250);
    window.addEventListener('message', onMessage);
    signal?.addEventListener('abort', done, { once: true });
  });
}

export function getLocalCompanion(): Window | null {
  return companion && !companion.closed ? companion : null;
}

export function resumeLocalCompanion(origin: string, signal?: AbortSignal): Promise<Window | null> | null {
  if (typeof window === 'undefined') return null;
  listenForCompanion(origin);
  return session ? waitForWindow(origin, 1600, signal) : null;
}

export class LocalCompanionError extends Error {
  constructor(message: string, readonly suggestSetup = false) { super(message); }
}

export async function openLocalCompanion(origin: string, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  listenForCompanion(origin);
  const current = getLocalCompanion();
  if (current) {
    current.focus();
    return;
  }
  session = window.crypto.randomUUID();
  companion = null;
  const url = new URL(WORKBENCH_COMPANION_PATH, origin);
  url.searchParams.set('origin', window.location.origin);
  url.hash = session;
  expectedWindow = window.open(url.href, `proto-agent-${session}`, 'popup,width=480,height=340');
  if (!expectedWindow) {
    session = null;
    throw new LocalCompanionError('Your browser blocked the local Workbench window. Allow pop-ups for Proto Cloud, then select Try again.');
  }
  const connected = await waitForWindow(origin, 45_000, signal);
  if (!connected || signal?.aborted) {
    const closed = expectedWindow.closed;
    if (!closed) expectedWindow.close();
    session = null;
    expectedWindow = null;
    companion = null;
    signal?.throwIfAborted();
    if (closed) throw new LocalCompanionError('The local Workbench window closed. Select Try again, then choose Connect in the window.');
    throw new LocalCompanionError('The local Workbench didn’t confirm the connection. Select Try again and choose Connect. If the window cannot open, run setup below.', true);
  }
  try { if (session) sessionStorage.setItem(sessionKey, session); } catch { /* Optional. */ }
}

export function fetchThroughCompanion(
  companion: Window,
  origin: string,
  path: string,
  init: RequestInit,
): Promise<Response> {
  const signal = init.signal ?? AbortSignal.timeout(15_000);
  if (signal.aborted) return Promise.reject(signal.reason);

  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    let sink: ReadableStreamDefaultController<Uint8Array> | undefined;
    const cleanup = () => {
      signal.removeEventListener('abort', cancel);
      port1.close();
    };
    const fail = (error: unknown) => {
      if (sink) sink.error(error);
      else reject(error);
      cleanup();
    };
    const cancel = () => {
      port1.postMessage('cancel');
      fail(signal.reason);
    };
    port1.onmessage = (event: MessageEvent<WorkbenchCompanionFrame>) => {
      const frame = event.data;
      if (frame.type === 'response' && frame.status >= 200 && frame.status <= 599 && !sink) {
        if ([204, 205, 304].includes(frame.status)) {
          resolve(new Response(null, { status: frame.status }));
          cleanup();
          return;
        }
        const body = new ReadableStream<Uint8Array>({
          start(controller) { sink = controller; },
          cancel() { port1.postMessage('cancel'); cleanup(); },
        });
        const headers = frame.contentType ? { 'Content-Type': frame.contentType } : undefined;
        resolve(new Response(body, { status: frame.status, headers }));
      } else if (frame.type === 'chunk') {
        sink?.enqueue(frame.data);
      } else if (frame.type === 'done') {
        sink?.close();
        cleanup();
      } else {
        fail(new Error('Connection to the local Workbench ended.'));
      }
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      companion.postMessage({
        type: 'proto-local-companion-fetch',
        session,
        path,
        method: init.method ?? 'GET',
        body: init.body ?? undefined,
      }, origin, [port2]);
    } catch (error) {
      fail(error);
    }
  });
}
