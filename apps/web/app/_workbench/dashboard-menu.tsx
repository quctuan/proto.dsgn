'use client';

import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { FolderIcon } from '@phosphor-icons/react/dist/ssr/Folder';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { Fragment, useRef } from 'react';
import { DropdownContent, DropdownMenu, menuStyles } from './proto-menu';
import styles from './cloud-entry.module.css';

export type DashboardMenuItem = {
  label: string;
  action: (anchor: HTMLElement) => void;
  disabled?: boolean;
  danger?: boolean;
};

export function WorkspaceMenu({ name, selected, workspaces, onSelect, onCreate }: {
  name: string;
  selected: string | null | undefined;
  workspaces: Array<{ id: string; name: string }> | undefined;
  onSelect: (id: string | null) => void;
  onCreate: () => void;
}) {
  const creating = useRef(false);
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <button type="button" className={styles.workspaceSelect} title={name} aria-label={`Workspace: ${name}`} disabled={!workspaces}>
        <FolderIcon size={17} aria-hidden="true" />
        <span>{name}</span>
        <CaretDownIcon size={12} aria-hidden="true" />
      </button>
    </DropdownMenu.Trigger>
    <DropdownContent align="start" aria-label="Workspaces" className={styles.workspaceMenu} onCloseAutoFocus={event => {
      if (creating.current) event.preventDefault();
      creating.current = false;
    }}>
      <DropdownMenu.RadioGroup value={selected ?? ''} onValueChange={id => onSelect(id || null)}>
        {[{ id: '', name: 'All workspaces' }, ...(workspaces ?? [])].map(workspace =>
          <DropdownMenu.RadioItem key={workspace.id} value={workspace.id} textValue={workspace.name} className={`${menuStyles.menuItem} ${styles.dashboardMenuItem}`}>
            <span>{workspace.name}</span>
            <DropdownMenu.ItemIndicator><CheckIcon size={15} aria-hidden="true" /></DropdownMenu.ItemIndicator>
          </DropdownMenu.RadioItem>
        )}
      </DropdownMenu.RadioGroup>
      <DropdownMenu.Separator className={menuStyles.menuSeparator} />
      <DropdownMenu.Item className={menuStyles.menuItem} onSelect={() => {
        creating.current = true;
        onCreate();
      }}>New workspace…</DropdownMenu.Item>
    </DropdownContent>
  </DropdownMenu.Root>;
}

export function ProjectMenuItems({ sections, getAnchor, primitives }: {
  sections: DashboardMenuItem[][];
  getAnchor: () => HTMLElement | null;
  primitives: Pick<typeof DropdownMenu, 'Item' | 'Separator'>;
}) {
  const { Item, Separator } = primitives;
  return sections.map((section, index) => <Fragment key={section[0]?.label}>
    {index > 0 && <Separator className={menuStyles.menuSeparator} />}
    {section.map(item => <Item key={item.label} className={`${menuStyles.menuItem} ${styles.dashboardMenuItem}`}
      disabled={item.disabled} data-variant={item.danger ? 'destructive' : undefined} onSelect={() => {
        const anchor = getAnchor();
        if (anchor) item.action(anchor);
      }}>
      <span>{item.label}</span>
    </Item>)}
  </Fragment>);
}
