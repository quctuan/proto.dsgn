import { findRealTagEnd, HTML_TAG_PATTERNS } from '@open-design/contracts';

/**
 * Preview documents never execute at the workspace origin. Allow only the
 * preview compiler/CDN resources and the data/blob assets created in the frame.
 */
export function cloudPreviewDocument(html: string, react: boolean): string {
  const script = react ? "'unsafe-inline' https://esm.sh https://cdn.jsdelivr.net" : "'none'";
  const policy = [
    "default-src 'none'",
    `script-src ${script}`,
    "style-src 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com data:",
    "img-src https: data: blob:",
    "media-src https: data: blob:",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
  const head = findRealTagEnd(html, HTML_TAG_PATTERNS.headOpen);
  if (head !== -1) return html.slice(0, head) + meta + html.slice(head);
  const root = findRealTagEnd(html, HTML_TAG_PATTERNS.htmlOpen);
  if (root !== -1) return html.slice(0, root) + `<head>${meta}</head>` + html.slice(root);
  return `<!doctype html><html><head>${meta}</head><body>${html}</body></html>`;
}
