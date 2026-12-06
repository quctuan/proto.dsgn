import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ARC_END_DEG,
  ARC_START_DEG,
  computePetalHex,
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

// Stage center of the 184px flower disc inside the 236x204 dialStage
const DISC_CX = 34 + 92; // 126
const DISC_CY = 10 + 92; // 102
const ARC_RADIUS = 106;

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

  // Tone in [0..1] along the curved left lightness arc (1 = top bright, 0 = bottom dark)
  const [tone, setTone] = useState<number>(() => {
    if (!parsedHsl) return 0.68;
    return Math.min(1, Math.max(0, (parsedHsl.l - 6) / 94));
  });

  // Track active petal Hue/Sat so dragging the left arc smoothly darkens/lightens the selected color
  const [activeHueSat, setActiveHueSat] = useState<{ h: number; s: number; petalId?: string }>(() => {
    if (!parsedHsl) return { h: 0, s: 0, petalId: 'center-neutral' };
    if (parsedHsl.s < 8) return { h: 0, s: 0, petalId: 'center-neutral' };
    return { h: parsedHsl.h, s: parsedHsl.s };
  });

  const [hoveredHex, setHoveredHex] = useState<string | null>(null);
  const draggingArcRef = useRef(false);

  // Position cleanly to the left of the swatch (or above if narrow viewport), clamped inside viewport
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 16, top: 16 });
  useEffect(() => {
    if (!anchorEl) return;
    const updatePosition = () => {
      const r = anchorEl.getBoundingClientRect();
      const popW = 244;
      const popH = 224;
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

      const matchedPetal = activeHueSat.petalId
        ? RADIAL_PICKER_PETALS.find((p) => p.id === activeHueSat.petalId)
        : null;
      if (matchedPetal) {
        onChange(computePetalHex(matchedPetal, nextTone));
      } else if (activeHueSat.s < 8) {
        onChange(hslToHex(0, 0, Math.round(6 + nextTone * 94)));
      } else {
        onChange(hslToHex(activeHueSat.h, activeHueSat.s, Math.round(12 + nextTone * 82)));
      }
    },
    [activeHueSat, onChange],
  );

  function selectPetal(petal: PetalSwatch) {
    const hex = computePetalHex(petal, tone);
    setActiveHueSat({ h: petal.hue, s: petal.sat, petalId: petal.id });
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
    activeHueSat.s >= 8 ? hslToHex(activeHueSat.h, activeHueSat.s, 54) : '#9ca3af';

  const readoutHex = hoveredHex ?? parsedHex ?? computePetalHex(RADIAL_PICKER_PETALS[RADIAL_PICKER_PETALS.length - 1]!, tone);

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
        <svg className={styles.arcSvg} viewBox="0 0 236 204" aria-hidden="false">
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
              <stop offset="48%" stopColor={arcMidColor} />
              <stop offset="100%" stopColor="#111113" stopOpacity="0.88" />
            </linearGradient>
          </defs>

          {/* Visible gradient arc */}
          <path
            d={arcPath}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={12}
            strokeLinecap="round"
          />

          {/* Wide invisible pointer hit track */}
          <path
            d={arcPath}
            fill="none"
            stroke="transparent"
            strokeWidth={24}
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
                onChange(hslToHex(activeHueSat.h, activeHueSat.s, Math.round(12 + next * 82)));
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                e.preventDefault();
                const next = Math.max(0, tone - 0.05);
                setTone(next);
                onChange(hslToHex(activeHueSat.h, activeHueSat.s, Math.round(12 + next * 82)));
              }
            }}
          />

          {/* Crisp white thumb knob riding the curved arc */}
          <circle
            cx={thumb.x}
            cy={thumb.y}
            r={7.5}
            fill="#ffffff"
            stroke="rgba(15, 23, 42, 0.28)"
            strokeWidth={1.5}
            className={styles.arcThumb}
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

        {/* White circular radial flower disc */}
        <div className={styles.flowerDisc}>
          {RADIAL_PICKER_PETALS.map((petal) => {
            const rad = (petal.angleDeg * Math.PI) / 180;
            const left = 92 + Math.cos(rad) * petal.radius;
            const top = 92 + Math.sin(rad) * petal.radius;
            const hex = computePetalHex(petal, tone);
            const isSelected =
              activeHueSat.petalId === petal.id ||
              (parsedHex !== null && parsedHex.toLowerCase() === hex.toLowerCase());
            const ringClass =
              petal.ring === 'outer'
                ? styles.petalOuter
                : petal.ring === 'inner'
                  ? styles.petalInner
                  : styles.petalCenter;

            return (
              <button
                key={petal.id}
                type="button"
                className={`${styles.petal} ${ringClass}`}
                aria-label={`${petal.label} ${hex}`}
                aria-pressed={isSelected}
                style={{
                  left,
                  top,
                  width: petal.size,
                  height: petal.size,
                  background: hex,
                }}
                onMouseEnter={() => setHoveredHex(hex)}
                onMouseLeave={() => setHoveredHex(null)}
                onClick={() => selectPetal(petal)}
              />
            );
          })}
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
