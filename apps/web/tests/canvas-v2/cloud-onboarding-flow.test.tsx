// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Session } from '@supabase/supabase-js';
import { afterEach, expect, it, vi } from 'vitest';
import { CloudWorkbenchEntry } from '../../app/_workbench/cloud-entry';

const cloud = vi.hoisted(() => ({
  connection: vi.fn(),
  request: vi.fn(),
}));
vi.mock('../../src/runtime/workbench-cloud', () => ({
  cloudConnection: cloud.connection,
  cloudRequest: cloud.request,
}));
vi.mock('../../app/_workbench/workbench', () => ({ Workbench: () => null }));
vi.mock('../../app/_workbench/new-cloud-project', () => ({ NewCloudProject: () => null }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('opens Files after sign-in and local account selection and keeps the current avatar in the account menu', async () => {
  const user = { id: 'designer', email: 'designer@example.com' };
  const session = { user } as Session;
  let notifyAuth: (event: string, session: Session | null) => void;
  const signInWithPassword = vi.fn(async () => {
    notifyAuth('SIGNED_IN', session);
    return { error: null };
  });
  cloud.connection.mockResolvedValue({
    auth: { auth: {
      onAuthStateChange: (callback: typeof notifyAuth) => {
        notifyAuth = callback;
        callback('INITIAL_SESSION', null);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      signInWithPassword,
    } },
    config: { aiAvailable: true },
  });
  cloud.request.mockImplementation(async (action: string) => action === 'workspaces' ? [{
    id: 'workspace', name: 'Team Workspace',
    members: [{ user_id: user.id, email: user.email, role: 'owner' }],
  }] : []);
  vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'granted' }) } });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async input => String(input).endsWith('/bridge-health')
    ? Response.json({ ok: true, bridge: 'proto-local' })
    : Response.json({ ok: true, agents: [{ id: 'codex', available: true, authStatus: 'ok' }] }));

  render(<CloudWorkbenchEntry project={null} share={null} showFiles />);
  expect(await screen.findByRole('heading', { name: /sign in to your workspace/i })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: user.email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'test-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByRole('radio', { name: 'ChatGPT' })).toBeChecked();
  expect(cloud.request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

  expect(await screen.findByRole('heading', { name: 'Files' })).toBeInTheDocument();
  expect(await screen.findByText('No projects in this workspace.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /account menu/i })).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Other workspace members' })).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem('proto.dsgn:model') ?? '{}')).toMatchObject({ agentId: 'codex' });
});
