import { useCallback, useRef, useState } from 'react';

const MAX_HISTORY_DEPTH = 50;

interface FileHistoryStack {
  past: string[];
  future: string[];
}

export interface AtomicFileHistoryControls {
  canUndo: boolean;
  canRedo: boolean;
  /** Record a committed transition `base -> next` for the active file (skipped during undo/redo playback). */
  record: (fileKey: string, base: string, next: string) => void;
  /** Execute atomic undo (redo=false) or redo (redo=true) against the latest source of `fileKey`. */
  run: (
    fileKey: string,
    currentSource: string,
    applySnapshot: (base: string, target: string) => Promise<boolean>,
    redo: boolean,
  ) => Promise<boolean>;
  /** Clear undo/redo history for a specific file or all files. */
  clear: (fileKey?: string) => void;
}

/**
 * Unified per-file atomic Undo/Redo history stack shared across Properties panel edits,
 * direct canvas manipulation (resize / reorder / inline text), and AI edits.
 */
export function useAtomicFileHistory(activeFileKey: string): AtomicFileHistoryControls {
  const stacksRef = useRef<Map<string, FileHistoryStack>>(new Map());
  const replayingRef = useRef(false);
  const [, bumpVersion] = useState(0);

  const getStack = useCallback((fileKey: string): FileHistoryStack => {
    let stack = stacksRef.current.get(fileKey);
    if (!stack) {
      stack = { past: [], future: [] };
      stacksRef.current.set(fileKey, stack);
    }
    return stack;
  }, []);

  const record = useCallback(
    (fileKey: string, base: string, next: string) => {
      if (replayingRef.current || base === next) return;
      const stack = getStack(fileKey);
      stack.past.push(base);
      if (stack.past.length > MAX_HISTORY_DEPTH) {
        stack.past.shift();
      }
      stack.future = [];
      bumpVersion((v) => v + 1);
    },
    [getStack],
  );

  const run = useCallback(
    async (
      fileKey: string,
      currentSource: string,
      applySnapshot: (base: string, target: string) => Promise<boolean>,
      redo: boolean,
    ): Promise<boolean> => {
      if (replayingRef.current) return false;
      const stack = getStack(fileKey);
      const fromStack = redo ? stack.future : stack.past;
      const toStack = redo ? stack.past : stack.future;
      if (fromStack.length === 0) return false;

      const target = fromStack[fromStack.length - 1]!;
      replayingRef.current = true;
      try {
        const ok = await applySnapshot(currentSource, target);
        if (!ok) return false;
        fromStack.pop();
        toStack.push(currentSource);
        if (toStack.length > MAX_HISTORY_DEPTH) {
          toStack.shift();
        }
        bumpVersion((v) => v + 1);
        return true;
      } finally {
        replayingRef.current = false;
      }
    },
    [getStack],
  );

  const clear = useCallback((fileKey?: string) => {
    if (fileKey) stacksRef.current.delete(fileKey);
    else stacksRef.current.clear();
    bumpVersion((v) => v + 1);
  }, []);

  const active = stacksRef.current.get(activeFileKey);

  return {
    canUndo: Boolean(active && active.past.length > 0),
    canRedo: Boolean(active && active.future.length > 0),
    record,
    run,
    clear,
  };
}
