'use client';

import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowUUpLeft';
import { BookmarkSimpleIcon } from '@phosphor-icons/react/dist/ssr/BookmarkSimple';
import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ClockCounterClockwise';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button as ArcButton } from './arc/button';
import type { Files } from './fixture';
import styles from './version-history.module.css';
import { GlassSurface } from './proto-menu';

export type Revision = {
  id: number;
  label: string;
  files: Files;
  createdAt?: number;
  bookmarked?: boolean;
};

type HistoryTab = 'all' | 'bookmarked';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatRevisionTimestamp(timestamp?: number): string {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return '';
  }
  const date = new Date(timestamp);
  const day = date.getDate();
  const month = MONTHS[date.getMonth()];
  const rawHours = date.getHours();
  const period = rawHours >= 12 ? 'pm' : 'am';
  const hours = rawHours % 12 || 12;
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${day} ${month} at ${hours}:${minutes} ${period}`;
}

export interface VersionHistoryMenuProps {
  revisions: readonly Revision[];
  activeRevisionId: number;
  busy?: boolean;
  onSelect: (id: number) => void;
  onReturn: (id: number) => void | Promise<void>;
  onRename?: (id: number, nextLabel: string) => void | Promise<void>;
  onToggleBookmark?: (id: number) => void | Promise<void>;
}

export function VersionHistoryMenu({
  revisions,
  activeRevisionId,
  busy = false,
  onSelect,
  onReturn,
  onRename,
  onToggleBookmark,
}: VersionHistoryMenuProps) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<HistoryTab>('all');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftLabel, setDraftLabel] = useState('');

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelBlurRef = useRef(false);

  const popoverId = useId();
  const tabBaseId = useId();

  const latestId = revisions.length > 0 ? revisions[revisions.length - 1]!.id : activeRevisionId;
  const isReadOnly = activeRevisionId !== latestId;

  const visibleRevisions = useMemo(() => {
    const ordered = [...revisions].reverse();
    return activeTab === 'bookmarked' ? ordered.filter((item) => Boolean(item.bookmarked)) : ordered;
  }, [revisions, activeTab]);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      return;
    }
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (editingId !== null) {
        event.preventDefault();
        cancelBlurRef.current = true;
        setEditingId(null);
        return;
      }
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, editingId]);

  useEffect(() => {
    if (editingId !== null) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingId]);

  function startRename(item: Revision) {
    cancelBlurRef.current = false;
    setEditingId(item.id);
    setDraftLabel(item.label);
  }

  function cancelRename() {
    cancelBlurRef.current = true;
    setEditingId(null);
  }

  function commitRename(item: Revision) {
    if (cancelBlurRef.current) {
      cancelBlurRef.current = false;
      return;
    }
    const trimmed = draftLabel.trim();
    setEditingId(null);
    if (!trimmed || trimmed === item.label) return;
    void onRename?.(item.id, trimmed);
  }

  return (
    <div ref={rootRef} className={styles.control}>
      <ArcButton
        ref={triggerRef}
        variant="secondary"
        size="sm"
        type="button"
        className={styles.trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => setOpen((previous) => !previous)}
      >
        <ClockCounterClockwiseIcon aria-hidden="true" />
        <span>v{activeRevisionId}</span>
        <CaretDownIcon className={styles.chevron} aria-hidden="true" />
      </ArcButton>

      {open && (
        <GlassSurface id={popoverId} role="dialog" aria-label="Version history" className={styles.popover}>
          <div className={styles.tabBar} role="tablist" aria-label="Version history filter">
            <button
              type="button"
              role="tab"
              id={`${tabBaseId}-all`}
              aria-selected={activeTab === 'all'}
              aria-controls={`${tabBaseId}-panel`}
              tabIndex={activeTab === 'all' ? 0 : -1}
              className={styles.tab}
              onClick={() => setActiveTab('all')}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                  event.preventDefault();
                  setActiveTab('bookmarked');
                  document.getElementById(`${tabBaseId}-bookmarked`)?.focus();
                }
              }}
            >
              All Versions
            </button>
            <button
              type="button"
              role="tab"
              id={`${tabBaseId}-bookmarked`}
              aria-selected={activeTab === 'bookmarked'}
              aria-controls={`${tabBaseId}-panel`}
              tabIndex={activeTab === 'bookmarked' ? 0 : -1}
              className={styles.tab}
              onClick={() => setActiveTab('bookmarked')}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault();
                  setActiveTab('all');
                  document.getElementById(`${tabBaseId}-all`)?.focus();
                }
              }}
            >
              Bookmarked
            </button>
          </div>

          <div
            id={`${tabBaseId}-panel`}
            role="tabpanel"
            aria-labelledby={`${tabBaseId}-${activeTab}`}
            className={styles.list}
          >
            {visibleRevisions.length === 0 ? (
              <div className={styles.emptyState}>
                <BookmarkSimpleIcon size={22} aria-hidden="true" />
                <strong>No bookmarked versions yet</strong>
                <p>Click the bookmark icon on any version to save it here.</p>
              </div>
            ) : (
              visibleRevisions.map((item) => {
                const isActive = item.id === activeRevisionId;
                const isCurrentHead = isActive && item.id === latestId;
                const isEditing = editingId === item.id;
                const timeLabel = formatRevisionTimestamp(item.createdAt);

                return (
                  <div
                    key={item.id}
                    className={styles.row}
                    data-active={isActive ? 'true' : undefined}
                    data-revision-id={item.id}
                  >
                    <span className={styles.statusGutter} aria-hidden="true">
                      {isActive && <CheckIcon size={15} weight="bold" />}
                    </span>

                    {isEditing ? (
                      <form
                        className={styles.renameForm}
                        onSubmit={(event) => {
                          event.preventDefault();
                          commitRename(item);
                        }}
                      >
                        <span className={styles.versionTag}>v{item.id}:</span>
                        <input
                          ref={inputRef}
                          type="text"
                          className={styles.renameInput}
                          aria-label={`Rename v${item.id}`}
                          value={draftLabel}
                          onChange={(event) => setDraftLabel(event.target.value)}
                          onBlur={() => commitRename(item)}
                        />
                        <button
                          type="submit"
                          className={styles.actionBtn}
                          aria-label="Save version name"
                          title="Save name"
                          onMouseDown={(event) => event.preventDefault()}
                        >
                          <CheckIcon size={14} weight="bold" />
                        </button>
                        <button
                          type="button"
                          className={styles.actionBtn}
                          aria-label="Cancel rename"
                          title="Cancel"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={cancelRename}
                        >
                          <XIcon size={14} />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={styles.rowMain}
                          title={`v${item.id}: ${item.label}`}
                          onClick={() => {
                            onSelect(item.id);
                            setOpen(false);
                          }}
                        >
                          <span className={styles.versionTag}>v{item.id}:</span>
                          <span className={styles.versionLabel}>{item.label}</span>
                        </button>

                        {timeLabel && <span className={styles.timestamp}>{timeLabel}</span>}

                        <div className={styles.actions}>
                          {isCurrentHead ? (
                            <span
                              className={styles.currentIndicator}
                              title="Current version"
                              aria-label="Current version"
                            >
                              <CheckIcon size={15} />
                            </span>
                          ) : (
                            <button
                              type="button"
                              className={styles.actionBtn}
                              disabled={busy}
                              aria-label={`Return to v${item.id}`}
                              title={`Return to v${item.id}`}
                              onClick={() => {
                                void onReturn(item.id);
                                setOpen(false);
                              }}
                            >
                              <ArrowUUpLeftIcon size={15} />
                            </button>
                          )}

                          <button
                            type="button"
                            className={styles.actionBtn}
                            disabled={!onRename}
                            aria-label={`Rename v${item.id}`}
                            title="Rename version"
                            onClick={() => startRename(item)}
                          >
                            <PencilSimpleIcon size={15} />
                          </button>

                          <button
                            type="button"
                            className={styles.actionBtn}
                            disabled={!onToggleBookmark}
                            data-bookmarked={item.bookmarked ? 'true' : undefined}
                            aria-pressed={Boolean(item.bookmarked)}
                            aria-label={
                              item.bookmarked
                                ? `Remove bookmark for v${item.id}`
                                : `Bookmark v${item.id}`
                            }
                            title={item.bookmarked ? 'Remove bookmark' : 'Bookmark version'}
                            onClick={() => void onToggleBookmark?.(item.id)}
                          >
                            <BookmarkSimpleIcon
                              size={15}
                              weight={item.bookmarked ? 'fill' : 'regular'}
                            />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {isReadOnly && (
            <div className={styles.readOnlyFooter}>
              <span>Viewing v{activeRevisionId} (read-only)</span>
              <button
                type="button"
                className={styles.restoreBannerBtn}
                disabled={busy}
                onClick={() => {
                  void onReturn(activeRevisionId);
                  setOpen(false);
                }}
              >
                <ArrowUUpLeftIcon size={13} aria-hidden="true" />
                Return to v{activeRevisionId}
              </button>
            </div>
          )}
        </GlassSurface>
      )}
    </div>
  );
}
