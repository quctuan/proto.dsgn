import { PREVIEW_NAVIGATION_ACK_MESSAGE_TYPE, PREVIEW_NAVIGATION_MESSAGE_TYPE } from '@open-design/contracts/runtime/preview-guards';
import { useNativePreview } from './useNativePreview';
import { cloudPreviewDocument } from '../runtime/cloud-preview';
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  bundlePreviewProject,
  inspectJsxNode,
  type AstPatchCommand,
  type ElementOid,
  type JsxTreeNode,
  type VirtualFileMap,
} from '@open-design/tailwind-ast-engine';
import { CanvasBreadcrumb } from './CanvasBreadcrumb';
import { ProtoLoadingOverlay } from '../components/ProtoLoadingOverlay';
import { getBrowserEsbuild } from './esbuild-browser';
import { HostSelectionOverlay } from './HostSelectionOverlay';
import {
  isSensorToHostMessage,
  type HostToSensorMessage,
  type ParentLayoutInfo,
  type RectBox,
} from './protocol';
import { injectThinSensorIntoHtml } from './thin-sensor-script';
import { resolveNestedSelection } from './useCanvasSelection';
import styles from './CanvasV2.module.css';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type HostToSensorPayload = DistributiveOmit<HostToSensorMessage, 'frameId'>;

export interface ReactTailwindPreviewHandle {
  applyOptimistic: (
    oid: ElementOid,
    patch: { styles?: Record<string, string | null>; classes?: string[]; text?: string },
  ) => void;
  clearOptimistic: (oid?: ElementOid) => void;
  startInlineText: (oid: ElementOid) => void;
  setAnimationFreeze: (frozen: boolean) => void;
  /** Ask the in-frame sensor to hit-test (for annotation when the DOM is inaccessible). */
  probeHitTest: (
    point: { x: number; y: number },
    area?: { left: number; top: number; width: number; height: number },
  ) => Promise<{ stack: import('../annotations').AnnotationHitSnapshot[]; containedElements: string[] }>;
  getIframeElement: () => HTMLIFrameElement | null;
  getSelectedRect: () => RectBox | null;
}

export interface ReactTailwindPreviewFrameProps {
  entryFile: string;
  sourceFilePath: string;
  source: string;
  /** Optional transformed source used only for bundling (e.g., booting a SPA on a specific virtual screen). */
  bundleSource?: string;
  files: VirtualFileMap;
  globalCss?: string;
  tree: readonly JsxTreeNode[];
  selectedOid: ElementOid | null;
  hoverOid: ElementOid | null;
  altPressed: boolean;
  editEnabled?: boolean;
  isolated?: boolean;
  zoom?: number;
  title?: string;
  onSelectOid: (oid: ElementOid | null, liveText?: string) => void;
  onHoverOid: (oid: ElementOid | null) => void;
  onAltChange: (pressed: boolean) => void;
  onComputedSummary?: (summary: Record<string, string> | null) => void;
  onPatchCommands: (commands: readonly AstPatchCommand[]) => void;
  /** Script-initiated relative navigations inside the preview (location.assign('next.html')) reported by the navigation bridge. */
  onPreviewNavigation?: (href: string) => void;
}

export const ReactTailwindPreviewFrame = forwardRef<
  ReactTailwindPreviewHandle,
  ReactTailwindPreviewFrameProps
>(function ReactTailwindPreviewFrame(
  {
    entryFile,
    sourceFilePath,
    source,
    bundleSource,
    files,
    globalCss,
    tree,
    selectedOid,
    hoverOid,
    altPressed,
    editEnabled = true,
    isolated: isolateFrame = false,
    zoom = 1,
    title = 'React + Tailwind Preview',
    onSelectOid,
    onHoverOid,
    onAltChange,
    onComputedSummary,
    onPatchCommands,
    onPreviewNavigation,
  },
  ref,
) {
  // Imported modules must never inherit the local workbench origin.
  const isolated = isolateFrame || Object.keys(files).some(file => file.startsWith('src/components/ui/proto-source/'));
  const native = useNativePreview(files, !isolateFrame && !editEnabled && !bundleSource && entryFile === 'src/main.tsx');
  const frameId = useId();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [srcDoc, setSrcDoc] = useState<string>('');
  const [bundling, setBundling] = useState<boolean>(true);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const [selectedRect, setSelectedRect] = useState<RectBox | null>(null);
  const [hoverRect, setHoverRect] = useState<RectBox | null>(null);
  const [parentInfo, setParentInfo] = useState<ParentLayoutInfo | null>(null);
  const lastScrollYRef = useRef<number>(0);
  const selectionRectRef = useRef<RectBox | null>(null);

  const postToIframe = useCallback(
    (msg: HostToSensorPayload) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage({ ...msg, frameId }, '*');
    },
    [frameId],
  );

  useImperativeHandle(
    ref,
    () => ({
      applyOptimistic(oid, patch) {
        postToIframe({ type: 'proto-canvas-v2:optimistic', oid, patch });
      },
      clearOptimistic(oid) {
        postToIframe({ type: 'proto-canvas-v2:clear-optimistic', oid });
      },
      startInlineText(oid) {
        postToIframe({ type: 'proto-canvas-v2:start-inline-text', oid });
      },
      setAnimationFreeze(frozen) {
        postToIframe({ type: 'proto-canvas-v2:set-freeze', frozen });
      },
      probeHitTest(point, area) {
        return new Promise((resolve, reject) => {
          const win = iframeRef.current?.contentWindow;
          if (!win) {
            reject(new Error('Preview frame unavailable.'));
            return;
          }
          const requestId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `hit-${Date.now()}`;
          const timer = window.setTimeout(() => {
            window.removeEventListener('message', onMessage);
            reject(new Error('Preview hit-test timed out.'));
          }, 1500);
          function onMessage(event: MessageEvent) {
            const data = event.data as { type?: string; frameId?: string; requestId?: string; stack?: unknown; containedElements?: unknown } | null;
            if (!data || data.type !== 'proto-canvas-v2:hit-test-result' || data.frameId !== frameId || data.requestId !== requestId) return;
            window.clearTimeout(timer);
            window.removeEventListener('message', onMessage);
            resolve({
              stack: (Array.isArray(data.stack) ? data.stack : []) as import('../annotations').AnnotationHitSnapshot[],
              containedElements: Array.isArray(data.containedElements) ? (data.containedElements as string[]) : [],
            });
          }
          window.addEventListener('message', onMessage);
          postToIframe({ type: 'proto-canvas-v2:hit-test', requestId, x: point.x, y: point.y, ...(area ? { area } : {}) });
        });
      },
      getIframeElement() {
        return iframeRef.current;
      },
      getSelectedRect() {
        return selectionRectRef.current;
      },
    }),
    [postToIframe],
  );

  // Sync edit mode toggle
  useEffect(() => {
    postToIframe({ type: 'proto-canvas-v2:set-mode', enabled: editEnabled });
  }, [editEnabled, postToIframe]);

  // Request fresh rects whenever selectedOid or hoverOid changes
  useEffect(() => {
    postToIframe({
      type: 'proto-canvas-v2:measure',
      selectedOid,
      hoverOid,
    });
  }, [selectedOid, hoverOid, postToIframe]);

  // Track Alt key globally on host for Figma distance guides
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') onAltChange(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') onAltChange(false);
    };
    const onBlur = () => onAltChange(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [onAltChange]);

  // Bundle virtual React+Tailwind project via esbuild-wasm (debounced 50ms)
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      // Snapshot scroll position before re-bundling
      try {
        lastScrollYRef.current = iframeRef.current?.contentWindow?.scrollY ?? 0;
      } catch {
        // Ignore cross-origin access
      }

      setBundling(true);
      void (async () => {
        try {
          const esbuild = await getBrowserEsbuild();
          const mergedFiles: VirtualFileMap = {
            ...files,
            [sourceFilePath]: bundleSource ?? source,
          };
          const res = await bundlePreviewProject({
            entryFile,
            files: mergedFiles,
            globalCss,
            esbuild,
          });
          if (cancelled) return;
          if (!res.ok || !res.html) {
            setBundleError(res.error ?? 'Failed to bundle React + Tailwind preview.');
            setBundling(false);
            return;
          }
          setBundleError(null);
          const html = injectThinSensorIntoHtml(res.html, frameId);
          setSrcDoc(isolated ? cloudPreviewDocument(html, true) : html);
          setBundling(false);
        } catch (err) {
          if (cancelled) return;
          setBundleError(err instanceof Error ? err.message : String(err));
          setBundling(false);
        }
      })();
    }, 50);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [bundleSource, entryFile, files, frameId, globalCss, isolated, source, sourceFilePath]);

  // Listen to messages from the Thin Iframe Sensor
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (
        data && typeof data === 'object'
        && (data as { type?: unknown }).type === PREVIEW_NAVIGATION_MESSAGE_TYPE
        && typeof (data as { href?: unknown }).href === 'string'
        && event.source === iframeRef.current?.contentWindow
      ) {
        onPreviewNavigation?.((data as { href: string }).href);
        const navId = (data as { id?: unknown }).id;
        if (typeof navId === 'number') {
          iframeRef.current?.contentWindow?.postMessage(
            { type: PREVIEW_NAVIGATION_ACK_MESSAGE_TYPE, id: navId, handled: true },
            '*',
          );
        }
        return;
      }
      if (!isSensorToHostMessage(data) || data.frameId !== frameId) return;

      switch (data.type) {
        case 'proto-canvas-v2:ready': {
          // Restore scroll position & re-measure active selection after reload
          try {
            if (lastScrollYRef.current > 0) {
              iframeRef.current?.contentWindow?.scrollTo(0, lastScrollYRef.current);
            }
          } catch {
            // Ignore
          }
          postToIframe({ type: 'proto-canvas-v2:set-mode', enabled: editEnabled });
          postToIframe({
            type: 'proto-canvas-v2:measure',
            selectedOid,
            hoverOid,
          });
          break;
        }
        case 'proto-canvas-v2:hover': {
          onAltChange(data.altKey);
          const top = data.stack[0] ?? null;
          onHoverOid(top ? top.oid : null);
          setHoverRect(top ? top.rect : null);
          break;
        }
        case 'proto-canvas-v2:select': {
          onAltChange(data.modifiers.altKey);
          const resolved = resolveNestedSelection({
            stack: data.stack,
            currentOid: selectedOid,
            modifiers: data.modifiers,
            detail: data.detail,
            canDirectEditText: (oid) =>
              Boolean(inspectJsxNode(source, oid)?.dynamicInfo.canDirectEditText),
          });
          onSelectOid(resolved.nextOid, data.stack.find((item) => item.oid === resolved.nextOid)?.text);
          if (!isolated && resolved.startInlineText && resolved.nextOid) {
            postToIframe({ type: 'proto-canvas-v2:start-inline-text', oid: resolved.nextOid });
          }
          break;
        }
        case 'proto-canvas-v2:rects': {
          selectionRectRef.current = data.selectedRect;
          setSelectedRect(data.selectedRect);
          setHoverRect(data.hoverRect);
          setParentInfo(data.parentInfo);
          onComputedSummary?.(data.computedSummary);
          break;
        }
        case 'proto-canvas-v2:inline-text-commit': {
          if (isolated) break;
          onPatchCommands([
            {
              kind: 'set-jsx-text',
              oid: data.oid,
              value: data.value,
            },
          ]);
          break;
        }
        case 'proto-canvas-v2:inline-text-cancel': {
          break;
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [
    editEnabled,
    isolated,
    frameId,
    hoverOid,
    onAltChange,
    onComputedSummary,
    onHoverOid,
    onPatchCommands,
    onPreviewNavigation,
    onSelectOid,
    postToIframe,
    selectedOid,
    source,
  ]);

  const selectedNodeInfo = useMemo(
    () => (selectedOid ? inspectJsxNode(source, selectedOid) : null),
    [selectedOid, source],
  );
  const hoverNodeInfo = useMemo(
    () => (hoverOid ? inspectJsxNode(source, hoverOid) : null),
    [hoverOid, source],
  );

  const selectedDynamicFlags = useMemo(() => {
    if (!selectedNodeInfo) return [];
    const flags: string[] = [];
    if (selectedNodeInfo.dynamicInfo.inMapLoop) flags.push('map');
    if (selectedNodeInfo.dynamicInfo.classAttrKind === 'dynamic-expr') flags.push('expr');
    else if (
      selectedNodeInfo.dynamicInfo.classAttrKind === 'cn-call' ||
      selectedNodeInfo.dynamicInfo.classAttrKind === 'template-literal'
    ) {
      flags.push('partial');
    }
    return flags;
  }, [selectedNodeInfo]);

  return (
    <div className={styles.frameWrap}>
      {!native && bundleError && (
        <div className={styles.statusBanner} role="alert">
          <strong>Preview build error:</strong> {bundleError}
        </div>
      )}

      <div className={styles.iframeStage}>
        {!native && bundling && !srcDoc && (
          <ProtoLoadingOverlay
            variant="panel"
            loaderSize={28}
            label="Building React + Tailwind preview…"
          />
        )}

        <iframe
          ref={iframeRef}
          referrerPolicy={isolated ? 'no-referrer' : undefined}
          title={title}
          className={styles.iframe}
          src={native}
          srcDoc={native ? undefined : srcDoc || '<!doctype html><html><body></body></html>'}
          sandbox={native ? "allow-scripts allow-same-origin allow-forms" : isolated ? "allow-scripts" : "allow-scripts allow-same-origin"}
        />

        {editEnabled && (
          <HostSelectionOverlay
            selectedOid={selectedOid}
            selectedTagName={selectedNodeInfo?.tagName ?? null}
            selectedDynamicFlags={selectedDynamicFlags}
            selectedRect={selectedRect}
            hoverOid={hoverOid}
            hoverTagName={hoverNodeInfo?.tagName ?? null}
            hoverRect={hoverRect}
            parentInfo={parentInfo}
            altPressed={altPressed}
            zoom={zoom}
            onResizePreview={(oid, dims) => {
              postToIframe({
                type: 'proto-canvas-v2:optimistic',
                oid,
                patch: { styles: dims },
              });
            }}
            onResizeCommit={(oid, dims) => {
              onPatchCommands([
                {
                  kind: 'set-tailwind-styles',
                  oid,
                  styles: dims,
                },
              ]);
            }}
            onResizeCancel={(oid) => {
              postToIframe({ type: 'proto-canvas-v2:clear-optimistic', oid });
            }}
            onReorderCommit={(parentOid, childOid, toIndex) => {
              onPatchCommands([
                {
                  kind: 'reorder-jsx-child',
                  parentOid,
                  childOid,
                  toIndex,
                },
              ]);
            }}
          />
        )}
      </div>

      <CanvasBreadcrumb
        tree={tree}
        selectedOid={selectedOid}
        onSelect={onSelectOid}
        onHover={onHoverOid}
      />
    </div>
  );
});
