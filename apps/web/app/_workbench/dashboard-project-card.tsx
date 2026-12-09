'use client';

import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/ssr/DotsThree';
import { useRef, type KeyboardEvent } from 'react';
import type { WorkbenchProjectSummary } from '@open-design/contracts';
import { followCloudLink, navigateCloudLink } from './cloud-navigation';
import { ProjectMenuItems, type DashboardMenuItem } from './dashboard-menu';
import { ContextContent, ContextMenu, DropdownContent, DropdownMenu } from './proto-menu';
import { ProjectCover } from './project-cover';
import styles from './cloud-entry.module.css';

export function projectHref(id: string) {
  return '/?project=' + encodeURIComponent(id);
}

const timeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'always' });

export function editedTime(value: string, now: number): string {
  const editedAt = Date.parse(value);
  if (!Number.isFinite(editedAt)) return '';
  const minutes = Math.floor(Math.max(0, now - editedAt) / 60_000);
  if (minutes === 0) return 'Edited just now';
  const units = [[525600, 'year'], [43200, 'month'], [10080, 'week'], [1440, 'day'], [60, 'hour'], [1, 'minute']] as const;
  const unit = units.find(([size]) => minutes >= size);
  return unit ? 'Edited ' + timeFormat.format(-Math.floor(minutes / unit[0]), unit[1]) : 'Edited just now';
}

export function DashboardProjectCard({ project, userId, now, selected, sections, onSelect }: {
  project: WorkbenchProjectSummary;
  userId: string;
  now: number;
  selected: boolean;
  sections: DashboardMenuItem[][];
  onSelect: () => void;
}) {
  const tile = useRef<HTMLLIElement>(null);
  const actionTrigger = useRef<HTMLButtonElement>(null);
  const interactedOutside = useRef(false);
  const getCard = () => tile.current?.querySelector<HTMLElement>('[data-project-card]') ?? null;
  const href = projectHref(project.id);
  const trashed = Boolean(project.trashed_at);
  const description = selected ? project.title + ', selected' : project.title;
  const actionLabel = 'Actions for ' + project.title;
  const details = <>
    <ProjectCover key={`${project.entry_file}:${project.updated_at}`} project={project.id}
      entry={project.entry_file} updatedAt={project.updated_at} userId={userId} trashed={trashed} />
    <span className={styles.projectCardInfo}>
      <span className={styles.projectCardTop}>
        <span className={styles.projectTitle} title={project.title}>{project.title}</span>
        {!trashed && <ArrowUpRightIcon size={15} aria-hidden="true" className={styles.projectArrow} />}
      </span>
      <time dateTime={project.updated_at} className={styles.projectMeta}>{editedTime(project.updated_at, now)}</time>
    </span>
  </>;

  function keyboardMenu(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    event.currentTarget.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, clientX: left, clientY: bottom,
    }));
  }

  return <li ref={tile} className={styles.projectTile} data-selected={selected || undefined}>
    <ContextMenu.Root modal={false} onOpenChange={open => { if (open) onSelect(); }}>
      <ContextMenu.Trigger asChild>
        {trashed ? <button type="button" data-project-card="" className={styles.projectCard} aria-pressed={selected} aria-label={project.title}
          onClick={onSelect} onKeyDown={keyboardMenu}>{details}</button>
          : <a href={href} data-project-card="" className={styles.projectCard} aria-label={description}
            onClick={event => {
              if (event.detail === 0) { followCloudLink(event); return; }
              if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
              event.preventDefault();
              onSelect();
            }}
            onDoubleClick={event => {
              if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
              event.preventDefault();
              navigateCloudLink(href);
            }} onKeyDown={keyboardMenu}>{details}</a>}
      </ContextMenu.Trigger>
      <ContextContent aria-label={actionLabel} onInteractOutside={() => { interactedOutside.current = true; }}
        onCloseAutoFocus={event => {
          // The context menu is anchored at the pointer. Restore keyboard focus to the card.
          if (!interactedOutside.current && document.activeElement === document.body) {
            event.preventDefault();
            getCard()?.focus({ preventScroll: true });
          }
          interactedOutside.current = false;
        }}>
        <ProjectMenuItems sections={sections} getAnchor={getCard} primitives={ContextMenu} />
      </ContextContent>
    </ContextMenu.Root>
    <DropdownMenu.Root modal={false} onOpenChange={open => { if (open) onSelect(); }}>
      <DropdownMenu.Trigger asChild>
        <button ref={actionTrigger} type="button" className={styles.projectActions} aria-label={actionLabel}>
          <DotsThreeIcon size={18} weight="bold" aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownContent align="end" aria-label={actionLabel}>
        <ProjectMenuItems sections={sections} getAnchor={() => actionTrigger.current} primitives={DropdownMenu} />
      </DropdownContent>
    </DropdownMenu.Root>
  </li>;
}
