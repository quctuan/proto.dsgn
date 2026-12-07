'use client';

import type { CSSProperties } from 'react';
import styles from './ProtoBrand.module.css';

/** XOR Frames 6x6 pixel matrix — exact brand symbol from assets/brand-kit/svg/logo-mark.svg. */
const XOR_MATRIX: readonly string[] = [
  '111100',
  '100100',
  '101011',
  '110101',
  '001001',
  '001111',
];

const PAD = 6;
const STEP = (64 - PAD * 2) / 6;
const GAP = 0.85;
const CELL = STEP - GAP;

export interface ProtoLogoMarkProps {
  /** Square rendered size in CSS pixels (default: 20). */
  size?: number;
  className?: string;
  decorative?: boolean;
  label?: string;
}

export function ProtoLogoMark({
  size = 20,
  className = '',
  decorative = true,
  label = 'proto.dsgn',
}: ProtoLogoMarkProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? 'true' : undefined}
      className={`${styles.mark} ${className}`.trim()}
    >
      <g fill="currentColor">
        {XOR_MATRIX.flatMap((row, r) =>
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
    </svg>
  );
}

export interface ProtoWordmarkProps {
  /** Logo mark size in CSS pixels (default: 20). */
  size?: number;
  /** Wordmark font size in CSS pixels (default: 15). */
  fontSize?: number;
  /** Surface polarity (default: 'dark' -> white mark on dark surface). */
  tone?: 'dark' | 'light';
  className?: string;
}

export function ProtoWordmark({
  size = 20,
  fontSize = 15,
  tone = 'dark',
  className = '',
}: ProtoWordmarkProps) {
  const inlineStyle = { '--proto-wordmark-size': `${fontSize}px` } as CSSProperties;
  return (
    <span className={`${styles.wordmark} ${className}`.trim()} data-tone={tone} style={inlineStyle}>
      <ProtoLogoMark size={size} decorative />
      <span className={styles.wordmarkText}>
        <span className={styles.proto}>proto.</span>
        <span className={styles.dsgn}>dsgn</span>
      </span>
    </span>
  );
}
