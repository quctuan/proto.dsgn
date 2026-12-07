'use client';

import { useEffect, useRef, useState } from 'react';
import './proto-loader.css';

const FRAMES: readonly string[][] = [
  ['111100', '100100', '100100', '111100', '000000', '000000'], // 01 · FRAME A
  ['111100', '100100', '101110', '111010', '001110', '000000'], // 02 · SHIFT
  ['111100', '100100', '101011', '110101', '001001', '001111'], // 03 · XOR
  ['111100', '100100', '100111', '111001', '001001', '001111'], // 04 · LINKED
];

const PAD = 6;
const STEP = (64 - PAD * 2) / 6;
const GAP = 0.85;
const CELL = STEP - GAP;

export interface ProtoLoaderProps {
  /** Rendered width and height in CSS pixels (default: 24). */
  size?: number;
  /** Duration per discrete pixel step in ms (default: 360). */
  stepMs?: number;
  /** Show subtle 6x6 background pixel matrix (default: true). */
  showGrid?: boolean;
  /** Pause the loop manually (default: false). */
  paused?: boolean;
  /** Accessible status label (default: "Loading"). */
  label?: string;
  /** Mark SVG purely decorative when wrapped in an accessible status container. */
  decorative?: boolean;
  className?: string;
}

export function ProtoLoader({
  size = 24,
  stepMs = 360,
  showGrid = true,
  paused = false,
  label = 'Loading',
  decorative = false,
  className = '',
}: ProtoLoaderProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const el = svgRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry) setInView(entry.isIntersecting);
      },
      { threshold: 0.01 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const isPaused = paused || !inView;

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      role={decorative ? undefined : 'status'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? 'true' : undefined}
      data-paused={isPaused ? 'true' : 'false'}
      data-testid="proto-loader"
      className={`proto-loader ${className}`.trim()}
      style={{ ['--proto-step-ms' as string]: `${stepMs}ms` }}
    >
      {showGrid && (
        <g className="proto-loader__grid" aria-hidden="true">
          {Array.from({ length: 36 }, (_, idx) => {
            const r = Math.floor(idx / 6);
            const c = idx % 6;
            return (
              <rect
                key={idx}
                x={Number((PAD + c * STEP + GAP / 2).toFixed(2))}
                y={Number((PAD + r * STEP + GAP / 2).toFixed(2))}
                width={Number(CELL.toFixed(2))}
                height={Number(CELL.toFixed(2))}
                rx={0.4}
              />
            );
          })}
        </g>
      )}
      {FRAMES.map((grid, fIdx) => (
        <g
          key={fIdx}
          className={`proto-loader__frame proto-loader__frame--${fIdx + 1}`}
          aria-hidden="true"
        >
          {grid.flatMap((row, r) =>
            row.split('').map((bit, c) =>
              bit === '1' ? (
                <rect
                  key={`${r}-${c}`}
                  x={Number((PAD + c * STEP + GAP / 2).toFixed(2))}
                  y={Number((PAD + r * STEP + GAP / 2).toFixed(2))}
                  width={Number(CELL.toFixed(2))}
                  height={Number(CELL.toFixed(2))}
                  rx={0.4}
                />
              ) : null,
            ),
          )}
        </g>
      ))}
    </svg>
  );
}
