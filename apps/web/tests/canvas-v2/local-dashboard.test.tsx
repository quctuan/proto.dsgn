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
const registryApi = vi.hoisted(() => ({
  fetchProjectFiles: vi.fn(),
  fetchProjectFileText: vi.fn(),
  writeProjectTextFile: vi.fn(),
}));
vi.mock('../../src/providers/registry', () => ({
  ...registryApi,
  projectFileUrl: (id: string, name: string) => `/api/projects/${id}/files/${name}`,
}));
vi.mock('../../app/_workbench/new-local-project', () => ({
  NewLocalProject: ({ onBack }: { onBack: (created: boolean) => void }) => (
    <main aria-label="New project">
      <h1>What do you want to build?</h1>
      <button type="button" onClick={() => onBack(true)}>creation-back</button>
    </main>
  ),
}));
vi.mock('../../app/_workbench/share-preview', () => ({
  SharePreview: ({ project }: { project: string }) => (
    <div data-testid="share-dialog" data-project={project} role="dialog" aria-label="Share" />
  ),
}));
vi.mock('../../app/_workbench/project-cover', () => ({
  captureCoverFromFiles: vi.fn(async () => 'data:image/jpeg;base64,fake-cover'),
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
  projectsApi.createProject.mockResolvedValue({ project: { ...SAMPLE, id: 'atlas-real', name: 'Atlas Field Guide' } });
  registryApi.fetchProjectFiles.mockResolvedValue([
    { name: 'index.html', path: 'index.html', kind: 'html', size: 12, mtime: 1, mime: 'text/html' },
  ]);
  registryApi.fetchProjectFileText.mockResolvedValue('<h1>Checkout</h1>');
  registryApi.writeProjectTextFile.mockResolvedValue({ name: 'index.html' });
});

afterEach(() => cleanup());

class ImmediateIntersectionObserver {
  constructor(private callback: IntersectionObserverCallback) {}
  observe(target: Element) {
    this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
  root = null;
  rootMargin = '';
  thresholds = [];
}

describe('LocalDashboard project context menu', () => {
  it('New project opens the agent creation page, not an inline name form', async () => {
    render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
    await screen.findByRole('link', { name: 'Checkout flow' });

    fireEvent.click(screen.getByRole('button', { name: /New project/ }));
    expect(await screen.findByRole('heading', { name: 'What do you want to build?' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Project name')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'creation-back' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Projects' })).toBeInTheDocument());
  });

  it('shows a screenshot thumbnail captured from the project files, not the fallback icon', async () => {
    vi.stubGlobal('IntersectionObserver', ImmediateIntersectionObserver);
    try {
      const { container } = render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
      await screen.findByRole('link', { name: 'Checkout flow' });
      await waitFor(() => {
        const img = container.querySelector('img[src="data:image/jpeg;base64,fake-cover"]');
        expect(img).not.toBeNull();
        expect(img).toHaveAttribute('src', 'data:image/jpeg;base64,fake-cover');
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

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

  it('right-clicking the Atlas sample offers the full project menu, not only Open', async () => {
    render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
    const card = await screen.findByRole('link', { name: 'Atlas Field Guide' });

    fireEvent.contextMenu(card);
    await waitFor(() => expect(screen.getByRole('menu')).toBeInTheDocument());
    expect(screen.getByRole('menuitem', { name: 'Open' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Copy link' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Share' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Move to trash' })).toBeInTheDocument();
  });

  it('Move to trash on the Atlas sample materializes it once, trashes it, and hides the fixture card', async () => {
    let materialized = false;
    projectsApi.listProjects.mockImplementation(async (options?: { trash?: boolean }) => {
      if (options?.trash) return materialized ? [{ ...SAMPLE, id: 'atlas-real', name: 'Atlas Field Guide', trashedAt: Date.now() }] : [];
      return materialized ? [{ ...SAMPLE, id: 'atlas-real', name: 'Atlas Field Guide' }] : [{ ...SAMPLE }];
    });
    projectsApi.createProject.mockImplementation(async () => {
      materialized = true;
      return { project: { ...SAMPLE, id: 'atlas-real', name: 'Atlas Field Guide' } };
    });
    projectsApi.trashProject.mockImplementation(async () => {
      // The real project leaves the active list; the dashboard must hide the
      // fixture from its own state without waiting for a Trash load.
      projectsApi.listProjects.mockImplementation(async (options?: { trash?: boolean }) =>
        options?.trash
          ? [{ ...SAMPLE, id: 'atlas-real', name: 'Atlas Field Guide', trashedAt: Date.now() }]
          : [],
      );
      return { ...SAMPLE, id: 'atlas-real', trashedAt: Date.now() };
    });
    render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
    const card = await screen.findByRole('link', { name: 'Atlas Field Guide' });
    fireEvent.contextMenu(card);
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Move to trash' })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to trash' }));
    await waitFor(() => expect(projectsApi.trashProject).toHaveBeenCalledWith('atlas-real'));
    expect(projectsApi.createProject).toHaveBeenCalledTimes(1);
    expect(registryApi.writeProjectTextFile).toHaveBeenCalledWith('atlas-real', 'index.html', expect.any(String));
    // The fixture card is gone (marked stored) so a second click can't spawn
    // another real copy; the materialized row now lives only in Trash.
    await waitFor(() => expect(screen.queryAllByRole('link', { name: 'Atlas Field Guide' })).toHaveLength(0));
    expect(window.localStorage.getItem('proto.dsgn:atlas-real-project')).toBe('atlas-real');
  });

  it('Share on a real project opens the share dialog with its files', async () => {
    render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
    const card = await screen.findByRole('link', { name: 'Checkout flow' });
    fireEvent.contextMenu(card);
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Share' })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }));
    await waitFor(() => expect(screen.getByTestId('share-dialog')).toHaveAttribute('data-project', 'proj-1'));
  });

  it('Move to trash calls trashProject, shows a compact toast, and auto-dismisses it', async () => {
    render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
    const card = await screen.findByRole('link', { name: 'Checkout flow' });
    fireEvent.contextMenu(card);
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Move to trash' })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to trash' }));
    await waitFor(() => expect(projectsApi.trashProject).toHaveBeenCalledWith('proj-1'));
    expect(await screen.findByRole('status')).toHaveTextContent('Project moved to trash.');
    await waitFor(() => expect(screen.queryByText('Project moved to trash.')).not.toBeInTheDocument(), { timeout: 4500 });
  });

  it('sidebar keeps only Projects and Trash (no Recents tab) and switches backdrop/mascot to rose tone in Trash', async () => {
    const { container } = render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
    await screen.findByRole('link', { name: 'Checkout flow' });

    expect(screen.queryByRole('button', { name: 'Recents' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Projects' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trash' })).toBeInTheDocument();

    const backdrop = () => container.querySelector('canvas[data-predictive-arc]')?.parentElement;
    const mascot = () => container.querySelector('[data-projects-mascot]');
    const eyeTracker = () => container.querySelector('[data-placement="bottom-center"]');

    expect(backdrop()).toBeInTheDocument();
    expect(backdrop()).not.toHaveAttribute('data-tone', 'danger');
    expect(mascot()).not.toHaveAttribute('data-tone', 'danger');
    expect(eyeTracker()).not.toHaveAttribute('data-tone', 'danger');
    expect(screen.getByRole('button', { name: 'Say hello to Proto' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Trash' }));
    expect(backdrop()).toHaveAttribute('data-tone', 'danger');
    expect(mascot()).toHaveAttribute('data-tone', 'danger');
    expect(eyeTracker()).toHaveAttribute('data-tone', 'danger');
  });

  it('shows illustrated empty states for Projects and Trash when no items exist', async () => {
    window.localStorage.setItem('proto.dsgn:atlas-real-project', 'atlas-real');
    projectsApi.listProjects.mockImplementation(async () => []);
    try {
      const { container } = render(<LocalDashboard onOpenAiAccounts={vi.fn()} />);
      await screen.findByText('No projects yet.');
      const projectsEmpty = container.querySelector('[data-empty-variant="projects"]');
      expect(projectsEmpty).not.toBeNull();
      expect(projectsEmpty).toHaveTextContent('No projects yet.');
      expect(projectsEmpty?.querySelector('svg')).not.toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Trash' }));
      await waitFor(() => {
        const trashEmpty = container.querySelector('[data-empty-variant="trash"]');
        expect(trashEmpty).not.toBeNull();
        expect(trashEmpty).toHaveTextContent('Trash is empty.');
        expect(trashEmpty?.querySelector('svg')).not.toBeNull();
      });
    } finally {
      window.localStorage.removeItem('proto.dsgn:atlas-real-project');
    }
  });
});
