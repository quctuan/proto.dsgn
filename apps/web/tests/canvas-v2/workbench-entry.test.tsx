// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';

vi.mock('../../src/runtime/workbench-cloud', () => ({
  cloudWorkbenchEnabled: false,
}));

vi.mock('../../app/_workbench/local-ai-onboarding', () => ({
  LOCAL_AI_ONBOARDED_KEY: 'proto.dsgn:local-ai-onboarded',
  LocalAiOnboarding: ({ onContinue }: { onContinue: (agent: string | null) => void }) => (
    <div>
      <h1>Use your own AI</h1>
      <button type="button" onClick={() => onContinue('codex')}>Continue</button>
    </div>
  ),
}));

vi.mock('../../app/_workbench/local-dashboard', () => ({
  LocalDashboard: () => <div>Local Dashboard View</div>,
}));

vi.mock('../../app/_workbench/project-entry', () => ({
  ProjectWorkbenchEntry: ({ id }: { id: string }) => <div>Project Detail: {id}</div>,
}));

vi.mock('../../app/_workbench/workbench', () => ({
  Workbench: () => <div>Demo Workbench</div>,
}));

import { WorkbenchEntry } from '../../app/_workbench/entry';

describe('WorkbenchEntry onboarding persistence across popstate navigation', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('does not reopen Use your own AI when navigating to a project after finishing onboarding', async () => {
    render(<WorkbenchEntry />);

    expect(await screen.findByText('Use your own AI')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Local Dashboard View')).toBeTruthy();

    act(() => {
      window.history.pushState(null, '', '/?project=proj-123');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(await screen.findByText('Project Detail: proj-123')).toBeTruthy();
    expect(screen.queryByText('Use your own AI')).toBeNull();
  });
});
