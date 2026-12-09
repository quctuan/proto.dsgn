import type { SupabaseClient } from '@supabase/supabase-js';

export const cloudWorkbenchEnabled = process.env.NEXT_PUBLIC_WORKBENCH_CLOUD === '1';
export const protoCloudOrigin = 'https://proto-dsgn-cloud.vercel.app';

export function isDesktopWorkbench() {
  if (typeof window === 'undefined' || cloudWorkbenchEnabled) return false;
  const { protocol, hostname, origin, pathname } = window.location;
  if (pathname === '/workbench-demo' || pathname === '/workbench-demo/') return false;
  return (protocol === 'od:' && hostname === 'app') ||
    (process.env.NEXT_PUBLIC_WORKBENCH_DESKTOP === '1' && origin === 'http://127.0.0.1:29576');
}

type CloudConfig = { url: string; key: string; aiAvailable: boolean };
type CloudRequestParams = { [key: string]: string };
type CloudConnection = {
  auth: SupabaseClient;
  config: CloudConfig;
  recovery?: { userId: string | null };
};

const recoveryParam = 'reset-password';
const recoveryStorageKey = 'proto.dsgn:password-recovery';
let configuration: Promise<CloudConnection> | undefined;

export function passwordRecoveryUrl(): string {
  const url = new URL('/', window.location.origin);
  url.searchParams.set(recoveryParam, '1');
  return url.href;
}

async function openPasswordRecovery(auth: SupabaseClient, url: URL) {
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const hasRedirectError = ['error', 'error_code', 'error_description'].some(param => url.searchParams.has(param));
  if (!code && !tokenHash && !hasRedirectError && !url.hash) {
    const { data } = await auth.auth.getSession();
    const userId = data.session?.user.id ?? null;
    try {
      if (window.sessionStorage.getItem(recoveryStorageKey) === userId) return { userId };
    } catch { /* Recovery still works in the current page when storage is unavailable. */ }
    return { userId: null };
  }

  const result = hasRedirectError ? null : tokenHash
    ? await auth.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
    : code ? await auth.auth.exchangeCodeForSession(code) : null;
  const userId = result?.data.session?.user.id ?? null;
  try {
    if (userId) window.sessionStorage.setItem(recoveryStorageKey, userId);
    else window.sessionStorage.removeItem(recoveryStorageKey);
  } catch { /* Recovery still works in the current page when storage is unavailable. */ }
  window.history.replaceState(window.history.state, '', passwordRecoveryUrl());
  return { userId };
}

export function finishPasswordRecovery() {
  try { window.sessionStorage.removeItem(recoveryStorageKey); } catch { /* Storage is optional. */ }
  const url = new URL(window.location.href);
  url.searchParams.delete(recoveryParam);
  window.history.replaceState(window.history.state, '', url);
}

export function cloudEndpoint(action: string, params: CloudRequestParams = {}): string {
  const path = '/api/workbench-cloud?' + new URLSearchParams({ action, ...params });
  return isDesktopWorkbench() ? protoCloudOrigin + path : path;
}

export async function cloudError(response: Response): Promise<Error> {
  const body = await response.json().catch(() => null) as { error?: string } | null;
  return new Error(body?.error ?? 'Could not reach the cloud workspace.');
}

export function cloudConnection() {
  return configuration ??= fetch(cloudEndpoint('config'), { cache: 'no-store' }).then(async response => {
    if (!response.ok) throw await cloudError(response);
    const config = await response.json() as CloudConfig;
    const { createClient } = await import('@supabase/supabase-js');
    const url = new URL(window.location.href);
    const isRecovery = url.searchParams.get(recoveryParam) === '1';
    const auth = createClient(config.url, config.key, { auth: { flowType: 'pkce', detectSessionInUrl: !isRecovery } });
    const recovery = isRecovery ? await openPasswordRecovery(auth, url) : undefined;
    return { config, auth, recovery };
  }).catch(error => {
    configuration = undefined;
    throw error;
  });
}

export async function cloudFetch(path: string, init: RequestInit = {}) {
  const { auth } = await cloudConnection();
  const { data, error } = await auth.auth.getSession();
  if (error || !data.session) throw new Error('Sign in to open your workspace.');
  const headers = new Headers(init.headers);
  headers.set('Authorization', 'Bearer ' + data.session.access_token);
  return fetch(path, { ...init, headers, cache: 'no-store' });
}

export async function cloudRequest<T>(action: string, params: CloudRequestParams = {}, init?: RequestInit): Promise<T> {
  const response = await cloudFetch(cloudEndpoint(action, params), init);
  if (!response.ok) throw await cloudError(response);
  return await response.json() as T;
}

export function cloudJson(method: 'POST' | 'PUT', value: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) };
}
