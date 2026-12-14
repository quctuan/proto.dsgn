// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WORKBENCH_LOCAL_PROTOCOL } from '@open-design/contracts';
import { LocalAiOnboarding } from '../../app/_workbench/local-ai-onboarding';
import { disconnectLocalCompanion } from '../../src/runtime/local-ai-companion';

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

function reply(port: MessagePort, body: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  port.postMessage({ type: 'response', status: 200 });
  port.postMessage({ type: 'chunk', bytes }, [bytes.buffer]);
  port.postMessage({ type: 'end' });
}

const authUrl = 'https://auth.openai.com/oauth/authorize?test=1';
const signedIn = { state: 'connected', email: 'test@example.com', plan: 'team' };
const agentsResponse = (state: 'ok' | 'missing' | 'unavailable') => ({
  ok: true, subscriptionSetup: true,
  agents: [{ id: 'codex', available: state !== 'unavailable', authStatus: state === 'ok' ? 'ok' : 'missing' }],
});

beforeEach(() => {
  sessionStorage.clear();
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    } },
  });
});

afterEach(() => {
  cleanup();
  disconnectLocalCompanion();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Local AI subscriptions', () => {
  it('offers the projects folder picker above the agents on first run and makes it the default location', async () => {
    const teamPath = '/home/u/proto-team-projects/Proto Projects';
    const appConfigBodies: Array<Record<string, unknown>> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/dialog/open-folder') && init?.method === 'POST') {
        return Response.json({ path: teamPath });
      }
      if (url.endsWith('/api/project-locations') && init?.method === 'PUT') {
        return Response.json({
          locations: [
            { id: 'default', name: 'OpenDesign projects', path: '/data/projects', builtIn: true },
            { id: 'loc_docs', name: 'Proto Projects', path: '/home/u/Documents/Proto Projects' },
            { id: 'loc_team_1', name: 'Proto Projects', path: teamPath },
          ],
        });
      }
      if (url.endsWith('/api/project-locations') && !init?.method) {
        return Response.json({
          locations: [
            { id: 'default', name: 'OpenDesign projects', path: '/data/projects', builtIn: true },
            { id: 'loc_docs', name: 'Proto Projects', path: '/home/u/Documents/Proto Projects' },
          ],
        });
      }
      if (url.endsWith('/api/app-config') && init?.method === 'PUT') {
        appConfigBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return Response.json({ config: {} });
      }
      if (url.endsWith('/api/project-locations/scan')) {
        return Response.json({ scanned: 1, imported: [], existing: [], skipped: [] });
      }
      throw new TypeError('Browser access unavailable');
    });
    render(<LocalAiOnboarding onContinue={vi.fn()} onBack={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /Choose folder/i }));
    expect(await screen.findByTestId('onboarding-folder-saved')).toHaveTextContent(teamPath);
    expect(appConfigBodies).toContainEqual(
      expect.objectContaining({ defaultProjectLocationId: 'loc_team_1' }),
    );
  });

  it('always shows the projects folder card with the current default folder and a way to change it', async () => {
    const teamPath = '/home/u/proto-team-projects/Proto Projects';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/app-config')) {
        return Response.json({ config: { defaultProjectLocationId: 'loc_team_1' } });
      }
      if (url.endsWith('/api/project-locations')) {
        return Response.json({
          locations: [
            { id: 'default', name: 'OpenDesign projects', path: '/data/projects', builtIn: true },
            { id: 'loc_team_1', name: 'Proto Projects', path: teamPath },
          ],
        });
      }
      throw new TypeError('Browser access unavailable');
    });
    render(<LocalAiOnboarding onContinue={vi.fn()} onBack={vi.fn()} />);

    expect(await screen.findByTestId('onboarding-folder-saved')).toHaveTextContent(teamPath);
    expect(screen.getByRole('button', { name: /Change folder/i })).toBeVisible();
  });

  it('starts from the provider row and keeps local setup out of the onboarding page', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Browser access unavailable'));
    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Use your own AI' })).toBeVisible();
    expect(screen.getByTestId('onboarding-showcase-frame')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'AI account providers' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(screen.queryByText('Set up Proto Local Agent on macOS')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sign in to ChatGPT' }));
    expect(screen.getByRole('dialog', { name: 'Sign in with ChatGPT Subscription' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open Proto Local Agent' })).toHaveAttribute('href', 'proto-local-agent://open/codex');
  });

  it('downloads the selected agent with consent, completes provider OAuth, and continues with that subscription', async () => {
    let connected = false;
    let installed = false;
    let finishInstall!: (value: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
      if (String(input).endsWith('/bridge-agents')) return Response.json(agentsResponse(connected ? 'ok' : installed ? 'missing' : 'unavailable'));
      const action = JSON.parse(String(options?.body)).action;
      if (action === 'install') return new Promise(resolve => { finishInstall = resolve; });
      if (action === 'start') return Response.json({ state: 'signing-in', url: authUrl });
      return Response.json(connected ? signedIn : { state: installed ? 'signed-out' : 'missing' });
    });
    const continueWith = vi.fn();
    render(<LocalAiOnboarding initialProvider="codex" onContinue={continueWith} onBack={vi.fn()} />);
    const signIn = await screen.findByRole('button', { name: 'Sign in with ChatGPT Subscription' });
    expect(fetchSpy.mock.calls.some(([, options]) => options?.body === '{"action":"install"}')).toBe(false);
    fireEvent.click(signIn);
    expect(await screen.findByRole('progressbar', { name: 'Downloading agent' })).toBeVisible();
    installed = true;
    finishInstall(Response.json({ state: 'signed-out' }));
    expect(await screen.findByRole('link', { name: 'Open ChatGPT sign-in' })).toHaveAttribute('href', authUrl);

    connected = true;
    fireEvent.click(screen.getByRole('button', { name: 'Check sign-in' }));
    expect(await screen.findByText('Signed in as test@example.com')).toBeVisible();
    expect(screen.getByText('ChatGPT Team plan')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('button', { name: 'Manage ChatGPT' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(continueWith).toHaveBeenCalledWith('codex');
  });

  it('lets a desktop user pick a default among ready providers and inspect another without changing it', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      if (String(input).endsWith('/bridge-agents')) return Response.json({
        ...agentsResponse('ok'),
        agents: [...agentsResponse('ok').agents, { id: 'claude', available: true, authStatus: 'ok' }],
      });
      return Response.json(signedIn);
    });
    const onContinue = vi.fn();
    render(<LocalAiOnboarding profile={{ userId: 'proto-user', label: 'Proto User' }} preferredAgent="claude"
      onContinue={onContinue} onBack={vi.fn()} />);

    expect(await screen.findByRole('button', { name: 'Claude default agent' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'ChatGPT default agent' }));
    expect(screen.getByRole('button', { name: 'ChatGPT default agent' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Manage Claude' }));
    await screen.findByText('Signed in as test@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledWith('codex');
  });

  it('approves the companion, recovers from a closed tab, and keeps Continue gated', async () => {
    const first = mockCompanionWindow((path, body, port) => {
      reply(port, path.endsWith('/bridge-agents') ? agentsResponse('ok') : signedIn);
      if (path.endsWith('-login')) expect(JSON.parse(body!).action).toBe('status');
    });
    const second = mockCompanionWindow((path, _body, port) => {
      reply(port, path.endsWith('/bridge-agents') ? agentsResponse('ok') : signedIn);
    });
    vi.spyOn(window, 'open')
      .mockImplementationOnce(() => { queueMicrotask(first.ready); return first.companion as unknown as Window; })
      .mockImplementationOnce(() => { queueMicrotask(second.ready); return second.companion as unknown as Window; });
    const continueWith = vi.fn();
    render(<LocalAiOnboarding cloudMode onContinue={continueWith} onBack={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign in to ChatGPT' }));
    fireEvent.click(screen.getByRole('button', { name: 'Connect in browser tab' }));
    expect(await screen.findByText('Signed in as test@example.com')).toBeVisible();
    first.disconnected();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled());

    fireEvent.click(screen.getByRole('button', { name: 'Connect in browser tab' }));
    expect(await screen.findByText('Signed in as test@example.com')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(continueWith).toHaveBeenCalledWith('codex');
  });

  it('keeps direct browser access available when the approval tab is blocked', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      if (String(input).endsWith('/bridge-health')) return Response.json({ ok: true, bridge: 'proto-local' });
      if (String(input).endsWith('/bridge-agents')) return Response.json(agentsResponse('ok'));
      return Response.json(signedIn);
    });
    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to ChatGPT' }));
    fireEvent.click(screen.getByRole('button', { name: 'Connect in browser tab' }));
    const fallback = await screen.findByRole('button', { name: 'Use browser access' });
    // No Local Agent (bridge) fetch yet — the app-config/project-locations
    // reads that show the current projects folder are unrelated.
    expect(
      fetchSpy.mock.calls.filter(([input]) => String(input).includes('bridge')),
    ).toEqual([]);
    fireEvent.click(fallback);
    expect(await screen.findByText('Signed in as test@example.com')).toBeVisible();
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://127.0.0.1:29576/api/workbench/bridge-health',
      expect.objectContaining({ targetAddressSpace: 'loopback' }),
    );
  });

  it('closes an unapproved tab if the user cancels the provider dialog', async () => {
    const { companion } = mockCompanionWindow(vi.fn());
    vi.spyOn(window, 'open').mockReturnValue(companion as unknown as Window);
    render(<LocalAiOnboarding cloudMode onContinue={vi.fn()} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to ChatGPT' }));
    fireEvent.click(screen.getByRole('button', { name: 'Connect in browser tab' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(companion.close).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Sign in to ChatGPT' })).toHaveFocus();
  });
});
