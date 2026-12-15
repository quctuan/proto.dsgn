/**
 * Lightweight preview iframe runtime and Tailwind v4 browser HTML generator.
 */

export const TAILWIND_V4_BROWSER_CDN = 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4';

export interface PreviewHtmlOptions {
  jsCode: string;
  globalCss?: string;
  title?: string;
  tailwindCdnUrl?: string;
  cdnBase?: string;
}

/**
 * Generates the inline runtime script mounted inside the preview iframe.
 * Exposes `window.__protoPreview` for 60fps optimistic edits without rebuilding,
 * and listens to `postMessage` commands from the host editor.
 */
export function buildPreviewRuntimeScript(): string {
  return `(() => {
  const snapshots = new WeakMap();

  function escapeOid(oid) {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
      return CSS.escape(oid);
    }
    return String(oid).replace(/["\\\\]/g, '\\\\$&');
  }

  function findNodes(oid) {
    return Array.from(document.querySelectorAll('[data-oid="' + escapeOid(oid) + '"]'));
  }

  function ensureSnapshot(el) {
    if (snapshots.has(el)) return snapshots.get(el);
    const snap = {
      className: el.getAttribute('class'),
      style: el.getAttribute('style'),
      text: el.childNodes.length === 1 && el.firstChild && el.firstChild.nodeType === 3
        ? el.firstChild.textContent
        : null,
      attrs: {},
    };
    snapshots.set(el, snap);
    return snap;
  }

  function applyOptimistic(oid, patch) {
    if (!oid || !patch) return 0;
    const nodes = findNodes(oid);
    for (const el of nodes) {
      const snap = ensureSnapshot(el);
      if (patch.styles && typeof patch.styles === 'object') {
        for (const [prop, val] of Object.entries(patch.styles)) {
          if (val === null || val === '') {
            el.style.removeProperty(prop);
          } else {
            el.style.setProperty(prop, String(val));
          }
        }
      }
      if (Array.isArray(patch.classes)) {
        el.setAttribute('class', patch.classes.join(' '));
      }
      if (typeof patch.text === 'string' && el.childNodes.length <= 1) {
        el.textContent = patch.text;
      }
      if (patch.attrs && typeof patch.attrs === 'object') {
        for (const [k, v] of Object.entries(patch.attrs)) {
          if (!(k in snap.attrs)) {
            snap.attrs[k] = el.getAttribute(k);
          }
          if (v === null) el.removeAttribute(k);
          else el.setAttribute(k, String(v));
        }
      }
    }
    return nodes.length;
  }

  function clearOptimistic(oid) {
    const nodes = oid ? findNodes(oid) : Array.from(document.querySelectorAll('[data-oid]'));
    for (const el of nodes) {
      const snap = snapshots.get(el);
      if (!snap) continue;
      if (snap.className === null) el.removeAttribute('class');
      else el.setAttribute('class', snap.className);
      if (snap.style === null) el.removeAttribute('style');
      else el.setAttribute('style', snap.style);
      if (snap.text !== null) el.textContent = snap.text;
      for (const [k, v] of Object.entries(snap.attrs)) {
        if (v === null) el.removeAttribute(k);
        else el.setAttribute(k, v);
      }
      snapshots.delete(el);
    }
  }

  function getElementRect(oid) {
    const el = findNodes(oid)[0];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
      right: r.right,
      bottom: r.bottom,
    };
  }

  function getAllOids() {
    const seen = new Set();
    for (const el of document.querySelectorAll('[data-oid]')) {
      const id = el.getAttribute('data-oid');
      if (id) seen.add(id);
    }
    return Array.from(seen);
  }

  window.__protoPreview = {
    applyOptimistic,
    clearOptimistic,
    getElementRect,
    getAllOids,
  };

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'proto-preview:optimistic') {
      applyOptimistic(data.oid, data.patch);
    } else if (data.type === 'proto-preview:clear-optimistic') {
      clearOptimistic(data.oid);
    }
  });
})();`;
}

function escapeScriptContent(code: string): string {
  return code.replace(/<\/script/gi, '<\\/script');
}

function escapeHtmlAttr(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Wraps the compiled ESM preview bundle and optional Tailwind v4 CSS (`@theme`)
 * into a self-contained preview HTML document for an iframe `srcdoc`.
 */
export function buildPreviewHtmlDocument(options: PreviewHtmlOptions): string {
  const title = escapeHtmlAttr(options.title ?? 'proto.dsgn Preview');
  const tailwindUrl = escapeHtmlAttr(options.tailwindCdnUrl ?? TAILWIND_V4_BROWSER_CDN);
  const cdnBase = (options.cdnBase ?? 'https://esm.sh').replace(/\/+$/, '');
  const importMap = JSON.stringify(
    {
      imports: {
        react: `${cdnBase}/react@18.3.1`,
        'react/jsx-runtime': `${cdnBase}/react@18.3.1/jsx-runtime`,
        'react/jsx-dev-runtime': `${cdnBase}/react@18.3.1/jsx-dev-runtime`,
        'react-dom': `${cdnBase}/react-dom@18.3.1`,
        'react-dom/client': `${cdnBase}/react-dom@18.3.1/client`,
      },
    },
    null,
    2,
  );
  const cssBlock = options.globalCss?.trim()
    ? `\n  <style type="text/tailwindcss">\n${options.globalCss.replace(/<\/style/gi, '<\\/style')}\n  </style>`
    : '';
  const runtimeScript = escapeScriptContent(buildPreviewRuntimeScript());
  const moduleScript = escapeScriptContent(options.jsCode);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <script type="importmap">
${importMap}
  </script>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap" data-od-google-font="inter" />
  <script src="${tailwindUrl}"></script>${cssBlock}
  <style>body { font-family: 'Inter', system-ui, -apple-system, sans-serif; }</style>
  <style data-od-hide-scrollbars>html,body,*{scrollbar-width:none!important}html::-webkit-scrollbar,body::-webkit-scrollbar,*::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}</style>
</head>
<body>
  <div id="root"></div>
  <script>
${runtimeScript}
  </script>
  <script type="module">
${moduleScript}
  </script>
</body>
</html>`;
}
