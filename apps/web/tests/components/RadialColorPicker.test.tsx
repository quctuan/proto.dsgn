// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computePetalHex,
  computeSelectedHex,
  getFixedPetalHex,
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

  it('computes 19 radial flower petals (12 outer + 6 inner + 1 center) and maps arc tone cleanly', () => {
    expect(RADIAL_PICKER_PETALS).toHaveLength(19);
    const center = RADIAL_PICKER_PETALS.find((p) => p.ring === 'center')!;
    expect(computePetalHex(center, 1)).toBe('#ffffff');
    expect(computePetalHex(center, 0)).toBe('#0f0f0f');
    expect(computeSelectedHex(358, 84, 1)).toBe('#ffffff');
    expect(computeSelectedHex(358, 84, 0)).toBe('#000000');

    // Left arc angle math: top-left (dx < 0, dy < 0) -> bright (~1), bottom-left (dx < 0, dy > 0) -> dark (~0)
    expect(pointerToArcTone(-80, -60)).toBeGreaterThan(0.9);
    expect(pointerToArcTone(-80, 60)).toBeLessThan(0.1);
    expect(pointerToArcTone(-100, 0)).toBeCloseTo(0.5, 2);
  });

  it('updates outer ring, center circle, and thumb to selected color while keeping palette petals fixed during lightness changes', () => {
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

    const outerRing = screen.getByTestId('radial-outer-ring');
    const centerSwatch = screen.getByTestId('radial-center-swatch');
    const arcThumb = screen.getByTestId('radial-arc-thumb');
    const slider = screen.getByRole('slider', { name: 'Color brightness' });

    // Record another petal's initial fixed color (Sky outer-8)
    const skyPetal = screen.getByTestId('radial-petal-outer-8');
    const initialSkyBg = skyPetal.style.backgroundColor;

    // Pick Rose (outer-0)
    const rosePetalDef = RADIAL_PICKER_PETALS.find((p) => p.id === 'outer-0')!;
    const roseHex = getFixedPetalHex(rosePetalDef);
    const roseBtn = screen.getByTestId('radial-petal-outer-0');
    fireEvent.click(roseBtn);

    expect(onChange).toHaveBeenLastCalledWith(roseHex);
    expect(arcThumb).toHaveAttribute('fill', roseHex);
    expect(outerRing.style.backgroundColor).toBe(centerSwatch.style.backgroundColor);

    // Increase lightness via keyboard on the brightness arc slider
    const beforeLightnessRing = outerRing.style.backgroundColor;
    fireEvent.keyDown(slider, { key: 'ArrowUp' });
    fireEvent.keyDown(slider, { key: 'ArrowUp' });

    // Outer ring, center circle, and thumb update to the lighter shade of Rose
    expect(outerRing.style.backgroundColor).not.toBe(beforeLightnessRing);
    expect(outerRing.style.backgroundColor).toBe(centerSwatch.style.backgroundColor);
    const lastEmitted = onChange.mock.calls[onChange.mock.calls.length - 1]![0] as string;
    expect(arcThumb).toHaveAttribute('fill', lastEmitted);

    // Palette petals remain completely fixed (unchanged!)
    expect(skyPetal.style.backgroundColor).toBe(initialSkyBg);
    expect(roseBtn.style.backgroundColor).toBe(
      (() => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = roseHex;
        return probe.style.backgroundColor;
      })(),
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    anchor.remove();
  });
});
