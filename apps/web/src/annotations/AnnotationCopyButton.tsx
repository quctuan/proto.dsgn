'use client';

import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CopyIcon as Copy } from '@phosphor-icons/react/dist/ssr/Copy';
import { forwardRef, useEffect, useRef, useState } from 'react';
import { formatAnnotationBatchMarkdown } from './format-handoff';
import type { AnnotationOutputDetail, UIAnnotation } from './types';
import styles from './Annotations.module.css';

export const AnnotationCopyButton = forwardRef<HTMLButtonElement, {
  annotations: readonly UIAnnotation[];
  detail: AnnotationOutputDetail;
}>(function AnnotationCopyButton({ annotations, detail }, ref) {
  const [message, setMessage] = useState('');
  const timer = useRef<number>();
  const copied = message === 'Markdown copied';

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    window.clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(formatAnnotationBatchMarkdown(annotations, { detail }));
      setMessage('Markdown copied');
      timer.current = window.setTimeout(() => setMessage(''), 1800);
    } catch {
      setMessage('Couldn’t copy Markdown. Try again.');
    }
  }

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`${styles.dockIconBtn} ${copied ? styles.dockIconBtnSuccess : ''}`}
        disabled={annotations.length === 0}
        aria-label="Copy annotations as Markdown"
        title="Copy annotations as Markdown"
        onClick={() => void copy()}
      >
        {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      </button>
      <span className={styles.copyMessage} role="status">{message}</span>
    </>
  );
});
