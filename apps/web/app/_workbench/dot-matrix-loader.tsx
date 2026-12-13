'use client';

import { useEffect, useRef } from 'react';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import styles from './dot-matrix-loader.module.css';

export interface DotMatrixLoaderProps {
  /** Active screen or page label displayed above the generating frame. */
  label?: string;
  /** Current live agent stage (e.g. "Thinking…", "Writing src/App.tsx"). */
  stage?: string;
  /** Compact inline mode vs full preview canvas overlay. */
  variant?: 'canvas' | 'card';
}

/**
 * Animated dot-matrix noise placeholder inspired by transitions.dev
 * ("Image generation placeholder: Dot noise wakes, then resolves into the image").
 * Draws crisp DPR-scaled dots on an HTML canvas with organic waking waves and
 * respects `prefers-reduced-motion`.
 */
export function DotMatrixLoader({
  label = 'Default',
  stage = 'Generating UI & prototype…',
  variant = 'canvas',
}: DotMatrixLoaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let raf = 0;
    let start = performance.now();

    const spacing = variant === 'card' ? 9 : 11;
    const radius = variant === 'card' ? 1.05 : 1.15;

    function resize() {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    function hash(cx: number, cy: number) {
      const n = Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453123;
      return n - Math.floor(n);
    }

    function render(now: number) {
      if (!ctx || width <= 0 || height <= 0) return;
      const t = (now - start) / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const cols = Math.ceil(width / spacing);
      const rows = Math.ceil(height / spacing);
      const offsetX = (width - (cols - 1) * spacing) / 2;
      const offsetY = (height - (rows - 1) * spacing) / 2;
      const wake = reduced ? 1 : Math.min(1, t * 1.15);

      for (let r = 0; r < rows; r += 1) {
        const y = offsetY + r * spacing;
        const ny = r / Math.max(1, rows);
        for (let c = 0; c < cols; c += 1) {
          const x = offsetX + c * spacing;
          const nx = c / Math.max(1, cols);
          const seed = hash(c, r);

          let alpha: number;
          if (reduced) {
            alpha = 0.08 + seed * 0.24;
          } else {
            const waveA = Math.sin(nx * 6.5 - t * 1.6 + ny * 3.2);
            const waveB = Math.cos(ny * 5.2 + t * 1.15 - nx * 4.1);
            const shimmer = Math.sin(t * (1.8 + seed * 2.6) + seed * 6.283);
            const field = (waveA + waveB) * 0.25 + 0.5;
            const spark = shimmer > 0.72 && seed > 0.45 ? 0.34 : 0;
            alpha = Math.min(0.68, (0.05 + field * 0.24 + spark) * wake);
          }

          ctx.fillStyle = `rgba(232, 236, 240, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!reduced) {
        raf = window.requestAnimationFrame(render);
      }
    }

    resize();
    start = performance.now();
    render(start);

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            resize();
            if (reduced) render(performance.now());
          })
        : null;
    observer?.observe(canvas);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [variant]);

  return (
    <div className={styles.overlay} data-variant={variant} role="status" aria-live="polite">
      <div className={styles.frameShell}>
        <div className={styles.frameMeta}>
          <span className={styles.frameName}># {label}</span>
          <span className={styles.stagePill}>
            <SparkleIcon size={12} weight="fill" className={styles.spark} aria-hidden="true" />
            <span>{stage}</span>
          </span>
        </div>
        <div className={styles.matrixSurface}>
          <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
