// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectsFolderActions } from '../../src/components/EntryShell';
import { I18nProvider } from '../../src/i18n';

const originalFetch = globalThis.fetch;

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
});

describe('ProjectsFolderActions', () => {
  it('adds a folder as a project location, scans including built-in, and refreshes projects', async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const json = (data: unknown) =>
        new Response(JSON.stringify(data), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      if (url === '/api/dialog/open-folder' && method === 'POST') {
        return json({ path: '/Users/me/Documents/Proto Projects' });
      }
      if (url === '/api/project-locations' && method === 'GET') {
        return json({
          locations: [
            { id: 'default', name: 'OpenDesign projects', path: '/tmp/od/projects', builtIn: true },
          ],
        });
      }
      if (url === '/api/project-locations' && method === 'PUT') {
        return json({
          locations: [
            { id: 'default', name: 'OpenDesign projects', path: '/tmp/od/projects', builtIn: true },
            { id: 'loc_x', name: 'Proto Projects', path: '/Users/me/Documents/Proto Projects' },
          ],
        });
      }
      if (url === '/api/project-locations/scan' && method === 'POST') {
        return json({ scanned: 1, imported: [{ id: 'p1' }], existing: [], skipped: [] });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const onProjectsRefresh = vi.fn();
    render(
      <I18nProvider>
        <ProjectsFolderActions onProjectsRefresh={onProjectsRefresh} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /add folder/i }));

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toMatch(/1 imported/i);
    });
    const put = calls.find((c) => c.url === '/api/project-locations' && c.method === 'PUT');
    expect(put?.body).toEqual({
      locations: [{ path: '/Users/me/Documents/Proto Projects' }],
    });
    const scan = calls.find((c) => c.url === '/api/project-locations/scan');
    expect(scan?.body).toEqual({ includeBuiltIn: true, refreshExisting: true });
    expect(onProjectsRefresh).toHaveBeenCalled();
  });
});
