'use client';

import { Button, Dialog, Input, VisuallyHidden } from '@open-design/components';
import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/ssr/DotsThree';
import { DotsSixVerticalIcon } from '@phosphor-icons/react/dist/ssr/DotsSixVertical';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type DragEvent, type FormEvent,
} from 'react';
import { DropdownMenu, menuStyles } from './proto-menu';
import styles from './workbench-page-switcher.module.css';
import ui from './proto-ui.module.css';

export interface WorkbenchPageSwitcherPage {
  pageId: string;
  name: string;
  position: number;
  archivedAt: string | null;
}

export interface WorkbenchPageSwitcherProps {
  inline?: boolean;
  filter?: string;
  pages: readonly WorkbenchPageSwitcherPage[];
  activePageId: string | null;
  canManage: boolean;
  loadState?: { status: 'loading' } | { status: 'error'; message: string; onRetry?: () => void };
  onSelect: (pageId: string) => void;
  /** Save, activate the new Page in Preview, and hand focus to the composer in the caller. */
  onCreate: (name: string) => Promise<void>;
  onRename: (pageId: string, name: string) => Promise<void>;
  /** Receives the complete order of active Pages. */
  onReorder: (pageIds: string[]) => Promise<void>;
  /** The caller applies any active/default Page replacement when saving. */
  onArchive: (pageId: string) => Promise<void>;
  /** Omit the name to restore with the saved name. */
  onRestore: (pageId: string, name?: string) => Promise<void>;
}

type NameEdit = { kind: 'create' } | { kind: 'rename' | 'restore'; pageId: string };
type DropTarget = { pageId: string; after: boolean };
type Notice = { pageId: string; message: string };

function hasName(pages: readonly WorkbenchPageSwitcherPage[], name: string, exceptId?: string) {
  return pages.some(page => page.pageId !== exceptId && page.name.trim().toLowerCase() === name.toLowerCase());
}

function PageActions({ page, busy, canMoveUp, canMoveDown, canArchive, onMove, onEdit }: {
  page: WorkbenchPageSwitcherPage;
  busy: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canArchive: boolean;
  onMove: (offset: -1 | 1) => void;
  onEdit: (action: 'rename' | 'archive', opener: HTMLButtonElement | null) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const transferredFocus = useRef(false);
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button ref={triggerRef} type="button" className={`${ui.button} ${styles.iconButton}`}
          aria-label={`Actions for ${page.name}`} title={`Actions for ${page.name}`} aria-disabled={busy || undefined}
          onPointerDown={event => { if (busy) event.preventDefault(); }}
          onKeyDown={event => {
            if (busy && ['Enter', ' ', 'ArrowDown'].includes(event.key)) event.preventDefault();
          }}>
          <DotsThreeIcon size={18} weight="bold" aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content className={`${menuStyles.menu} ${styles.actionsMenu}`} align="end"
        sideOffset={4} collisionPadding={8} loop
        onCloseAutoFocus={event => {
          if (transferredFocus.current) event.preventDefault();
          transferredFocus.current = false;
        }}>
        <DropdownMenu.Item className={menuStyles.menuItem} onSelect={() => {
          transferredFocus.current = true;
          onEdit('rename', triggerRef.current);
        }}>Rename</DropdownMenu.Item>
        <DropdownMenu.Item className={menuStyles.menuItem} disabled={!canMoveUp}
          onSelect={() => onMove(-1)}>Move up</DropdownMenu.Item>
        <DropdownMenu.Item className={menuStyles.menuItem} disabled={!canMoveDown}
          onSelect={() => onMove(1)}>Move down</DropdownMenu.Item>
        <DropdownMenu.Separator className={menuStyles.menuSeparator} />
        <DropdownMenu.Item className={menuStyles.menuItem} data-variant="destructive"
          disabled={!canArchive} aria-label={canArchive ? 'Archive' : 'Archive (keep at least one active Page)'}
          onSelect={() => {
            transferredFocus.current = true;
            onEdit('archive', triggerRef.current);
          }}>Archive</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}

function NameField({ name, error, busy, onChange }: {
  name: string;
  error: string;
  busy: boolean;
  onChange: (name: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const errorId = useId();

  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return <>
    <label htmlFor={id}>Page name</label>
    <Input ref={inputRef} id={id} className={`${ui.input} ${styles.nameInput}`} name="pageName"
      autoComplete="off" dir="auto" value={name} required readOnly={busy}
      aria-invalid={Boolean(error) || undefined} aria-describedby={error ? errorId : undefined}
      onChange={event => onChange(event.target.value)} />
    <p id={errorId} role="alert" className={styles.error}>{error}</p>
  </>;
}

export function WorkbenchPageSwitcher({
  inline = false, filter = "", pages, activePageId, canManage, loadState, onSelect, onCreate, onRename, onReorder, onArchive, onRestore,
}: WorkbenchPageSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<NameEdit | null>(null);
  const [draft, setDraft] = useState('');
  const [formError, setFormError] = useState('');
  const [archive, setArchive] = useState<WorkbenchPageSwitcherPage | null>(null);
  const [archiveError, setArchiveError] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [busy, setBusy] = useState(false);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const archivedSummaryRef = useRef<HTMLElement>(null);
  const actionOpener = useRef<HTMLButtonElement | null>(null);
  const focusAfterSave = useRef<'action' | 'panel' | null>(null);
  const saving = useRef(false);
  const draggedPageId = useRef<string | null>(null);
  const panelId = useId();
  const headingId = useId();
  const archiveTitleId = useId();
  const archiveDescriptionId = useId();

  const orderedPages = [...pages].sort((a, b) => a.position - b.position);
  const activePages = orderedPages.filter(page => page.archivedAt === null);
  const archivedPages = orderedPages.filter(page => page.archivedAt !== null);
  const activePage = activePages.find(page => page.pageId === activePageId);
  const triggerLabel = activePage?.name ?? 'Pages';
  const archivePage = canManage ? archive : null;
  const archiveAvailable = !loadState && activePages.length > 1
    && activePages.some(page => page.pageId === archivePage?.pageId);
  const editing = canManage && !loadState ? edit : null;
  const editLabel = editing?.kind === 'create' ? 'Create Page' : editing?.kind === 'rename' ? 'Rename Page' : 'Restore Page';

  function dismiss(restoreFocus = false) {
    setOpen(false);
    if (!saving.current) {
      setEdit(null);
      setNotice(null);
    }
    draggedPageId.current = null;
    setDropTarget(null);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!open || !trigger || !panel) return;
    const position = () => {
      const rect = trigger.getBoundingClientRect();
      const rtl = getComputedStyle(trigger).direction === 'rtl';
      panel.style.setProperty('--pages-anchor-start', `${rtl ? window.innerWidth - rect.right : rect.left}px`);
      panel.style.setProperty('--pages-space-above', `${rect.top}px`);
      panel.dir = rtl ? 'rtl' : 'ltr';
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(position) : null;
    observer?.observe(trigger);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      observer?.disconnect();
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open && !panelRef.current?.contains(document.activeElement)) {
      panelRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  useLayoutEffect(() => {
    const target = focusAfterSave.current;
    if (!target) return;
    focusAfterSave.current = null;
    if ((!inline && !open) || !panelRef.current) return;
    if (target === 'action') returnToAction();
    else panelRef.current.focus({ preventScroll: true });
  });

  useEffect(() => {
    if (!open || archivePage) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) dismiss();
    };
    const dismissOnFrameFocus = () => {
      if (document.activeElement instanceof HTMLIFrameElement) dismiss();
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    window.addEventListener('blur', dismissOnFrameFocus);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      window.removeEventListener('blur', dismissOnFrameFocus);
    };
  }, [open, archivePage]);

  function returnToAction() {
    const opener = actionOpener.current;
    if (opener?.isConnected) opener.focus();
    else (archivedSummaryRef.current ?? panelRef.current)?.focus();
  }

  function startEdit(next: NameEdit, name: string, opener: HTMLButtonElement | null, error = '') {
    actionOpener.current = opener;
    setDraft(name);
    setFormError(error);
    setEdit(next);
    setNotice(null);
  }

  async function mutate(
    save: () => Promise<void>,
    fallback: string,
    fail: (message: string) => void,
    succeed?: () => void,
  ) {
    if (!canManage || loadState || saving.current) return;
    saving.current = true;
    setBusy(true);
    setNotice(null);
    setAnnouncement('Saving Page changes…');
    try {
      await save();
    } catch (cause) {
      fail(cause instanceof Error && cause.message.trim() ? cause.message : fallback);
      setAnnouncement('');
      return;
    } finally {
      saving.current = false;
      setBusy(false);
    }
    setAnnouncement('');
    succeed?.();
  }

  function submitName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || saving.current) return;
    const name = draft.trim();
    const pageId = editing.kind === 'create' ? undefined : editing.pageId;
    const error = !name ? 'Enter a Page name.'
      : hasName(activePages, name, pageId) ? 'This name is already in use. Choose another name.' : '';
    setFormError(error);
    if (error) {
      event.currentTarget.querySelector('input')?.focus();
      return;
    }

    const editedPage = pages.find(page => page.pageId === pageId);
    const save = () => {
      switch (editing.kind) {
        case 'create': return onCreate(name);
        case 'rename': return onRename(editing.pageId, name);
        case 'restore': return onRestore(editing.pageId, name === editedPage?.name ? undefined : name);
      }
    };
    void mutate(save, `Could not ${editing.kind} the Page. Try again.`, setFormError, () => {
      if (editing.kind === 'create') {
        dismiss();
      } else {
        focusAfterSave.current = 'action';
        setEdit(null);
        setAnnouncement(editing.kind === 'rename' ? `Renamed to ${name}.` : `Restored ${name}.`);
      }
    });
  }

  function restore(page: WorkbenchPageSwitcherPage, opener: HTMLButtonElement) {
    if (hasName(activePages, page.name.trim())) {
      startEdit({ kind: 'restore', pageId: page.pageId }, page.name, opener,
        'This name is already in use. Choose another name.');
      return;
    }
    actionOpener.current = opener;
    void mutate(() => onRestore(page.pageId), 'Could not restore the Page. Try again.',
      error => startEdit({ kind: 'restore', pageId: page.pageId }, page.name, opener, error),
      () => {
        focusAfterSave.current = 'action';
        setAnnouncement(`Restored ${page.name}.`);
      });
  }

  function reorder(pageId: string, to: number) {
    const ids = activePages.map(page => page.pageId);
    const from = ids.indexOf(pageId);
    const page = activePages[from];
    if (!page || from === to || to < 0 || to >= ids.length) return;
    ids.splice(from, 1);
    ids.splice(to, 0, pageId);
    void mutate(() => onReorder(ids), 'Could not reorder the Pages. Try again.',
      message => setNotice({ pageId, message }),
      () => setAnnouncement(`${page.name} moved to position ${to + 1} of ${ids.length}.`));
  }

  function startDrag(event: DragEvent, pageId: string) {
    if (saving.current) {
      event.preventDefault();
      return;
    }
    draggedPageId.current = pageId;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-proto-page', pageId);
  }

  function endDrag() {
    draggedPageId.current = null;
    setDropTarget(null);
  }

  function targetForDrag(event: DragEvent<HTMLElement>, pageId: string) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { pageId, after: event.clientY >= rect.top + rect.height / 2 };
  }

  return (
    <div ref={rootRef} className={styles.root} data-inline={inline}
      onBlur={event => {
        const next = event.relatedTarget;
        if (open && !archivePage && next instanceof Node && !event.currentTarget.contains(next)) dismiss();
      }}
      onKeyDown={event => {
        if (open && !archivePage && event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          event.stopPropagation();
          dismiss(true);
        }
      }}>
      {!inline && <Button ref={triggerRef} className={`${ui.button} ${ui.outline} ${styles.trigger}`}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
        aria-description={activePage ? 'Open Pages' : undefined}
        data-state={open ? 'open' : 'closed'} title={triggerLabel}
        onClick={() => open ? dismiss(true) : setOpen(true)}>
        <bdi className={styles.triggerName}>{triggerLabel}</bdi>
        <CaretDownIcon size={13} weight="fill" aria-hidden="true" />
      </Button>}

      {(inline || open) && <div ref={panelRef} id={panelId} role={inline ? 'region' : 'dialog'} aria-labelledby={headingId}
        tabIndex={-1} className={styles.panel}>
        <header className={styles.header}>
          <h2 id={headingId}>Pages</h2>
          {canManage && <Button aria-label={inline ? "New Page" : undefined} className={`${ui.button} ${ui.ghost} ${styles.newButton}`}
            aria-disabled={busy || Boolean(loadState) || undefined}
            onClick={event => {
              if (!busy && !loadState) startEdit({ kind: 'create' }, '', event.currentTarget);
            }}>
            <PlusIcon size={16} aria-hidden="true" />{!inline && " New"}
          </Button>}
        </header>

        <VisuallyHidden role="status">{announcement}</VisuallyHidden>
        {loadState?.status === 'loading' && <p className={styles.state} role="status">Loading Pages…</p>}
        {loadState?.status === 'error' && <div className={styles.state}>
          <p role="alert">{loadState.message || 'Could not load Pages.'}</p>
          {loadState.onRetry && <Button className={`${ui.button} ${ui.outline}`} onClick={loadState.onRetry}>
            Try again
          </Button>}
        </div>}

        {editing && <form className={styles.nameForm} aria-label={editLabel} noValidate onSubmit={submitName}>
          <NameField key={editing.kind === 'create' ? editing.kind : `${editing.kind}:${editing.pageId}`}
            name={draft} error={formError} busy={busy}
            onChange={name => { setDraft(name); setFormError(''); }} />
          <div className={styles.formActions}>
            <Button className={`${ui.button} ${ui.ghost}`} aria-disabled={busy || undefined} onClick={() => {
              if (!saving.current) { returnToAction(); setEdit(null); }
            }}>Cancel</Button>
            <Button type="submit" className={`${ui.button} ${ui.primary} ${styles.primaryButton}`} aria-disabled={busy || undefined}>
              {editLabel}
            </Button>
          </div>
        </form>}

        {!loadState && (activePages.length ? <ul className={styles.list} aria-label="Active Pages">
          {activePages.map((page, index) => {
            if (filter && !page.name.toLowerCase().includes(filter.toLowerCase())) return null;
            const current = page.pageId === activePageId;
            const sortable = canManage && activePages.length > 1;
            const drop = dropTarget?.pageId === page.pageId ? dropTarget.after ? 'after' : 'before' : undefined;
            return <li key={page.pageId} className={styles.listItem}
              onDragOver={event => {
                if (!draggedPageId.current || draggedPageId.current === page.pageId || saving.current) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                const target = targetForDrag(event, page.pageId);
                setDropTarget(previous => previous?.pageId === target.pageId && previous.after === target.after
                  ? previous : target);
              }}
              onDrop={event => {
                const id = draggedPageId.current;
                if (!id) return;
                event.preventDefault();
                const { after } = targetForDrag(event, page.pageId);
                const from = activePages.findIndex(item => item.pageId === id);
                endDrag();
                if (from >= 0 && from !== index) reorder(id, index + Number(after) - Number(from < index));
              }}>
              <div className={styles.row} data-current={current || undefined} data-drop={drop}>
                {sortable && <span className={styles.grip} draggable={!busy} aria-hidden="true"
                  onDragStart={event => startDrag(event, page.pageId)} onDragEnd={endDrag}>
                  <DotsSixVerticalIcon size={18} aria-hidden="true" />
                </span>}
                {/* Native button on purpose: the shared components Button paints
                    its own light hover background on this element, which broke
                    the whole-row hover. The row owns every fill; this button
                    only carries layout/typography via .pageButton. */}
                <button type="button" className={`${ui.control} ${styles.pageButton}`} aria-current={current ? 'page' : undefined}
                  aria-disabled={busy || undefined} title={page.name} onClick={() => {
                    if (saving.current) return;
                    dismiss(true);
                    if (!current) onSelect(page.pageId);
                  }}>
                  <bdi className={styles.pageName}>{page.name}</bdi>
                  {current && <CheckIcon size={14} weight="bold" aria-hidden="true" />}
                </button>
                {canManage && <PageActions page={page} busy={busy} canMoveUp={index > 0}
                  canMoveDown={index < activePages.length - 1} canArchive={activePages.length > 1}
                  onMove={offset => reorder(page.pageId, index + offset)}
                  onEdit={(action, opener) => {
                    if (action === 'rename') startEdit({ kind: 'rename', pageId: page.pageId }, page.name, opener);
                    else {
                      actionOpener.current = opener;
                      setArchiveError('');
                      setArchive(page);
                    }
                  }} />}
              </div>
              {notice?.pageId === page.pageId && <p className={styles.rowError} role="alert">{notice.message}</p>}
            </li>;
          })}
        </ul> : <p className={styles.state}>No active Pages.</p>)}

        {!loadState && archivedPages.length > 0 && <details className={styles.archived}>
          <summary ref={archivedSummaryRef} className={`${ui.control} ${styles.archivedToggle}`}>Archived Pages</summary>
          <ul className={styles.list}>
            {archivedPages.map(page => <li key={page.pageId} className={styles.archivedRow}>
              <bdi className={styles.pageName}>{page.name}</bdi>
              {canManage && <Button className={`${ui.button} ${ui.ghost}`} aria-label={`Restore ${page.name}`}
                aria-disabled={busy || undefined}
                onClick={event => { if (!saving.current) restore(page, event.currentTarget); }}>Restore</Button>}
            </li>)}
          </ul>
        </details>}
      </div>}

      {archivePage && <Dialog role="alertdialog" inertBackground closeOnBackdrop={false} closeOnEscape={!busy}
        ariaLabelledBy={archiveTitleId} ariaDescribedBy={archiveDescriptionId}
        className={styles.confirm} onClose={() => {
          focusAfterSave.current = 'action';
          setArchive(null);
        }}>
        <h2 id={archiveTitleId}>Archive Page?</h2>
        <p id={archiveDescriptionId}><bdi>{archivePage.name}</bdi> will move to Archived Pages, where you can restore it.</p>
        <p className={styles.error} role="alert">
          {archiveError || (!archiveAvailable && !busy ? 'Keep at least one active Page. Refresh Pages if this list has changed.' : '')}
        </p>
        <div className={styles.formActions}>
          <Button autoFocus className={`${ui.button} ${ui.ghost}`} aria-disabled={busy || undefined}
            onClick={() => {
              if (saving.current) return;
              focusAfterSave.current = 'action';
              setArchive(null);
            }}>Cancel</Button>
          <Button className={`${ui.button} ${ui.destructive}`} aria-disabled={busy || !archiveAvailable || undefined}
            aria-busy={busy || undefined}
            onClick={() => {
              if (!archiveAvailable || saving.current) return;
              setArchiveError('');
              void mutate(() => onArchive(archivePage.pageId), 'Could not archive the Page. Try again.',
                setArchiveError, () => {
                  focusAfterSave.current = 'panel';
                  setArchive(null);
                  setAnnouncement(`Archived ${archivePage.name}.`);
                });
            }}>Archive Page</Button>
        </div>
      </Dialog>}
    </div>
  );
}
