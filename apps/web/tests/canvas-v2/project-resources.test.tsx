// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const registryApi = vi.hoisted(() => ({ fetchDesignSystemsResult: vi.fn() }));
vi.mock('../../src/providers/registry', () => registryApi);
const projectsApi = vi.hoisted(() => ({ getProject: vi.fn(), patchProject: vi.fn() }));
vi.mock('../../src/state/projects', () => projectsApi);

import { ProjectResources } from '../../app/_workbench/project-resources';

const SYSTEMS = [
  { id: 'ds-aurora', title: 'Aurora' },
  { id: 'ds-moc-tra', title: 'Mộc Trà DS' },
];

beforeEach(() => {
  vi.clearAllMocks();
  registryApi.fetchDesignSystemsResult.mockResolvedValue({ ok: true, designSystems: SYSTEMS });
  projectsApi.getProject.mockResolvedValue({ id: 'proj-1', designSystemId: null });
  projectsApi.patchProject.mockResolvedValue({ id: 'proj-1', designSystemId: 'ds-aurora' });
});

afterEach(() => cleanup());

describe('ProjectResources (Magic Patterns-style linking area)', () => {
  it('shows the Resources heading, hint, and Add menu with Design System / GitHub / Connector / Skill', async () => {
    render(<ProjectResources projectId="proj-1" />);
    expect(screen.getByText('Resources')).toBeInTheDocument();
    expect(screen.getByText('Connect a resource to give the agent additional context.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add a resource' }));
    expect(screen.getByRole('menuitem', { name: /Design System/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /GitHub/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Connector/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Skill/ })).toBeInTheDocument();
  });

  it('lists registered design systems and links the picked one to the project', async () => {
    render(<ProjectResources projectId="proj-1" />);
    const aurora = await screen.findByRole('button', { name: /Aurora/ });
    expect(screen.getByRole('button', { name: /Mộc Trà DS/ })).toBeInTheDocument();

    fireEvent.click(aurora);
    await waitFor(() => expect(projectsApi.patchProject).toHaveBeenCalledWith('proj-1', { designSystemId: 'ds-aurora' }));
    await waitFor(() => expect(screen.getByText('Linked')).toBeInTheDocument());
    expect(screen.getAllByText('Aurora').length).toBeGreaterThan(0);
  });

  it('shows the already-linked design system from the project record', async () => {
    projectsApi.getProject.mockResolvedValue({ id: 'proj-1', designSystemId: 'ds-moc-tra' });
    render(<ProjectResources projectId="proj-1" />);
    await waitFor(() => expect(screen.getByText('Linked')).toBeInTheDocument());
    expect(screen.getAllByText('Mộc Trà DS').length).toBeGreaterThan(0);
  });
});
