// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiquidToggle } from '../../app/_workbench/liquid-toggle';

afterEach(cleanup);

describe('LiquidToggle', () => {
  it('toggles via click and keyboard in uncontrolled mode', () => {
    render(<LiquidToggle />);
    const sw = screen.getByRole('switch', { name: 'Liquid toggle' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(sw).toHaveAttribute('data-on', 'false');

    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(sw).toHaveAttribute('data-on', 'true');

    fireEvent.keyDown(sw, { key: ' ' });
    expect(sw).toHaveAttribute('aria-checked', 'false');

    fireEvent.keyDown(sw, { key: 'Enter' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });

  it('supports pointer press without double-toggling on trailing click', () => {
    const onCheckedChange = vi.fn();
    render(<LiquidToggle onCheckedChange={onCheckedChange} />);
    const sw = screen.getByRole('switch', { name: 'Liquid toggle' });

    fireEvent.pointerDown(sw, { pointerId: 1, clientX: 12 });
    fireEvent.pointerUp(sw, { pointerId: 1, clientX: 12 });
    fireEvent.click(sw);

    expect(onCheckedChange).toHaveBeenCalledTimes(1);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });

  it('respects controlled checked and disabled states in compact size', () => {
    const onCheckedChange = vi.fn();
    const { rerender } = render(
      <LiquidToggle checked={true} disabled={false} size="compact" ariaLabel="Live session" onCheckedChange={onCheckedChange} />,
    );
    const sw = screen.getByRole('switch', { name: 'Live session' });
    expect(sw).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(sw);
    expect(onCheckedChange).toHaveBeenCalledWith(false);
    expect(sw).toHaveAttribute('aria-checked', 'true');

    rerender(
      <LiquidToggle checked={false} disabled={true} size="compact" ariaLabel="Live session" onCheckedChange={onCheckedChange} />,
    );
    expect(sw).toBeDisabled();
    fireEvent.click(sw);
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
  });
});
