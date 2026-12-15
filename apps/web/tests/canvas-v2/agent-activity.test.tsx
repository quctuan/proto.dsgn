// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BackgroundAgents, ToolApproval, usePageApproval } from '../../app/_workbench/agent-activity';
import { AgentChainOfThought } from '../../app/_workbench/ai-agent-timeline';
import { EyeTracker } from '../../app/_workbench/EyeTracker';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('summarizes the timeline by default and reveals steps only on expand', () => {
  const steps = [{ id: '1', kind: 'thought', label: 'Thinking', status: 'running' }] as const;
  const view = render(<AgentChainOfThought steps={steps} running />);
  // Collapsed summary shows the live activity label, not every step row.
  expect(screen.getByText('Reasoning…')).toBeVisible();
  expect(view.container.querySelectorAll('svg rect')).toHaveLength(8);
  expect(screen.queryByText('Thinking')).toBeNull();

  view.rerender(<AgentChainOfThought steps={steps} />);
  expect(screen.getByText('Agent · 1 step')).toBeVisible();
  expect(screen.queryByText('Thinking')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /Agent · 1 step/ }));
  expect(screen.getByText('Thinking')).toBeVisible();
});

it('shows actual activity and enables review explicitly', () => {
  const onReview = vi.fn();
  render(<BackgroundAgents turns={[{ id: '1', message: 'Edit header', options: { agentId: 'codex' }, response: '' }]}
    activeId="1" stage="Reading files" review={false} onReview={onReview} />);
  const trigger = screen.getByRole('button', { name: 'Background agents' });
  expect(trigger.querySelector('svg, i')).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByText('Running')).toBeVisible();
  expect(screen.getByText(/Reading files/)).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(onReview).toHaveBeenCalledWith(true);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('shows edits, additions and deletions, skips unchanged files and requires an explicit decision', () => {
  const resolve = vi.fn();
  render(<ToolApproval page="Home" before={{ same: 'a', old: 'b', edit: 'v1' }}
    after={{ same: 'a', added: 'c', edit: 'v2' }} resolve={resolve} />);
  expect(screen.queryByText('same')).toBeNull();
  expect(screen.getByText('Delete')).toBeVisible();
  expect(screen.getByText('Add')).toBeVisible();
  fireEvent.click(screen.getByText('edit'));
  expect(screen.getByText('v2')).toBeVisible();
  fireEvent.click(screen.getByText('Show original'));
  expect(screen.getByText('v1')).toBeVisible();
  expect(resolve).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Approve and save'));
  expect(resolve).toHaveBeenCalledWith(true);
});

it('defaults to automatic saving and cancels a pending approval on abort', async () => {
  const { result } = renderHook(usePageApproval);
  expect(result.current.enabled).toBe(false);
  const controller = new AbortController();
  let decision!: Promise<boolean>;
  act(() => { decision = result.current.ask('Home', {}, { file: 'new' }, controller.signal); });
  expect(result.current.dialog).toBeTruthy();
  act(() => controller.abort());
  expect(await decision).toBe(false);
  expect(result.current.dialog).toBeNull();
});

it('renders two separated eyes and responds immediately with reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { container } = render(<EyeTracker size={64} />);
  const eyes = container.querySelectorAll('g[transform]');
  expect(eyes).toHaveLength(2);
  expect(eyes[0]?.getAttribute('transform')).not.toBe(eyes[1]?.getAttribute('transform'));
  fireEvent.click(screen.getByRole('button', { name: 'Say hello to Proto' }));
  expect(container.querySelector('[aria-live]')?.textContent).toBeTruthy();
});

it('supports larger bottom-center docked placement while keeping poke interactions', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { container } = render(<EyeTracker placement="bottom-center" size={212} />);
  const root = container.firstElementChild as HTMLElement;
  expect(root.dataset.placement).toBe('bottom-center');
  expect(root.style.getPropertyValue('--eyt-size')).toBe('212px');
  fireEvent.click(screen.getByRole('button', { name: 'Say hello to Proto' }));
  expect(container.querySelector('[aria-live]')?.textContent).toBeTruthy();
});
