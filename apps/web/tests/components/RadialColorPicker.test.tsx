// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computePetalHex,
  hexToHsl,
  hslToHex,
  parseCssColorToHex,
  pointerToArcTone,
  RADIAL_PICKER_PETALS,
} from '../../src/components/radial-color-math';
import { RadialColorPicker } from '../../src/components/RadialColorPicker';

afterEach(() => {
  cleanup();
});

describe('RadialColorPicker & color math (Rune Icons style)', () => {
  it('converts HSL <-> Hex and parses CSS hex/rgb/rgba colors cleanly', () => {
    expect(hslToHex(0, 0, 100)).toBe('#ffffff');
    expect(hslToHex(0, 0, 0)).toBe('#000000');
    expect(hexToHsl('#2563eb')).toMatchObject({ h: 221, s: 83, l: 53 });
    expect(parseCssColorToHex('rgb(37, 99, 235)')).toBe('#2563eb');
    expect(parseCssColorToHex('rgba(0, 0, 0, 0)')).toBeNull();
    expect(parseCssColorToHex('#f0a')).toBe('#ff00aa');
  });

  it('computes 19 radial flower petals (12 outer + 6 inner + 1 center) and shifts tone along left arc', () => {
    expect(RADIAL_PICKER_PETALS).toHaveLength(19);
    const center = RADIAL_PICKER_PETALS.find((p) => p.ring === 'center')!;
    expect(computePetalHex(center, 1)).toBe('#ffffff');
    expect(computePetalHex(center, 0)).toBe('#0f0f0f');

    // Left arc angle math: top-left (dx < 0, dy < 0) -> bright (~1), bottom-left (dx < 0, dy > 0) -> dark (~0)
    expect(pointerToArcTone(-80, -60)).toBeGreaterThan(0.9);
    expect(pointerToArcTone(-80, 60)).toBeLessThan(0.1);
    expect(pointerToArcTone(-100, 0)).toBeCloseTo(0.5, 2);
  });

  it('renders 19 petal buttons + brightness arc slider and emits hex on petal click & Escape closes', () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const onChange = vi.fn();
    const onClose = vi.fn();

    render(
      <RadialColorPicker
        value="#2563eb"
        anchorEl={anchor}
        label="Background fill"
        onChange={onChange}
        onClose={onClose}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Background fill color picker' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Color brightness' })).toBeInTheDocument();

    const rosePetal = screen.getByRole('button', { name: /^Rose #/i });
    fireEvent.click(rosePetal);
    expect(onChange).toHaveBeenCalledWith(expect.stringMatching(/^#[0-9a-f]{6}$/i));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    anchor.remove();
  });
});
