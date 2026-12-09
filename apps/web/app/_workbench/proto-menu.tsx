'use client';

import * as ContextMenu from '@radix-ui/react-context-menu';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Glass } from 'glisse';
import { forwardRef, type ComponentPropsWithoutRef, type HTMLAttributes } from 'react';
import 'glisse/styles.css';
import styles from './proto-ui.module.css';

function menuClass(className?: string) {
  return className ? styles.menu + ' ' + className : styles.menu;
}

export const GlassSurface = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function GlassSurface(props, ref) {
  if (typeof ResizeObserver === 'undefined') return <div {...props} ref={ref} />;
  return <Glass {...props} ref={ref} variant="regular" />;
});

type DropdownContentProps = Omit<ComponentPropsWithoutRef<typeof DropdownMenu.Content>, 'asChild'>;
type ContextContentProps = Omit<ComponentPropsWithoutRef<typeof ContextMenu.Content>, 'asChild'>;

export function DropdownContent({ children, className, sideOffset = 5, ...props }: DropdownContentProps) {
  return <DropdownMenu.Portal>
    <DropdownMenu.Content {...props} asChild className={menuClass(className)} sideOffset={sideOffset} collisionPadding={8} loop
      {...(props['aria-label'] ? { 'aria-labelledby': undefined } : {})}>
      <GlassSurface>{children}</GlassSurface>
    </DropdownMenu.Content>
  </DropdownMenu.Portal>;
}

export function ContextContent({ children, className, ...props }: ContextContentProps) {
  return <ContextMenu.Portal>
    <ContextMenu.Content {...props} asChild className={menuClass(className)} collisionPadding={8} loop>
      <GlassSurface>{children}</GlassSurface>
    </ContextMenu.Content>
  </ContextMenu.Portal>;
}

export { ContextMenu, DropdownMenu, styles as menuStyles };
