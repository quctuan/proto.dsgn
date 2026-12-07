import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  applyAstPatches,
  extractThemeTokensFromCss,
  inspectJsxNode,
  listJsxTree,
  tailwindClassesToStyleMap,
  type AstPatchCommand,
  type ElementOid,
  type VirtualFileMap,
} from '@open-design/tailwind-ast-engine';
import { useProjectCollabContext } from '../collab/collab-context';
import {
  fetchProjectFiles,
  fetchProjectFileText,
  writeProjectTextFileDetailed,
} from '../providers/registry';
import {
  isVisualEditAttribute,
  visualEditCssName,
  type VisualEditChange,
} from '../edit-mode/visual-edit';
import type { ManualEditKind, ManualEditStyles, ManualEditTarget } from '../edit-mode/types';
import { VisualEditPanel, type VisualEditControls } from '../components/VisualEditPanel';
import type { ProjectFile } from '../types';
import { LayerTreePanel } from './LayerTreePanel';
import {
  ReactTailwindPreviewFrame,
  type ReactTailwindPreviewHandle,
} from './ReactTailwindPreviewFrame';
import { useAtomicFileHistory } from './useAtomicFileHistory';
import { useCanvasSelection } from './useCanvasSelection';

const SUPPORTED_PROJECT_EXT_RE = /\.(tsx|ts|jsx|js|css)$/i;

function formatFourSides(t?: string, r?: string, b?: string, l?: string): string {
  const vt = t?.trim() || '';
  const vr = r?.trim() || '';
  const vb = b?.trim() || '';
  const vl = l?.trim() || '';
  if (!vt && !vr && !vb && !vl) return '';
  const a = vt || '0px';
  const c = vr || '0px';
  const d = vb || '0px';
  const e = vl || '0px';
  if (a === c && c === d && d === e) return a;
  if (a === d && c === e) return `${a} ${c}`;
  if (c === e) return `${a} ${c} ${d}`;
  return `${a} ${c} ${d} ${e}`;
}

function buildManualEditTarget(
  source: string,
  oid: ElementOid,
  computed?: Record<string, string> | null,
): ManualEditTarget | null {
  const inspected = inspectJsxNode(source, oid);
  if (!inspected) return null;
  const tw = tailwindClassesToStyleMap(inspected.classes);
  const pt = computed?.paddingTop || tw.paddingTop || '';
  const pr = computed?.paddingRight || tw.paddingRight || '';
  const pb = computed?.paddingBottom || tw.paddingBottom || '';
  const pl = computed?.paddingLeft || tw.paddingLeft || '';
  const mt = computed?.marginTop || tw.marginTop || '';
  const mr = computed?.marginRight || tw.marginRight || '';
  const mb = computed?.marginBottom || tw.marginBottom || '';
  const ml = computed?.marginLeft || tw.marginLeft || '';
  const padding = computed?.padding || tw.padding || formatFourSides(pt, pr, pb, pl);
  const margin = computed?.margin || tw.margin || formatFourSides(mt, mr, mb, ml);
  const bw = computed?.borderWidth || tw.borderWidth || '';

  const styles: ManualEditStyles = {
    display: computed?.display || tw.display || '',
    position: computed?.position || tw.position || '',
    fontFamily: computed?.fontFamily || tw.fontFamily || '',
    fontSize: computed?.fontSize || tw.fontSize || '',
    fontWeight: computed?.fontWeight || tw.fontWeight || '',
    color: computed?.color || tw.color || '',
    textAlign: computed?.textAlign || tw.textAlign || '',
    lineHeight: computed?.lineHeight || tw.lineHeight || '',
    letterSpacing: computed?.letterSpacing || tw.letterSpacing || '',
    width: computed?.width || tw.width || '',
    height: computed?.height || tw.height || '',
    minHeight: computed?.minHeight || tw.minHeight || '',
    gap: computed?.gap || tw.gap || '',
    flexDirection: computed?.flexDirection || tw.flexDirection || '',
    justifyContent: computed?.justifyContent || tw.justifyContent || '',
    alignItems: computed?.alignItems || tw.alignItems || '',
    backgroundColor: computed?.backgroundColor || tw.backgroundColor || '',
    opacity: computed?.opacity || tw.opacity || '',
    padding,
    paddingTop: pt,
    paddingRight: pr,
    paddingBottom: pb,
    paddingLeft: pl,
    margin,
    marginTop: mt,
    marginRight: mr,
    marginBottom: mb,
    marginLeft: ml,
    border: '',
    borderTopWidth: computed?.borderTopWidth || tw.borderTopWidth || bw,
    borderRightWidth: computed?.borderRightWidth || tw.borderRightWidth || bw,
    borderBottomWidth: computed?.borderBottomWidth || tw.borderBottomWidth || bw,
    borderLeftWidth: computed?.borderLeftWidth || tw.borderLeftWidth || bw,
    borderStyle: computed?.borderStyle || tw.borderStyle || '',
    borderColor: computed?.borderColor || tw.borderColor || '',
    borderRadius: computed?.borderRadius || tw.borderRadius || '',
    transform: '',
  };

  const lower = inspected.tagName.toLowerCase();
  const text = inspected.text ?? '';
  const kind: ManualEditKind =
    lower === 'a'
      ? 'link'
      : lower === 'img'
        ? 'image'
        : text || ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'button', 'label'].includes(lower)
          ? 'text'
          : 'container';
  const display = styles.display.toLowerCase();

  return {
    id: inspected.oid,
    kind,
    label: text ? `${inspected.tagName} · ${text.slice(0, 32)}` : inspected.tagName,
    tagName: inspected.tagName,
    className: inspected.classes.join(' '),
    text,
    rect: { x: 0, y: 0, width: 0, height: 0 },
    fields: {
      text: inspected.text ?? undefined,
      href: inspected.attributes.href,
      src: inspected.attributes.src,
      alt: inspected.attributes.alt,
    },
    attributes: inspected.attributes,
    styles,
    computedSummary: computed
      ? {
          display: computed.display ?? '',
          position: computed.position ?? '',
          fontFamily: computed.fontFamily ?? '',
          fontSize: computed.fontSize ?? '',
          fontWeight: computed.fontWeight ?? '',
          lineHeight: computed.lineHeight ?? '',
          letterSpacing: computed.letterSpacing ?? '',
          color: computed.color ?? '',
          backgroundColor: computed.backgroundColor ?? '',
          borderColor: computed.borderColor ?? '',
          borderRadius: computed.borderRadius ?? '',
          padding,
          margin,
        }
      : undefined,
    isLayoutContainer: display.includes('flex') || display.includes('grid'),
    outerHtml: '',
  };
}

export interface ReactTailwindFileViewerHostProps {
  projectId: string;
  file: ProjectFile;
  filesRefreshKey?: number;
  viewerOnly?: boolean;
  mode?: 'preview' | 'source';
  visualEdit?: {
    enabled: boolean;
    host: HTMLElement | null;
    layersHost?: HTMLElement | null;
    register: (controls: VisualEditControls | null) => void;
    exit: () => void;
    openAI?: (prompt: string) => void;
  };
  onFileSaved?: () => void;
}

export function ReactTailwindFileViewerHost({
  projectId,
  file,
  filesRefreshKey = 0,
  viewerOnly = false,
  mode = 'preview',
  visualEdit,
  onFileSaved,
}: ReactTailwindFileViewerHostProps) {
  const { workspaceContext } = useProjectCollabContext();
  const previewRef = useRef<ReactTailwindPreviewHandle>(null);
  const [projectFiles, setProjectFiles] = useState<VirtualFileMap>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [computedSummary, setComputedSummary] = useState<Record<string, string> | null>(null);
  const atomicHistory = useAtomicFileHistory(file.name);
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

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const list = await fetchProjectFiles(projectId, { workspaceContext });
        const relevant = list.filter(
          (entry) => entry.name === file.name || SUPPORTED_PROJECT_EXT_RE.test(entry.name),
        );
        const entries = await Promise.all(
          relevant.map(async (entry) => {
            const text = await fetchProjectFileText(projectId, entry.name, { workspaceContext }).catch(
              () => null,
            );
            return text != null ? ([entry.name, text] as const) : null;
          }),
        );
        if (cancelled) return;
        const map: VirtualFileMap = {};
        for (const pair of entries) {
          if (pair) map[pair[0]] = pair[1];
        }
        if (!(file.name in map)) {
          const direct = await fetchProjectFileText(projectId, file.name, { workspaceContext }).catch(
            () => '',
          );
          map[file.name] = direct ?? '';
        }
        setProjectFiles(map);
        setError('');
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load React screen.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, file.name, file.mtime, filesRefreshKey, workspaceContext]);

  const source = projectFiles[file.name] ?? '';
  const globalCss = projectFiles['src/globals.css'] ?? projectFiles['globals.css'];
  const entryFile = projectFiles['src/main.tsx'] ? 'src/main.tsx' : file.name;

  const tree = useMemo(() => (source ? listJsxTree(source, file.name) : []), [source, file.name]);
  const themeTokens = useMemo(
    () => (globalCss ? extractThemeTokensFromCss(globalCss) : undefined),
    [globalCss],
  );
  const target = useMemo(
    () => (selectedOid && source ? buildManualEditTarget(source, selectedOid, computedSummary) : null),
    [selectedOid, source, computedSummary],
  );

  const persistSource = useCallback(
    async (base: string, next: string): Promise<boolean> => {
      if (viewerOnly) return false;
      const result = await writeProjectTextFileDetailed(
        projectId,
        file.name,
        next,
        {
          expectedContent: base,
          versionSource: 'manual',
          versionLabel: 'Visual Edit',
        },
        workspaceContext,
      );
      if (!result.ok) {
        setError(result.message);
        return false;
      }
      setError('');
      setProjectFiles((prev) => ({ ...prev, [file.name]: next }));
      atomicHistory.record(file.name, base, next);
      onFileSaved?.();
      return true;
    },
    [viewerOnly, projectId, file.name, workspaceContext, onFileSaved, atomicHistory],
  );

  const handlePatchCommands = useCallback(
    (commands: readonly AstPatchCommand[]) => {
      if (viewerOnly || !source || commands.length === 0) return;
      const patched = applyAstPatches(source, commands);
      if (!patched.ok) {
        setError(patched.error ?? 'Could not apply visual edit.');
        return;
      }
      void persistSource(source, patched.source).then((ok) => {
        if (ok && patched.oidRemap) applyOidRemap(patched.oidRemap);
      });
    },
    [viewerOnly, source, persistSource, applyOidRemap],
  );

  const previewVisual = useCallback((changes: VisualEditChange[]) => {
    previewRef.current?.clearOptimistic();
    const stylesByOid = new Map<string, Record<string, string | null>>();
    const textByOid = new Map<string, string>();
    for (const change of changes) {
      const oid = change.target.id;
      if (change.key === 'text') {
        textByOid.set(oid, change.value);
      } else if (!isVisualEditAttribute(change.key)) {
        const map = stylesByOid.get(oid) ?? {};
        map[visualEditCssName(change.key)] = change.value === '' ? null : change.value;
        stylesByOid.set(oid, map);
      }
    }
    const allOids = new Set([...stylesByOid.keys(), ...textByOid.keys()]);
    for (const oid of allOids) {
      previewRef.current?.applyOptimistic(oid, {
        styles: stylesByOid.get(oid),
        text: textByOid.get(oid),
      });
    }
  }, []);

  if (loading && !source) {
    return (
      <div className="viewer">
        <div className="viewer-body">
          <div className="viewer-empty">Loading React + Tailwind preview…</div>
        </div>
      </div>
    );
  }

  return (
    <div className="viewer" style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div className="viewer-body" style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        {mode === 'source' ? (
          <pre style={{ margin: 0, padding: 16, overflow: 'auto', height: '100%', fontSize: 12 }}>
            <code>{source}</code>
          </pre>
        ) : (
          <ReactTailwindPreviewFrame
            ref={previewRef}
            entryFile={entryFile}
            sourceFilePath={file.name}
            source={source}
            files={projectFiles}
            globalCss={globalCss}
            tree={tree}
            selectedOid={selectedOid}
            hoverOid={hoverOid}
            altPressed={altPressed}
            editEnabled={Boolean(visualEdit?.enabled)}
            title={file.name}
            onSelectOid={setSelectedOid}
            onHoverOid={setHoverOid}
            onAltChange={setAltPressed}
            onComputedSummary={setComputedSummary}
            onPatchCommands={handlePatchCommands}
          />
        )}
      </div>

      {visualEdit?.enabled && visualEdit.layersHost
        ? createPortal(
            <LayerTreePanel
              tree={tree}
              selectedOid={selectedOid}
              hoverOid={hoverOid}
              onSelect={setSelectedOid}
              onHover={setHoverOid}
            />,
            visualEdit.layersHost,
          )
        : null}

      {visualEdit?.enabled && visualEdit.host
        ? createPortal(
            <VisualEditPanel
              source={source}
              fileName={file.name}
              target={target}
              ancestry={[]}
              candidates={[]}
              busy={false}
              readOnly={viewerOnly}
              error={error}
              previewError=""
              preview={previewVisual}
              persist={persistSource}
              register={visualEdit.register}
              onClose={visualEdit.exit}
              onClearSelection={clearSelection}
              openAI={visualEdit.openAI}
              onOidRemap={applyOidRemap}
              themeTokens={themeTokens}
              history={{
                undo: atomicHistory.canUndo,
                redo: atomicHistory.canRedo,
                run: (redo) => {
                  void atomicHistory.run(file.name, source, persistSource, redo);
                },
              }}
              pick={(id, hover) => {
                if (hover) setHoverOid(id);
                else setSelectedOid(id);
              }}
            />,
            visualEdit.host,
          )
        : null}
    </div>
  );
}
