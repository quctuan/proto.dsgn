// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentChainOfThought, AgentCheckpoint, mergeAgentTrace } from '../../app/_workbench/ai-agent-timeline';
import { DotMatrixLoader } from '../../app/_workbench/dot-matrix-loader';
import { consumeInitialProjectPrompt, stashInitialProjectPrompt } from '../../app/_workbench/initial-prompt-handoff';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

describe('Initial prompt handoff', () => {
  it('stashes and consumes the initial prompt + attachments once', () => {
    const file = new File(['hello'], 'spec.md', { type: 'text/markdown' });
    stashInitialProjectPrompt('proj-checkout', {
      message: 'tạo luồng mua hàng',
      options: {
        agentId: 'codex',
        model: { id: 'gpt-5', label: 'GPT-5', detail: '' },
        reasoning: 'medium',
        serviceTier: '',
        mode: 'Build',
        skill: null,
        files: [file],
      },
    });

    const consumed = consumeInitialProjectPrompt('proj-checkout');
    expect(consumed).not.toBeNull();
    expect(consumed?.message).toBe('tạo luồng mua hàng');
    expect(consumed?.newProject).toBe(true);
    expect(consumed?.options.files).toEqual([file]);
    expect(consumeInitialProjectPrompt('proj-checkout')).toBeNull();
  });
});

describe('DotMatrixLoader', () => {
  it('renders screen label, stage status, and canvas matrix', () => {
    const { container } = render(<DotMatrixLoader label="Thanh Toán" stage="Writing src/App.tsx" />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText('# Thanh Toán')).toBeInTheDocument();
    expect(screen.getByText('Writing src/App.tsx')).toBeInTheDocument();
    expect(container.querySelector('canvas')).not.toBeNull();
  });
});

describe('AgentChainOfThought & AgentCheckpoint', () => {
  it('merges trace updates, expands collapsible thought detail, and triggers checkpoint open', () => {
    let steps = mergeAgentTrace([], {
      id: 'thought-start',
      kind: 'thought',
      label: 'Thinking',
      status: 'running',
    });
    steps = mergeAgentTrace(steps, {
      id: 'codex-thought-0',
      kind: 'thought',
      label: 'Thinking',
      status: 'running',
    });
    expect(steps).toHaveLength(1);
    steps = mergeAgentTrace(steps, {
      id: 'codex-thought-0',
      kind: 'thought',
      label: 'Thought',
      detail: 'Planning cart → shipping → payment → confirmation screens.',
      status: 'done',
    });
    steps = mergeAgentTrace(steps, {
      id: 'w1',
      kind: 'write',
      label: 'Making changes',
      file: 'src/App.tsx',
      status: 'running',
    });

    const onOpen = vi.fn();
    render(
      <>
        <AgentChainOfThought steps={steps} running />
        <AgentCheckpoint revision={3} filesChanged={2} onOpen={onOpen} />
      </>,
    );

    // Collapsed by default: only the live activity summary is visible.
    expect(screen.getByText('Making changes')).toBeVisible();
    expect(screen.queryByText('Writing src/App.tsx')).toBeNull();
    const summaryBtn = screen.getByRole('button', { name: /Making changes/ });
    expect(summaryBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(summaryBtn);
    expect(summaryBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Writing src/App.tsx')).toBeInTheDocument();
    // Raw reasoning detail is never rendered inline, even when expanded.
    expect(screen.queryByText(/Planning cart → shipping/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Checkpoint v3/i }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
