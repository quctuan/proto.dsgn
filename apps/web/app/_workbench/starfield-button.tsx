'use client';

import { animate, useInView, useMotionValue, useReducedMotion } from 'motion/react';
import { forwardRef, useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import styles from './starfield-button.module.css';

// Adapted from the supplied OriginKit Starfield Button. Keep the original
// arc-length path, seeded pixel grid, and reveal timing at Proto's button size.
const borderWidth = 2;
const lapSeconds = 5;
const cellSize = 4;
const pixelSize = Math.round(cellSize * 0.62);
const revealTransition = { type: 'tween', duration: 0.6, ease: [0.44, 0, 0.56, 1] } as const;

function seed(index: number, salt: number) {
  const value = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function orbitPoint(turn: number, width: number, height: number, cornerRadius: number) {
  const radius = Math.min(cornerRadius, width / 2, height / 2);
  const horizontal = width - 2 * radius;
  const vertical = height - 2 * radius;
  const arc = Math.PI * radius / 2;
  const perimeter = 2 * horizontal + 2 * vertical + 4 * arc;
  // Start at the center of the top edge, with positive travel clockwise.
  let distance = (((turn % 1 + 1) % 1) * perimeter + horizontal / 2) % perimeter;
  if (distance < horizontal) return { x: radius + distance, y: 0 };
  distance -= horizontal;
  if (distance < arc) return { x: width - radius + radius * Math.sin(distance / radius), y: radius - radius * Math.cos(distance / radius) };
  distance -= arc;
  if (distance < vertical) return { x: width, y: radius + distance };
  distance -= vertical;
  if (distance < arc) return { x: width - radius + radius * Math.cos(distance / radius), y: height - radius + radius * Math.sin(distance / radius) };
  distance -= arc;
  if (distance < horizontal) return { x: width - radius - distance, y: height };
  distance -= horizontal;
  if (distance < arc) return { x: radius - radius * Math.sin(distance / radius), y: height - radius + radius * Math.cos(distance / radius) };
  distance -= arc;
  if (distance < vertical) return { x: 0, y: height - radius - distance };
  distance -= vertical;
  return { x: radius - radius * Math.cos(distance / radius), y: radius - radius * Math.sin(distance / radius) };
}

function makePixels(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return [];
  const safeWidth = Math.min(width, 1024);
  const safeHeight = Math.min(height, 256);
  const columns = Math.max(1, Math.min(256, Math.floor(safeWidth / cellSize)));
  const rows = Math.max(1, Math.min(64, Math.floor(safeHeight / cellSize)));
  const maxDistance = Math.hypot(safeWidth / 2, safeHeight / 2) || 1;
  return Array.from({ length: columns * rows }, (_, i) => {
    const x = ((i % columns) + 0.5 - columns / 2) * cellSize;
    const y = (Math.floor(i / columns) + 0.5 - rows / 2) * cellSize;
    const brightness = seed(i, 1) < 0.5 ? 0.5 + seed(i, 2) * 0.5 : 0.05 + seed(i, 3) * 0.18;
    return {
      x: x + (safeWidth - pixelSize) / 2,
      y: y + (safeHeight - pixelSize) / 2,
      brightness: brightness * (1 - 0.45 * Math.hypot(x, y) / maxDistance),
      speed: 0.6 + seed(i, 4) * 2.4,
      phase: seed(i, 5) * Math.PI * 2,
    };
  });
}

function usePrefersReducedMotion() {
  const motionReduced = useReducedMotion();
  const [mediaReduced, setMediaReduced] = useState<boolean | null>(null);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setMediaReduced(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return mediaReduced ?? Boolean(motionReduced);
}

type Props = Pick<ComponentPropsWithoutRef<'button'>, 'children' | 'disabled' | 'onClick'>;

export const StarfieldButton = forwardRef<HTMLButtonElement, Props>(function StarfieldButton({ children, disabled, ...props }, ref) {
  const ringRef = useRef<HTMLSpanElement>(null);
  const lightRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rimRef = useRef<HTMLSpanElement>(null);
  const inView = useInView(ringRef);
  const reducedMotion = usePrefersReducedMotion();
  const reveal = useMotionValue(0);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const revealed = !disabled && (hovered || keyboardFocus);

  useEffect(() => {
    if (reducedMotion || !inView || disabled) {
      reveal.set(revealed ? 1 : 0);
      return;
    }
    const animation = animate(reveal, revealed ? 1 : 0, revealTransition);
    return () => animation.stop();
  }, [disabled, inView, reducedMotion, reveal, revealed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ring = ringRef.current;
    const light = lightRef.current;
    const rim = rimRef.current;
    if (!canvas || !ring || !light || !rim || !inView || disabled) return;

    const context = canvas.getContext('2d');
    const halfBorder = borderWidth / 2;
    let width = 0;
    let height = 0;
    let radius = 0;
    let pixels: ReturnType<typeof makePixels> = [];
    let visiblePixels = false;

    const paint = (time: number) => {
      const strength = reveal.get();
      rim.style.opacity = String(strength);
      const point = orbitPoint(-time / lapSeconds, width + borderWidth, height + borderWidth, radius);
      light.style.transform = `translate3d(${point.x + halfBorder}px, ${point.y + halfBorder}px, 0)`;
      if (!context || (!visiblePixels && strength < 0.001)) return;

      context.clearRect(0, 0, width, height);
      visiblePixels = strength >= 0.001;
      if (!visiblePixels) return;
      for (const pixel of pixels) {
        const twinkle = 0.55 + 0.45 * Math.sin(time * pixel.speed + pixel.phase);
        const alpha = pixel.brightness * twinkle * strength;
        if (alpha <= 0.002) continue;
        context.globalAlpha = alpha;
        context.fillRect(pixel.x, pixel.y, pixelSize, pixelSize);
      }
    };

    const resize = () => {
      const nextWidth = canvas.clientWidth;
      const nextHeight = canvas.clientHeight;
      if (!Number.isFinite(nextWidth) || !Number.isFinite(nextHeight) || nextWidth <= 0 || nextHeight <= 0) return;
      if (nextWidth === width && nextHeight === height) return;
      width = nextWidth;
      height = nextHeight;
      radius = Math.max(0, parseFloat(getComputedStyle(ring).borderTopLeftRadius) - halfBorder);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      if (context) {
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.fillStyle = getComputedStyle(canvas).color;
        context.globalCompositeOperation = 'lighter';
      }
      pixels = makePixels(width, height);
      paint(reducedMotion ? 0 : performance.now() / 1000);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(ring);
    const unsubscribe = reducedMotion ? reveal.on('change', () => paint(0)) : undefined;
    const ticker = reducedMotion ? undefined : animate(0, 1, {
      duration: 1,
      ease: 'linear',
      repeat: Infinity,
      onUpdate: () => paint(performance.now() / 1000),
    });
    return () => {
      ticker?.stop();
      unsubscribe?.();
      observer.disconnect();
    };
  }, [disabled, inView, reducedMotion, reveal]);

  return (
    <button {...props} ref={ref} className={styles.button} type="button" disabled={disabled}
      onPointerEnter={event => { if (event.pointerType !== 'touch') setHovered(true); }}
      onPointerLeave={() => setHovered(false)}
      onFocus={event => setKeyboardFocus(event.currentTarget.matches(':focus-visible'))}
      onBlur={() => setKeyboardFocus(false)}>
      <span ref={ringRef} className={styles.ring} aria-hidden="true"><span ref={lightRef} className={styles.light} /></span>
      <span className={styles.face} aria-hidden="true">
        <canvas ref={canvasRef} className={styles.pixels} />
        <span ref={rimRef} className={styles.rim} />
      </span>
      <span className={styles.label}>{children}</span>
    </button>
  );
});
