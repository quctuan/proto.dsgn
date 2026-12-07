import type { SupabaseClient } from '@supabase/supabase-js';

export const cloudWorkbenchEnabled = process.env.NEXT_PUBLIC_WORKBENCH_CLOUD === '1';

type CloudConfig = { url: string; key: string; aiAvailable: boolean };
type CloudRequestParams = { [key: string]: string };

let configuration: Promise<{ auth: SupabaseClient; config: CloudConfig }> | undefined;

export function cloudEndpoint(action: string, params: CloudRequestParams = {}): string {
  return '/api/workbench-cloud?' + new URLSearchParams({ action, ...params });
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
    return { config, auth: createClient(config.url, config.key, { auth: { flowType: 'pkce' } }) };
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
