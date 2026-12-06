import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  ARC_END_DEG,
  ARC_START_DEG,
  computeSelectedHex,
  getFixedPetalHex,
  hexToHsl,
  hslToHex,
  parseCssColorToHex,
  pointerToArcTone,
  RADIAL_PICKER_PETALS,
  toneToArcPoint,
  type PetalSwatch,
} from './radial-color-math';
import styles from './RadialColorPicker.module.css';

export interface RadialColorPickerProps {
  /** Current CSS color value (hex, rgb, rgba, etc.) */
  value: string;
  /** Anchor element (the swatch button) used to position the floating radial dial */
  anchorEl: HTMLElement | null;
  /** Accessible label for the color picker dialog */
  label: string;
  onChange: (hex: string) => void;
  onClose: () => void;
}

// Stage geometry: 248x224 stage with 196px outer colored ring at (42, 12)
const STAGE_W = 248;
const STAGE_H = 224;
const DISC_CX = 42 + 98; // 140
const DISC_CY = 12 + 98; // 110
const INNER_CENTER = 81; // 162px inner white disc / 2
const ARC_RADIUS = 116;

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
  onChange,
  onClose,
}: RadialColorPickerProps) {
  const gradId = useId();
  const stageRef = useRef<HTMLDivElement>(null);
  const parsedHex = useMemo(() => parseCssColorToHex(value), [value]);
  const parsedHsl = useMemo(() => (parsedHex ? hexToHsl(parsedHex) : null), [parsedHex]);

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

  const [hoveredHex, setHoveredHex] = useState<string | null>(null);
  const draggingArcRef = useRef(false);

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
      const popW = STAGE_W + 8;
      const popH = STAGE_H + 18;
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
      if (stageRef.current?.contains(target)) return;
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

  const arcPath = useMemo(
    () => describeArcPath(DISC_CX, DISC_CY, ARC_RADIUS, ARC_START_DEG, ARC_END_DEG),
    [],
  );
  const thumb = toneToArcPoint(DISC_CX, DISC_CY, ARC_RADIUS, tone);
  const arcTop = toneToArcPoint(DISC_CX, DISC_CY, ARC_RADIUS, 1);
  const arcBottom = toneToArcPoint(DISC_CX, DISC_CY, ARC_RADIUS, 0);

  const arcMidColor =
    activeHueSat.s >= 6 ? hslToHex(activeHueSat.h, activeHueSat.s, 52) : '#9ca3af';

  const readoutHex = hoveredHex ?? selectedHex;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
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
          <div className={styles.flowerDisc}>
            {RADIAL_PICKER_PETALS.map((petal, idx) => {
              const rad = (petal.angleDeg * Math.PI) / 180;
              const left = INNER_CENTER + Math.cos(rad) * petal.radius;
              const top = INNER_CENTER + Math.sin(rad) * petal.radius;
              const isCenter = petal.ring === 'center';
              // Fixed palette color for outer/inner petals; live selected color for center circle
              const displayHex = isCenter ? selectedHex : getFixedPetalHex(petal);
              const isSelected = !isCenter && activeHueSat.petalId === petal.id;

              const hoverPush = petal.ring === 'outer' ? 4.5 : petal.ring === 'inner' ? 2.5 : 0;
              const hoverX = (Math.cos(rad) * hoverPush).toFixed(2);
              const hoverY = (Math.sin(rad) * hoverPush).toFixed(2);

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
                '--hover-x': `${hoverX}px`,
                '--hover-y': `${hoverY}px`,
                '--bloom-delay': `${Math.min(idx, 12) * 12}ms`,
              } as CSSProperties;

              return (
                <button
                  key={petal.id}
                  type="button"
                  className={`${styles.petal} ${ringClass}`}
                  aria-label={isCenter ? `Selected color ${displayHex}` : `${petal.label} ${displayHex}`}
                  aria-pressed={isSelected}
                  data-testid={isCenter ? 'radial-center-swatch' : `radial-petal-${petal.id}`}
                  style={petalStyle}
                  onMouseEnter={() => setHoveredHex(displayHex)}
                  onMouseLeave={() => setHoveredHex(null)}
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
    </div>,
    document.body,
  );
}
