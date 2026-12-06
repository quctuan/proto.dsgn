'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Eye, MousePointer2, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import {
  applyAstPatches,
  extractThemeTokensFromCss,
  inspectJsxNode,
  listJsxTree,
  type AstPatchCommand,
  type ElementOid,
} from '@open-design/tailwind-ast-engine';
import { VisualEditPanel } from '../components/VisualEditPanel';
import { emptyManualEditStyles, type ManualEditTarget } from '../edit-mode/types';
import type { VisualEditChange } from '../edit-mode/visual-edit';
import { LayerTreePanel } from './LayerTreePanel';
import {
  ReactTailwindPreviewFrame,
  type ReactTailwindPreviewHandle,
} from './ReactTailwindPreviewFrame';
import { STARTER_APP_TSX, STARTER_GLOBAL_CSS, STARTER_MAIN_TSX } from './starter-template';
import { findAncestryInTree, useCanvasSelection } from './useCanvasSelection';
import styles from './CanvasV2Playground.module.css';

const ACTIVE_FILE = 'src/App.tsx';

function toManualEditTarget(
  source: string,
  oid: ElementOid | null,
  computedSummary: Record<string, string> | null,
): ManualEditTarget | null {
  if (!oid) return null;
  const inspected = inspectJsxNode(source, oid);
  if (!inspected) return null;
  const tag = inspected.tagName.toLowerCase();
  const kind: ManualEditTarget['kind'] =
    tag === 'a'
      ? 'link'
      : tag === 'img'
        ? 'image'
        : inspected.dynamicInfo.canDirectEditText
          ? 'text'
          : 'container';
  return {
    id: inspected.oid,
    tagName: tag,
    kind,
    label: inspected.text ? `${tag} "${inspected.text.slice(0, 24)}"` : tag,
    text: inspected.text ?? '',
    className: inspected.classes.join(' '),
    fields: {
      ...(inspected.text != null ? { text: inspected.text } : {}),
      ...(inspected.attributes.href ? { href: inspected.attributes.href } : {}),
      ...(inspected.attributes.src ? { src: inspected.attributes.src } : {}),
      ...(inspected.attributes.alt ? { alt: inspected.attributes.alt } : {}),
    },
    isLayoutContainer: !['img', 'input', 'textarea', 'select', 'canvas', 'svg'].includes(tag),
    outerHtml: '',
    attributes: inspected.attributes,
    styles: emptyManualEditStyles(),
    computedSummary: computedSummary
      ? (computedSummary as unknown as ManualEditTarget['computedSummary'])
      : undefined,
    rect: { x: 0, y: 0, width: 0, height: 0 },
  };
}

export function CanvasV2Playground() {
  const [source, setSource] = useState<string>(STARTER_APP_TSX);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [editEnabled, setEditEnabled] = useState<boolean>(true);
  const [showCode, setShowCode] = useState<boolean>(true);
  const [patchError, setPatchError] = useState<string | null>(null);
  const [computedSummary, setComputedSummary] = useState<Record<string, string> | null>(null);

  const previewRef = useRef<ReactTailwindPreviewHandle>(null);
  const {
    selectedOid,
    setSelectedOid,
    hoverOid,
    setHoverOid,
    altPressed,
    setAltPressed,
    applyOidRemap,
    clearSelection,
  } = useCanvasSelection();

  const themeTokens = useMemo(() => extractThemeTokensFromCss(STARTER_GLOBAL_CSS), []);

  const tree = useMemo(() => {
    try {
      return listJsxTree(source, ACTIVE_FILE);
    } catch {
      return [];
    }
  }, [source]);

  const virtualFiles = useMemo(
    () => ({
      'src/main.tsx': STARTER_MAIN_TSX,
      'src/globals.css': STARTER_GLOBAL_CSS,
      [ACTIVE_FILE]: source,
    }),
    [source],
  );

  const commitSource = useCallback((nextSource: string, remap?: Record<ElementOid, ElementOid>) => {
    setSource((prev) => {
      if (prev === nextSource) return prev;
      setUndoStack((stack) => [...stack.slice(-49), prev]);
      setRedoStack([]);
      return nextSource;
    });
    if (remap) applyOidRemap(remap);
  }, [applyOidRemap]);

  const handlePatchCommands = useCallback(
    (commands: readonly AstPatchCommand[]) => {
      const enriched = commands.map((cmd) =>
        cmd.kind === 'set-tailwind-styles' && !cmd.theme
          ? { ...cmd, theme: themeTokens }
          : cmd,
      );
      const res = applyAstPatches(source, enriched);
      if (!res.ok) {
        setPatchError(res.error ?? 'Unable to apply AST edit.');
        return;
      }
      setPatchError(null);
      commitSource(res.source, res.oidRemap);
    },
    [commitSource, source, themeTokens],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1]!;
      setRedoStack((r) => [...r, source]);
      setSource(previous);
      setPatchError(null);
      return prev.slice(0, -1);
    });
  }, [source]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1]!;
      setUndoStack((u) => [...u, source]);
      setSource(next);
      setPatchError(null);
      return prev.slice(0, -1);
    });
  }, [source]);

  // Global Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo]);

  const handleVisualPreview = useCallback((changes: VisualEditChange[]) => {
    if (changes.length === 0) {
      previewRef.current?.clearOptimistic();
      return;
    }
    const grouped = new Map<string, { styles: Record<string, string | null>; text?: string }>();
    for (const c of changes) {
      const entry = grouped.get(c.target.id) ?? { styles: {} };
      if (c.key === 'text') {
        entry.text = c.value;
      } else if (!['href', 'src', 'alt', 'placeholder'].includes(c.key)) {
        const cssProp = c.key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
        entry.styles[cssProp] = c.value || null;
      }
      grouped.set(c.target.id, entry);
    }
    for (const [oid, patch] of grouped.entries()) {
      previewRef.current?.applyOptimistic(oid, patch);
    }
  }, []);

  const selectedTarget = useMemo(
    () => toManualEditTarget(source, selectedOid, computedSummary),
    [computedSummary, selectedOid, source],
  );

  const ancestryTargets = useMemo(() => {
    const trail = findAncestryInTree(tree, selectedOid);
    return trail
      .slice(0, -1)
      .map((node) => toManualEditTarget(source, node.oid, null))
      .filter((t): t is ManualEditTarget => t !== null);
  }, [selectedOid, source, tree]);

  return (
    <div className={styles.shell}>
      <header className={styles.topbar}>
        <div className={styles.brandGroup}>
          <h1 className={styles.title}>proto.dsgn · Canvas v2 Playground</h1>
          <span className={styles.filePill}>{ACTIVE_FILE}</span>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.btn}
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            aria-label="Undo change"
          >
            <Undo2 size={14} aria-hidden="true" />
            Undo
          </button>
          <button
            type="button"
            className={styles.btn}
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            aria-label="Redo change"
          >
            <Redo2 size={14} aria-hidden="true" />
            Redo
          </button>
          <button
            type="button"
            className={`${styles.btn} ${editEnabled ? styles.btnActive : ''}`}
            onClick={() => setEditEnabled((v) => !v)}
          >
            {editEnabled ? (
              <>
                <MousePointer2 size={14} aria-hidden="true" />
                Visual Edit
              </>
            ) : (
              <>
                <Eye size={14} aria-hidden="true" />
                Preview Mode
              </>
            )}
          </button>
          <button
            type="button"
            className={`${styles.btn} ${showCode ? styles.btnActive : ''}`}
            onClick={() => setShowCode((v) => !v)}
          >
            <Code2 size={14} aria-hidden="true" />
            Live TSX
          </button>
          <button
            type="button"
            className={styles.btn}
            onClick={() => {
              commitSource(STARTER_APP_TSX);
              clearSelection();
              setPatchError(null);
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset
          </button>
        </div>
      </header>

      {patchError && (
        <div className={styles.toast} role="alert">
          {patchError}
        </div>
      )}

      <main className={`${styles.workspace} ${showCode ? styles.workspaceWithCode : ''}`}>
        <div className={styles.pane}>
          <LayerTreePanel
            tree={tree}
            selectedOid={selectedOid}
            hoverOid={hoverOid}
            onSelect={setSelectedOid}
            onHover={setHoverOid}
          />
        </div>

        <section className={`${styles.pane} ${styles.canvasPane}`} aria-label="Interactive canvas">
          <div className={styles.artboard}>
            <ReactTailwindPreviewFrame
              ref={previewRef}
              entryFile="src/main.tsx"
              sourceFilePath={ACTIVE_FILE}
              source={source}
              files={virtualFiles}
              globalCss={STARTER_GLOBAL_CSS}
              tree={tree}
              selectedOid={selectedOid}
              hoverOid={hoverOid}
              altPressed={altPressed}
              editEnabled={editEnabled}
              onSelectOid={setSelectedOid}
              onHoverOid={setHoverOid}
              onAltChange={setAltPressed}
              onComputedSummary={setComputedSummary}
              onPatchCommands={handlePatchCommands}
            />
          </div>
        </section>

        {showCode && (
          <section className={`${styles.pane} ${styles.codePane}`} aria-label="Live TSX source">
            <div className={styles.codeHeader}>
              <span>{ACTIVE_FILE}</span>
              <span>Clean Tailwind v4 (0 data-oid)</span>
            </div>
            <pre className={styles.codePre}>{source}</pre>
          </section>
        )}

        <div className={`${styles.pane} ${styles.inspectorPane}`}>
          <VisualEditPanel
            source={source}
            fileName={ACTIVE_FILE}
            target={editEnabled ? selectedTarget : null}
            ancestry={ancestryTargets}
            candidates={[]}
            busy={false}
            readOnly={false}
            error={patchError}
            previewError=""
            themeTokens={themeTokens}
            onOidRemap={applyOidRemap}
            preview={handleVisualPreview}
            persist={async (_base, next) => {
              commitSource(next);
              return true;
            }}
            pick={(id, hover) => {
              if (hover) setHoverOid(id || null);
              else setSelectedOid(id || null);
            }}
            onClose={() => setEditEnabled(false)}
            register={() => {}}
            onClearSelection={clearSelection}
            history={{
              undo: undoStack.length > 0,
              redo: redoStack.length > 0,
              run: (redo) => {
                if (redo) handleRedo();
                else handleUndo();
              },
            }}
          />
        </div>
      </main>
    </div>
  );
}
