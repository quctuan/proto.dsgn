'use client';

import type { ReactNode } from 'react';
import { ProtoLoader } from './ProtoLoader';
import styles from './ProtoLoadingOverlay.module.css';

export interface ProtoLoadingOverlayProps {
  /** 'fullscreen' covers the entire viewport (fixed inset-0); 'panel' fills a positioned container. */
  variant?: 'fullscreen' | 'panel';
  /** Visible status caption below the animated pixel mark. */
  label?: string;
  /** Size of the pixel loader in CSS pixels (default: 36 for fullscreen, 28 for panel). */
  loaderSize?: number;
  /** Optional action button(s) rendered below the caption (e.g. Retry). */
  action?: ReactNode;
  /** Optional role override ('alert' when surfacing a load error). */
  role?: 'status' | 'alert';
  className?: string;
}

export function ProtoLoadingOverlay({
  variant = 'fullscreen',
  label = 'Loading…',
  loaderSize,
  action,
  role = 'status',
  className = '',
}: ProtoLoadingOverlayProps) {
  const size = loaderSize ?? (variant === 'fullscreen' ? 36 : 28);
  return (
    <div
      className={`${styles.overlay} ${className}`.trim()}
      data-variant={variant}
      data-testid="proto-loading-overlay"
      role={role}
      aria-live={role === 'alert' ? 'assertive' : 'polite'}
    >
      <div className={styles.card}>
        <div className={styles.loaderWrap}>
          <ProtoLoader size={size} decorative />
        </div>
        {label && <p className={styles.label}>{label}</p>}
        {action && <div className={styles.actions}>{action}</div>}
      </div>
    </div>
  );
}
