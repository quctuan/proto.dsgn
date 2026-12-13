'use client';

import { BookOpenIcon } from '@phosphor-icons/react/dist/ssr/BookOpen';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { GithubLogoIcon } from '@phosphor-icons/react/dist/ssr/GithubLogo';
import { PaletteIcon } from '@phosphor-icons/react/dist/ssr/Palette';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import { PuzzlePieceIcon } from '@phosphor-icons/react/dist/ssr/PuzzlePiece';
import { useEffect, useMemo, useState } from 'react';
import { fetchDesignSystemsResult } from '../../src/providers/registry';
import { getProject, patchProject } from '../../src/state/projects';
import styles from './project-resources.module.css';

interface LinkedDesignSystem {
  id: string;
  title: string;
}

/**
 * Resources section for the Preview sidebar, modeled on Magic Patterns:
 * the agent's extra context (design system, GitHub repo, connector, skill)
 * pinned under the layer tree. The Design System row is live — it lists the
 * daemon's design systems and persists the pick on the project via PATCH,
 * so the agent run receives it like any other project setting.
 */
export function ProjectResources({ projectId, readOnly }: { projectId: string; readOnly?: boolean }) {
  const [systems, setSystems] = useState<Array<{ id: string; title: string }> | null>(null);
  const [linked, setLinked] = useState<LinkedDesignSystem | null>(null);
  const [open, setOpen] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void fetchDesignSystemsResult(null).then((result) => {
      if (!cancelled) setSystems(result.ok ? result.designSystems.map((s) => ({ id: s.id, title: s.title })) : []);
    });
    if (projectId !== 'atlas') {
      void getProject(projectId).then((project) => {
        if (cancelled || !project?.designSystemId) return;
        setLinked({ id: project.designSystemId, title: project.name });
        // Resolve the display title from the catalog once it lands.
        void fetchDesignSystemsResult(null).then((result) => {
          if (cancelled || !result.ok) return;
          const match = result.designSystems.find((s) => s.id === project.designSystemId);
          if (match) setLinked({ id: match.id, title: match.title });
        });
      });
    }
    return () => { cancelled = true; };
  }, [projectId]);

  const sorted = useMemo(
    () => [...(systems ?? [])].sort((a, b) => a.title.localeCompare(b.title)),
    [systems],
  );

  async function link(system: { id: string; title: string } | null) {
    if (readOnly || projectId === 'atlas') {
      setError('Open a saved project to link a design system.');
      return;
    }
    setSavingId(system?.id ?? 'none');
    setError('');
    try {
      const updated = await patchProject(projectId, { designSystemId: system?.id ?? null });
      if (!updated) throw new Error('unavailable');
      setLinked(system);
      setOpen(false);
    } catch {
      setError('Could not update the linked design system.');
    } finally {
      setSavingId(null);
    }
  }

  return (
    <section className={styles.resources} aria-label="Resources">
      <div className={styles.head}>
        <span>Resources</span>
        <button
          type="button"
          className={styles.addButton}
          aria-label="Add a resource"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <PlusIcon size={13} aria-hidden="true" />
        </button>
      </div>

      {open && (
        <div className={styles.menu} role="menu" aria-label="Add a resource">
          <button type="button" role="menuitem" onClick={() => { setOpen(true); document.getElementById('proto-resources-ds')?.focus(); }}>
            <PaletteIcon size={14} aria-hidden="true" /> Design System
          </button>
          <button type="button" role="menuitem" disabled title="Connect a GitHub repo from the project settings">
            <GithubLogoIcon size={14} aria-hidden="true" /> GitHub
          </button>
          <button type="button" role="menuitem" disabled title="Connectors are managed in AI accounts">
            <PuzzlePieceIcon size={14} aria-hidden="true" /> Connector
          </button>
          <button type="button" role="menuitem" disabled title="Skills are picked per chat from the composer">
            <BookOpenIcon size={14} aria-hidden="true" /> Skill
          </button>
        </div>
      )}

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
      ) : (
        <p className={styles.hint}>Connect a resource to give the agent additional context.</p>
      )}

      {error && <p className={styles.error} role="alert">{error}</p>}

      <div className={styles.dsBlock} id="proto-resources-ds" tabIndex={-1}>
        <span className={styles.dsLabel}>Design system</span>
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
      </div>
    </section>
  );
}
