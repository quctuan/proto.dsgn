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
  it('collapses and expands the Resources list via its header toggle button', async () => {
    render(<ProjectResources projectId="proj-1" />);
    expect(screen.getByText('Resources')).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Collapse resources' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /MCP connectors/ })).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Expand resources' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: /MCP connectors/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expand resources' }));
    expect(screen.getByRole('button', { name: /MCP connectors/ })).toBeInTheDocument();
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
