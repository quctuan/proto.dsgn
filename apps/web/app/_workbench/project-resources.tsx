'use client';

import { BookOpenIcon } from '@phosphor-icons/react/dist/ssr/BookOpen';
import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { PaletteIcon } from '@phosphor-icons/react/dist/ssr/Palette';
import { PuzzlePieceIcon } from '@phosphor-icons/react/dist/ssr/PuzzlePiece';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { fetchDesignSystemsResult } from '../../src/providers/registry';
import { getProject, patchProject } from '../../src/state/projects';
import { ResourceDialog, type Resource } from './resource-dialog';
import styles from './project-resources.module.css';

interface LinkedDesignSystem {
  id: string;
  title: string;
}

export function ProjectResources({ projectId, readOnly, onLink }: { projectId: string; readOnly?: boolean; onLink?: (id: string | null) => void }) {
  const [systems, setSystems] = useState<Array<{ id: string; title: string }> | null>(null);
  const [linked, setLinked] = useState<LinkedDesignSystem | null>(null);
  const [dialog, setDialog] = useState<Resource | null>(null);
  const [expanded, setExpanded] = useState(true);
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetchDesignSystemsResult(null), projectId === 'atlas' ? null : getProject(projectId)]).then(([result, project]) => {
      if (cancelled) return;
      const systems = result.ok ? result.designSystems.map(({ id, title }) => ({ id, title })) : [];
      setSystems(systems);
      if (!result.ok) setError('Could not load the design system catalog.');
      if (project?.designSystemId) setLinked(systems.find(item => item.id === project.designSystemId)
        ?? { id: project.designSystemId, title: project.designSystemId });
    });
    return () => { cancelled = true; };
  }, [projectId]);

  const sorted = useMemo(
    () => [...(systems ?? [])].sort((a, b) => a.title.localeCompare(b.title)),
    [systems],
  );

  async function link(system: { id: string; title: string } | null) {
    if (projectId === 'atlas' && !readOnly) {
      setLinked(system);
      onLink?.(system?.id ?? null);
      setStatus(system ? 'Linked for this demo session.' : '');
      return;
    }
    if (readOnly) {
      setError('Open a saved project to link a design system.');
      return;
    }
    setSavingId(system?.id ?? 'none');
    setError('');
    try {
      const updated = await patchProject(projectId, { designSystemId: system?.id ?? null });
      if (!updated) throw new Error('unavailable');
      onLink?.(system?.id ?? null);
      setLinked(system);
      setStatus('');
    } catch {
      setError('Could not update the link. Select the design system to retry.');
    } finally {
      setSavingId(null);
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
      {dialog && <ResourceDialog kind={dialog} canLink
        onClose={() => { setDialog(null); trigger.current?.focus(); }}
        onSkill={name => { setError(''); setStatus(name + ' added. Type / in chat to choose a skill.'); }}
        onImported={async system => {
          setSystems(previous => [system, ...(previous ?? []).filter(item => item.id !== system.id)]);
          setStatus(system.title + ' imported.');
          await link(system);
        }} />}
      {expanded && <div id={listId} className={styles.body}>
      {status && <p role="status" className={styles.hint}>{status}</p>}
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

      {error && <p className={styles.error} role="alert">{error}</p>}

      <details className={styles.dsBlock}>
        <summary className={styles.dsLabel}>Design systems{systems ? " (" + systems.length + ")" : ""}</summary>
        {systems === null ? (
          <p className={styles.empty}>Loading design systems…</p>
        ) : sorted.length === 0 ? (
          <p className={styles.empty}>No design systems registered yet.</p>
        ) : (
          <ul className={styles.dsList}>
            {sorted.map((system) => {
              const isLinked = linked?.id === system.id;
              return (
                <li key={system.id}>
                  <button
                    type="button"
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
