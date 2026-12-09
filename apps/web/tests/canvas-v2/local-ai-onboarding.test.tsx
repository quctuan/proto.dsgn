// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WORKBENCH_LOCAL_PROTOCOL } from '@open-design/contracts';
import { LocalAiOnboarding } from '../../app/_workbench/local-ai-onboarding';
import { disconnectLocalCompanion } from '../../src/runtime/local-ai-companion';

vi.mock('../../src/providers/registry', () => ({
  fetchAgents: vi.fn(),
}));

import { fetchAgents } from '../../src/providers/registry';

const mockedFetchAgents = vi.mocked(fetchAgents);

function mockCompanionWindow(onRequest: (path: string, body: string | undefined, port: MessagePort) => void) {
  let closed = false;
  const companion = {
    get closed() { return closed; },
    close: vi.fn(() => { closed = true; }),
    postMessage: vi.fn((data: { protocol?: string; type?: string; path?: string; body?: string }, _origin: string, transfer?: Transferable[]) => {
      if (data?.protocol !== WORKBENCH_LOCAL_PROTOCOL) return;
      if (data.type === 'hello') {
        queueMicrotask(() => {
          window.dispatchEvent(new MessageEvent('message', {
            origin: 'http://127.0.0.1:29576',
            source: companion as unknown as MessageEventSource,
            data: { protocol: WORKBENCH_LOCAL_PROTOCOL, type: 'connected' },
          }));
        });
      } else if (data.type === 'request' && transfer?.[0]) {
        onRequest(String(data.path), data.body, transfer[0] as MessagePort);
      }
    }),
  };
  const dispatch = (type: string) => {
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'http://127.0.0.1:29576',
      source: companion as unknown as MessageEventSource,
      data: { protocol: WORKBENCH_LOCAL_PROTOCOL, type },
    }));
  };
  return { companion, ready: () => dispatch('ready'), disconnected: () => dispatch('disconnected') };
}

function replyWithCodexAgent(port: MessagePort) {
  const payload = new TextEncoder().encode(JSON.stringify({
    ok: true,
    agents: [{ id: 'codex', available: true, authStatus: 'ok' }],
  }));
  port.postMessage({ type: 'response', status: 200 });
  port.postMessage({ type: 'chunk', bytes: payload }, [payload.buffer]);
  port.postMessage({ type: 'end' });
}

beforeEach(() => {
  sessionStorage.clear();
  disconnectLocalCompanion();
  vi.restoreAllMocks();
  mockedFetchAgents.mockClear();
});

afterEach(() => {
  disconnectLocalCompanion();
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

  it('probes the Local AI Bridge automatically in cloudMode when direct loopback access is already granted', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'granted' }) } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'http://127.0.0.1:29576/api/workbench/bridge-health') {
        return new Response(JSON.stringify({ ok: true, bridge: 'proto-local', version: '0.25.1', companion: true }), { status: 200 });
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

  it('shows not-connected helper without firing background loopback fetch on first visit and keeps Skip for now enabled', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const onContinue = vi.fn();
    const onBack = vi.fn();
    render(<LocalAiOnboarding cloudMode onContinue={onContinue} onBack={onBack} />);

    await waitFor(() => {
      expect(screen.getByText('Local agent not connected')).toBeInTheDocument();
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Connect local agent/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('connects through the Local Agent companion tab in any browser even when direct fetch is blocked', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const { companion, ready } = mockCompanionWindow((path, _body, port) => {
      expect(path).toBe('/api/workbench/bridge-agents');
      const payload = new TextEncoder().encode(JSON.stringify({
        ok: true,
        agents: [{ id: 'codex', available: true, authStatus: 'ok' }],
      }));
      port.postMessage({ type: 'response', status: 200 });
      port.postMessage({ type: 'chunk', bytes: payload }, [payload.buffer]);
      port.postMessage({ type: 'end' });
    });
    const openSpy = vi.spyOn(window, 'open')
      .mockReturnValueOnce(null)
      .mockImplementationOnce(() => {
        queueMicrotask(ready);
        return companion as unknown as Window;
      });
    const onContinue = vi.fn();

    render(<LocalAiOnboarding cloudMode onContinue={onContinue} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('Local agent not connected')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Chrome/i)).not.toBeInTheDocument();

    // First click hits popup blocker -> shows actionable error alert.
    fireEvent.click(screen.getByRole('button', { name: 'Connect local agent' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Allow this site to open a tab');

    // Second click opens companion tab, approves, and loads agents over MessageChannel.
    fireEvent.click(screen.getByRole('button', { name: 'Connect local agent' }));
    expect(await screen.findByTestId('codex-connected')).toHaveTextContent('Connected');
    expect(openSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        href: `http://127.0.0.1:29576/api/workbench/bridge-connect?origin=${encodeURIComponent(window.location.origin)}`,
      }),
      '_blank',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledWith('codex');
  });

  it('clears stale provider badges and reconnects after the approved Local Agent tab closes', async () => {
    const first = mockCompanionWindow((_path, _body, port) => replyWithCodexAgent(port));
    const second = mockCompanionWindow((_path, _body, port) => replyWithCodexAgent(port));
    vi.spyOn(window, 'open')
      .mockImplementationOnce(() => {
        queueMicrotask(first.ready);
        return first.companion as unknown as Window;
      })
      .mockImplementationOnce(() => {
        queueMicrotask(second.ready);
        return second.companion as unknown as Window;
      });
    const onContinue = vi.fn();
    render(<LocalAiOnboarding cloudMode onContinue={onContinue} onBack={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Connect local agent' }));
    expect(await screen.findByTestId('codex-connected')).toBeInTheDocument();
    first.disconnected();
    await waitFor(() => {
      expect(screen.queryByTestId('codex-connected')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Connect local agent' }));
    expect(await screen.findByTestId('codex-connected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledWith('codex');
  });

  it('offers browser permission as a recovery when the browser blocks the Local Agent tab', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      return String(input).endsWith('/bridge-health')
        ? Response.json({ ok: true, bridge: 'proto-local' })
        : Response.json({ ok: true, agents: [{ id: 'codex', available: true, authStatus: 'ok' }] });
    });
    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Connect local agent' }));
    const fallback = await screen.findByRole('button', { name: 'Use browser access' });
    expect(fetchSpy).not.toHaveBeenCalled();
    fireEvent.click(fallback);
    expect(await screen.findByTestId('codex-connected')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://127.0.0.1:29576/api/workbench/bridge-health',
      expect.objectContaining({ targetAddressSpace: 'loopback' }),
    );
  });

  it('closes an unapproved companion tab when the user leaves onboarding', async () => {
    const { companion } = mockCompanionWindow(vi.fn());
    vi.spyOn(window, 'open').mockReturnValue(companion as unknown as Window);
    const { unmount } = render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Connect local agent' }));
    expect(companion.closed).toBe(false);
    unmount();
    expect(companion.close).toHaveBeenCalledOnce();
  });

  it('guides users to update when an older local agent returns 404 and reconnects via companion after upgrading', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'granted' }) } });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      if (String(input).endsWith('/bridge-health')) return Response.json({ ok: true, bridge: 'proto-local' });
      return new Response('Cannot GET /api/workbench/bridge-agents', { status: 404 });
    });
    const { companion, ready } = mockCompanionWindow((path, _body, port) => {
      expect(path).toBe('/api/workbench/bridge-agents');
      const payload = new TextEncoder().encode(JSON.stringify({
        ok: true,
        agents: [{ id: 'codex', available: true, authStatus: 'ok' }],
      }));
      port.postMessage({ type: 'response', status: 200 });
      port.postMessage({ type: 'chunk', bytes: payload }, [payload.buffer]);
      port.postMessage({ type: 'end' });
    });
    vi.spyOn(window, 'open').mockImplementation(() => {
      queueMicrotask(ready);
      return companion as unknown as Window;
    });

    const onContinue = vi.fn();
    render(<LocalAiOnboarding cloudMode onContinue={onContinue} onBack={vi.fn()} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('install or update the agent');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Copy terminal command' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Connect local agent' }));
    expect(await screen.findByTestId('codex-connected')).toHaveTextContent('Connected');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledWith('codex');
  });

  it('opens the setup command details when clipboard copy fails', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Copy terminal command' })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Copy terminal command' }));
    expect(await screen.findByText('Select and copy the command manually.')).toBeInTheDocument();
  });
});
