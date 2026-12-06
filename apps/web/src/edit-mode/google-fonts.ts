/**
 * Curated Google Fonts catalog (source: https://github.com/google/fonts)
 * with live CSS2 stylesheet URL builder and default `Inter` configuration.
 */

export const DEFAULT_PROJECT_FONT = 'Inter';

export interface GoogleFontEntry {
  family: string;
  category: 'sans-serif' | 'serif' | 'display' | 'monospace';
  weights: readonly number[];
}

export const GOOGLE_FONTS_CATALOG: readonly GoogleFontEntry[] = [
  { family: 'Inter', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Plus Jakarta Sans', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'DM Sans', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Geist', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Be Vietnam Pro', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Manrope', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Outfit', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Space Grotesk', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Sora', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Figtree', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Instrument Sans', category: 'sans-serif', weights: [400, 500, 600, 700] },
  { family: 'Bricolage Grotesque', category: 'display', weights: [400, 500, 600, 700, 800] },
  { family: 'Poppins', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Montserrat', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Roboto', category: 'sans-serif', weights: [300, 400, 500, 700] },
  { family: 'Open Sans', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Lato', category: 'sans-serif', weights: [300, 400, 700] },
  { family: 'IBM Plex Sans', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Work Sans', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Source Sans 3', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Nunito', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
  { family: 'Lexend', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Rubik', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Raleway', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Barlow', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Mulish', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Archivo', category: 'sans-serif', weights: [400, 500, 600, 700] },
  { family: 'Onest', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Urbanist', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Albert Sans', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
  { family: 'Syne', category: 'display', weights: [400, 500, 600, 700, 800] },
  { family: 'Clash Display', category: 'display', weights: [400, 500, 600, 700] },
  { family: 'Playfair Display', category: 'serif', weights: [400, 500, 600, 700] },
  { family: 'Instrument Serif', category: 'serif', weights: [400] },
  { family: 'Newsreader', category: 'serif', weights: [400, 500, 600, 700] },
  { family: 'Fraunces', category: 'serif', weights: [400, 500, 600, 700] },
  { family: 'Lora', category: 'serif', weights: [400, 500, 600, 700] },
  { family: 'Merriweather', category: 'serif', weights: [300, 400, 700] },
  { family: 'Source Serif 4', category: 'serif', weights: [400, 500, 600, 700] },
  { family: 'Libre Baskerville', category: 'serif', weights: [400, 700] },
  { family: 'Cormorant Garamond', category: 'serif', weights: [400, 500, 600, 700] },
  { family: 'DM Serif Display', category: 'serif', weights: [400] },
  { family: 'JetBrains Mono', category: 'monospace', weights: [400, 500, 600, 700] },
  { family: 'Geist Mono', category: 'monospace', weights: [400, 500, 600, 700] },
  { family: 'IBM Plex Mono', category: 'monospace', weights: [400, 500, 600, 700] },
  { family: 'Fira Code', category: 'monospace', weights: [400, 500, 600, 700] },
  { family: 'Space Mono', category: 'monospace', weights: [400, 700] },
  { family: 'Roboto Mono', category: 'monospace', weights: [400, 500, 600, 700] },
] as const;

export function buildGoogleFontCssUrl(family: string): string {
  const clean = family.trim().replace(/^['"]|['"]$/g, '').split(',')[0]?.trim() ?? '';
  if (!clean) return '';
  const entry = GOOGLE_FONTS_CATALOG.find(
    (f) => f.family.toLowerCase() === clean.toLowerCase(),
  );
  const weights = entry?.weights ?? [300, 400, 500, 600, 700];
  const encodedFamily = encodeURIComponent(entry?.family ?? clean).replace(/%20/g, '+');
  return `https://fonts.googleapis.com/css2?family=${encodedFamily}:wght@${weights.join(';')}&display=swap`;
}

export function formatFontFamilyCss(family: string): string {
  const clean = family.trim().replace(/^['"]|['"]$/g, '').split(',')[0]?.trim() ?? DEFAULT_PROJECT_FONT;
  const entry = GOOGLE_FONTS_CATALOG.find(
    (f) => f.family.toLowerCase() === clean.toLowerCase(),
  );
  const fallback =
    entry?.category === 'serif'
      ? 'Georgia, serif'
      : entry?.category === 'monospace'
        ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
        : 'system-ui, -apple-system, sans-serif';
  return `'${entry?.family ?? clean}', ${fallback}`;
}

export function extractPrimaryFontName(rawFontFamily: string): string {
  if (!rawFontFamily) return '';
  const first = rawFontFamily.split(',')[0]?.trim() ?? '';
  return first.replace(/^['"]|['"]$/g, '');
}

const loadedInDoc = new WeakMap<Document, Set<string>>();

/**
 * Ensures a Google Font `<link rel="stylesheet">` is loaded in the target Document
 * (host window or preview iframe).
 */
export function ensureGoogleFontLoaded(doc: Document | null | undefined, family: string): void {
  if (!doc || !doc.head) return;
  const primary = extractPrimaryFontName(family);
  if (!primary) return;
  let seen = loadedInDoc.get(doc);
  if (!seen) {
    seen = new Set<string>();
    loadedInDoc.set(doc, seen);
  }
  const key = primary.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);

  const href = buildGoogleFontCssUrl(primary);
  if (!href) return;
  const existing = doc.head.querySelector(`link[data-od-google-font="${key}"]`);
  if (existing) return;

  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-od-google-font', key);
  doc.head.appendChild(link);
}
