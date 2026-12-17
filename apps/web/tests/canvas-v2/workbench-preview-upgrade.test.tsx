// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const registryApi = vi.hoisted(() => ({
  fetchSkills: vi.fn(),
  importGitHubDesignSystem: vi.fn(),
  importLocalDesignSystem: vi.fn(),
  importSkill: vi.fn(),
}));
vi.mock('../../src/providers/registry', () => registryApi);

import { AgentComposer } from '../../app/_workbench/agent-composer';
import { FEATURED_CONNECTORS, McpConnectorsPanel } from '../../app/_workbench/mcp-connectors-panel';
import { InspectBar, PreviewModes } from '../../app/_workbench/preview-modes';
import { PreviewRouteMenu } from '../../app/_workbench/preview-route-menu';
import { ResourceDialog } from '../../app/_workbench/resource-dialog';

beforeEach(() => {
  vi.clearAllMocks();
  registryApi.fetchSkills.mockResolvedValue([]);
  registryApi.importGitHubDesignSystem.mockResolvedValue({
    designSystem: { id: 'ds-gh', title: 'GitHub DS' },
  });
  registryApi.importLocalDesignSystem.mockResolvedValue({
    designSystem: { id: 'ds-npm', title: 'NPM DS' },
  });
  registryApi.importSkill.mockResolvedValue({
    skill: { id: 'skill-1', name: 'design-review' },
  });

  if (typeof HTMLDialogElement !== 'undefined') {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
  }
});

afterEach(() => cleanup());

describe('PreviewModes & InspectBar', () => {
  it('renders Interact, Inspect, Edit, Annotation modes without using Comment wording', () => {
    const onChange = vi.fn();
    render(<PreviewModes current="Interact" count={3} onChange={onChange} />);

    expect(screen.getByRole('button', { name: 'Interact' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Inspect' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Annotation' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /comment/i })).not.toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Annotation' }));
    expect(onChange).toHaveBeenCalledWith('Annotation');
  });

  it('supports adding an inspected element to prompt, switching to Edit, or dismissing with Escape', () => {
    const onAdd = vi.fn();
    const onEdit = vi.fn();
    const onDismiss = vi.fn();
    render(<InspectBar tag="button" x={120} y={80} onAdd={onAdd} onEdit={onEdit} onDismiss={onDismiss} />);

    expect(screen.getByText('button')).toBeInTheDocument();
    const input = screen.getByRole('textbox', { name: 'Ask for a change' });
    fireEvent.change(input, { target: { value: 'Make it rounded' } });
    fireEvent.submit(input.closest('form')!);
    expect(onAdd).toHaveBeenCalledWith('Make it rounded');

    fireEvent.click(screen.getByRole('button', { name: 'Edit visually' }));
    expect(onEdit).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('PreviewRouteMenu', () => {
  it('renders route search and list/grid layout controls', () => {
    const onChange = vi.fn();
    render(
      <PreviewRouteMenu
        current="index.html"
        start="index.html"
        screens={['index.html', 'trail.html']}
        onChange={onChange}
        label={(key) => (key === 'index.html' ? 'Overview' : 'Trail Detail')}
        files={{ 'index.html': '<h1>Overview</h1>', 'trail.html': '<h1>Trail</h1>' }}
        renderFrame={(key) => `<html><body>${key}</body></html>`}
        fileForScreen={(key) => key}
      />,
    );

    expect(screen.getByRole('button', { name: 'Preview route' })).toHaveTextContent('Overview');
    expect(screen.getByRole('searchbox', { name: 'Search screens', hidden: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grid view', hidden: true })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'List view', hidden: true })).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('ResourceDialog', () => {
  it('imports a public npm design system via the npm tab', async () => {
    const onImported = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <ResourceDialog kind="design" canLink onClose={onClose} onImported={onImported} onSkill={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'npm' }));
    fireEvent.change(screen.getByLabelText('Public npm package'), { target: { value: '@acme/tokens@1.2.0' } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Acme Tokens' } });
    fireEvent.click(screen.getByRole('button', { name: 'Import and link' }));

    await waitFor(() =>
      expect(registryApi.importLocalDesignSystem).toHaveBeenCalledWith({
        source: 'npm',
        name: 'Acme Tokens',
        packageSpec: '@acme/tokens@1.2.0',
      }, expect.objectContaining({ signal: expect.anything(), onProgress: expect.any(Function) })),
    );
    await waitFor(() => expect(onImported).toHaveBeenCalledWith({ id: 'ds-npm', title: 'NPM DS' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('imports a skill from pasted SKILL.md frontmatter', async () => {
    const onSkill = vi.fn();
    const onClose = vi.fn();
    render(
      <ResourceDialog kind="skill" canLink onClose={onClose} onImported={vi.fn()} onSkill={onSkill} />,
    );

    fireEvent.change(screen.getByLabelText('SKILL.md'), {
      target: { value: '---\nname: design-review\ndescription: Audit UI craft\n---\n\nCheck spacing and contrast.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add skill' }));

    await waitFor(() =>
      expect(registryApi.importSkill).toHaveBeenCalledWith({
        name: 'design-review',
        description: 'Audit UI craft',
        body: 'Check spacing and contrast.',
      }),
    );
    await waitFor(() => expect(onSkill).toHaveBeenCalledWith('design-review'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('AgentComposer toolbar layout', () => {
  it('keeps Add file on the left and model picker, voice input, and send on the right without Select/Edit/Suggestion clutter', () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    render(
      <AgentComposer
        inputRef={inputRef}
        value=""
        onChange={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(true)}
        mentions={[]}
        onRemoveMention={vi.fn()}
        context={[]}
        onRemoveContext={vi.fn()}
        readOnly={false}
        ready
        runState="idle"
        onStop={vi.fn()}
        agents={[]}
        choice={{ agentId: 'codex', modelId: '', reasoning: '', serviceTier: '' }}
        onChoiceChange={vi.fn()}
        renderConnection={() => null}
      />,
    );

    expect(screen.getByRole('button', { name: 'Add file' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Choose model:/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start voice input' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Select elements/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Annotate UI/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Suggestion')).not.toBeInTheDocument();
  });
});

describe('McpConnectorsPanel', () => {
  it('lists Granola, Notion, Linear, Jira, and Mobbin with official remote HTTP endpoints and omits Miro/Add Custom', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ servers: [], templates: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    try {
      render(<McpConnectorsPanel />);
      for (const connector of FEATURED_CONNECTORS) {
        expect(await screen.findByText(connector.label)).toBeInTheDocument();
        expect(connector.url).toMatch(/^https:\/\//);
      }
      expect(screen.queryByRole('button', { name: 'Add Custom' })).not.toBeInTheDocument();
      expect(screen.queryByText('Miro')).not.toBeInTheDocument();
      expect(FEATURED_CONNECTORS.map((c) => c.id)).toEqual(['granola', 'notion', 'linear', 'jira', 'mobbin']);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
