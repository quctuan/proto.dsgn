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
  const componentName =
    oidEl.getAttribute('data-component') ??
    (el.tagName.toLowerCase() !== el.tagName ? undefined : undefined);

  return {
    ...(oid ? { oid } : {}),
    filePath: opts.filePath,
    ...(lineRangeFromOid(oid, opts.source) ? { lineRange: lineRangeFromOid(oid, opts.source) } : {}),
    ...(componentName ? { componentName } : {}),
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
