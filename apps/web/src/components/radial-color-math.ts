/**
 * Color math & radial geometry helpers for the Rune Icons-inspired Radial Color Picker.
 */

export interface HslColor {
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
}

export interface PetalSwatch {
  id: string;
  label: string;
  hue: number;
  sat: number;
  baseLightness: number;
  ring: 'outer' | 'inner' | 'center';
  angleDeg: number;
  radius: number;
  size: number;
}

/** 12 outer vibrant petals (30 deg steps starting at top = -90 deg) */
const OUTER_HUES: ReadonlyArray<{ label: string; hue: number; sat: number; l: number }> = [
  { label: 'Rose', hue: 332, sat: 82, l: 56 },
  { label: 'Red', hue: 358, sat: 84, l: 58 },
  { label: 'Coral', hue: 14, sat: 90, l: 60 },
  { label: 'Orange', hue: 28, sat: 94, l: 58 },
  { label: 'Amber', hue: 40, sat: 96, l: 58 },
  { label: 'Yellow', hue: 50, sat: 95, l: 60 },
  { label: 'Lime', hue: 98, sat: 52, l: 62 },
  { label: 'Mint', hue: 150, sat: 50, l: 58 },
  { label: 'Sky', hue: 200, sat: 72, l: 62 },
  { label: 'Blue', hue: 222, sat: 76, l: 62 },
  { label: 'Violet', hue: 262, sat: 66, l: 62 },
  { label: 'Purple', hue: 288, sat: 60, l: 60 },
];

/** 6 inner pastel petals (60 deg steps) */
const INNER_PASTELS: ReadonlyArray<{ label: string; hue: number; sat: number; l: number }> = [
  { label: 'Cream', hue: 54, sat: 88, l: 88 },
  { label: 'Butter', hue: 44, sat: 90, l: 82 },
  { label: 'Sage', hue: 142, sat: 52, l: 84 },
  { label: 'Ice', hue: 212, sat: 78, l: 84 },
  { label: 'Lavender', hue: 274, sat: 64, l: 84 },
  { label: 'Blush', hue: 342, sat: 82, l: 85 },
];

export const RADIAL_PICKER_PETALS: readonly PetalSwatch[] = [
  ...OUTER_HUES.map((p, idx) => ({
    id: `outer-${idx}`,
    label: p.label,
    hue: p.hue,
    sat: p.sat,
    baseLightness: p.l,
    ring: 'outer' as const,
    angleDeg: -90 + idx * 30,
    radius: 46,
    size: 34,
  })),
  ...INNER_PASTELS.map((p, idx) => ({
    id: `inner-${idx}`,
    label: p.label,
    hue: p.hue,
    sat: p.sat,
    baseLightness: p.l,
    ring: 'inner' as const,
    angleDeg: -90 + idx * 60,
    radius: 24,
    size: 33,
  })),
  {
    id: 'center-neutral',
    label: 'Neutral',
    hue: 0,
    sat: 0,
    baseLightness: 95,
    ring: 'center' as const,
    angleDeg: 0,
    radius: 0,
    size: 38,
  },
];

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 100) / 100;
  const light = clamp(l, 0, 100) / 100;

  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (n: number) =>
    Math.round(clamp((n + m) * 255, 0, 255))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hexToHsl(hex: string): HslColor | null {
  const cleaned = hex.trim().replace(/^#/, '');
  let full = cleaned;
  if (cleaned.length === 3) {
    full = cleaned[0]! + cleaned[0]! + cleaned[1]! + cleaned[1]! + cleaned[2]! + cleaned[2]!;
  }
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;

  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    if (max === r) h = 60 * (((g - b) / delta) % 6);
    else if (max === g) h = 60 * ((b - r) / delta + 2);
    else h = 60 * ((r - g) / delta + 4);
  }
  if (h < 0) h += 360;

  return {
    h: Math.round(h),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

/** Parses `#rgb`, `#rrggbb`, or `rgb(r, g, b)` / `rgba(r, g, b, a)` into a lowercase `#rrggbb` hex. */
export function parseCssColorToHex(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  if (!v || v === 'transparent' || v === 'none') return null;
  if (v === 'white') return '#ffffff';
  if (v === 'black') return '#000000';
  if (v.startsWith('#')) {
    const hsl = hexToHsl(v);
    if (!hsl) return null;
    const cleaned = v.slice(1);
    if (cleaned.length === 3) {
      return `#${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`;
    }
    return `#${cleaned.slice(0, 6)}`;
  }
  const rgb = v.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (rgb) {
    const alpha = rgb[4] !== undefined ? Number(rgb[4]) : 1;
    if (alpha === 0) return null;
    const toHex = (n: string) =>
      Math.round(clamp(Number(n), 0, 255))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(rgb[1]!)}${toHex(rgb[2]!)}${toHex(rgb[3]!)}`;
  }
  return null;
}

/**
 * Returns a petal's fixed palette hex color. Palette petals in Rune Icons stay
 * constant while the left lightness arc adjusts only the currently selected color.
 */
export function getFixedPetalHex(petal: PetalSwatch): string {
  return hslToHex(petal.hue, petal.sat, petal.baseLightness);
}

/**
 * Computes the currently selected color for a given hue/saturation and arc tone `t` in [0..1]
 * (0 = bottom dark `#000000`, 0.5 = mid vibrant hue, 1 = top pure `#ffffff`).
 */
export function computeSelectedHex(hue: number, sat: number, tone: number): string {
  const lightness = Math.round(clamp(tone, 0, 1) * 100);
  if (sat < 4) return hslToHex(0, 0, lightness);
  return hslToHex(hue, sat, lightness);
}

/**
 * Maps a lightness tone value `t` in [0..1] (0 = dark bottom of arc, 1 = bright top of arc)
 * onto a petal's effective lightness while keeping vibrant hues punchy at mid-arc (`t = 0.65`).
 */
export function computePetalHex(petal: PetalSwatch, tone: number): string {
  const t = clamp(tone, 0, 1);
  if (petal.ring === 'center') {
    const neutralL = Math.round(6 + t * 94); // #0f0f0f -> #ffffff
    return hslToHex(0, 0, neutralL);
  }
  // Shift around baseLightness smoothly: t=0 -> dark (14%), t=0.65 -> baseLightness, t=1 -> light (94%)
  const l =
    t <= 0.65
      ? 14 + (t / 0.65) * (petal.baseLightness - 14)
      : petal.baseLightness + ((t - 0.65) / 0.35) * (94 - petal.baseLightness);
  return hslToHex(petal.hue, petal.sat, l);
}

/**
 * Converts a pointer angle (in degrees, where left = 180, top-left = 216, bottom-left = 144)
 * into a normalized tone value `t` in [0..1] along the curved left arc.
 */
export const ARC_START_DEG = 144; // bottom-left (dark, t = 0)
export const ARC_END_DEG = 216;   // top-left (bright, t = 1)

export function pointerToArcTone(dx: number, dy: number): number {
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  // Clamp onto [ARC_START_DEG .. ARC_END_DEG]
  const clamped = clamp(deg, ARC_START_DEG, ARC_END_DEG);
  return (clamped - ARC_START_DEG) / (ARC_END_DEG - ARC_START_DEG);
}

export function toneToArcPoint(cx: number, cy: number, radius: number, tone: number): { x: number; y: number } {
  const deg = ARC_START_DEG + clamp(tone, 0, 1) * (ARC_END_DEG - ARC_START_DEG);
  const rad = (deg * Math.PI) / 180;
  return {
    x: cx + Math.cos(rad) * radius,
    y: cy + Math.sin(rad) * radius,
  };
}

export interface PetalHoverOffset {
  dx: number;
  dy: number;
  scale: number;
  isHovered: boolean;
}

const MAGNETIC_INFLUENCE_RADIUS = 84;
const MAGNETIC_PEAK_DIST = 28;
const MAGNETIC_FORCE_SCALE = 13.5;
const MAX_DISC_RADIAL_OFFSET = 62;

/** Returns a petal's static rest coordinates relative to the inner white disc center. */
export function getPetalRestCoord(petal: PetalSwatch): { x: number; y: number } {
  const rad = (petal.angleDeg * Math.PI) / 180;
  return {
    x: Math.cos(rad) * petal.radius,
    y: Math.sin(rad) * petal.radius,
  };
}

/**
 * Resolves which petal is under pointer `(x, y)` (relative to disc center) purely
 * from static rest geometry in visual stacking order (center -> inner -> outer),
 * completely eliminating hit-target feedback loops while petals animate.
 */
export function findHoveredPetal(
  petals: readonly PetalSwatch[],
  x: number,
  y: number,
): PetalSwatch | null {
  const center = petals.find((p) => p.ring === 'center');
  if (center && Math.hypot(x, y) <= center.size / 2) {
    return center;
  }

  let bestInner: PetalSwatch | null = null;
  let bestInnerDist = Infinity;
  for (const p of petals) {
    if (p.ring !== 'inner') continue;
    const c = getPetalRestCoord(p);
    const d = Math.hypot(x - c.x, y - c.y);
    if (d <= p.size / 2 && d < bestInnerDist) {
      bestInner = p;
      bestInnerDist = d;
    }
  }
  if (bestInner) return bestInner;

  let bestOuter: PetalSwatch | null = null;
  let bestOuterDist = Infinity;
  for (const p of petals) {
    if (p.ring !== 'outer') continue;
    const c = getPetalRestCoord(p);
    const d = Math.hypot(x - c.x, y - c.y);
    if (d <= p.size / 2 + 1.5 && d < bestOuterDist) {
      bestOuter = p;
      bestOuterDist = d;
    }
  }
  return bestOuter;
}

/**
 * Computes continuous C-infinity magnetic repulsion offsets from pointer `(x, y)`
 * relative to the inner disc center. Repulsion is smoothly ~0 directly under the
 * pointer, peaks smoothly (~6.7px) at adjacent neighbor distance (~24-28px), and
 * decays to 0 across the disc — zero discontinuity when crossing petal edges.
 */
export function computeMagneticFieldOffsets(
  petals: readonly PetalSwatch[],
  pointer: { x: number; y: number } | null,
  activePetalId: string | null,
): Record<string, PetalHoverOffset> {
  const result: Record<string, PetalHoverOffset> = {};

  for (const p of petals) {
    if (!pointer) {
      result[p.id] = { dx: 0, dy: 0, scale: 1, isHovered: false };
      continue;
    }

    const pos = getPetalRestCoord(p);
    const vx = pos.x - pointer.x;
    const vy = pos.y - pointer.y;
    const dist = Math.hypot(vx, vy);
    const isHovered = p.id === activePetalId;
    const damping = p.ring === 'center' ? 0.45 : 1;

    let dx = 0;
    let dy = 0;
    let normPush = 0;

    if (dist > 0.001 && dist < MAGNETIC_INFLUENCE_RADIUS) {
      const ratio = dist / MAGNETIC_PEAK_DIST;
      // Smooth Rayleigh-like kernel: 0 at d=0, peaks at d=MAGNETIC_PEAK_DIST
      const kernel = Math.pow(ratio, 3) * Math.exp(3 * (1 - ratio));
      const windowFactor = Math.pow(1 - dist / MAGNETIC_INFLUENCE_RADIUS, 2);
      const push = MAGNETIC_FORCE_SCALE * kernel * windowFactor * damping;
      normPush = clamp(push / 7, 0, 1);

      dx = (vx / dist) * push;
      dy = (vy / dist) * push;

      // Keep displaced petal comfortably inside the 162px inner disc
      const nextX = pos.x + dx;
      const nextY = pos.y + dy;
      const nextR = Math.hypot(nextX, nextY);
      const maxR = MAX_DISC_RADIAL_OFFSET - (p.size - 34) / 2;
      if (nextR > maxR && nextR > 0.001) {
        const clampRatio = maxR / nextR;
        dx = nextX * clampRatio - pos.x;
        dy = nextY * clampRatio - pos.y;
      }
    }

    // Continuous Gaussian lift near pointer + subtle yield on pushed neighbors
    const liftMax = p.ring === 'center' ? 0.1 : 0.15;
    const lift = liftMax * Math.exp(-Math.pow(dist / 17, 2));
    const yieldScale = 0.03 * normPush;
    const scale = Number((1 + lift - yieldScale).toFixed(3));

    result[p.id] = {
      dx: Number(dx.toFixed(2)),
      dy: Number(dy.toFixed(2)),
      scale,
      isHovered,
    };
  }

  return result;
}

/**
 * Convenience wrapper computing magnetic repulsion offsets centered on a given
 * petal's rest position (used for keyboard focus & deterministic unit tests).
 */
export function computePetalHoverOffsets(
  petals: readonly PetalSwatch[],
  hoveredPetalId: string | null,
): Record<string, PetalHoverOffset> {
  const hovered = hoveredPetalId ? petals.find((p) => p.id === hoveredPetalId) ?? null : null;
  if (!hovered) return computeMagneticFieldOffsets(petals, null, null);
  return computeMagneticFieldOffsets(petals, getPetalRestCoord(hovered), hovered.id);
}
