'use client';

// Adapted from beUI Input (MIT). See LICENSE.beui.
import type { InputHTMLAttributes, ReactNode } from 'react';
import styles from './comment-thread.module.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  leftIcon?: ReactNode;
  onChange: (value: string) => void;
};

export function BeuiInput({ leftIcon, onChange, ...inputProps }: Props) {
  return (
    <label className={styles.search}>
      {leftIcon && (
        <span aria-hidden="true" className={styles.searchIcon}>{leftIcon}</span>
      )}
      <input {...inputProps} data-focus-surface="parent" onChange={event => onChange(event.target.value)} />
    </label>
  );
}
