'use client';

import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowsClockwise';
import { BookOpenIcon } from '@phosphor-icons/react/dist/ssr/BookOpen';
import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { PaletteIcon } from '@phosphor-icons/react/dist/ssr/Palette';
import { PuzzlePieceIcon } from '@phosphor-icons/react/dist/ssr/PuzzlePiece';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  deleteDesignSystemDraft,
  deleteSkill,
  fetchDesignSystemsResult,
  fetchSkills,
} from '../../src/providers/registry';
import { getProject, patchProject } from '../../src/state/projects';
import type { ComposerSkill } from './agent-composer';
import { ResourceDialog, type Resource } from './resource-dialog';
import { showSystemToast } from './system-toast';
import ui from './proto-ui.module.css';
import styles from './project-resources.module.css';

interface LinkedDesignSystem {
  id: string;
  title: string;
}

interface CatalogDesignSystem {
  id: string;
  title: string;
  source?: string;
  url?: string | undefined;
  branch?: string | undefined;
}

type DeleteTarget =
  | { kind: 'design'; id: string; label: string }
  | { kind: 'skill'; id: string; label: string };

export function ProjectResources({
  projectId,
  readOnly,
  onLink,
  activeSkillId,
  onSelectSkill,
}: {
  projectId: string;
  readOnly?: boolean;
  onLink?: (id: string | null) => void;
  activeSkillId?: string | null;
  onSelectSkill?: (skill: ComposerSkill | null) => void;
}) {
  const [systems, setSystems] = useState<CatalogDesignSystem[] | null>(null);
  const [skills, setSkills] = useState<ComposerSkill[] | null>(null);
  const [linked, setLinked] = useState<LinkedDesignSystem | null>(null);
  const [dialog, setDialog] = useState<Resource | null>(null);
  const [sync, setSync] = useState<{ title: string; url: string; branch?: string }>();
  const syncTrigger = useRef<HTMLButtonElement | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const listId = useId();
  const deleteDialogTitleId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [hoveredRow, setHoveredRow] = useState<string | null>(null);
  const [focusedRow, setFocusedRow] = useState<string | null>(null);

  const loadSkillsList = useCallback(async () => {
    try {
      const list = await fetchSkills();
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetchDesignSystemsResult(null),
      projectId === 'atlas' ? null : getProject(projectId),
      loadSkillsList(),
    ]).then(([result, project, skillList]) => {
      if (cancelled) return;
      const nextSystems = result.ok
        ? result.designSystems.map(({ id, title, source, category, provenance }) => ({
          id, title, source,
          url: category === 'Imported' ? provenance?.githubUrls?.[0] : undefined,
          branch: provenance?.sourceNotes,
        }))
        : [];
      setSystems(nextSystems);
      setSkills(skillList);
      if (!result.ok) showSystemToast('Could not load the design system catalog.', { tone: 'error' });
      if (project?.designSystemId) {
        const matched = nextSystems.find(item => item.id === project.designSystemId)
          ?? { id: project.designSystemId, title: project.designSystemId };
        setLinked(matched);
        onLink?.(matched.id);
      }
    });
    return () => { cancelled = true; };
  }, [projectId, loadSkillsList, onLink]);

  useEffect(() => {
    const el = deleteDialogRef.current;
    if (!pendingDelete || !el) return;
    if (!el.open) {
      el.showModal();
      el.tabIndex = -1;
      el.focus({ preventScroll: true });
    }
    return () => {
      if (el.open) el.close();
    };
  }, [pendingDelete]);

  const sortedSystems = useMemo(
    () => [...(systems ?? [])].sort((a, b) => a.title.localeCompare(b.title)),
    [systems],
  );

  const sortedSkills = useMemo(() => {
    const list = [...(skills ?? [])];
    return list.sort((a, b) => {
      const aLabel = a.displayName?.en || a.name;
      const bLabel = b.displayName?.en || b.name;
      return aLabel.localeCompare(bLabel);
    });
  }, [skills]);

  async function link(system: { id: string; title: string } | null) {
    if (projectId === 'atlas' && !readOnly) {
      setLinked(system);
      onLink?.(system?.id ?? null);
      if (system) showSystemToast('Linked for this demo session.', { tone: 'info' });
      return;
    }
    if (readOnly) {
      showSystemToast('Open a saved project to link a design system.', { tone: 'error' });
      return;
    }
    setSavingId(system?.id ?? 'none');
    try {
      const updated = await patchProject(projectId, { designSystemId: system?.id ?? null });
      if (!updated) throw new Error('unavailable');
      onLink?.(system?.id ?? null);
      setLinked(system);
      showSystemToast(system ? `Linked ${system.title}.` : 'Unlinked design system.', { tone: 'success' });
    } catch {
      showSystemToast('Could not update the link. Select the design system to retry.', { tone: 'error' });
    } finally {
      setSavingId(null);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      if (pendingDelete.kind === 'design') {
        const deleted = await deleteDesignSystemDraft(pendingDelete.id);
        if (!deleted) throw new Error(`Could not delete "${pendingDelete.label}".`);
        setSystems(previous => (previous ?? []).filter(item => item.id !== pendingDelete.id));
        if (linked?.id === pendingDelete.id) {
          if (projectId !== 'atlas' && !readOnly) {
            await patchProject(projectId, { designSystemId: null }).catch(() => null);
          }
          setLinked(null);
          onLink?.(null);
        }
        showSystemToast(`"${pendingDelete.label}" deleted.`, { tone: 'success' });
      } else {
        const result = await deleteSkill(pendingDelete.id);
        if ('error' in result) throw new Error(result.error.message || `Could not delete "${pendingDelete.label}".`);
        setSkills(previous => (previous ?? []).filter(item => item.id !== pendingDelete.id));
        if (activeSkillId === pendingDelete.id) {
          onSelectSkill?.(null);
        }
        showSystemToast(`"${pendingDelete.label}" deleted.`, { tone: 'success' });
      }
      setPendingDelete(null);
    } catch (cause) {
      showSystemToast(cause instanceof Error ? cause.message : 'Delete failed. Try again.', { tone: 'error' });
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className={styles.resources} aria-label="Resources">
      <div className={styles.head}>
        <span>Resources</span>
        <button
          ref={trigger}
          type="button"
          className={styles.addButton}
          aria-expanded={expanded}
          aria-controls={listId}
          aria-label={expanded ? 'Collapse resources' : 'Expand resources'}
          onClick={() => setExpanded((open) => !open)}
        >
          <CaretDownIcon
            size={14}
            aria-hidden="true"
            className={styles.caret}
            data-collapsed={!expanded}
          />
        </button>
      </div>
      {dialog && <ResourceDialog kind={dialog} canLink sync={sync}
        onClose={() => { setDialog(null); setSync(undefined); (syncTrigger.current ?? trigger.current)?.focus(); syncTrigger.current = null; }}
        onSkill={async name => {
          const nextList = await loadSkillsList();
          setSkills(nextList);
          const added = nextList.find(item => item.name === name || item.id === name);
          if (added) onSelectSkill?.(added);
          showSystemToast(name + ' added and ready for the agent.', { tone: 'success' });
        }}
        onImported={async system => {
          setSystems(previous => [{ ...system, source: 'user' }, ...(previous ?? []).filter(item => item.id !== system.id)]);
          showSystemToast(system.title + ' imported.', { tone: 'success' });
          await link(system);
        }} />}
      {pendingDelete && (
        <dialog
          ref={deleteDialogRef}
          role="alertdialog"
          aria-labelledby={deleteDialogTitleId}
          className={styles.confirmDialog}
          onCancel={event => {
            event.preventDefault();
            if (!deleting) setPendingDelete(null);
          }}
          onKeyDown={event => event.stopPropagation()}
        >
          <h2 id={deleteDialogTitleId}>
            {pendingDelete.kind === 'design' ? 'Delete design system?' : 'Delete skill?'}
          </h2>
          <p>
            Remove <strong>{pendingDelete.label}</strong> from this workspace? This cannot be undone.
          </p>
          <div className={styles.confirmActions}>
            <button
              type="button"
              className={`${ui.button} ${ui.ghost}`}
              disabled={deleting}
              onClick={() => setPendingDelete(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${ui.button} ${ui.destructive}`}
              disabled={deleting}
              onClick={() => void confirmDelete()}
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </dialog>
      )}
      {expanded && <div id={listId} className={styles.body}>
        {linked ? (
          <div className={styles.linkedRow}>
            <PaletteIcon size={14} aria-hidden="true" className={styles.linkedIcon} />
            <span className={styles.linkedName} title={linked.title}>{linked.title}</span>
            <span className={styles.linkedTag}>Linked</span>
            {!readOnly && (
              <button
                type="button"
                className={styles.unlinkButton}
                disabled={savingId !== null}
                onClick={() => void link(null)}
              >
                Unlink
              </button>
            )}
          </div>
        ) : !readOnly && <button type="button" className={styles.action} onClick={() => setDialog('design')}>
          <PaletteIcon size={15} />Import design system
        </button>}
        {!readOnly && <button type="button" className={styles.action} onClick={() => setDialog('connector')}>
          <PuzzlePieceIcon size={15} />MCP connectors
        </button>}
        {!readOnly && <button type="button" className={styles.action} onClick={() => setDialog('skill')}>
          <BookOpenIcon size={15} />Add skill
        </button>}

        <details className={styles.dsBlock}>
          <summary className={styles.dsLabel}>Design systems{systems ? ' (' + systems.length + ')' : ''}</summary>
          {systems === null ? (
            <p className={styles.empty}>Loading design systems…</p>
          ) : sortedSystems.length === 0 ? (
            <p className={styles.empty}>No design systems registered yet.</p>
          ) : (
            <ul className={styles.dsList} onMouseLeave={() => setHoveredRow(null)}>
              {sortedSystems.map((system) => {
                const isLinked = linked?.id === system.id;
                const canDelete = !readOnly && system.source !== 'built-in';
                const rowKey = `ds:${system.id}`;
                const showDelete = canDelete && (hoveredRow === rowKey || focusedRow === rowKey);
                return (
                  <li
                    key={system.id}
                    className={styles.resourceRow}
                    onMouseEnter={() => setHoveredRow(rowKey)}
                    onMouseLeave={() => setHoveredRow((curr) => (curr === rowKey ? null : curr))}
                    onFocus={() => setFocusedRow(rowKey)}
                    onBlur={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        setFocusedRow((curr) => (curr === rowKey ? null : curr));
                      }
                    }}
                  >
                    <button
                      type="button"
                      data-shape="rect"
                      className={styles.dsItem}
                      aria-pressed={isLinked}
                      disabled={readOnly || savingId !== null}
                      title={readOnly ? 'Read-only project' : isLinked ? 'Linked to this project' : 'Link this design system to the project'}
                      onClick={() => void link(system)}
                    >
                      <PaletteIcon size={13} aria-hidden="true" />
                      <span className={styles.dsName}>{system.title}</span>
                      {savingId === system.id
                        ? <span className={styles.dsState}>Linking…</span>
                        : isLinked
                          ? <CheckIcon size={13} aria-hidden="true" className={styles.dsCheck} />
                          : null}
                    </button>
                    {system.url && !readOnly && (
                      <button type="button" className={styles.syncButton}
                        aria-label={`Sync ${system.title} from GitHub`} title="Sync from GitHub"
                        disabled={savingId !== null || deleting}
                        onClick={event => {
                          syncTrigger.current = event.currentTarget;
                          setSync({ title: system.title, url: system.url!, ...(system.branch ? { branch: system.branch } : {}) });
                          setDialog('design');
                        }}>
                        <ArrowsClockwiseIcon size={13} aria-hidden="true" />
                      </button>
                    )}
                    {showDelete && (
                      <button
                        type="button"
                        data-shape="rect"
                        className={styles.deleteButton}
                        aria-label={`Delete ${system.title}`}
                        title={`Delete ${system.title}`}
                        disabled={savingId !== null || deleting}
                        onClick={() => {
                          setHoveredRow(null);
                          setPendingDelete({ kind: 'design', id: system.id, label: system.title });
                        }}
                      >
                        <TrashIcon size={13} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </details>

        <details className={styles.dsBlock}>
          <summary className={styles.dsLabel}>Skills{skills ? ' (' + skills.length + ')' : ''}</summary>
          {skills === null ? (
            <p className={styles.empty}>Loading skills…</p>
          ) : sortedSkills.length === 0 ? (
            <p className={styles.empty}>No skills available yet.</p>
          ) : (
            <ul className={styles.dsList} onMouseLeave={() => setHoveredRow(null)}>
              {sortedSkills.map((skill) => {
                const label = skill.displayName?.en || skill.name;
                const isSelected = activeSkillId === skill.id;
                // Default skills are available out of the box, but users can
                // still remove any of them from this list (with confirmation).
                const canDelete = !readOnly;
                const rowKey = `skill:${skill.id}`;
                const showDelete = canDelete && (hoveredRow === rowKey || focusedRow === rowKey);
                return (
                  <li
                    key={skill.id}
                    className={styles.resourceRow}
                    onMouseEnter={() => setHoveredRow(rowKey)}
                    onMouseLeave={() => setHoveredRow((curr) => (curr === rowKey ? null : curr))}
                    onFocus={() => setFocusedRow(rowKey)}
                    onBlur={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        setFocusedRow((curr) => (curr === rowKey ? null : curr));
                      }
                    }}
                  >
                    <button
                      type="button"
                      data-shape="rect"
                      className={styles.dsItem}
                      aria-pressed={isSelected}
                      disabled={readOnly}
                      title={isSelected ? `Active skill: ${label}. Click to clear.` : `Use skill ${label} on next turn`}
                      onClick={() => onSelectSkill?.(isSelected ? null : skill)}
                    >
                      <BookOpenIcon size={13} aria-hidden="true" />
                      <span className={styles.dsName}>{label}</span>
                      {isSelected && <CheckIcon size={13} aria-hidden="true" className={styles.dsCheck} />}
                    </button>
                    {showDelete && (
                      <button
                        type="button"
                        data-shape="rect"
                        className={styles.deleteButton}
                        aria-label={`Delete ${label}`}
                        title={`Delete ${label}`}
                        disabled={deleting}
                        onClick={() => {
                          setHoveredRow(null);
                          setPendingDelete({ kind: 'skill', id: skill.id, label });
                        }}
                      >
                        <TrashIcon size={13} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </details>
      </div>}
    </section>
  );
}
