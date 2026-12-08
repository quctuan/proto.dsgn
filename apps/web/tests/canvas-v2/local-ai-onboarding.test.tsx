// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalAiOnboarding } from '../../app/_workbench/local-ai-onboarding';
import { discoverLocalBridge } from '../../src/runtime/local-ai-bridge';

vi.mock('../../src/providers/registry', () => ({
  fetchAgents: vi.fn(),
}));

import { fetchAgents } from '../../src/providers/registry';

const mockedFetchAgents = vi.mocked(fetchAgents);

beforeEach(() => {
  vi.restoreAllMocks();
  mockedFetchAgents.mockClear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('LocalAiOnboarding ("Use your own AI")', () => {
  it('lists Claude, ChatGPT, and Antigravity (no Coming soon rows), renders framed SVG particles symbol, and starts ChatGPT OAuth', async () => {
    mockedFetchAgents.mockResolvedValue([
      { id: 'codex', name: 'Codex', available: true, authStatus: 'missing' } as never,
      { id: 'claude', name: 'Claude Code', available: false } as never,
      { id: 'antigravity', name: 'Antigravity', available: false } as never,
    ]);

    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/workbench/codex-login') && init?.method === 'POST') {
        return new Response(JSON.stringify({ url: 'https://auth.openai.com/oauth/authorize?test=1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/workbench/codex-login')) {
        return new Response(JSON.stringify({ installed: true, connected: false }), { status: 200 });
      }
      return new Response(JSON.stringify({ installed: false, connected: false }), { status: 200 });
    });

    const onContinue = vi.fn();
    const onBack = vi.fn();

    render(<LocalAiOnboarding onContinue={onContinue} onBack={onBack} />);

    expect(screen.getByRole('heading', { name: 'Use your own AI' })).toBeInTheDocument();
    expect(screen.getByText('Claude')).toBeInTheDocument();
    expect(screen.getByText('ChatGPT')).toBeInTheDocument();
    expect(screen.getByText('Antigravity')).toBeInTheDocument();
    expect(screen.queryByText('OpenCode')).not.toBeInTheDocument();
    expect(screen.queryByText('Other AI providers')).not.toBeInTheDocument();

    expect(screen.getByTestId('onboarding-showcase-frame')).toBeInTheDocument();
    expect(screen.getByTestId('onboarding-svg-particles')).toBeInTheDocument();
    expect(screen.queryByTestId('onboarding-showcase-video')).not.toBeInTheDocument();

    const continueBtn = screen.getByRole('button', { name: 'Continue' });
    await waitFor(() => {
      expect(continueBtn).toBeDisabled();
    });

    const signInButtons = screen.getAllByRole('button', { name: 'Sign in' });
    expect(signInButtons).toHaveLength(3);

    // Click ChatGPT Sign in (2nd button)
    fireEvent.click(signInButtons[1]!);

    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith(
        'https://auth.openai.com/oauth/authorize?test=1',
        '_blank',
        'noopener,noreferrer',
      );
    });
    expect(screen.getByRole('link', { name: /Open sign-in page/i })).toHaveAttribute(
      'href',
      'https://auth.openai.com/oauth/authorize?test=1',
    );
    expect(fetchSpy).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('shows Connected badge and enables Continue when ChatGPT/Codex or Antigravity is authenticated', async () => {
    mockedFetchAgents.mockResolvedValue([
      { id: 'codex', name: 'Codex', available: true, authStatus: 'ready' } as never,
      { id: 'claude', name: 'Claude Code', available: false } as never,
      { id: 'antigravity', name: 'Antigravity', available: true, authStatus: 'ready' } as never,
    ]);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/workbench/codex-login')) {
        return new Response(JSON.stringify({ installed: true, connected: true }), { status: 200 });
      }
      if (url.includes('/api/workbench/antigravity-login')) {
        return new Response(JSON.stringify({ installed: true, connected: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ installed: false, connected: false }), { status: 200 });
    });

    const onContinue = vi.fn();
    const onBack = vi.fn();

    render(<LocalAiOnboarding canGoBack onContinue={onContinue} onBack={onBack} />);

    await waitFor(() => {
      expect(screen.getByTestId('codex-connected')).toHaveTextContent('Connected');
      expect(screen.getByTestId('antigravity-connected')).toHaveTextContent('Connected');
    });

    const continueBtn = screen.getByRole('button', { name: 'Continue' });
    expect(continueBtn).toBeEnabled();

    fireEvent.click(continueBtn);
    expect(onContinue).toHaveBeenCalledWith('codex');

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('probes the Local AI Bridge in cloudMode and shows Connected when local daemon responds', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'granted' }) } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'http://127.0.0.1:29576/api/workbench/bridge-health') {
        return new Response(JSON.stringify({ ok: true, bridge: 'proto-local', version: '0.25.1' }), { status: 200 });
      }
      if (url.endsWith('/bridge-agents')) {
        return Response.json({ ok: true, agents: [{ id: 'codex', available: true, authStatus: 'ok' }] });
      }
      return new Response(JSON.stringify({ installed: false, connected: false }), { status: 200 });
    });

    const onContinue = vi.fn();
    const onBack = vi.fn();
    render(<LocalAiOnboarding cloudMode onContinue={onContinue} onBack={onBack} />);

    await waitFor(() => {
      expect(screen.getByTestId('codex-connected')).toHaveTextContent('Connected');
    });
    expect(mockedFetchAgents).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://127.0.0.1:29576/api/workbench/bridge-health',
      expect.objectContaining({ cache: 'no-store', credentials: 'omit' }),
    );
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  it('offers the local Workbench when the browser cannot connect directly', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'granted' }) } });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const onContinue = vi.fn();
    const onBack = vi.fn();
    render(<LocalAiOnboarding cloudMode onContinue={onContinue} onBack={onBack} />);

    await waitFor(() => {
      expect(screen.getByText('Local agent not connected')).toBeInTheDocument();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const connect = screen.getByRole('button', { name: 'Connect ChatGPT' });
    const row = connect.closest<HTMLElement>('[role="listitem"]')!;
    fireEvent.click(connect);
    expect(await within(row).findByText(/Allow pop-ups for Proto Cloud/i)).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Try again ChatGPT' })).toBeEnabled();
    expect(open).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending Workbench confirmation and restores the provider button', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockRejectedValue(new TypeError('Unsupported')) } });
    const popup = { closed: false, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);

    const connect = screen.getByRole('button', { name: 'Connect ChatGPT' });
    await waitFor(() => expect(connect).toBeEnabled());
    fireEvent.click(connect);
    expect(screen.getByText(/Select Connect in the local Workbench window/)).toBeInTheDocument();
    expect(screen.getByText('Setup command for macOS')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel ChatGPT' }));
    await waitFor(() => expect(connect).toBeEnabled());
    expect(popup.close).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('cancels a direct request without overwriting the account row with a failure', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'prompt' }) } });
    let connectionSignal: AbortSignal | null | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      connectionSignal = init?.signal;
      return new Promise((_resolve, reject) => connectionSignal?.addEventListener('abort', () => reject(connectionSignal?.reason)));
    });
    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);

    const connect = screen.getByRole('button', { name: 'Connect ChatGPT' });
    await waitFor(() => expect(connect).toBeEnabled());
    fireEvent.click(connect);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel ChatGPT' }));
    await waitFor(() => expect(connect).toBeEnabled());
    expect(connectionSignal?.aborted).toBe(true);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the browser permission to change and reconnects without an installer', async () => {
    const query = vi.fn().mockResolvedValue({ state: 'denied' });
    vi.stubGlobal('navigator', { permissions: { query } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/bridge-health')) return Response.json({ ok: true, bridge: 'proto-local' });
      return Response.json({ ok: true, agents: [{ id: 'codex', available: true, authStatus: 'ok' }] });
    });

    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);

    expect(await screen.findByText('Browser access blocked')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Copy terminal command' })).not.toBeInTheDocument();
    query.mockResolvedValue({ state: 'granted' });
    fireEvent.focus(window);
    expect(await screen.findByTestId('codex-connected')).toHaveTextContent('Connected');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('recovers from an older local agent without a pairing popup', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'granted' }) } });
    let upgraded = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      if (String(input).endsWith('/bridge-health')) return Response.json({ ok: true, bridge: 'proto-local' });
      if (!upgraded) return new Response('Cannot GET /api/workbench/bridge-agents', { status: 404 });
      return Response.json({ ok: true, agents: [{ id: 'codex', available: true, authStatus: 'ok' }] });
    });
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    const onContinue = vi.fn();
    render(<LocalAiOnboarding cloudMode onContinue={onContinue} onBack={vi.fn()} />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Connect ChatGPT' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Connect ChatGPT' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/update Proto Local Agent/i);
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Copy terminal command' })).toBeEnabled();
    upgraded = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again ChatGPT' }));
    expect(await screen.findByTestId('codex-connected')).toHaveTextContent('Connected');
    expect(openSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledWith('codex');
  });

  it('waits for a foreground click and keeps it active when the browser regains focus', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'prompt' }) } });
    let finishHealth!: (response: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(() => new Promise(resolve => { finishHealth = resolve; }))
      .mockResolvedValueOnce(Response.json({ ok: true, agents: [{ id: 'codex', available: true, authStatus: 'ok' }] }));
    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);

    const connect = screen.getByRole('button', { name: 'Connect ChatGPT' });
    await waitFor(() => expect(connect).toBeEnabled());
    const heading = screen.getByRole('heading', { name: 'Use your own AI' });
    const providers = screen.getByRole('list', { name: 'AI account providers' });
    expect(screen.getAllByRole('button', { name: /^Connect (Claude|ChatGPT|Antigravity)$/ })).toHaveLength(3);
    expect(fetchSpy).not.toHaveBeenCalled();
    fireEvent.click(connect);
    expect(within(providers).getByText(/Allow access to apps on your device/)).toBeInTheDocument();
    fireEvent.focus(window);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    finishHealth(Response.json({ ok: true, bridge: 'proto-local' }));
    expect(await screen.findByTestId('codex-connected')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Use your own AI' })).toBe(heading);
    expect(screen.getByRole('list', { name: 'AI account providers' })).toBe(providers);
    expect(providers).toHaveFocus();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('starts sign-in for the clicked account when connecting detects it is signed out', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'prompt' }) } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = String(input);
      if (url.endsWith('/bridge-health')) return Response.json({ ok: true, bridge: 'proto-local' });
      if (url.endsWith('/bridge-agents')) return Response.json({ ok: true, agents: [
        { id: 'claude', available: true, authStatus: 'missing' },
        { id: 'codex', available: true, authStatus: 'ok' },
      ] });
      return Response.json({ installed: true, command: 'claude auth login' });
    });
    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);

    const connect = screen.getByRole('button', { name: 'Connect Claude' });
    await waitFor(() => expect(connect).toBeEnabled());
    const row = connect.closest<HTMLElement>('[role="listitem"]')!;
    fireEvent.click(connect);

    expect(await within(row).findByText('claude auth login')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith('http://127.0.0.1:29576/api/workbench/claude-login',
      expect.objectContaining({ method: 'POST' }));
    expect(within(row).getByRole('button', { name: 'Check sign-in Claude' })).toBeEnabled();
    fireEvent.click(within(row).getByRole('button', { name: 'Check sign-in Claude' }));
    expect(await within(row).findByRole('alert')).toHaveTextContent('This account is still signed out');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  });

  it('uses the chosen Cloud account when multiple local agents are signed in', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'granted' }) } });
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ ok: true, bridge: 'proto-local' }))
      .mockResolvedValueOnce(Response.json({ ok: true, agents: [
        { id: 'claude', available: true, authStatus: 'ok' },
        { id: 'codex', available: true, authStatus: 'ok' },
      ] }));
    const onContinue = vi.fn();
    render(<LocalAiOnboarding cloudMode onContinue={onContinue} onBack={vi.fn()} />);

    const chatgpt = await screen.findByRole('radio', { name: 'ChatGPT' });
    const continueButton = screen.getByRole('button', { name: 'Continue' });
    expect(continueButton).toBeDisabled();
    fireEvent.click(chatgpt);
    expect(chatgpt).toBeChecked();
    fireEvent.click(continueButton);
    expect(onContinue).toHaveBeenCalledWith('codex');
  });

  it('reuses a successful connection in the tab when permission inspection still reports prompt', async () => {
    const query = vi.fn().mockResolvedValue({ state: 'prompt' });
    vi.stubGlobal('navigator', { permissions: { query } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async input =>
      String(input).endsWith('/bridge-health')
        ? Response.json({ ok: true, bridge: 'proto-local' })
        : Response.json({ ok: true, agents: [{ id: 'codex', available: true, authStatus: 'ok' }] }));

    expect(await discoverLocalBridge()).toMatchObject({ reason: 'permission-required' });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await discoverLocalBridge({ userInitiated: true })).toMatchObject({ reachable: true });
    expect(await discoverLocalBridge()).toMatchObject({ reachable: true });
    query.mockResolvedValue({ state: 'denied' });
    expect(await discoverLocalBridge()).toMatchObject({ reason: 'permission-denied' });
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });
});
