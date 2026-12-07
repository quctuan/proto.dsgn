'use client';

// Adapted from beUI Shared Layout Background, MIT. See LICENSE.beui.
import { motion, useReducedMotion } from 'motion/react';
import { Children, cloneElement, isValidElement, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import styles from './screens-board.module.css';

export function SharedLayoutBg({ children, className, id, label }: {
  children: ReactNode;
  className?: string;
  id: string;
  label: string;
}) {
  const layoutId = useId();
  const reduced = useReducedMotion();
  const hovered = useRef<number | null>(null);
  const [active, setActive] = useState<number | null>(null);

  return (
    <motion.div
      layoutRoot
      className={className}
      id={id}
      role="group"
      aria-label={label}
      onPointerLeave={() => {
        hovered.current = null;
        if (!document.activeElement?.matches(':focus-visible')) setActive(null);
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setActive(hovered.current);
      }}
    >
      {Children.map(children, (child, index) => {
        if (!isValidElement<ButtonHTMLAttributes<HTMLButtonElement>>(child)) return child;
        return cloneElement(child, {
          onPointerEnter: event => {
            if (event.pointerType === 'touch') return;
            hovered.current = index;
            setActive(index);
          },
          onFocus: () => setActive(index),
        }, <>
          {active === index && (
            <motion.span
              aria-hidden="true"
              className={styles.deviceHighlight}
              layoutId={layoutId}
              transition={reduced ? { duration: 0 } : { duration: .14, ease: [.2, 0, 0, 1] }}
            />
          )}
          {child.props.children}
        </>);
      })}
    </motion.div>
  );
}
