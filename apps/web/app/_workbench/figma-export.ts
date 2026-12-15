import {
  createFigmaConverter,
  createFontsourceLoader,
  type ConvertResult,
  type FigmaClipboard,
  type FontFile,
  type FontProperties,
  type TraceEntry,
} from '@figit/dom-to-figma';

type Frame = { revision: number; name: string; width: number; height: number };

// Reloaded iframes get a new Document and release the previous cache.
const cache = new WeakMap<Document, Map<string, Promise<Blob>>>();
// Font bytes are document-independent once resolved; share across exports.
const fontBytesCache = new Map<string, Promise<FontFile>>();

const MAX_NAME_LENGTH = 48;

function truncateName(value: string): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > MAX_NAME_LENGTH ? `${clean.slice(0, MAX_NAME_LENGTH - 1)}…` : clean;
}

function ownText(element: Element): string {
  return truncateName(element.textContent ?? '');
}

function labelTextFor(element: Element): string | undefined {
  const id = element.getAttribute('id');
  if (id) {
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
    const treeRoot = element.getRootNode() as { querySelector?: (selector: string) => Element | null };
    const labelled = treeRoot.querySelector?.(`label[for="${escaped}"]`)
      ?? element.ownerDocument?.querySelector(`label[for="${escaped}"]`);
    const text = truncateName(labelled?.textContent ?? '');
    if (text) return text;
  }
  const wrapping = element.closest('label');
  const wrapped = wrapping ? truncateName(wrapping.textContent ?? '') : '';
  return wrapped || undefined;
}

/**
 * Meaningful Figma layer name for a DOM element, or `undefined` to keep the
 * converter's tag-based default ("Container", "Button", ...). Priority:
 * author intent (data-figma-name / aria-label), instrumented component
 * name, then semantics a designer would recognize — visible label for
 * controls, heading text, image alt, landmark roles.
 */
export function semanticLayerName(element: Element): string | undefined {
  const explicit = element.getAttribute('data-figma-name')?.trim()
    || element.getAttribute('data-od-name')?.trim()
    || element.getAttribute('aria-label')?.trim();
  if (explicit) return truncateName(explicit);

  const tag = element.tagName.toLowerCase();
  const component = element.getAttribute('data-component')?.trim();
  const interactive = tag === 'button' || tag === 'a' || element.getAttribute('role') === 'button' || element.getAttribute('role') === 'tab';
  const label = interactive ? ownText(element) : '';

  if (component) {
    return label && label.toLowerCase() !== component.toLowerCase()
      ? truncateName(`${component} · ${label}`)
      : component;
  }

  if (/^h[1-6]$/.test(tag)) return ownText(element) || undefined;
  if (interactive) return label || undefined;
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return labelTextFor(element)
      || truncateName(element.getAttribute('placeholder') ?? '')
      || truncateName(element.getAttribute('name') ?? '')
      || undefined;
  }
  if (tag === 'img') return truncateName(element.getAttribute('alt') ?? '') || undefined;
  if (tag === 'svg') {
    const title = truncateName(element.querySelector('title')?.textContent ?? '')
      || truncateName(element.getAttribute('alt') ?? '');
    return title || undefined;
  }
  const landmarks: Record<string, string> = {
    header: 'Header', nav: 'Navigation', main: 'Main', footer: 'Footer', aside: 'Sidebar',
  };
  if (landmarks[tag]) return landmarks[tag];
  if (tag === 'section' || tag === 'article') {
    const heading = element.querySelector('h1, h2, h3, h4, h5, h6');
    const text = heading ? ownText(heading) : '';
    const kind = tag === 'section' ? 'Section' : 'Article';
    return text ? `${kind} · ${text}` : kind;
  }
  if (tag === 'form') return 'Form';
  if (tag === 'fieldset') {
    const legend = truncateName(element.querySelector('legend')?.textContent ?? '');
    return legend ? `Fieldset · ${legend}` : 'Fieldset';
  }
  if (tag === 'li') return ownText(element) || undefined;
  return undefined;
}

/**
 * Rename traced Figma nodes from their source DOM semantics. The converter
 * names nodes by tag only ("Container", "Button"); with trace mode we can
 * map every emitted node back to its element and give it the name a
 * designer expects. Text nodes keep the converter's content-based names.
 */
export function applySemanticLayerNames(
  figmaDocument: FigmaClipboard,
  traceEntries: readonly TraceEntry[],
  root: Element,
): void {
  const byGuid = new Map<string, FigmaClipboard['nodeChanges'][number]>();
  for (const change of figmaDocument.nodeChanges) {
    byGuid.set(`${change.guid.sessionID}:${change.guid.localID}`, change);
  }
  for (const entry of traceEntries) {
    if (entry.kind === 'text') continue;
    const change = byGuid.get(`${entry.guid.sessionID}:${entry.guid.localID}`);
    if (!change) continue;
    const selector = entry.domPath.replace(/::text\[\d+\]$/, '');
    let element: Element | null = null;
    try {
      element = selector === ':scope' ? root : root.querySelector(selector.replace(/^:scope/, ':scope'));
    } catch {
      element = null;
    }
    if (!element) continue;
    const name = semanticLayerName(element);
    if (name) {
      change.name = name;
      change.autoRename = false;
    }
  }
}

type FontFace = { family: string; weightMin: number; weightMax: number; italic: boolean; urls: string[] };

function parseWeight(raw: string): [number, number] {
  const parts = raw.trim().split(/\s+/).map((part) => Number.parseInt(part, 10)).filter((n) => !Number.isNaN(n));
  if (parts.length === 0) return [400, 400];
  const sorted = [...parts].sort((a, b) => a - b);
  return [sorted[0] ?? 400, sorted[sorted.length - 1] ?? 400];
}

function parseFontFaceBlock(cssText: string): FontFace | undefined {
  const decl = (prop: string) => new RegExp(`${prop}\\s*:\\s*([^;]+)`, 'i').exec(cssText)?.[1] ?? '';
  const family = decl('font-family').replace(/^["']|["']$/g, '').trim().toLowerCase();
  if (!family) return undefined;
  const [weightMin, weightMax] = parseWeight(decl('font-weight') || '400');
  const italic = /italic|oblique/i.test(decl('font-style'));
  const urls = Array.from(cssText.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi))
    .map((m) => m[1])
    .filter((url): url is string => Boolean(url))
    .filter((url) => !/\.svg(?:$|[?#])/i.test(url));
  return urls.length > 0 ? { family, weightMin, weightMax, italic, urls } : undefined;
}

/** Collect @font-face declarations the preview document already loaded. */
export function collectDocumentFontFaces(doc: Document): FontFace[] {
  const faces: FontFace[] = [];
  const seen = new Set<string>();
  const push = (face: FontFace) => {
    const key = `${face.family}|${face.weightMin}|${face.weightMax}|${face.italic}|${face.urls[0]}`;
    if (seen.has(key)) return;
    seen.add(key);
    faces.push(face);
  };
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // Cross-origin stylesheet: the fontsource fallback applies.
    }
    for (const rule of Array.from(rules)) {
      const fontFaceRule = rule instanceof CSSFontFaceRule ? rule : null;
      const decl = fontFaceRule ? (prop: string) => fontFaceRule.style.getPropertyValue(prop) : null;
      const text = rule.cssText ?? '';
      const fromText = (prop: string) => new RegExp(`${prop}\\s*:\\s*([^;]+)`, 'i').exec(text)?.[1] ?? '';
      const family = (decl?.('font-family') || fromText('font-family')).replace(/^["']|["']$/g, '').trim().toLowerCase();
      if (!family) continue;
      const [weightMin, weightMax] = parseWeight(decl?.('font-weight') || fromText('font-weight') || '400');
      const italic = /italic|oblique/i.test(decl?.('font-style') || fromText('font-style'));
      const sourceText = fontFaceRule ? fontFaceRule.style.cssText : text;
      const urls = Array.from(sourceText.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi))
        .map((m) => m[1] as string | undefined)
        .filter((url): url is string => Boolean(url))
        .filter((url) => !/\.svg(?:$|[?#])/i.test(url));
      if (urls.length > 0) push({ family, weightMin, weightMax, italic, urls });
    }
  }
  // Some environments drop @font-face rules from cssRules entirely; the
  // authored stylesheet text still carries the declarations.
  for (const style of Array.from(doc.querySelectorAll('style'))) {
    for (const match of (style.textContent ?? '').matchAll(/@font-face\s*\{[^}]*\}/gi)) {
      const face = match[0] ? parseFontFaceBlock(match[0]) : undefined;
      if (face) push(face);
    }
  }
  return faces;
}

function createDocumentFontLoader(doc: Document) {
  const faces = collectDocumentFontFaces(doc);
  const fallback = createFontsourceLoader();
  return async (props: FontProperties): Promise<FontFile> => {
    const family = props.family.trim().toLowerCase();
    const candidates = faces
      .filter((face) => face.family === family)
      .sort((a, b) => {
        const distance = (face: FontFace) => Math.abs(
          props.weight < face.weightMin ? face.weightMin - props.weight
            : props.weight > face.weightMax ? props.weight - face.weightMax
              : 0,
        );
        return (distance(a) - distance(b)) || (Number(a.italic !== props.italic) - Number(b.italic !== props.italic));
      });
    const face = candidates[0];
    if (face) {
      const key = `${family}|${props.weight}|${props.italic}`;
      const resolved = fontBytesCache.get(key) ?? (async () => {
        for (const url of face.urls) {
          try {
            const absolute = new URL(url, doc.baseURI).href;
            const response = await fetch(absolute);
            if (response.ok) return { bytes: await response.arrayBuffer() } as FontFile;
          } catch {
            // Try the next declared source, then the shared fallback below.
          }
        }
        return fallback(props);
      })();
      fontBytesCache.set(key, resolved);
      return resolved;
    }
    return fallback(props);
  };
}

export function prepareFigmaFrame(frame: HTMLIFrameElement, { revision, name, width, height }: Frame) {
  const doc = frame.contentDocument;
  if (!doc?.body || doc.URL !== 'about:srcdoc') return Promise.reject(new Error('Screen is still loading.'));
  const key = JSON.stringify([name, revision, width, height]);
  const entries = cache.get(doc) ?? new Map<string, Promise<Blob>>();
  const cached = entries.get(key);
  if (cached) return cached;

  const payload = (async (): Promise<Blob> => {
    await doc.fonts.ready;
    if (frame.contentDocument !== doc || frame.clientWidth !== width || frame.clientHeight !== height) {
      throw new Error('Screen changed during export.');
    }
    // Auto-layout inference is on by default; trace mode lets us rename
    // layers semantically without changing the encoded geometry payload.
    const figma = createFigmaConverter({ trace: true, fontLoader: createDocumentFontLoader(doc) });
    const result: ConvertResult = await figma.convert({ element: doc.body, name, width, height });
    let html = result.toClipboardHtml();
    try {
      if (result.trace && result.trace.entries.length > 0) {
        applySemanticLayerNames(result.document, result.trace.entries, doc.body);
        const { composeClipboardHtml, encodeFigmaData } = await import('@figit/fig-kiwi');
        html = composeClipboardHtml(encodeFigmaData(result.document).base64);
      }
    } catch {
      // Naming is an enhancement layer: never block the copy itself.
      html = result.toClipboardHtml();
    }
    return new Blob([html], { type: 'text/html' });
  })();
  entries.set(key, payload);
  cache.set(doc, entries);
  void payload.catch(() => entries.delete(key));
  return payload;
}
