import { manualEditDomPathForElement, manualEditKindForElement } from '../../src/edit-mode/bridge';
import { emptyManualEditStyles, MANUAL_EDIT_STYLE_PROPS, type ManualEditTarget } from '../../src/edit-mode/types';
import { buildVisualEditSource, isVisualEditAttribute, visualEditCssName, type VisualEditChange } from '../../src/edit-mode/visual-edit';

export function targetInDocument(doc: Document, id: string): Element | null {
  if (!/^path-\d+(?:-\d+)*$/.test(id)) return null;
  let element: Element | null = doc.body;
  for (const index of id.slice(5).split('-')) element = element?.children.item(Number(index)) ?? null;
  return element;
}

export function workbenchTarget(element: Element): ManualEditTarget {
  const browser = element.ownerDocument.defaultView!;
  const computed = browser.getComputedStyle(element);
  const tagName = element.tagName.toLowerCase();
  const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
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
  return {
    id: manualEditDomPathForElement(element),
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

export function previewWorkbenchDraft(frame: HTMLIFrameElement, base: string, changes: VisualEditChange[]): (() => void) | null {
  const doc = frame.contentDocument;
  if (!doc || !changes.length) return null;
  const result = buildVisualEditSource(base, changes);
  if (!result.ok) return null;
  const draft = new DOMParser().parseFromString(result.source, 'text/html');
  const reverts: Array<() => void> = [];
  for (const change of changes) {
    const element = targetInDocument(doc, change.target.id);
    const next = targetInDocument(draft, change.target.id);
    if (!element || !next || element.tagName !== next.tagName) continue;
    if (change.key === 'text') {
      const nodeAt = (root: Node) => (change.textPath ?? []).reduce<Node | null>((node, index) => node?.childNodes.item(index) ?? null, root);
      const from = nodeAt(element);
      const to = nodeAt(next);
      if (from?.nodeType === Node.TEXT_NODE && to?.nodeType === Node.TEXT_NODE) {
        const text = from.nodeValue;
        from.nodeValue = to.nodeValue;
        reverts.push(() => { from.nodeValue = text; });
      } else if (!element.children.length && !next.children.length) {
        const text = element.textContent;
        element.textContent = next.textContent;
        reverts.push(() => { element.textContent = text; });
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
