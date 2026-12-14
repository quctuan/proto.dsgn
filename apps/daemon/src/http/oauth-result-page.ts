export interface OAuthResultPageOptions {
  ok: boolean;
  serverId?: string | null;
  message?: string | null;
}

export function renderOAuthResultPage(opts: OAuthResultPageOptions): string {
  const ok = Boolean(opts.ok);
  const title = ok ? 'Connected' : 'Authorization failed';
  const heading = ok ? 'Connected' : 'Authorization failed';
  const body = ok
    ? `Your MCP server <code>${escapeHtml(opts.serverId ?? '')}</code> is now connected. You can close this tab and return to Proto.`
    : escapeHtml(opts.message ?? 'Authorization could not be completed.');
  const accent = ok ? '#1a7f37' : '#cf222e';
  const payload = ok
    ? { type: 'mcp-oauth', ok: true, serverId: opts.serverId ?? null }
    : { type: 'mcp-oauth', ok: false, message: opts.message ?? null };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)} — Proto</title>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  :root { color-scheme: light; }
  html, body { height: 100%; margin: 0; }
  body {
    display: flex; align-items: center; justify-content: center;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, sans-serif;
    background: #f6f7f9; color: #1f2328; padding: 24px;
  }
  /* Explicit text colors on the card itself: never inherit the page-level
     color, or a dark-scheme body color lands on the light card and the
     message becomes unreadable (white on white). */
  .card {
    max-width: 420px; width: 100%; padding: 28px 28px 22px; border-radius: 12px;
    background: white; color: #1f2328; border: 1px solid #d0d7de; box-shadow: 0 8px 24px rgba(0,0,0,.06);
    text-align: left;
  }
  .brand { display: inline-flex; align-items: center; gap: 10px; margin-bottom: 16px; }
  .brand-name { font-size: 14px; font-weight: 600; letter-spacing: -0.01em; color: #1f2328; }
  .brand-name span { color: #59636e; font-weight: 500; }
  h1 { margin: 0 0 8px; font-size: 18px; color: ${accent}; }
  p  { margin: 0 0 16px; font-size: 14px; line-height: 1.55; color: #1f2328; }
  code { background: #f3f4f6; color: #1f2328; padding: 1px 6px; border-radius: 4px; font-size: 12.5px; }
  button {
    appearance: none; border: 1px solid #d0d7de; background: white; color: #1f2328;
    border-radius: 8px; padding: 8px 14px; font-size: 13px; cursor: pointer;
  }
  button:hover { background: #f6f8fa; }
</style>
</head>
<body>
  <div class="card">
    <div class="brand">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="28" height="28" fill="none" aria-hidden="true">
        <rect x="4" y="4" width="504" height="504" rx="116" fill="#0A0A0A" stroke="#262626" stroke-width="12"/>
        <g fill="#FFFFFF">
          <rect x="110.40" y="110.40" width="44.53" height="44.53" rx="2.20"/>
          <rect x="159.73" y="110.40" width="44.53" height="44.53" rx="2.20"/>
          <rect x="209.07" y="110.40" width="44.53" height="44.53" rx="2.20"/>
          <rect x="258.40" y="110.40" width="44.53" height="44.53" rx="2.20"/>
          <rect x="110.40" y="159.73" width="44.53" height="44.53" rx="2.20"/>
          <rect x="258.40" y="159.73" width="44.53" height="44.53" rx="2.20"/>
          <rect x="110.40" y="209.07" width="44.53" height="44.53" rx="2.20"/>
          <rect x="209.07" y="209.07" width="44.53" height="44.53" rx="2.20"/>
          <rect x="307.73" y="209.07" width="44.53" height="44.53" rx="2.20"/>
          <rect x="357.07" y="209.07" width="44.53" height="44.53" rx="2.20"/>
          <rect x="110.40" y="258.40" width="44.53" height="44.53" rx="2.20"/>
          <rect x="159.73" y="258.40" width="44.53" height="44.53" rx="2.20"/>
          <rect x="258.40" y="258.40" width="44.53" height="44.53" rx="2.20"/>
          <rect x="357.07" y="258.40" width="44.53" height="44.53" rx="2.20"/>
          <rect x="209.07" y="307.73" width="44.53" height="44.53" rx="2.20"/>
          <rect x="357.07" y="307.73" width="44.53" height="44.53" rx="2.20"/>
          <rect x="209.07" y="357.07" width="44.53" height="44.53" rx="2.20"/>
          <rect x="258.40" y="357.07" width="44.53" height="44.53" rx="2.20"/>
          <rect x="307.73" y="357.07" width="44.53" height="44.53" rx="2.20"/>
          <rect x="357.07" y="357.07" width="44.53" height="44.53" rx="2.20"/>
        </g>
      </svg>
      <span class="brand-name">proto.<span>dsgn</span></span>
    </div>
    <h1>${escapeHtml(heading)}</h1>
    <p>${body}</p>
    <button type="button" onclick="window.close()">Close this tab</button>
  </div>
  <script>
    try {
      var payload = ${JSON.stringify(payload).replace(/</g, '\\u003c')};
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(payload, '*');
      }
      if (window.BroadcastChannel) {
        var bc = new BroadcastChannel('open-design-mcp-oauth');
        bc.postMessage(payload);
        bc.close();
      }
    } catch (e) { /* ignore postMessage failures */ }
  </script>
</body>
</html>`;
}

function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
