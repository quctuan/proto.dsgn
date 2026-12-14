// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PreviewEmptyWorkspace } from '../../app/_workbench/preview-empty-workspace';

afterEach(() => cleanup());

describe('PreviewEmptyWorkspace', () => {
  it('renders four interactive studio rooms with Preview selected by default and updates on click', () => {
    const onOpenAgent = vi.fn();
    const { container } = render(
      <PreviewEmptyWorkspace pageName="Checkout v2" onOpenAgent={onOpenAgent} />,
    );

    expect(screen.getByRole('heading', { name: 'Checkout v2' })).toBeInTheDocument();

    const previewRadio = screen.getByRole('radio', { name: 'Preview' });
    const screensRadio = screen.getByRole('radio', { name: 'Screens' });
    const flowRadio = screen.getByRole('radio', { name: 'User Flow' });
    const codeRadio = screen.getByRole('radio', { name: 'Code' });

    expect(previewRadio).toHaveAttribute('aria-checked', 'true');
    expect(screensRadio).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('status')).toHaveTextContent(/live interactive prototype/i);
    expect(container.querySelectorAll('[data-active="true"]')).toHaveLength(1);

    fireEvent.click(screensRadio);
    expect(screensRadio).toHaveAttribute('aria-checked', 'true');
    expect(previewRadio).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('status')).toHaveTextContent(/infinite board/i);

    fireEvent.click(flowRadio);
    expect(flowRadio).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(/maps routes/i);

    fireEvent.click(codeRadio);
    expect(codeRadio).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(/HTML, CSS, and React/i);

    fireEvent.click(screen.getByRole('button', { name: /Open Agent/i }));
    expect(onOpenAgent).toHaveBeenCalledTimes(1);
  });

  it('supports arrow-key navigation across the room radiogroup', () => {
    render(<PreviewEmptyWorkspace pageName="Page 2" onOpenAgent={vi.fn()} />);

    const previewRadio = screen.getByRole('radio', { name: 'Preview' });
    const screensRadio = screen.getByRole('radio', { name: 'Screens' });
    const codeRadio = screen.getByRole('radio', { name: 'Code' });

    previewRadio.focus();
    fireEvent.keyDown(previewRadio, { key: 'ArrowRight' });
    expect(screensRadio).toHaveAttribute('aria-checked', 'true');
    expect(screensRadio).toHaveFocus();

    fireEvent.keyDown(screensRadio, { key: 'End' });
    expect(codeRadio).toHaveAttribute('aria-checked', 'true');
    expect(codeRadio).toHaveFocus();

    fireEvent.keyDown(codeRadio, { key: 'Home' });
    expect(previewRadio).toHaveAttribute('aria-checked', 'true');
    expect(previewRadio).toHaveFocus();
  });
});
