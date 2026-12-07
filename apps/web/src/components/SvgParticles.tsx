'use client';

import { useEffect, useRef } from 'react';
import styles from './SvgParticles.module.css';

/** Exact Proto.dsgn 6x6 XOR Frames symbol matrix (20 lit pixels). */
export const PROTO_SYMBOL_MATRIX: readonly string[] = [
  '111100',
  '100100',
  '101011',
  '110101',
  '001001',
  '001111',
];

export interface SvgParticlesProps {
  /** Pixel matrix mask to sample into interactive particles (defaults to Proto.dsgn XOR symbol). */
  matrix?: readonly string[];
  /** Number of particles per row/column inside each lit symbol pixel cell (default: 9 -> 1,620 particles). */
  densityPerCell?: number;
  /** Radius in CSS px where cursor interacts with particles (default: 112). */
  interactionRadius?: number;
  /** Repulsion impulse multiplier near pointer (default: 1). */
  interactionStrength?: number;
  /** Particle color palette (monochrome Proto ramp by default). */
  colors?: readonly string[];
  /** Accessible label for the canvas graphic. */
  ariaLabel?: string;
  className?: string;
}

interface Particle {
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  scatterX: number;
  scatterY: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  delay: number;
  color: string;
}

const DEFAULT_COLORS = ['#FFFFFF', '#F5F5F5', '#E2E2E2', '#BDBDBD'] as const;

/** Intro choreography timings (ms): burst outward -> brief full-frame float -> converge to logo. */
const DISPERSE_MS = 780;
const HOLD_SCATTER_MS = 260;
const CONVERGE_START_MS = DISPERSE_MS + HOLD_SCATTER_MS;
const CONVERGE_DURATION_MS = 1280;
const INTRO_TOTAL_MS = CONVERGE_START_MS + CONVERGE_DURATION_MS;

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function SvgParticles({
  matrix = PROTO_SYMBOL_MATRIX,
  densityPerCell = 10,
  interactionRadius = 136,
  interactionStrength = 1,
  colors = DEFAULT_COLORS,
  ariaLabel = 'Interactive Proto.dsgn symbol particle field',
  className = '',
}: SvgParticlesProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let particles: Particle[] = [];
    let rafId: number | null = null;
    let inView = true;
    let docVisible = typeof document === 'undefined' ? true : !document.hidden;
    let introDone = reducedMotion;
    let introStart = performance.now();

    const pointer = {
      x: -9999,
      y: -9999,
      active: false,
    };

    const buildParticles = (w: number, h: number, preserveSettled: boolean) => {
      const rows = matrix.length;
      const cols = matrix[0]?.length ?? 6;
      const symbolSpan = Math.min(w * 0.66, h * 0.64, 460);
      const cellStep = symbolSpan / Math.max(rows, cols);
      const cellGap = cellStep * 0.11;
      const cellSize = cellStep - cellGap;
      const originX = (w - cols * cellStep) / 2;
      const originY = (h - rows * cellStep) / 2;

      const sub = Math.max(4, Math.min(12, densityPerCell));
      const subStep = cellSize / sub;
      const next: Particle[] = [];

      // Deterministic PRNG for clean full-canvas starfield distribution
      let seed = 4201;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };

      const pad = 14;
      const spanW = Math.max(1, w - pad * 2);
      const spanH = Math.max(1, h - pad * 2);

      for (let r = 0; r < rows; r += 1) {
        const row = matrix[r] ?? '';
        for (let c = 0; c < cols; c += 1) {
          if (row[c] !== '1') continue;
          const cellX = originX + c * cellStep + cellGap / 2;
          const cellY = originY + r * cellStep + cellGap / 2;

          for (let sr = 0; sr < sub; sr += 1) {
            for (let sc = 0; sc < sub; sc += 1) {
              const jitterX = (rand() - 0.5) * subStep * 0.42;
              const jitterY = (rand() - 0.5) * subStep * 0.42;
              const homeX = cellX + (sc + 0.5) * subStep + jitterX;
              const homeY = cellY + (sr + 0.5) * subStep + jitterY;

              // Full-frame starfield target for the initial disperse burst
              const scatterX = pad + rand() * spanW;
              const scatterY = pad + rand() * spanH;

              const colorIdx = Math.floor(rand() * colors.length);
              next.push({
                x: homeX,
                y: homeY,
                homeX,
                homeY,
                scatterX,
                scatterY,
                vx: 0,
                vy: 0,
                size: Math.max(1.35, Math.min(2.4, subStep * 0.35 + (rand() - 0.5) * 0.38)),
                alpha: 0.68 + rand() * 0.32,
                delay: rand() * 260,
                color: colors[colorIdx] ?? '#FFFFFF',
              });
            }
          }
        }
      }

      particles = next;
      if (preserveSettled) {
        introDone = true;
      }
    };

    const drawParticles = (highlightMotion: boolean) => {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]!;
        const speedMag = highlightMotion ? Math.min(1, Math.hypot(p.vx, p.vy) * 0.2) : 0;
        ctx.globalAlpha = Math.min(1, p.alpha + speedMag * 0.25);
        ctx.fillStyle = speedMag > 0.28 ? '#FFFFFF' : p.color;
        const drawSize = p.size + speedMag * 0.45;
        ctx.fillRect(p.x - drawSize / 2, p.y - drawSize / 2, drawSize, drawSize);
      }
      ctx.globalAlpha = 1;
    };

    const startLoop = () => {
      if (reducedMotion || rafId !== null || !inView || !docVisible) return;
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const resize = (isInitial: boolean) => {
      const rect = container.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      buildParticles(width, height, !isInitial && introDone);
      if (reducedMotion || (!isInitial && introDone && !pointer.active)) {
        drawParticles(false);
      }
    };

    const tick = (now: number) => {
      rafId = null;
      if (!inView || !docVisible) return;

      if (!introDone) {
        const elapsed = now - introStart;

        if (elapsed < DISPERSE_MS) {
          // Phase 1: Bung tỏa — explode outward from the symbol across the full canvas
          const raw = Math.min(1, elapsed / DISPERSE_MS);
          for (let i = 0; i < particles.length; i += 1) {
            const p = particles[i]!;
            const localT = Math.max(0, Math.min(1, (elapsed - p.delay * 0.35) / (DISPERSE_MS - p.delay * 0.35)));
            const e = easeOutExpo(localT);
            p.x = p.homeX + (p.scatterX - p.homeX) * e;
            p.y = p.homeY + (p.scatterY - p.homeY) * e;
          }
          if (raw < 1) {
            drawParticles(false);
            rafId = window.requestAnimationFrame(tick);
            return;
          }
        } else if (elapsed < CONVERGE_START_MS) {
          // Brief suspended starfield drift across the full canvas
          const holdT = (elapsed - DISPERSE_MS) / HOLD_SCATTER_MS;
          for (let i = 0; i < particles.length; i += 1) {
            const p = particles[i]!;
            const drift = Math.sin(holdT * Math.PI + p.delay) * 2.2;
            p.x = p.scatterX + drift;
            p.y = p.scatterY + Math.cos(holdT * Math.PI + p.delay) * 2.2;
          }
          drawParticles(false);
          rafId = window.requestAnimationFrame(tick);
          return;
        } else {
          // Phase 2: Hội tụ — smoothly pull every particle into the crisp Proto symbol
          const convergeElapsed = elapsed - CONVERGE_START_MS;
          let allArrived = true;
          for (let i = 0; i < particles.length; i += 1) {
            const p = particles[i]!;
            const dur = Math.max(420, CONVERGE_DURATION_MS - p.delay);
            const localT = Math.max(0, Math.min(1, (convergeElapsed - p.delay * 0.55) / dur));
            if (localT < 1) allArrived = false;
            const e = easeInOutCubic(localT);
            p.x = p.scatterX + (p.homeX - p.scatterX) * e;
            p.y = p.scatterY + (p.homeY - p.scatterY) * e;
          }
          drawParticles(false);
          if (allArrived || elapsed >= INTRO_TOTAL_MS + 260) {
            for (let i = 0; i < particles.length; i += 1) {
              const p = particles[i]!;
              p.x = p.homeX;
              p.y = p.homeY;
              p.vx = 0;
              p.vy = 0;
            }
            introDone = true;
            drawParticles(false);
            if (pointer.active) {
              rafId = window.requestAnimationFrame(tick);
            }
            return;
          }
          rafId = window.requestAnimationFrame(tick);
          return;
        }

        drawParticles(false);
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      // Post-intro: hover-only physics (zero idle motion; sleeps when settled)
      const radius = interactionRadius;
      const radiusSq = radius * radius;
      const strength = interactionStrength;
      let anyMoving = false;

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]!;

        if (pointer.active) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < radiusSq && distSq > 0.01) {
            const dist = Math.sqrt(distSq);
            const falloff = (1 - dist / radius) * (1 - dist / radius);
            const push = 9.5 * strength * falloff;
            const nx = dx / dist;
            const ny = dy / dist;
            p.vx += nx * push - ny * push * 0.14;
            p.vy += ny * push + nx * push * 0.14;
          }
        }

        const homeDx = p.homeX - p.x;
        const homeDy = p.homeY - p.y;
        p.vx = (p.vx + homeDx * 0.095) * 0.81;
        p.vy = (p.vy + homeDy * 0.095) * 0.81;
        p.x += p.vx;
        p.y += p.vy;

        if (
          Math.abs(homeDx) > 0.08 ||
          Math.abs(homeDy) > 0.08 ||
          Math.abs(p.vx) > 0.04 ||
          Math.abs(p.vy) > 0.04
        ) {
          anyMoving = true;
        } else {
          p.x = p.homeX;
          p.y = p.homeY;
          p.vx = 0;
          p.vy = 0;
        }
      }

      drawParticles(true);

      if (anyMoving || pointer.active) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
      startLoop();
    };

    const onPointerLeave = () => {
      pointer.active = false;
      pointer.x = -9999;
      pointer.y = -9999;
      startLoop();
    };

    const onVisibility = () => {
      docVisible = !document.hidden;
      if (docVisible) {
        if (!introDone || pointer.active) startLoop();
      } else {
        stopLoop();
      }
    };

    introStart = performance.now();
    resize(true);
    if (!reducedMotion) {
      startLoop();
    } else {
      drawParticles(false);
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => resize(false));
      resizeObserver.observe(container);
    }

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver(
        ([entry]) => {
          if (!entry) return;
          inView = entry.isIntersecting;
          if (inView && (!introDone || pointer.active)) startLoop();
          else if (!inView) stopLoop();
        },
        { threshold: 0.01 },
      );
      intersectionObserver.observe(container);
    }

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stopLoop();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [matrix, densityPerCell, interactionRadius, interactionStrength, colors]);

  return (
    <div
      ref={containerRef}
      className={`${styles.stage} ${className}`.trim()}
      data-testid="onboarding-svg-particles"
    >
      <canvas ref={canvasRef} className={styles.canvas} role="img" aria-label={ariaLabel} />
    </div>
  );
}
