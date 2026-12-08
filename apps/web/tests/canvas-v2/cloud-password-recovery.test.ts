// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  getSession: vi.fn(),
  verifyOtp: vi.fn(),
}));
const createClient = vi.hoisted(() => vi.fn(() => ({ auth })));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

const session = { user: { id: 'member' } };

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  window.sessionStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ url: 'https://test.supabase.co', key: 'test' })));
  auth.getSession.mockResolvedValue({ data: { session } });
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

describe('Cloud password recovery callback', () => {
  it('exchanges the PKCE code once, clears it from the URL, and survives a reload', async () => {
    window.history.replaceState(null, '', '/?reset-password=1&code=reset-code');
    auth.exchangeCodeForSession.mockResolvedValueOnce({ data: { session }, error: null });
    const runtime = await import('../../src/runtime/workbench-cloud');
    const connection = await runtime.cloudConnection();

    expect(connection.recovery).toEqual({ userId: 'member' });
    expect(createClient).toHaveBeenCalledWith('https://test.supabase.co', 'test', {
      auth: { flowType: 'pkce', detectSessionInUrl: false },
    });
    expect(auth.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith('reset-code');
    expect(window.location.search).toBe('?reset-password=1');

    vi.resetModules();
    const reloadedRuntime = await import('../../src/runtime/workbench-cloud');
    expect((await reloadedRuntime.cloudConnection()).recovery).toEqual({ userId: 'member' });
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);

    reloadedRuntime.finishPasswordRecovery();
    expect(window.location.search).toBe('');
    expect(window.sessionStorage.length).toBe(0);
  });

  it('accepts a verified recovery email token without a local PKCE verifier', async () => {
    window.history.replaceState(null, '', '/?reset-password=1&token_hash=email-token');
    auth.verifyOtp.mockResolvedValueOnce({ data: { session }, error: null });
    const { cloudConnection } = await import('../../src/runtime/workbench-cloud');
    expect((await cloudConnection()).recovery).toEqual({ userId: 'member' });
    expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({ token_hash: 'email-token', type: 'recovery' });
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('does not reuse an existing signed-in session when the reset link has expired', async () => {
    window.history.replaceState(null, '', '/?reset-password=1&code=expired');
    auth.exchangeCodeForSession.mockResolvedValueOnce({ data: { session: null }, error: new Error('Expired') });
    const { cloudConnection } = await import('../../src/runtime/workbench-cloud');
    expect((await cloudConnection()).recovery).toEqual({ userId: null });
    expect(auth.getSession).not.toHaveBeenCalled();
  });
});
