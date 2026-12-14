// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectLocationsSection } from '../../src/components/ProjectLocationsSection';
import { I18nProvider } from '../../src/i18n';
import type { AppConfig } from '../../src/types';

const originalFetch = globalThis.fetch;

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
});

describe('ProjectLocationsSection', () => {
  it('triggers an on-demand rescan including built-in storage and refreshes projects', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/project-locations' && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            locations: [
              { id: 'default', name: 'OpenDesign projects', path: '/tmp/od/projects', builtIn: true },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/project-locations/scan' && init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({ includeBuiltIn: true });
        return new Response(
          JSON.stringify({
            scanned: 2,
            imported: [{ id: 'proj-copied', name: 'Copied Project' }],
            existing: ['proj-existing'],
            skipped: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const onProjectsRefresh = vi.fn();
    const setCfg = vi.fn();
    const cfg = {} as AppConfig;

    render(
      <I18nProvider>
        <ProjectLocationsSection
          cfg={cfg}
          setCfg={setCfg}
          onProjectsRefresh={onProjectsRefresh}
        />
      </I18nProvider>,
    );

    const rescanBtn = await screen.findByRole('button', { name: /rescan/i });
    await waitFor(() => expect((rescanBtn as HTMLButtonElement).disabled).toBe(false));

    fireEvent.click(rescanBtn);

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toMatch(/1 imported.*1 already registered/i);
    });
    expect(onProjectsRefresh).toHaveBeenCalledTimes(1);
  });
});
