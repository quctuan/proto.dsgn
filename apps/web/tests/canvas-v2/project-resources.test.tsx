// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const registryApi = vi.hoisted(() => ({
  fetchDesignSystemsResult: vi.fn(),
  fetchSkills: vi.fn(),
  deleteDesignSystemDraft: vi.fn(),
  deleteSkill: vi.fn(),
  fetchDesignSystem: vi.fn(),
  fetchDesignSystemFiles: vi.fn(),
  fetchDesignSystemFile: vi.fn(),
  fetchSkill: vi.fn(),
  fetchSkillFiles: vi.fn(),
  importGitHubDesignSystem: vi.fn(),
  importLocalDesignSystem: vi.fn(),
  importSkill: vi.fn(),
}));
vi.mock('../../src/providers/registry', () => registryApi);
const projectsApi = vi.hoisted(() => ({ getProject: vi.fn(), patchProject: vi.fn() }));
vi.mock('../../src/state/projects', () => projectsApi);

import { ProjectResources } from '../../app/_workbench/project-resources';
import { loadDesignSystemAgentContext, loadSkillAgentContext } from '../../app/_workbench/agent-run';

const SYSTEMS = [
  { id: 'ds-aurora', title: 'Aurora', source: 'user' },
  { id: 'ds-moc-tra', title: 'Mộc Trà DS', source: 'user' },
];

const SKILLS = [
  { id: 'custom-vnpt', name: 'vnpt-ui', description: 'VNPT UI rules', source: 'user' },
  { id: 'motion-design', name: 'motion-design', description: 'Built-in motion', source: 'built-in' },
];

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom does not implement HTMLDialogElement.prototype.showModal/close by default.
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
  registryApi.fetchDesignSystemsResult.mockResolvedValue({ ok: true, designSystems: SYSTEMS });
  registryApi.fetchSkills.mockResolvedValue(SKILLS);
  registryApi.deleteDesignSystemDraft.mockResolvedValue(true);
  registryApi.deleteSkill.mockResolvedValue({ ok: true });
  projectsApi.getProject.mockResolvedValue({ id: 'proj-1', designSystemId: null });
  projectsApi.patchProject.mockResolvedValue({ id: 'proj-1', designSystemId: 'ds-aurora' });
});

afterEach(() => cleanup());

describe('ProjectResources (Design Systems & Skills management)', () => {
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
    const aurora = await screen.findByRole('button', { name: 'Aurora' });
    expect(screen.getByRole('button', { name: 'Mộc Trà DS' })).toBeInTheDocument();

    fireEvent.click(aurora);
    await waitFor(() => expect(projectsApi.patchProject).toHaveBeenCalledWith('proj-1', { designSystemId: 'ds-aurora' }));
    await waitFor(() => expect(screen.getByText('Linked')).toBeInTheDocument());
    expect(screen.getAllByText('Aurora').length).toBeGreaterThan(0);
  });

  it('shows the already-linked design system and notifies onLink on mount', async () => {
    const onLink = vi.fn();
    projectsApi.getProject.mockResolvedValue({ id: 'proj-1', designSystemId: 'ds-moc-tra' });
    render(<ProjectResources projectId="proj-1" onLink={onLink} />);
    await waitFor(() => expect(screen.getByText('Linked')).toBeInTheDocument());
    expect(onLink).toHaveBeenCalledWith('ds-moc-tra');
  });

  it('only renders delete icons on row hover or focus and allows deleting a user design system with confirmation', async () => {
    const onLink = vi.fn();
    projectsApi.getProject.mockResolvedValue({ id: 'proj-1', designSystemId: 'ds-aurora' });
    render(<ProjectResources projectId="proj-1" onLink={onLink} />);
    const auroraBtn = await screen.findByRole('button', { name: 'Aurora' });
    // Delete icons must NOT be rendered at rest.
    expect(screen.queryByRole('button', { name: 'Delete Aurora' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Mộc Trà DS' })).not.toBeInTheDocument();

    const auroraRow = auroraBtn.closest('li')!;
    fireEvent.mouseEnter(auroraRow);
    const deleteBtn = screen.getByRole('button', { name: 'Delete Aurora' });
    expect(screen.queryByRole('button', { name: 'Delete Mộc Trà DS' })).not.toBeInTheDocument();

    fireEvent.mouseLeave(auroraRow);
    expect(screen.queryByRole('button', { name: 'Delete Aurora' })).not.toBeInTheDocument();

    fireEvent.mouseEnter(auroraRow);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Aurora' }));

    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(registryApi.deleteDesignSystemDraft).toHaveBeenCalledWith('ds-aurora'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete Aurora' })).not.toBeInTheDocument());
    expect(onLink).toHaveBeenCalledWith(null);
  });

  it('shows delete on hover for default and custom skills, confirms before deleting, and removes the row', async () => {
    // A shipped system skill seeded into the user-skills root reports
    // source "user" but is still a default skill; every visible skill is
    // removable through the confirmation dialog.
    registryApi.fetchSkills.mockResolvedValue([
      ...SKILLS,
      { id: 'baseline-ui', name: 'baseline-ui', description: 'Seeded system skill', source: 'user' },
    ]);
    const onSelectSkill = vi.fn();
    render(<ProjectResources projectId="proj-1" activeSkillId="custom-vnpt" onSelectSkill={onSelectSkill} />);

    const customSkillBtn = await screen.findByRole('button', { name: 'vnpt-ui' });
    expect(customSkillBtn).toHaveAttribute('aria-pressed', 'true');
    // Hidden at rest for custom, built-in, and seeded default skills.
    expect(screen.queryByRole('button', { name: 'Delete vnpt-ui' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete motion-design' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete baseline-ui' })).not.toBeInTheDocument();

    // Built-in defaults reveal their delete icon on hover and hide it on leave.
    const builtInBtn = screen.getByRole('button', { name: 'motion-design' });
    const builtInRow = builtInBtn.closest('li')!;
    fireEvent.mouseEnter(builtInRow);
    expect(screen.getByRole('button', { name: 'Delete motion-design' })).toBeInTheDocument();
    fireEvent.mouseLeave(builtInRow);
    expect(screen.queryByRole('button', { name: 'Delete motion-design' })).not.toBeInTheDocument();

    // Seeded default skill: delete opens confirmation; Cancel keeps it.
    const seededBtn = screen.getByRole('button', { name: 'baseline-ui' });
    fireEvent.mouseEnter(seededBtn.closest('li')!);
    fireEvent.click(screen.getByRole('button', { name: 'Delete baseline-ui' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Delete skill?');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('baseline-ui');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(registryApi.deleteSkill).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'baseline-ui' })).toBeInTheDocument();

    // Custom skill: its delete icon also requires confirmation.
    fireEvent.mouseEnter(customSkillBtn.closest('li')!);
    expect(screen.getByRole('button', { name: 'Delete vnpt-ui' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete vnpt-ui' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Delete skill?');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(registryApi.deleteSkill).toHaveBeenCalledWith('custom-vnpt'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /vnpt-ui/ })).not.toBeInTheDocument());
    expect(onSelectSkill).toHaveBeenCalledWith(null);

    // Default skill can also be deleted once confirmed.
    fireEvent.mouseEnter(seededBtn.closest('li')!);
    fireEvent.click(screen.getByRole('button', { name: 'Delete baseline-ui' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(registryApi.deleteSkill).toHaveBeenCalledWith('baseline-ui'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'baseline-ui' })).not.toBeInTheDocument());
  });

  it('loads design system tokens, usage, and component snippets for the agent prompt', async () => {
    registryApi.fetchDesignSystem.mockResolvedValue({
      id: 'ds-vnpt',
      title: 'My VNPT',
      body: '# My VNPT Design System\nPrimary brand blue #0066CC.',
    });
    registryApi.fetchDesignSystemFiles.mockResolvedValue([
      { path: 'DS-CONTEXT.md' },
      { path: 'COMPONENTS.md' },
      { path: 'tokens.source.css' },
      { path: 'tailwind-v4.css' },
      { path: 'tokens.css' },
      { path: 'USAGE.md' },
      { path: 'components.html' },
      { path: 'assets.manifest.json' },
      { path: 'source/components/buttons.tsx' },
      { path: 'source-evidence/components/Button.tsx' },
    ]);
    registryApi.fetchDesignSystemFile.mockImplementation(async (_id: string, filePath: string) => ({
      path: filePath,
      content: filePath === 'assets.manifest.json'
        ? JSON.stringify({
          totalFiles: 3,
          byKind: { image: 2, font: 1 },
          assets: [
            { path: 'public/logo.svg', size: 2048, kind: 'image' },
            { path: 'public/gallery/hero.png', size: 1024, kind: 'image' },
          ],
        })
        : `content-of-${filePath}`,
    }));

    const context = await loadDesignSystemAgentContext('ds-vnpt');
    expect(context).toContain('Active Design System: My VNPT');
    expect(context).toContain('content-of-DS-CONTEXT.md');
    expect(context).toContain('content-of-COMPONENTS.md');
    expect(context).toContain('content-of-tokens.source.css');
    expect(context).toContain('content-of-tailwind-v4.css');
    expect(context).toContain('content-of-tokens.css');
    expect(context).toContain('content-of-USAGE.md');
    expect(context).toContain('content-of-components.html');
    expect(context).toContain('content-of-source/components/buttons.tsx');
    expect(context).toContain('content-of-source-evidence/components/Button.tsx');
    expect(context).toContain('Source system holds 3 asset files (2 image, 1 font)');
    expect(context).toContain('public/logo.svg');
  });

  it('loads active skill instructions and reference markdown files for the agent prompt', async () => {
    registryApi.fetchSkill.mockResolvedValue({
      id: 'custom-vnpt',
      name: 'vnpt-ui',
      body: 'Always use VNPT spacing scale and card hierarchy.',
    });
    registryApi.fetchSkillFiles.mockResolvedValue([
      { path: 'SKILL.md', kind: 'file', size: 120 },
      { path: 'patterns.md', kind: 'file', size: 42 },
    ]);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => 'Table density rules' })));
    try {
      const context = await loadSkillAgentContext('custom-vnpt');
      expect(context).toContain('Active Skill: vnpt-ui');
      expect(context).toContain('Always use VNPT spacing scale');
      expect(context).toContain('Table density rules');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it('syncs the GitHub branch into a new library and links only that version', async () => {
  const url = 'https://github.com/example/mobile.git';
  registryApi.fetchDesignSystemsResult.mockResolvedValueOnce({ ok: true, designSystems: [
    { id: 'mobile', title: 'Mobile', source: 'user', category: 'Imported',
      provenance: { githubUrls: [url], sourceNotes: 'stable' } },
  ] });
  registryApi.importGitHubDesignSystem.mockResolvedValueOnce({ designSystem: { id: 'mobile-v2', title: 'Mobile · v2' } });
  render(<ProjectResources projectId="proj-1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Sync Mobile from GitHub' }));
  expect(screen.getByDisplayValue(url)).toHaveAttribute('readonly');
  fireEvent.click(screen.getByRole('button', { name: 'Link new version' }));
  await waitFor(() => expect(projectsApi.patchProject).toHaveBeenCalledWith('proj-1', { designSystemId: 'mobile-v2' }));
  expect(registryApi.importGitHubDesignSystem).toHaveBeenCalledWith(
    { githubUrl: url, name: 'Mobile · v2', branch: 'stable' }, expect.anything(),
  );
  expect(registryApi.deleteDesignSystemDraft).not.toHaveBeenCalled();
});

it('keeps linked SwiftUI libraries in the normal design system picker', async () => {
  registryApi.fetchDesignSystemsResult.mockResolvedValueOnce({ok:true, designSystems:[
    {id:'user:vnpt', title:'My VNPT', source:'user', category:'Imported',
      provenance:{localCodeFiles:['Native/ProtoSandbox.xcodeproj/project.pbxproj']}},
    ...SYSTEMS,
  ]});
  render(<ProjectResources projectId="proj-1" />);
  expect(await screen.findByRole('button',{name:'My VNPT'})).toBeEnabled();
  expect(screen.queryByRole('button',{name:/Xcode|sandbox/i})).not.toBeInTheDocument();
});
