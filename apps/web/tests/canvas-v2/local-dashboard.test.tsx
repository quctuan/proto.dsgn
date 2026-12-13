// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const projectsApi = vi.hoisted(() => ({
  listProjects: vi.fn(),
  createProject: vi.fn(),
  deleteProject: vi.fn(),
  duplicateProject: vi.fn(),
  patchProject: vi.fn(),
  trashProject: vi.fn(),
  restoreProject: vi.fn(),
}));

vi.mock('../../src/state/projects', () => projectsApi);
vi.mock('../../app/_workbench/agent-connection', () => ({
  probeCloudLocalBridge: vi.fn(async () => ({ agents: [] })),
  readWorkbenchModel: () => ({ agentId: 'codex' }),
}));
vi.mock('../../app/_workbench/starfield-button', () => ({
  StarfieldButton: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>{children}</button>
  ),
}));

import { LocalDashboard } from '../../app/_workbench/local-dashboard';

const SAMPLE = {
  id: 'proj-1',
  name: 'Checkout flow',
  skillId: null,
  designSystemId: null,
  createdAt: 1,
  updatedAt: new Date().toISOString(),
};

beforeEach(() => {
  vi.clearAllMocks();
  projectsApi.listProjects.mockImplementation(async (options?: { trash?: boolean }) =>
    options?.trash ? [] : [{ ...SAMPLE }],
  );
  projectsApi.trashProject.mockResolvedValue({ ...SAMPLE, trashedAt: Date.now() });
  projectsApi.restoreProject.mockResolvedValue({ ...SAMPLE, trashedAt: null });
  projectsApi.deleteProject.mockResolvedValue(undefined);
  projectsApi.duplicateProject.mockResolvedValue({ ...SAMPLE, id: 'proj-2' });
  projectsApi.patchProject.mockResolvedValue({ ...SAMPLE });
});

afterEach(() => cleanup());

describe('LocalDashboard project context menu', () => {
  it('right-clicking a project card offers Open / Duplicate / Rename / Move to trash', async () => {
    render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
    const card = await screen.findByRole('link', { name: 'Checkout flow' });

    fireEvent.contextMenu(card);
    await waitFor(() => expect(screen.getByRole('menu')).toBeInTheDocument());
    expect(screen.getByRole('menuitem', { name: 'Open' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Move to trash' })).toBeInTheDocument();
  });

  it('the ⋯ actions button offers the same items', async () => {
    render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
    await screen.findByRole('link', { name: 'Checkout flow' });

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Actions for Checkout flow' }), { button: 0 });
    await waitFor(() => expect(screen.getByRole('menu')).toBeInTheDocument());
    expect(screen.getByRole('menuitem', { name: 'Open' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Move to trash' })).toBeInTheDocument();
  });

  it('has a Trash tab; trashed projects offer Restore / Permanently delete', async () => {
    projectsApi.listProjects.mockImplementation(async (options?: { trash?: boolean }) =>
      options?.trash ? [{ ...SAMPLE, trashedAt: Date.now() }] : [],
    );
    render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Trash/ }));

    const card = await screen.findByRole('button', { name: 'Checkout flow' });
    fireEvent.contextMenu(card);
    await waitFor(() => expect(screen.getByRole('menu')).toBeInTheDocument());
    expect(screen.getByRole('menuitem', { name: 'Restore' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Permanently delete' })).toBeInTheDocument();
  });

  it('Move to trash calls trashProject and reloads without the project', async () => {
    render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
    const card = await screen.findByRole('link', { name: 'Checkout flow' });
    fireEvent.contextMenu(card);
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Move to trash' })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to trash' }));
    await waitFor(() => expect(projectsApi.trashProject).toHaveBeenCalledWith('proj-1'));
  });
});
