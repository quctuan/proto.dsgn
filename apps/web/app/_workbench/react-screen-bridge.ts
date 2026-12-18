/**
 * Bridge helpers connecting `@open-design/tailwind-ast-engine` + `ReactTailwindPreviewFrame`
 * into Local Workbench (`apps/web/app/_workbench/workbench.tsx`) for full Visual Edit,
 * Layer Tree, and AST direct manipulation parity on `.tsx`/`.jsx` screens.
 */

import {
  inspectJsxNode,
  tailwindClassesToStyleMap,
  type ElementOid,
  type JsxTreeNode,
} from '@open-design/tailwind-ast-engine';
import type { VisualLayerNode } from '../../src/components/WorkspaceLayerTree';
import type { ManualEditKind, ManualEditStyles, ManualEditTarget } from '../../src/edit-mode/types';

/**
 * Identifies top-level editable React+Tailwind screen files inside Workbench `files`.
 * Excludes entrypoint wrappers (`main.tsx`/`index.tsx`) and internal shadcn/ui library files.
 */
export function isReactScreenFile(fileName: string): boolean {
  if (!/\.(tsx|jsx)$/i.test(fileName)) return false;
  if (/(^|\/)(main|index)\.(tsx|jsx)$/i.test(fileName)) return false;
  if (/^src\/components\/ui\//i.test(fileName)) return false;
  return true;
}

export function jsxTreeToVisualLayers(nodes: readonly JsxTreeNode[]): VisualLayerNode[] {
  return nodes.map((node) => ({
    id: node.oid,
    tagName: node.tagName,
    label: node.label,
    hidden: false,
    children: jsxTreeToVisualLayers(node.children),
  }));
}

export function findOidByStructuralPath(
  nodes: readonly JsxTreeNode[],
  structuralPath: string,
): ElementOid | null {
  for (const node of nodes) {
    if (node.structuralPath === structuralPath) return node.oid;
    const nested = findOidByStructuralPath(node.children, structuralPath);
    if (nested) return nested;
  }
  return null;
}

export function findParentOidAndIndex(
  nodes: readonly JsxTreeNode[],
  childOid: ElementOid,
): { parentOid: ElementOid; index: number; siblingCount: number } | null {
  for (const node of nodes) {
    const idx = node.children.findIndex((child) => child.oid === childOid);
    if (idx !== -1) {
      return { parentOid: node.oid, index: idx, siblingCount: node.children.length };
    }
    const nested = findParentOidAndIndex(node.children, childOid);
    if (nested) return nested;
  }
  return null;
}

function inferKind(tagName: string, hasText: boolean): ManualEditKind {
  const lower = tagName.toLowerCase();
  if (lower === 'a') return 'link';
  if (lower === 'img') return 'image';
  if (hasText || ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'strong', 'em', 'label', 'button'].includes(lower)) {
    return 'text';
  }
  return 'container';
}

function formatFourSideShorthand(top?: string, right?: string, bottom?: string, left?: string): string {
  const t = top?.trim() || '';
  const r = right?.trim() || '';
  const b = bottom?.trim() || '';
  const l = left?.trim() || '';
  if (!t && !r && !b && !l) return '';
  const vt = t || '0px';
  const vr = r || '0px';
  const vb = b || '0px';
  const vl = l || '0px';
  if (vt === vr && vr === vb && vb === vl) return vt;
  if (vt === vb && vr === vl) return `${vt} ${vr}`;
  if (vr === vl) return `${vt} ${vr} ${vb}`;
  return `${vt} ${vr} ${vb} ${vl}`;
}

function emptyStyles(): ManualEditStyles {
  return {
    fontFamily: '',
    fontSize: '',
    fontWeight: '',
    color: '',
    textAlign: '',
    lineHeight: '',
    letterSpacing: '',
    width: '',
    height: '',
    minHeight: '',
    gap: '',
    flexDirection: '',
    justifyContent: '',
    alignItems: '',
    backgroundColor: '',
    opacity: '',
    padding: '',
    paddingTop: '',
    paddingRight: '',
    paddingBottom: '',
    paddingLeft: '',
    margin: '',
    marginTop: '',
    marginRight: '',
    marginBottom: '',
    marginLeft: '',
    border: '',
    borderTopWidth: '',
    borderRightWidth: '',
    borderBottomWidth: '',
    borderLeftWidth: '',
    borderStyle: '',
    borderColor: '',
    borderRadius: '',
    transform: '',
    display: '',
  };
}

export function jsxNodeToManualEditTarget(
  source: string,
  oid: ElementOid,
  computed?: Record<string, string> | null,
  liveText?: string | null,
): ManualEditTarget | null {
  const inspected = inspectJsxNode(source, oid);
  if (!inspected) return null;

  const twStyles = tailwindClassesToStyleMap(inspected.classes);

  const paddingTop = computed?.paddingTop || twStyles.paddingTop || '';
  const paddingRight = computed?.paddingRight || twStyles.paddingRight || '';
  const paddingBottom = computed?.paddingBottom || twStyles.paddingBottom || '';
  const paddingLeft = computed?.paddingLeft || twStyles.paddingLeft || '';
  const padding =
    computed?.padding ||
    twStyles.padding ||
    formatFourSideShorthand(paddingTop, paddingRight, paddingBottom, paddingLeft);

  const marginTop = computed?.marginTop || twStyles.marginTop || '';
  const marginRight = computed?.marginRight || twStyles.marginRight || '';
  const marginBottom = computed?.marginBottom || twStyles.marginBottom || '';
  const marginLeft = computed?.marginLeft || twStyles.marginLeft || '';
  const margin =
    computed?.margin ||
    twStyles.margin ||
    formatFourSideShorthand(marginTop, marginRight, marginBottom, marginLeft);

  const fallbackBorderWidth = computed?.borderWidth || twStyles.borderWidth || '';
  const borderTopWidth = computed?.borderTopWidth || twStyles.borderTopWidth || fallbackBorderWidth;
  const borderRightWidth = computed?.borderRightWidth || twStyles.borderRightWidth || fallbackBorderWidth;
  const borderBottomWidth = computed?.borderBottomWidth || twStyles.borderBottomWidth || fallbackBorderWidth;
  const borderLeftWidth = computed?.borderLeftWidth || twStyles.borderLeftWidth || fallbackBorderWidth;
  const borderStyle = computed?.borderStyle || twStyles.borderStyle || '';
  const borderColor = computed?.borderColor || twStyles.borderColor || '';

  const styles: ManualEditStyles = {
    ...emptyStyles(),
    display: computed?.display || twStyles.display || '',
    position: computed?.position || twStyles.position || '',
    fontFamily: computed?.fontFamily || twStyles.fontFamily || '',
    fontSize: computed?.fontSize || twStyles.fontSize || '',
    fontWeight: computed?.fontWeight || twStyles.fontWeight || '',
    lineHeight: computed?.lineHeight || twStyles.lineHeight || '',
    letterSpacing: computed?.letterSpacing || twStyles.letterSpacing || '',
    color: computed?.color || twStyles.color || '',
    backgroundColor: computed?.backgroundColor || twStyles.backgroundColor || '',
    borderColor,
    borderStyle,
    borderTopWidth,
    borderRightWidth,
    borderBottomWidth,
    borderLeftWidth,
    borderRadius: computed?.borderRadius || twStyles.borderRadius || '',
    padding,
    paddingTop,
    paddingRight,
    paddingBottom,
    paddingLeft,
    margin,
    marginTop,
    marginRight,
    marginBottom,
    marginLeft,
    width: computed?.width || twStyles.width || '',
    height: computed?.height || twStyles.height || '',
    minHeight: computed?.minHeight || twStyles.minHeight || '',
    gap: computed?.gap || twStyles.gap || '',
    flexDirection: computed?.flexDirection || twStyles.flexDirection || '',
    justifyContent: computed?.justifyContent || twStyles.justifyContent || '',
    alignItems: computed?.alignItems || twStyles.alignItems || '',
    opacity: computed?.opacity || twStyles.opacity || '',
    textAlign: computed?.textAlign || twStyles.textAlign || '',
  };

  const display = styles.display.toLowerCase();
  // Source text is null for dynamic/mixed content; fall back to the live
  // rendered text so the panel can show (and let the user edit) what is on
  // screen. The AST patcher rewrites the underlying expression/fragment.
  const text = inspected.text ?? liveText?.trim() ?? '';

  return {
    id: inspected.oid,
    kind: inferKind(inspected.tagName, Boolean(text)),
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
