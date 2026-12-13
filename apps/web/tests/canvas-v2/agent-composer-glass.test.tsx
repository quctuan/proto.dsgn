// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentComposer } from '../../app/_workbench/agent-composer';

vi.mock('../../app/_workbench/starfield-button', () => ({}));
vi.mock('glisse', () => ({
  Glass: ({ children, variant, ...props }: React.HTMLAttributes<HTMLDivElement> & { variant?: string }) => (
    <div data-glass-variant={variant} {...props}>{children}</div>
  ),
}));

afterEach(() => cleanup());

describe('AgentComposer glass surface', () => {
  it('renders the new-project chat box as a glisse glass surface', () => {
    const { container } = render(
      <AgentComposer
        newProject
        inputRef={createRef<HTMLTextAreaElement>()}
        value=""
        onChange={vi.fn()}
        onSubmit={vi.fn(async () => true)}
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

    const glass = container.querySelector('[data-glass-variant="regular"]');
    expect(glass).not.toBeNull();
    expect(glass).toHaveAttribute('data-slot', 'prompt-box');
    expect(glass?.querySelector('textarea')).not.toBeNull();
    expect(screen.getByLabelText('Message Agent')).toBeInTheDocument();
  });

  it('activates the soft-blue beam around the box when it receives focus', async () => {
    const { container } = render(
      <AgentComposer
        newProject
        inputRef={createRef<HTMLTextAreaElement>()}
        value=""
        onChange={vi.fn()}
        onSubmit={vi.fn(async () => true)}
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

    fireEvent.focus(screen.getByLabelText('Message Agent'));

    // The glass box uses the library BorderBeam in its soft-blue `ice`
    // variant: focus activates the beam around the border.
    await waitFor(() => expect(container.querySelector('[data-beam][data-active]')).not.toBeNull());
    const beamStyles = Array.from(container.querySelectorAll('style')).map((node) => node.textContent ?? '').join('\n');
    expect(beamStyles).toContain('rgb(90, 200, 240)');
    expect(beamStyles).toContain('rgb(50, 165, 220)');
  });
});
