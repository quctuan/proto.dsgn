// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalAiOnboarding } from '../../app/_workbench/local-ai-onboarding';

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
      expect.objectContaining({ cache: 'no-store', targetAddressSpace: 'loopback' }),
    );
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  it('shows Local agent offline helper and keeps Skip for now enabled in cloudMode when local daemon is unreachable', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'granted' }) } });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const onContinue = vi.fn();
    const onBack = vi.fn();
    render(<LocalAiOnboarding cloudMode onContinue={onContinue} onBack={onBack} />);

    await waitFor(() => {
      expect(screen.getByText('Local agent offline')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Connect local agent/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('shows the browser permission to change and reconnects without an installer', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'denied' }) } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/bridge-health')) return Response.json({ ok: true, bridge: 'proto-local' });
      return Response.json({ ok: true, agents: [{ id: 'codex', available: true, authStatus: 'ok' }] });
    });

    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Apps on device');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Copy terminal command' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Connect local agent' }));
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

    expect(await screen.findByRole('alert')).toHaveTextContent(/update Proto Local Agent/i);
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Copy terminal command' })).toBeEnabled();
    upgraded = true;
    fireEvent.click(screen.getByRole('button', { name: 'Connect local agent' }));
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

    const connect = await screen.findByRole('button', { name: 'Connect local agent' });
    expect(fetchSpy).not.toHaveBeenCalled();
    fireEvent.click(connect);
    expect(screen.getByText(/Allow access to apps on your device/)).toBeInTheDocument();
    fireEvent.focus(window);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    finishHealth(Response.json({ ok: true, bridge: 'proto-local' }));
    expect(await screen.findByTestId('codex-connected')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
