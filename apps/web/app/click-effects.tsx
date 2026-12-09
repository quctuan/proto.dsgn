'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styles from './click-effects.module.css';

type Burst = { id: number; x: number; y: number; surface: HTMLElement };
const rays = [0, 90, 180, 270];
const sparks = [30, 60, 120, 150, 210, 240, 300, 330];

export function ClickEffects() {
  const [bursts, setBursts] = useState<Burst[]>([]);
  const nextId = useRef(0);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    function click(event: MouseEvent) {
      if (reduced.matches || event.button !== 0 || event.detail < 1) return;
      const dialog = event.composedPath().find(node => node instanceof HTMLDialogElement && node.open);
      const burst = {
        id: nextId.current++,
        x: event.clientX,
        y: event.clientY,
        surface: dialog instanceof HTMLElement ? dialog : document.body,
      };
      setBursts(current => [...current.slice(-7), burst]);
    }
    function updateMotion() {
      if (reduced.matches) setBursts([]);
    }

    document.addEventListener('click', click, { capture: true, passive: true });
    reduced.addEventListener('change', updateMotion);
    return () => {
      document.removeEventListener('click', click, true);
      reduced.removeEventListener('change', updateMotion);
    };
  }, []);

  // Originkit's Sniper geometry uses four spokes and eight outward sparks.
  return bursts.map(({ id, x, y, surface }) => createPortal(
    <svg aria-hidden="true" className={styles.burst} data-click-effect=""
      viewBox="-45 -45 90 90" style={{ left: x, top: y }}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget) setBursts(current => current.filter(burst => burst.id !== id));
      }}>
      {rays.map(angle => <g key={angle} transform={`rotate(${angle})`}>
        <path className={styles.ray} d="M0 0H18" />
      </g>)}
      {sparks.map(angle => <g key={angle} transform={`rotate(${angle})`}>
        <rect className={styles.spark} x={-1} y={-1} width={2} height={2} />
      </g>)}
    </svg>,
    surface,
    id,
  ));
}
