import type { ElementOid, JsxTreeNode } from '@open-design/tailwind-ast-engine';
import { findAncestryInTree } from './useCanvasSelection';
import styles from './CanvasV2.module.css';

export interface CanvasBreadcrumbProps {
  tree: readonly JsxTreeNode[];
  selectedOid: ElementOid | null;
  onSelect: (oid: ElementOid) => void;
  onHover: (oid: ElementOid | null) => void;
}

export function CanvasBreadcrumb({
  tree,
  selectedOid,
  onSelect,
  onHover,
}: CanvasBreadcrumbProps) {
  const trail = findAncestryInTree(tree, selectedOid);

  return (
    <nav className={styles.breadcrumbBar} aria-label="Selected element path">
      {trail.length === 0 ? (
        <span className={styles.crumbHint}>
          Click an element on the canvas. Cmd+Click deep-selects; Alt+Hover measures spacing.
        </span>
      ) : (
        <ol className={styles.crumbList}>
          {trail.map((node, idx) => {
            const isCurrent = idx === trail.length - 1;
            return (
              <li key={node.oid} className={styles.crumbItem}>
                {idx > 0 && (
                  <span className={styles.crumbSep} aria-hidden="true">
                    ›
                  </span>
                )}
                <button
                  type="button"
                  className={styles.crumbBtn}
                  aria-current={isCurrent ? 'location' : undefined}
                  onMouseEnter={() => onHover(node.oid)}
                  onMouseLeave={() => onHover(null)}
                  onClick={() => onSelect(node.oid)}
                >
                  {node.tagName}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </nav>
  );
}
