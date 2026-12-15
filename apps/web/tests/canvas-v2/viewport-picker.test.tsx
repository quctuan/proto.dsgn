// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ButtonProps } from '../../app/_workbench/arc/button';
import { PreviewDeviceStage, deviceOuterDimensions } from '../../app/_workbench/device-mockup-frame';
import { ViewportPicker, viewportOptions, viewportPreset } from '../../app/_workbench/viewport-picker';

vi.mock('../../app/_workbench/arc/button', async () => {
  const { forwardRef } = await import('react');
  return {
    Button: forwardRef<HTMLButtonElement, ButtonProps>(function MockButton({ variant: _variant, size: _size, loading: _loading, ...props }, ref) {
      return <button {...props} ref={ref} />;
    }),
  };
});

afterEach(cleanup);

it('applies a preset even when the trigger blurs before the option receives a click', async () => {
  const onChange = vi.fn();
  render(<ViewportPicker current={viewportPreset('desktop')} label="Frame device" placement="above" onChange={onChange} />);

  const trigger = screen.getByRole('button', { name: 'Frame device' });
  trigger.focus();
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  const mobile = screen.getByRole('menuitemradio', { name: /^Mobile\s*375 × 812$/ });
  fireEvent.blur(trigger, { relatedTarget: null });
  expect(mobile).toBeInTheDocument();
  fireEvent.click(mobile);

  expect(onChange).toHaveBeenCalledWith('mobile');
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await waitFor(() => expect(trigger).toHaveFocus());
});

it('exposes the 3 responsive presets and 7 hardware device presets with exact dimensions', () => {
  expect(viewportOptions.map(p => [p.id, p.label, p.w, p.h, p.responsive])).toEqual([
    ['desktop', 'Desktop', 1440, 900, true],
    ['tablet', 'Tablet', 768, 1024, true],
    ['mobile', 'Mobile', 375, 812, true],
    ['iphone-18-pro', 'iPhone 18 Pro', 402, 874, false],
    ['iphone-18-pro-max', 'iPhone 18 Pro Max', 440, 956, false],
    ['android-compact', 'Android Compact', 412, 917, false],
    ['android-medium', 'Android Medium', 700, 840, false],
    ['ipad-mini-8-3', 'iPad mini 8.3', 744, 1133, false],
    ['ipad-pro-11', 'iPad Pro 11"', 834, 1194, false],
    ['macbook-pro-14', 'MacBook Pro 14"', 1512, 982, false],
  ]);
});

it('keeps saved numeric and retired string presets compatible', () => {
  expect(viewportPreset(0).id).toBe('desktop');
  expect(viewportPreset(1).id).toBe('tablet');
  expect(viewportPreset(4).id).toBe('mobile');
  expect(viewportPreset(7).id).toBe('android-compact');
  expect(viewportPreset('responsive').id).toBe('desktop');
  expect(viewportPreset('iphone-17').id).toBe('iphone-18-pro');
  expect(viewportPreset('ipad-13').id).toBe('ipad-pro-11');
});

it('renders resizable responsive handles for Desktop/Tablet/Mobile and hardware mockups for devices', () => {
  const { container, rerender } = render(
    <PreviewDeviceStage preset={viewportPreset('tablet')} frameClassName="test-frame">
      {scale => <div data-testid="inner" data-scale={scale}>Content</div>}
    </PreviewDeviceStage>,
  );

  expect(container.querySelector('[data-mode="responsive"]')).toBeInTheDocument();
  expect(container.querySelector('[data-device-mockup]')).not.toBeInTheDocument();
  expect(screen.getAllByRole('separator')).toHaveLength(3);

  for (const [id, expectedKind] of [
    ['iphone-18-pro', 'iphone'],
    ['android-compact', 'android-phone'],
    ['android-medium', 'android-medium'],
    ['ipad-pro-11', 'ipad'],
    ['macbook-pro-14', 'macbook'],
  ] as const) {
    const preset = viewportPreset(id);
    rerender(
      <PreviewDeviceStage preset={preset} frameClassName="test-frame">
        {scale => <div data-testid="inner" data-scale={scale}>Content</div>}
      </PreviewDeviceStage>,
    );
    expect(container.querySelector(`[data-device-mockup="${expectedKind}"]`)).toBeInTheDocument();
    const outer = deviceOuterDimensions(preset);
    expect(outer.width).toBeGreaterThan(preset.w);
    expect(outer.height).toBeGreaterThan(preset.h);
  }
});
