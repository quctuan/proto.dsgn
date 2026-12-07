import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ARC_END_DEG,
  ARC_START_DEG,
  computeMagneticFieldOffsets,
  computeSelectedHex,
  findHoveredPetal,
  getFixedPetalHex,
  getPetalRestCoord,
  hexToHsl,
  hslToHex,
  parseCssColorToHex,
  pointerToArcTone,
  RADIAL_PICKER_PETALS,
  toneToArcPoint,
  type PetalHoverOffset,
  type PetalSwatch,
} from './radial-color-math';
import styles from './RadialColorPicker.module.css';

export interface RadialColorSwatchToken {
  name: string;
  /** Preview hex/CSS color rendered in the swatch chip */
  previewColor: string;
  /** Value emitted via onChange when clicked (e.g. hex or var(--token)) */
  value: string;
}

export interface RadialColorPickerProps {
  /** Current CSS color value (hex, rgb, rgba, etc.) */
  value: string;
  /** Anchor element (the swatch button) used to position the floating radial dial */
  anchorEl: HTMLElement | null;
  /** Accessible label for the color picker dialog */
  label: string;
  /** Optional Design System / @theme color tokens surfaced as quick swatches */
  tokens?: readonly RadialColorSwatchToken[];
  onChange: (color: string) => void;
  onClose: () => void;
}

const TAILWIND_QUICK_SWATCHES: ReadonlyArray<{ name: string; hex: string }> = [
  { name: 'white', hex: '#ffffff' },
  { name: 'slate-100', hex: '#f1f5f9' },
  { name: 'slate-400', hex: '#94a3b8' },
  { name: 'slate-700', hex: '#334155' },
  { name: 'zinc-950', hex: '#09090b' },
  { name: 'blue-600', hex: '#2563eb' },
  { name: 'indigo-600', hex: '#4f46e5' },
  { name: 'violet-600', hex: '#7c3aed' },
  { name: 'emerald-600', hex: '#059669' },
  { name: 'amber-500', hex: '#f59e0b' },
  { name: 'rose-600', hex: '#e11d48' },
  { name: 'sky-500', hex: '#0ea5e9' },
];

// Stage geometry: 248x224 stage with 196px outer colored ring at (42, 12)
const STAGE_W = 248;
const STAGE_H = 224;
const DISC_CX = 42 + 98; // 140
const DISC_CY = 12 + 98; // 110
const INNER_CENTER = 81; // 162px inner white disc / 2
const ARC_RADIUS = 116;

// Silky under-critically-damped spring (zeta ~ 0.84) for velocity-preserving petal repulsion
const SPRING_STIFFNESS = 220;
const SPRING_DAMPING = 25;

interface PetalSpringState {
  x: number;
  y: number;
  scale: number;
  vx: number;
  vy: number;
  vScale: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function describeArcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const start = toneToArcPoint(cx, cy, r, 0);
  const end = toneToArcPoint(cx, cy, r, 1);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function RadialColorPicker({
  value,
  anchorEl,
  label,
  tokens,
  onChange,
  onClose,
}: RadialColorPickerProps) {
  const gradId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const parsedHex = useMemo(() => parseCssColorToHex(value), [value]);
  const parsedHsl = useMemo(() => (parsedHex ? hexToHsl(parsedHex) : null), [parsedHex]);
  const [paletteTab, setPaletteTab] = useState<'tokens' | 'tailwind'>(() =>
    tokens && tokens.length > 0 ? 'tokens' : 'tailwind',
  );

  // Tone in [0..1] along the curved left lightness arc (1 = top bright white, 0 = bottom dark black)
  const [tone, setTone] = useState<number>(() => {
    if (!parsedHsl) return 0.95;
    return Math.min(1, Math.max(0, parsedHsl.l / 100));
  });

  // Active selected hue/saturation — dragging the lightness arc mutates ONLY this selected color
  const [activeHueSat, setActiveHueSat] = useState<{ h: number; s: number; petalId?: string }>(() => {
    if (!parsedHsl) return { h: 0, s: 0, petalId: 'center-neutral' };
    if (parsedHsl.s < 6) return { h: 0, s: 0, petalId: 'center-neutral' };
    return { h: parsedHsl.h, s: parsedHsl.s };
  });

  const [hoveredPetalId, setHoveredPetalId] = useState<string | null>(null);
  const draggingArcRef = useRef(false);
  const discRef = useRef<HTMLDivElement>(null);
  const petalElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const hoveredIdRef = useRef<string | null>(null);
  const pressedIdRef = useRef<string | null>(null);
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);

  const springStatesRef = useRef<Map<string, PetalSpringState>>(
    new Map(
      RADIAL_PICKER_PETALS.map((p) => [
        p.id,
        { x: 0, y: 0, scale: 1, vx: 0, vy: 0, vScale: 0 },
      ]),
    ),
  );
  const springTargetsRef = useRef<Record<string, PetalHoverOffset>>(
    computeMagneticFieldOffsets(RADIAL_PICKER_PETALS, null, null),
  );

  const applyTransformToDom = useCallback((id: string, x: number, y: number, scale: number) => {
    const el = petalElsRef.current.get(id);
    if (!el) return;
    if (Math.abs(x) < 0.01 && Math.abs(y) < 0.01 && Math.abs(scale - 1) < 0.0005) {
      el.style.transform = 'translate3d(-50%, -50%, 0) scale(1)';
    } else {
      el.style.transform = `translate3d(calc(-50% + ${x.toFixed(2)}px), calc(-50% + ${y.toFixed(2)}px), 0) scale(${scale.toFixed(4)})`;
    }
  }, []);

  const stepSprings = useCallback(
    (now: number) => {
      const dt = lastFrameRef.current ? Math.min(0.032, Math.max(0.001, (now - lastFrameRef.current) / 1000)) : 1 / 60;
      lastFrameRef.current = now;
      const targets = springTargetsRef.current;
      const pressedId = pressedIdRef.current;
      const substeps = 2;
      const h = dt / substeps;
      let anyActive = false;

      for (const petal of RADIAL_PICKER_PETALS) {
        const state = springStatesRef.current.get(petal.id);
        if (!state) continue;
        const target = targets[petal.id] ?? { dx: 0, dy: 0, scale: 1, isHovered: false };
        const tScale = pressedId === petal.id ? target.scale * 0.92 : target.scale;

        for (let step = 0; step < substeps; step += 1) {
          const ax = SPRING_STIFFNESS * (target.dx - state.x) - SPRING_DAMPING * state.vx;
          const ay = SPRING_STIFFNESS * (target.dy - state.y) - SPRING_DAMPING * state.vy;
          const aScale = SPRING_STIFFNESS * (tScale - state.scale) - SPRING_DAMPING * state.vScale;

          state.vx += ax * h;
          state.vy += ay * h;
          state.vScale += aScale * h;

          state.x += state.vx * h;
          state.y += state.vy * h;
          state.scale += state.vScale * h;
        }

        const settled =
          Math.abs(target.dx - state.x) < 0.02 &&
          Math.abs(target.dy - state.y) < 0.02 &&
          Math.abs(tScale - state.scale) < 0.0008 &&
          Math.abs(state.vx) < 0.02 &&
          Math.abs(state.vy) < 0.02 &&
          Math.abs(state.vScale) < 0.002;

        if (settled) {
          state.x = target.dx;
          state.y = target.dy;
          state.scale = tScale;
          state.vx = 0;
          state.vy = 0;
          state.vScale = 0;
        } else {
          anyActive = true;
        }

        applyTransformToDom(petal.id, state.x, state.y, state.scale);
      }

      if (anyActive) {
        rafRef.current = window.requestAnimationFrame(stepSprings);
      } else {
        rafRef.current = null;
        lastFrameRef.current = 0;
      }
    },
    [applyTransformToDom],
  );

  const wakeSprings = useCallback(() => {
    if (prefersReducedMotion()) {
      const targets = springTargetsRef.current;
      for (const petal of RADIAL_PICKER_PETALS) {
        const state = springStatesRef.current.get(petal.id);
        if (state) {
          state.x = 0;
          state.y = 0;
          state.scale = 1;
          state.vx = 0;
          state.vy = 0;
          state.vScale = 0;
        }
        const t = targets[petal.id];
        applyTransformToDom(petal.id, 0, 0, t?.isHovered ? 1 : 1);
      }
      return;
    }
    if (rafRef.current === null && typeof window !== 'undefined') {
      lastFrameRef.current = 0;
      rafRef.current = window.requestAnimationFrame(stepSprings);
    }
  }, [applyTransformToDom, stepSprings]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const updateMagneticField = useCallback(
    (pointer: { x: number; y: number } | null, nextHoveredId: string | null) => {
      pointerPosRef.current = pointer;
      springTargetsRef.current = computeMagneticFieldOffsets(
        RADIAL_PICKER_PETALS,
        pointer,
        nextHoveredId,
      );
      if (hoveredIdRef.current !== nextHoveredId) {
        hoveredIdRef.current = nextHoveredId;
        setHoveredPetalId(nextHoveredId);
      }
      wakeSprings();
    },
    [wakeSprings],
  );

  const handleDiscPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const disc = discRef.current;
      if (!disc) return;
      const rect = disc.getBoundingClientRect();
      const mx = e.clientX - (rect.left + rect.width / 2);
      const my = e.clientY - (rect.top + rect.height / 2);
      if (Math.hypot(mx, my) > INNER_CENTER + 4) {
        if (pointerPosRef.current !== null || hoveredIdRef.current !== null) {
          updateMagneticField(null, null);
        }
        return;
      }
      const hit = findHoveredPetal(RADIAL_PICKER_PETALS, mx, my);
      updateMagneticField({ x: mx, y: my }, hit?.id ?? null);
    },
    [updateMagneticField],
  );

  const handleDiscPointerLeave = useCallback(() => {
    pressedIdRef.current = null;
    updateMagneticField(null, null);
  }, [updateMagneticField]);

  // Selected hex drives the thick outer ring, center circle, and arc thumb fill (Rune Icons exact behavior)
  const selectedHex = useMemo(
    () => computeSelectedHex(activeHueSat.h, activeHueSat.s, tone),
    [activeHueSat.h, activeHueSat.s, tone],
  );

  // Position cleanly to the left of the swatch (or centered if narrow viewport), clamped inside viewport
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 16, top: 16 });
  useEffect(() => {
    if (!anchorEl) return;
    const updatePosition = () => {
      const r = anchorEl.getBoundingClientRect();
      const popW = STAGE_W + 16;
      const popH = STAGE_H + 116;
      const preferredLeft = r.left - popW - 14;
      const left =
        preferredLeft >= 12
          ? preferredLeft
          : Math.max(12, Math.min(window.innerWidth - popW - 12, r.left - popW / 2 + r.width / 2));
      const top = Math.max(12, Math.min(window.innerHeight - popH - 12, r.top - popH / 2 + r.height / 2));
      setPos({ left, top });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchorEl]);

  // Close on outside click or Escape
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (popoverRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [anchorEl, onClose]);

  const applyToneFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const dx = clientX - (rect.left + DISC_CX);
      const dy = clientY - (rect.top + DISC_CY);
      const nextTone = pointerToArcTone(dx, dy);
      setTone(nextTone);
      onChange(computeSelectedHex(activeHueSat.h, activeHueSat.s, nextTone));
    },
    [activeHueSat.h, activeHueSat.s, onChange],
  );

  function selectPetal(petal: PetalSwatch) {
    if (petal.ring === 'center') {
      const neutralTone = 0.95;
      const hex = computeSelectedHex(0, 0, neutralTone);
      setActiveHueSat({ h: 0, s: 0, petalId: petal.id });
      setTone(neutralTone);
      onChange(hex);
      return;
    }
    const hex = getFixedPetalHex(petal);
    setActiveHueSat({ h: petal.hue, s: petal.sat, petalId: petal.id });
    setTone(petal.baseLightness / 100);
    onChange(hex);
  }

  function selectHexOrToken(nextValue: string, previewColor: string) {
    const hex = parseCssColorToHex(previewColor);
    if (hex) {
      const hsl = hexToHsl(hex);
      if (hsl) {
        setActiveHueSat(hsl.s < 6 ? { h: 0, s: 0, petalId: 'center-neutral' } : { h: hsl.h, s: hsl.s });
        setTone(Math.min(1, Math.max(0, hsl.l / 100)));
      }
    }
    onChange(nextValue);
  }

  const arcPath = useMemo(
    () => describeArcPath(DISC_CX, DISC_CY, ARC_RADIUS, ARC_START_DEG, ARC_END_DEG),
    [],
  );
  const thumb = toneToArcPoint(DISC_CX, DISC_CY, ARC_RADIUS, tone);
  const arcTop = toneToArcPoint(DISC_CX, DISC_CY, ARC_RADIUS, 1);
  const arcBottom = toneToArcPoint(DISC_CX, DISC_CY, ARC_RADIUS, 0);

  const arcMidColor =
    activeHueSat.s >= 6 ? hslToHex(activeHueSat.h, activeHueSat.s, 52) : '#9ca3af';

  const hoveredHex = useMemo(() => {
    if (!hoveredPetalId) return null;
    const petal = RADIAL_PICKER_PETALS.find((p) => p.id === hoveredPetalId);
    if (!petal) return null;
    return petal.ring === 'center' ? selectedHex : getFixedPetalHex(petal);
  }, [hoveredPetalId, selectedHex]);

  const readoutHex = hoveredHex ?? selectedHex;
  const hasTokens = Boolean(tokens && tokens.length > 0);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={popoverRef}
      className={styles.popover}
      style={{ left: pos.left, top: pos.top }}
      role="dialog"
      aria-label={`${label} color picker`}
    >
      <div ref={stageRef} className={styles.dialStage}>
        {/* Curved left lightness slider arc (Rune Icons signature) */}
        <svg className={styles.arcSvg} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} aria-hidden="false">
          <defs>
            <linearGradient
              id={gradId}
              gradientUnits="userSpaceOnUse"
              x1={arcTop.x}
              y1={arcTop.y}
              x2={arcBottom.x}
              y2={arcBottom.y}
            >
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="50%" stopColor={arcMidColor} />
              <stop offset="100%" stopColor="#09090b" />
            </linearGradient>
          </defs>

          {/* Visible gradient arc */}
          <path
            d={arcPath}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={14}
            strokeLinecap="round"
          />

          {/* Wide invisible pointer hit track */}
          <path
            d={arcPath}
            fill="none"
            stroke="transparent"
            strokeWidth={28}
            strokeLinecap="round"
            className={styles.arcTrackHit}
            role="slider"
            aria-label="Color brightness"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(tone * 100)}
            tabIndex={0}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              draggingArcRef.current = true;
              (e.currentTarget as SVGPathElement).setPointerCapture(e.pointerId);
              applyToneFromPointer(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!draggingArcRef.current) return;
              applyToneFromPointer(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (!draggingArcRef.current) return;
              draggingArcRef.current = false;
              if ((e.currentTarget as SVGPathElement).hasPointerCapture(e.pointerId)) {
                (e.currentTarget as SVGPathElement).releasePointerCapture(e.pointerId);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                e.preventDefault();
                const next = Math.min(1, tone + 0.05);
                setTone(next);
                onChange(computeSelectedHex(activeHueSat.h, activeHueSat.s, next));
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                e.preventDefault();
                const next = Math.max(0, tone - 0.05);
                setTone(next);
                onChange(computeSelectedHex(activeHueSat.h, activeHueSat.s, next));
              }
            }}
          />

          {/* Thumb filled with selected color + crisp white ring (Rune Icons exact) */}
          <circle
            cx={thumb.x}
            cy={thumb.y}
            r={8.5}
            fill={selectedHex}
            stroke="#ffffff"
            strokeWidth={3}
            className={styles.arcThumb}
            data-testid="radial-arc-thumb"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              draggingArcRef.current = true;
              (e.currentTarget as SVGCircleElement).setPointerCapture(e.pointerId);
              applyToneFromPointer(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!draggingArcRef.current) return;
              applyToneFromPointer(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (!draggingArcRef.current) return;
              draggingArcRef.current = false;
              if ((e.currentTarget as SVGCircleElement).hasPointerCapture(e.pointerId)) {
                (e.currentTarget as SVGCircleElement).releasePointerCapture(e.pointerId);
              }
            }}
          />
        </svg>

        {/* Thick outer colored ring reflecting the currently selected color */}
        <div
          className={styles.flowerRing}
          style={{ backgroundColor: selectedHex }}
          data-testid="radial-outer-ring"
        >
          {/* Crisp inner white disc holding fixed palette petals + live selected center circle */}
          <div
            ref={discRef}
            className={styles.flowerDisc}
            data-testid="radial-flower-disc"
            onPointerMove={handleDiscPointerMove}
            onPointerLeave={handleDiscPointerLeave}
            onMouseLeave={handleDiscPointerLeave}
          >
            {RADIAL_PICKER_PETALS.map((petal, idx) => {
              const restCoord = getPetalRestCoord(petal);
              const left = INNER_CENTER + restCoord.x;
              const top = INNER_CENTER + restCoord.y;
              const isCenter = petal.ring === 'center';
              const displayHex = isCenter ? selectedHex : getFixedPetalHex(petal);
              const isSelected = !isCenter && activeHueSat.petalId === petal.id;
              const isHovered = hoveredPetalId === petal.id;

              const ringClass =
                petal.ring === 'outer'
                  ? styles.petalOuter
                  : petal.ring === 'inner'
                    ? styles.petalInner
                    : styles.petalCenter;

              const petalStyle = {
                left,
                top,
                width: petal.size,
                height: petal.size,
                backgroundColor: displayHex,
                '--bloom-delay': `${Math.min(idx, 12) * 12}ms`,
              } as CSSProperties;

              return (
                <button
                  key={petal.id}
                  ref={(node) => {
                    if (node) petalElsRef.current.set(petal.id, node);
                    else petalElsRef.current.delete(petal.id);
                  }}
                  type="button"
                  className={`${styles.petal} ${ringClass}`}
                  aria-label={isCenter ? `Selected color ${displayHex}` : `${petal.label} ${displayHex}`}
                  aria-pressed={isSelected}
                  data-hovered={isHovered ? 'true' : undefined}
                  data-testid={isCenter ? 'radial-center-swatch' : `radial-petal-${petal.id}`}
                  style={petalStyle}
                  onMouseEnter={() => {
                    if (!pointerPosRef.current) {
                      updateMagneticField(restCoord, petal.id);
                    }
                  }}
                  onFocus={() => updateMagneticField(restCoord, petal.id)}
                  onBlur={() => {
                    if (!pointerPosRef.current && hoveredIdRef.current === petal.id) {
                      updateMagneticField(null, null);
                    }
                  }}
                  onPointerDown={() => {
                    pressedIdRef.current = petal.id;
                    wakeSprings();
                  }}
                  onPointerUp={() => {
                    if (pressedIdRef.current === petal.id) {
                      pressedIdRef.current = null;
                      wakeSprings();
                    }
                  }}
                  onPointerCancel={() => {
                    if (pressedIdRef.current === petal.id) {
                      pressedIdRef.current = null;
                      wakeSprings();
                    }
                  }}
                  onClick={() => selectPetal(petal)}
                />
              );
            })}
          </div>
        </div>

        {/* Crisp live hex pill below the flower */}
        <div className={styles.hexReadout} aria-live="polite">
          {readoutHex}
        </div>
      </div>

      {/* Design System Tokens + Tailwind Quick Palette Tray */}
      <div className={styles.swatchTray} aria-label="Palette swatches">
        <div className={styles.swatchTabs} role="tablist" aria-label="Color palette source">
          {hasTokens && (
            <button
              type="button"
              role="tab"
              aria-selected={paletteTab === 'tokens'}
              className={styles.swatchTab}
              onClick={() => setPaletteTab('tokens')}
            >
              Tokens ({tokens!.length})
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={paletteTab === 'tailwind' || !hasTokens}
            className={styles.swatchTab}
            onClick={() => setPaletteTab('tailwind')}
          >
            Tailwind
          </button>
        </div>

        {hasTokens && paletteTab === 'tokens' ? (
          <div className={styles.tokenList} data-testid="radial-token-swatches">
            {tokens!.slice(0, 12).map((tok) => (
              <button
                key={tok.name}
                type="button"
                className={styles.tokenChip}
                title={`${tok.name} · ${tok.previewColor}`}
                aria-label={`Token ${tok.name}`}
                aria-pressed={value === tok.value || value.toLowerCase() === tok.previewColor.toLowerCase()}
                onClick={() => selectHexOrToken(tok.value, tok.previewColor)}
              >
                <span className={styles.tokenDot} style={{ backgroundColor: tok.previewColor }} />
                <span className={styles.tokenLabel}>{tok.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className={styles.twGrid} data-testid="radial-tailwind-swatches">
            {TAILWIND_QUICK_SWATCHES.map((swatch) => (
              <button
                key={swatch.name}
                type="button"
                className={styles.twSwatch}
                title={`Tailwind ${swatch.name} (${swatch.hex})`}
                aria-label={`Tailwind ${swatch.name}`}
                aria-pressed={selectedHex.toLowerCase() === swatch.hex}
                style={{ backgroundColor: swatch.hex }}
                onClick={() => selectHexOrToken(swatch.hex, swatch.hex)}
              />
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
