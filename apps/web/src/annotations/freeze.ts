import type { AnnotationComputedStyles, AnnotationViewport, UIAnnotationTarget } from './types';

export const ANNOTATION_FREEZE_STYLE_ID = 'od-annotation-freeze-style';

export const ANNOTATION_FREEZE_CSS = [
  '*, *::before, *::after {',
  '  animation-play-state: paused !important;',
  '  transition: none !important;',
  '  scroll-behavior: auto !important;',
  '}',
].join('\n');

/**
 * Toggles CSS animations, transitions, and video playback inside a preview Document
 * so designers can accurately pin hover / loading / transition states.
 */
export function setDocumentAnimationFreeze(
  doc: Document | null | undefined,
  frozen: boolean,
): boolean {
  if (!doc) return false;
  const existing = doc.getElementById(ANNOTATION_FREEZE_STYLE_ID);

  if (frozen) {
    if (!existing) {
      const style = doc.createElement('style');
      style.id = ANNOTATION_FREEZE_STYLE_ID;
      style.textContent = ANNOTATION_FREEZE_CSS;
      (doc.head ?? doc.documentElement)?.appendChild(style);
    }
    for (const video of Array.from(doc.querySelectorAll('video'))) {
      if (!video.paused) {
        video.dataset.odFrozenVideo = 'true';
        try {
          video.pause();
        } catch {
          // Ignore media pause restrictions in headless / sandboxed environments.
        }
      }
    }
    return true;
  }

  existing?.remove();
  for (const video of Array.from(doc.querySelectorAll('video[data-od-frozen-video="true"]'))) {
    delete (video as HTMLVideoElement).dataset.odFrozenVideo;
    try {
      void (video as HTMLVideoElement).play();
    } catch {
      // Ignore autoplay rejections when unfreezing.
    }
  }
  return false;
}

/** Computes 1-based [startLine, endLine] from a `filePath:start:end` OID against file source. */
export function lineRangeFromOid(
  oid: string | undefined,
  source: string | undefined,
): [number, number] | undefined {
  if (!oid || !source) return undefined;
  const match = /:(\d+):(\d+)$/.exec(oid);
  if (!match) return undefined;
  const startOffset = Number(match[1]);
  const endOffset = Number(match[2]);
  if (!Number.isFinite(startOffset) || !Number.isFinite(endOffset)) return undefined;

  const clampedStart = Math.max(0, Math.min(source.length, startOffset));
  const clampedEnd = Math.max(clampedStart, Math.min(source.length, endOffset));
  const startLine = source.slice(0, clampedStart).split('\n').length;
  const endLine = source.slice(0, clampedEnd).split('\n').length;
  return [startLine, endLine];
}

export function buildCssSelector(el: Element): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  let depth = 0;
  while (cur && cur.tagName.toLowerCase() !== 'html' && depth < 5) {
    const tag = cur.tagName.toLowerCase();
    if (cur.id) {
      parts.unshift(`${tag}#${cur.id}`);
      break;
    }
    const parent: Element | null = cur.parentElement;
    if (!parent) {
      parts.unshift(tag);
      break;
    }
    const siblings = Array.from(parent.children).filter((child) => child.tagName === cur!.tagName);
    if (siblings.length > 1) {
      const idx = siblings.indexOf(cur) + 1;
      parts.unshift(`${tag}:nth-of-type(${idx})`);
    } else {
      parts.unshift(tag);
    }
    cur = parent;
    depth += 1;
  }
  return parts.join(' > ') || el.tagName.toLowerCase();
}

/**
 * Smart semantic identification (Agentation-style):
 * names buttons, links, headings, inputs, and React components in a grep-friendly way.
 */
export function describeElementSmart(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const oidEl = el.closest('[data-oid]') ?? el;
  const componentName = oidEl.getAttribute('data-component');
  const ariaLabel = el.getAttribute('aria-label')?.trim();
  const rawText = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const shortText = rawText.length > 34 ? `${rawText.slice(0, 31)}…` : rawText;

  let base = tag;
  if (el.id) {
    base = `${tag}#${el.id}`;
  } else if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const type = el.getAttribute('type');
    const placeholder = el.getAttribute('placeholder')?.trim();
    const label = ariaLabel || placeholder || el.getAttribute('name');
    base = `${tag}${type ? `[${type}]` : ''}${label ? ` "${label.slice(0, 26)}"` : ''}`;
  } else if (/^(button|a|h[1-6]|label|li|summary|figcaption|th|td|p|span)$/.test(tag)) {
    const label = ariaLabel || shortText;
    base = label ? `${tag} "${label}"` : tag;
  } else if (tag === 'img') {
    const alt = el.getAttribute('alt')?.trim();
    base = alt ? `img "${alt.slice(0, 28)}"` : 'img';
  } else {
    const classAttr = typeof el.className === 'string' ? el.className : el.getAttribute('class') ?? '';
    const classes = classAttr.split(/\s+/).filter(Boolean).slice(0, 2);
    if (classes.length > 0) base = `${tag}.${classes.join('.')}`;
    else if (ariaLabel) base = `${tag} "${ariaLabel.slice(0, 28)}"`;
  }

  return componentName ? `<${componentName}> · ${base}` : base;
}

/**
 * Finds meaningful interactive/content elements intersecting a dragged area box in iframe viewport coordinates.
 */
export function extractElementsInArea(
  doc: Document,
  area: { left: number; top: number; width: number; height: number },
  limit = 8,
): string[] {
  const right = area.left + area.width;
  const bottom = area.top + area.height;
  const candidates = Array.from(
    doc.querySelectorAll('h1, h2, h3, h4, p, a, button, input, select, textarea, img, [data-oid], section, article, li'),
  );
  const labels: string[] = [];
  const seen = new Set<string>();

  for (const el of candidates) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const intersects = r.right >= area.left && r.left <= right && r.bottom >= area.top && r.top <= bottom;
    if (!intersects) continue;
    // Skip huge page wrappers that swallow the entire selection
    if (r.width > area.width * 2.2 && r.height > area.height * 2.2) continue;
    const label = describeElementSmart(el);
    if (seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
    if (labels.length >= limit) break;
  }
  return labels;
}

export function readComputedSummary(doc: Document, el: Element): AnnotationComputedStyles {
  const win = doc.defaultView;
  if (!win) {
    return { fontSize: '', color: '', backgroundColor: '', padding: '', margin: '', display: '' };
  }
  const cs = win.getComputedStyle(el);
  return {
    fontSize: cs.fontSize || '',
    color: cs.color || '',
    backgroundColor: cs.backgroundColor || '',
    padding: cs.padding || '',
    margin: cs.margin || '',
    display: cs.display || '',
  };
}

export function extractElementAnnotationTarget(
  doc: Document,
  el: Element,
  opts: {
    filePath: string;
    source?: string;
    viewport: AnnotationViewport;
  },
): UIAnnotationTarget {
  const oidEl = el.closest('[data-oid]') ?? el;
  const oid = oidEl.getAttribute('data-oid') ?? undefined;
  const rect = el.getBoundingClientRect();
  const classAttr = typeof el.className === 'string' ? el.className : el.getAttribute('class') ?? '';
  const tailwindClasses = classAttr.split(/\s+/).filter(Boolean);
  const componentName = oidEl.getAttribute('data-component') ?? undefined;

  return {
    ...(oid ? { oid } : {}),
    filePath: opts.filePath,
    ...(lineRangeFromOid(oid, opts.source) ? { lineRange: lineRangeFromOid(oid, opts.source) } : {}),
    ...(componentName ? { componentName } : {}),
    elementLabel: describeElementSmart(el),
    cssSelector: buildCssSelector(el),
    tailwindClasses,
    computedStyles: readComputedSummary(doc, el),
    boundingBox: {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    },
    viewport: opts.viewport,
  };
}

export function extractTextSelectionTarget(
  doc: Document,
  opts: {
    filePath: string;
    source?: string;
    viewport: AnnotationViewport;
  },
): UIAnnotationTarget | null {
  const sel = doc.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const selectedText = sel.toString().trim();
  if (!selectedText) return null;

  const range = sel.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  const container =
    range.commonAncestorContainer.nodeType === 1
      ? (range.commonAncestorContainer as Element)
      : range.commonAncestorContainer.parentElement;
  if (!container) return null;

  const base = extractElementAnnotationTarget(doc, container, opts);
  return {
    ...base,
    selectedText,
    boundingBox: {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height)),
    },
  };
}
