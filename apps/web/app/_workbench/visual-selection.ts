import { manualEditDomPathForElement, manualEditKindForElement } from '../../src/edit-mode/bridge';
import { ensureGoogleFontLoaded } from '../../src/edit-mode/google-fonts';
import { isPlainTextWithBreaks } from '../../src/edit-mode/source-patches';
import { emptyManualEditStyles, MANUAL_EDIT_STYLE_PROPS, type ManualEditTarget } from '../../src/edit-mode/types';
import { buildVisualEditSource, isVisualEditAttribute, visualEditCssName, type VisualEditChange } from '../../src/edit-mode/visual-edit';
import type { VisualLayerNode } from '../../src/components/WorkspaceLayerTree';

export function targetInDocument(doc: Document, id: string): Element | null {
  if (/^path-\d+(?:-\d+)*$/.test(id)) {
    let element: Element | null = doc.body;
    for (const index of id.slice(5).split('-')) element = element?.children.item(Number(index)) ?? null;
    return element;
  }
  if (!id || id === '__body__') return id === '__body__' ? doc.body : null;
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
  return doc.querySelector(`[data-od-id="${escaped}"]`)
    ?? doc.querySelector(`[data-od-runtime-id="${escaped}"]`)
    ?? doc.querySelector(`[data-od-source-path="${escaped}"]`);
}

export function workbenchTarget(element: Element): ManualEditTarget {
  const browser = element.ownerDocument.defaultView!;
  const computed = browser.getComputedStyle(element);
  const tagName = element.tagName.toLowerCase();
  const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
  const rect = element.getBoundingClientRect();
  const html = element instanceof browser.HTMLElement ? element : null;
  const positioningParent = html?.offsetParent;
  // The root body can be the reported offset parent even when the viewport
  // is the containing block. Enable align-to-parent for a definite box.
  const alignmentFrame = computed.position === 'absolute' && html && positioningParent
    && (positioningParent !== element.ownerDocument.body || browser.getComputedStyle(positioningParent).position !== 'static')
    && ![computed.marginLeft, computed.marginRight, computed.marginTop, computed.marginBottom].includes('auto')
    ? {
        width: positioningParent.clientWidth,
        height: positioningParent.clientHeight,
        outerWidth: html.offsetWidth + parseFloat(computed.marginLeft) + parseFloat(computed.marginRight),
        outerHeight: html.offsetHeight + parseFloat(computed.marginTop) + parseFloat(computed.marginBottom),
      }
    : undefined;
  const styles = emptyManualEditStyles();
  for (const key of MANUAL_EDIT_STYLE_PROPS) styles[key] = computed.getPropertyValue(visualEditCssName(key));
  const computedSummary = {
    ...styles,
    position: computed.position, fontStyle: computed.fontStyle,
    textDecorationLine: computed.textDecorationLine, top: computed.top, left: computed.left,
  };
  const colorTokens = Object.fromEntries(Array.from(computed).filter(key => /^--[\w-]+$/.test(key)).flatMap(key => {
    const value = computed.getPropertyValue(key).trim();
    return value && CSS.supports('color', value) ? [[key, value]] : [];
  }));
  // Runtime-rendered elements (built by page JS templates) have no static
  // source node to annotate at build time. Stamp a stable runtime id derived
  // from the DOM path so selection, inspection, and the persisted runtime
  // overrides all key off the same identity after re-renders.
  const domPath = manualEditDomPathForElement(element);
  let stableId = element.getAttribute('data-od-id') ?? '';
  if (!stableId && domPath) {
    stableId = `runtime-${domPath}`;
    element.setAttribute('data-od-id', stableId);
  }
  return {
    id: stableId || domPath,
    tagName, text, label: element.getAttribute('aria-label') || element.getAttribute('alt') || text || tagName,
    kind: manualEditKindForElement(element),
    className: element.getAttribute('class') ?? '',
    rect: { x: rect.x, y: rect.y, width: Math.round(rect.width), height: Math.round(rect.height) },
    fields: {},
    attributes: Object.fromEntries(Array.from(element.attributes).map(attr => [attr.name, attr.value])),
    styles, computedSummary, colorTokens, alignmentFrame,
    layoutPosition: html ? { x: html.offsetLeft, y: html.offsetTop } : undefined,
    isLayoutContainer: /flex|grid/.test(computed.display),
    parentDisplay: element.parentElement ? browser.getComputedStyle(element.parentElement).display : undefined,
    outerHtml: '',
  };
}

export function highlightWorkbenchTarget(frame: HTMLIFrameElement, element: Element | null, mode: 'selected' | 'hover') {
  const doc = frame.contentDocument;
  if (!doc) return;
  if (!doc.head.querySelector('[data-visual-selection-style]')) {
    const style = doc.createElement('style');
    style.dataset.visualSelectionStyle = '';
    style.textContent = '[data-proto-visual-hover]{outline:2px dashed #448aff!important;outline-offset:-2px!important} :is([data-proto-visual-selected],[data-proto-chat-target]){outline:2px solid #377df7!important;outline-offset:-2px!important}';
    doc.head.append(style);
  }
  const attr = `data-proto-visual-${mode}`;
  doc.querySelector(`[${attr}]`)?.removeAttribute(attr);
  element?.setAttribute(attr, '');
}

export function buildWorkbenchLayerTree(doc: Document | null | undefined): VisualLayerNode[] {
  if (!doc?.body) return [];
  const skipTags = new Set(['script', 'style', 'template', 'noscript', 'link', 'meta']);

  function walk(el: Element, depth: number): VisualLayerNode | null {
    if (depth > 14) return null;
    const tag = el.tagName.toLowerCase();
    if (skipTags.has(tag)) return null;
    if (el.hasAttribute('data-visual-handles') || el.hasAttribute('data-od-guides')) return null;

    const children: VisualLayerNode[] = [];
    for (const child of Array.from(el.children)) {
      const node = walk(child, depth + 1);
      if (node) children.push(node);
    }

    const id = manualEditDomPathForElement(el);
    const leafText = el.children.length === 0
      ? (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 32)
      : '';
    const aria = el.getAttribute('aria-label') || el.getAttribute('alt') || '';
    const domId = el.id ? `#${el.id}` : '';
    const label = aria || (leafText ? `${tag} "${leafText}"` : `${tag}${domId}`);
    let isHidden = false;
    try {
      const cs = doc!.defaultView?.getComputedStyle(el);
      isHidden = cs?.display === 'none' || cs?.visibility === 'hidden';
    } catch { /* ignore */ }

    return {
      id,
      tagName: tag,
      label,
      isHidden,
      isContainer: children.length > 0,
      children,
    };
  }

  const roots: VisualLayerNode[] = [];
  for (const child of Array.from(doc.body.children)) {
    const node = walk(child, 0);
    if (node) roots.push(node);
  }
  return roots;
}

export function previewWorkbenchDraft(frame: HTMLIFrameElement, base: string, changes: VisualEditChange[], fileName?: string): (() => void) | null {
  const doc = frame.contentDocument;
  if (!doc || !changes.length) return null;
  const result = buildVisualEditSource(base, changes, fileName ? { fileName } : undefined);
  if (!result.ok) return null;
  const draft = new DOMParser().parseFromString(result.source, 'text/html');
  const reverts: Array<() => void> = [];
  for (const change of changes) {
    if (change.key === 'fontFamily' && change.value) {
      ensureGoogleFontLoaded(doc, change.value);
    }
    const element = targetInDocument(doc, change.target.id);
    const next = targetInDocument(draft, change.target.id);
    if (!element) continue;
    if (!next) {
      // Runtime-rendered element: no static counterpart in the draft, so
      // preview the change directly on the live element (save persists it
      // through the runtime-override layer in the source patches).
      if (change.key === 'text') {
        const originalText = element.textContent;
        element.textContent = change.value;
        reverts.push(() => { element.textContent = originalText; });
      } else if (isVisualEditAttribute(change.key)) {
        const original = element.getAttribute(change.key);
        if (change.value) element.setAttribute(change.key, change.value);
        else element.removeAttribute(change.key);
        reverts.push(() => {
          if (original === null) element.removeAttribute(change.key);
          else element.setAttribute(change.key, original);
        });
      } else {
        const property = visualEditCssName(change.key);
        const original = (element as HTMLElement).style.getPropertyValue(property);
        (element as HTMLElement).style.setProperty(property, change.value);
        reverts.push(() => {
          if (original) (element as HTMLElement).style.setProperty(property, original);
          else (element as HTMLElement).style.removeProperty(property);
        });
      }
      continue;
    }
    if (element.tagName !== next.tagName) continue;
    if (change.key === 'text') {
      if (change.textPath?.length) {
        const nodeAt = (root: Node) => (change.textPath ?? []).reduce<Node | null>((node, index) => node?.childNodes.item(index) ?? null, root);
        const from = nodeAt(element);
        const to = nodeAt(next);
        if (from?.nodeType === Node.TEXT_NODE && to?.nodeType === Node.TEXT_NODE) {
          const text = from.nodeValue;
          from.nodeValue = to.nodeValue;
          reverts.push(() => { from.nodeValue = text; });
          continue;
        }
      }
      if (
        isPlainTextWithBreaks(element) ||
        isPlainTextWithBreaks(next) ||
        (!element.children.length && !next.children.length)
      ) {
        const originalHtml = element.innerHTML;
        element.innerHTML = next.innerHTML;
        reverts.push(() => { element.innerHTML = originalHtml; });
      }
      continue;
    }
    const attribute = isVisualEditAttribute(change.key) ? change.key : 'style';
    const original = element.getAttribute(attribute);
    const value = next.getAttribute(attribute);
    if (value === null) element.removeAttribute(attribute);
    else element.setAttribute(attribute, value);
    reverts.push(() => {
      if (original === null) element.removeAttribute(attribute);
      else element.setAttribute(attribute, original);
    });
  }
  return () => { reverts.reverse().forEach(revert => revert()); };
}
