'use client';

import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { ChecksIcon as CheckCheck } from '@phosphor-icons/react/dist/ssr/Checks';
import { CopyIcon as Copy } from '@phosphor-icons/react/dist/ssr/Copy';
import { CrosshairIcon as Crosshair } from '@phosphor-icons/react/dist/ssr/Crosshair';
import { ChatTextIcon as MessageSquareCode } from '@phosphor-icons/react/dist/ssr/ChatText';
import { MagnifyingGlassIcon as Search } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { PaperPlaneTiltIcon as Send } from '@phosphor-icons/react/dist/ssr/PaperPlaneTilt';
import { TrashIcon as Trash2 } from '@phosphor-icons/react/dist/ssr/Trash';
import { useMemo, useState } from 'react';
import { formatAnnotationBatchMarkdown, formatAnnotationMarkdown } from './format-handoff';
import type { AnnotationOutputDetail, AnnotationStatus, UIAnnotation } from './types';
import styles from './Annotations.module.css';

type FilterTab = 'open' | 'in_progress' | 'resolved' | 'all';

export interface AnnotationsPanelProps {
  annotations: readonly UIAnnotation[];
  activeId: string | null;
  outputDetail?: AnnotationOutputDetail;
  /** Optional list of file paths recently modified by an AI agent run (enables 1-click resolve banner). */
  recentlyUpdatedFiles?: readonly string[];
  onSelect: (annotation: UIAnnotation) => void;
  onUpdateStatus: (id: string, status: AnnotationStatus) => void;
  onDelete: (id: string) => void;
  onSendSingleToAI: (annotation: UIAnnotation) => void;
  onSendBatchToAI: (annotations: readonly UIAnnotation[]) => void;
  onResolveMatchingFiles?: (filePaths: readonly string[]) => void;
}

export function AnnotationsPanel({
  annotations,
  activeId,
  outputDetail = 'standard',
  recentlyUpdatedFiles = [],
  onSelect,
  onUpdateStatus,
  onDelete,
  onSendSingleToAI,
  onSendBatchToAI,
  onResolveMatchingFiles,
}: AnnotationsPanelProps) {
  const [filter, setFilter] = useState<FilterTab>(() => annotations.find(item => item.id === activeId)?.status ?? 'open');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedBatch, setCopiedBatch] = useState(false);

  const counts = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let resolved = 0;
    for (const item of annotations) {
      if (item.status === 'open') open += 1;
      else if (item.status === 'in_progress') inProgress += 1;
      else resolved += 1;
    }
    return { open, inProgress, resolved, all: annotations.length };
  }, [annotations]);

  const openList = useMemo(
    () => annotations.filter((item) => item.status === 'open'),
    [annotations],
  );

  const resolvableInProgress = useMemo(() => {
    if (recentlyUpdatedFiles.length === 0) return [];
    const updatedSet = new Set(recentlyUpdatedFiles);
    return annotations.filter(
      (item) => item.status === 'in_progress' && updatedSet.has(item.target.filePath),
    );
  }, [annotations, recentlyUpdatedFiles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return annotations
      .map((item, idx) => ({ item, number: idx + 1 }))
      .filter(({ item }) => filter === 'all' || item.status === filter)
      .filter(({ item }) => {
        if (!q) return true;
        return (
          item.note.toLowerCase().includes(q) ||
          item.target.filePath.toLowerCase().includes(q) ||
          item.target.cssSelector.toLowerCase().includes(q) ||
          (item.target.selectedText?.toLowerCase().includes(q) ?? false)
        );
      });
  }, [annotations, filter, search]);

  async function copySingle(annotation: UIAnnotation, number: number) {
    try {
      await navigator.clipboard.writeText(formatAnnotationMarkdown(annotation, number, outputDetail));
      setCopiedId(annotation.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === annotation.id ? null : cur)), 1500);
    } catch {
      // Ignore clipboard permission errors in headless runs
    }
  }

  async function copyBatch() {
    const targetList = openList.length > 0 ? openList : annotations;
    const md = formatAnnotationBatchMarkdown(targetList, { detail: outputDetail });
    if (!md) return;
    try {
      await navigator.clipboard.writeText(md);
      setCopiedBatch(true);
      window.setTimeout(() => setCopiedBatch(false), 1800);
    } catch {
      // Ignore clipboard permission errors in headless runs
    }
  }

  return (
    <div className={styles.panel} aria-label="UI Annotations">
      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search size={13} className={styles.searchIcon} aria-hidden="true" />
          <input
            type="search"
            className={styles.searchInput}
            aria-label="Search annotations"
            placeholder="Filter by note, file, or selector…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className={styles.tabs} role="tablist" aria-label="Annotation status filter">
          {(
            [
              ['open', `Open (${counts.open})`],
              ['in_progress', `Active (${counts.inProgress})`],
              ['resolved', `Done (${counts.resolved})`],
              ['all', `All (${counts.all})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={styles.tab}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {resolvableInProgress.length > 0 && onResolveMatchingFiles && (
        <div className={styles.resolveBanner} role="status">
          <span>
            {resolvableInProgress.length} active annotation
            {resolvableInProgress.length === 1 ? '' : 's'} updated by AI
          </span>
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() =>
              onResolveMatchingFiles(
                Array.from(new Set(resolvableInProgress.map((item) => item.target.filePath))),
              )
            }
          >
            <CheckCheck size={12} aria-hidden="true" />
            <span>Mark resolved</span>
          </button>
        </div>
      )}

      <div className={styles.list}>
        {filtered.length === 0 ? (
          <div className={styles.empty}>
            <MessageSquareCode size={22} aria-hidden="true" />
            <strong>
              {search.trim()
                ? 'No matching annotations'
                : filter === 'open'
                  ? 'No open UI annotations'
                  : 'No annotations in this view'}
            </strong>
            <p>{search.trim() ? 'Try a different search.' : 'Choose Annotate on the canvas, then click an element to leave feedback.'}</p>
          </div>
        ) : (
          filtered.map(({ item, number }) => {
            const loc = item.target.lineRange
              ? `${item.target.filePath}:${item.target.lineRange[0]}`
              : item.target.filePath;
            const isSelected = item.id === activeId;
            const isCopied = copiedId === item.id;

            return (
              <article
                key={item.id}
                className={styles.card}
                data-selected={isSelected ? 'true' : undefined}
                aria-label={`UI Annotation #${number}`}
              >
                <div className={styles.cardTop}>
                  <span className={styles.indexBadge}>
                    #{number}
                  </span>
                  <span className={styles.modePill}>{item.mode}</span>
                  <select
                    className={styles.statusSelect}
                    data-status={item.status}
                    aria-label={`Status for annotation #${number}`}
                    value={item.status}
                    onChange={(event) =>
                      onUpdateStatus(item.id, event.target.value as AnnotationStatus)
                    }
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>
                <span className={styles.sourceLabel} title={`${loc} · ${item.target.cssSelector}`}>
                  {loc}
                </span>

                {item.target.selectedText && (
                  <div className={styles.quoteSnippet} style={{ margin: 0 }}>
                    “{item.target.selectedText}”
                  </div>
                )}

                <p className={styles.noteText}>{item.note}</p>

                {item.target.tailwindClasses.length > 0 && (
                  <div className={styles.classStrip}>
                    {item.target.tailwindClasses.slice(0, 5).map((cls) => (
                      <span key={cls} className={styles.classChip}>
                        {cls}
                      </span>
                    ))}
                    {item.target.tailwindClasses.length > 5 && (
                      <span className={styles.classChip}>
                        +{item.target.tailwindClasses.length - 5}
                      </span>
                    )}
                  </div>
                )}

                <div className={styles.cardActions}>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    title="Focus pin on canvas"
                    aria-label={`Focus annotation #${number} on canvas`}
                    onClick={() => onSelect(item)}
                  >
                    <Crosshair size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    title="Copy Markdown for Agent"
                    aria-label={`Copy Markdown for annotation #${number}`}
                    onClick={() => void copySingle(item, number)}
                  >
                    {isCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                    title="Delete annotation"
                    aria-label={`Delete annotation #${number}`}
                    onClick={() => onDelete(item.id)}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                  <span className={styles.cardActionSpacer} />
                  <button
                    type="button"
                    className={styles.ghostBtn}
                    onClick={() => onSendSingleToAI(item)}
                  >
                    <Send size={11} aria-hidden="true" />
                    <span>Send to AI</span>
                  </button>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Elevated Agent Handoff CTA Footer */}
      <footer className={styles.footer}>
        <div className={styles.footerRow}>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={annotations.length === 0}
            onClick={() => void copyBatch()}
          >
            {copiedBatch ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            <span>{copiedBatch ? 'Copied!' : `Copy for Agent (${openList.length || annotations.length})`}</span>
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={openList.length === 0}
            onClick={() => onSendBatchToAI(openList)}
          >
            <Send size={13} aria-hidden="true" />
            <span>Send batch ({openList.length})</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
