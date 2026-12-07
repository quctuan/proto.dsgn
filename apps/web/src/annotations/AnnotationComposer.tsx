'use client';

import { useState, type CSSProperties } from 'react';
import styles from './Annotations.module.css';

export function AnnotationComposer({
  anchor,
  onAdd,
  onCancel,
}: {
  anchor: { x: number; y: number };
  onAdd: (note: string) => void;
  onCancel: () => void;
}) {
  const [note, setNote] = useState('');

  return (
    <form
      className={styles.composer}
      aria-label="New annotation"
      style={{ '--anchor-x': `${anchor.x}px`, '--anchor-y': `${anchor.y}px` } as CSSProperties}
      onSubmit={(event) => {
        event.preventDefault();
        const feedback = note.trim();
        if (feedback) onAdd(feedback);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <textarea
        autoFocus
        name="feedback"
        className={styles.composerInput}
        aria-label="Annotation note"
        placeholder="What should change?"
        rows={3}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
      <div className={styles.composerActions}>
        <button type="button" className={styles.secondaryBtn} onClick={onCancel}>Cancel</button>
        <button type="submit" className={styles.primaryBtn} disabled={!note.trim()}>Add</button>
      </div>
    </form>
  );
}
