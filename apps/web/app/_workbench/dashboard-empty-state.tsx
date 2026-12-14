'use client';

import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import styles from './dashboard-empty-state.module.css';

export type DashboardEmptyVariant = 'projects' | 'trash' | 'search';

/**
 * Architectural drafting board illustration for the Projects empty state.
 * Rendered in pure vector using semantic surface/stroke tokens so it stays
 * razor-sharp across DPRs and integrates naturally with the dark workspace.
 */
export function ProjectsEmptyIllustration() {
  return (
    <svg
      className={styles.illustration}
      viewBox="0 0 280 156"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Floor bar */}
      <rect
        x="34"
        y="138"
        width="212"
        height="7"
        rx="3.5"
        className={styles.floorBar}
      />

      {/* Easel / table legs and crossbar */}
      <path
        d="M89 109 L74 138 M191 109 L206 138 M81 124 L199 124"
        className={styles.strokeSoft}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Main trapezoidal drafting board */}
      <path
        d="M92 18 L188 18 L213 102 L67 102 Z"
        className={`${styles.boardFill} ${styles.strokePrimary}`}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Dashed inner paper / canvas frame */}
      <path
        d="M98 27 L182 27 L200 92 L80 92 Z"
        className={styles.strokeSoft}
        strokeWidth="1.4"
        strokeDasharray="4 4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* T-square horizontal blade */}
      <path
        d="M88 39 L194 39 L194 44 L88 44 Z"
        className={`${styles.occludeFill} ${styles.strokePrimary}`}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />

      {/* T-square vertical head clamped to left board edge */}
      <path
        d="M89 29 L95 29 L88 57 L82 57 Z"
        className={`${styles.occludeFill} ${styles.strokePrimary}`}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />

      {/* Bottom ledge / pencil tray */}
      <rect
        x="64"
        y="102"
        width="152"
        height="8"
        rx="3"
        className={`${styles.occludeFill} ${styles.strokePrimary}`}
        strokeWidth="1.5"
      />

      {/* Pencil resting centered in tray */}
      <path
        d="M111 104 L147 104 L154 106 L147 108 L111 108 Z"
        className={`${styles.accentFill} ${styles.strokeSoft}`}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />

      {/* Leaning ruler / board resting on right side */}
      <path
        d="M229 97 L237 98.5 L228 138 L220 138 Z"
        className={`${styles.accentFill} ${styles.strokeSoft}`}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Isometric ghosted frame hovering above an empty tray for the Trash empty state.
 */
export function TrashEmptyIllustration() {
  return (
    <svg
      className={`${styles.illustration} ${styles.trashIllustration}`}
      viewBox="0 0 240 144"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Solid isometric base tray */}
      <g>
        <path
          d="M104 62 L180 106 L136 132 L60 88 Z"
          className={`${styles.boardFill} ${styles.strokePrimary}`}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Front-left 3D bevel */}
        <path
          d="M60 88 L136 132 L136 138 L60 94 Z"
          className={`${styles.trayBevelLeft} ${styles.strokePrimary}`}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Front-right 3D bevel */}
        <path
          d="M136 132 L180 106 L180 112 L136 138 Z"
          className={`${styles.trayBevelRight} ${styles.strokePrimary}`}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </g>

      {/* Vertical dashed corner guide lines */}
      <path
        d="M60 60 L60 88 M136 104 L136 132 M180 78 L180 106"
        className={styles.strokeMuted}
        strokeWidth="1.5"
        strokeDasharray="4 4"
        strokeLinecap="round"
      />

      {/* Floating dashed ghost plane */}
      <g className={styles.floatingPlane}>
        {/* Subtle underside rim */}
        <path
          d="M60 61 L136 105 L180 79"
          className={styles.strokeMuted}
          strokeWidth="1.25"
          strokeDasharray="5 4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Top isometric dashed frame */}
        <path
          d="M104 32 L180 76 L136 102 L60 58 Z"
          className={`${styles.ghostFill} ${styles.strokeStrong}`}
          strokeWidth="1.6"
          strokeDasharray="6 5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Three parallel placeholder content lines along the isometric axis */}
        <path
          d="M106 44 L152 70.6 M94 51 L148 82.3 M82 58 L116 77.7"
          className={styles.strokeMuted}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

export function DashboardEmptyState({
  variant,
  onCreateProject,
  onClearSearch,
  createDisabled = false,
}: {
  variant: DashboardEmptyVariant;
  onCreateProject?: () => void;
  onClearSearch?: () => void;
  createDisabled?: boolean;
}) {
  if (variant === 'search') {
    return (
      <div className={styles.emptyState} role="status" data-empty-variant="search">
        <span className={styles.searchBadge} aria-hidden="true">
          <MagnifyingGlassIcon size={22} />
        </span>
        <p className={styles.title}>No matching projects.</p>
        {onClearSearch && (
          <button type="button" className={styles.secondaryAction} onClick={onClearSearch}>
            Clear search
          </button>
        )}
      </div>
    );
  }

  if (variant === 'trash') {
    return (
      <div className={styles.emptyState} role="status" data-empty-variant="trash">
        <TrashEmptyIllustration />
        <p className={styles.title}>Trash is empty.</p>
      </div>
    );
  }

  return (
    <div className={styles.emptyState} role="status" data-empty-variant="projects">
      <ProjectsEmptyIllustration />
      <p className={styles.title}>No projects yet.</p>
      {onCreateProject && (
        <button
          type="button"
          className={styles.primaryAction}
          disabled={createDisabled}
          onClick={onCreateProject}
        >
          <PlusIcon size={16} aria-hidden="true" />
          <span>New project</span>
        </button>
      )}
    </div>
  );
}
