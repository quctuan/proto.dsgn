// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ButtonProps } from '../../app/_workbench/arc/button';
import { ViewportPicker, viewportPreset } from '../../app/_workbench/viewport-picker';

vi.mock('../../app/_workbench/arc/button', async () => {
  const { forwardRef } = await import('react');
  return {
    Button: forwardRef<HTMLButtonElement, ButtonProps>(function MockButton({ variant: _variant, size: _size, loading: _loading, ...props }, ref) {
      return <button {...props} ref={ref} />;
    }),
  };
});

afterEach(cleanup);

it('applies a preset even when the trigger blurs before the option receives a click', () => {
  const onChange = vi.fn();
  render(<ViewportPicker current={viewportPreset('responsive')} label="Frame device" placement="above" onChange={onChange} />);

  const trigger = screen.getByRole('button', { name: 'Frame device' });
  trigger.focus();
  fireEvent.click(trigger);
  const mobile = screen.getByRole('button', { name: /^Mobile\s*375 × 667$/ });
  fireEvent.blur(trigger, { relatedTarget: null });
  expect(mobile).toBeInTheDocument();
  fireEvent.click(mobile);

  expect(onChange).toHaveBeenCalledWith('mobile');
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).toHaveFocus();
});

it('keeps saved numeric presets while providing a fixed Desktop viewport', () => {
  expect(viewportPreset(1).id).toBe('tablet');
  expect(viewportPreset(4).id).toBe('mobile');
  expect(viewportPreset(7).id).toBe('android-compact');
  expect(viewportPreset('desktop')).toMatchObject({ w: 1440, h: 900 });
});
