/**
 * Lightweight preview iframe runtime and Tailwind v4 browser HTML generator.
 */

export const TAILWIND_V4_BROWSER_CDN = 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4';

/**
 * Navigation bridge for bundled previews — mirrors
 * `buildPreviewNavigationBridge` in
 * `@open-design/contracts/runtime/preview-guards` (this package intentionally
 * has no contracts dependency). Script-initiated relative navigations
 * (`location.assign('next.html')`) cannot resolve inside srcdoc, so they are
 * reported to the host as `od:preview-navigation` and the host switches
 * screens. Keep the interception rules in sync with the contracts version.
 */
export const PREVIEW_NAVIGATION_BRIDGE_SCRIPT = `<script data-od-preview-navigation-bridge>(function(){
  if (window.__odPreviewNavigationBridge) return;
  window.__odPreviewNavigationBridge = true;
  var protocol = '';
  try { protocol = location.protocol; } catch (_) { return; }
  if (protocol !== 'about:' && protocol !== 'blob:') return;
  var counter = 0;
  var pending = {};
  var bypass = false;
  window.addEventListener('message', function(ev){
    var d = ev.data;
    if (!d || d.type !== 'od:preview-navigation-ack') return;
    var p = pending[d.id];
    if (!p) return;
    delete pending[d.id];
    clearTimeout(p.timer);
    if (d.handled === false && p.fallback) { try { p.fallback(); } catch (_) {} }
  });
  function isInterceptable(raw, fileOnly){
    if (raw === null || raw === undefined) return false;
    var s = String(raw).trim();
    if (!s || s.charAt(0) === '#') return false;
    if (/^(mailto:|tel:|sms:|javascript:|data:|blob:)/i.test(s)) return false;
    if (s.indexOf('//') === 0) return false;
    var hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s);
    try {
      var base = document.baseURI || location.href;
      var host = new URL(base).host;
      var target = new URL(s, base);
      if (target.protocol !== 'http:' && target.protocol !== 'https:') return false;
      if (target.host !== host) return false;
      if (fileOnly) {
        var seg = target.pathname.split('/').pop() || '';
        if (seg.indexOf('.') < 0) return false;
      }
      return true;
    } catch (_) {
      if (hasScheme) return false;
      if (fileOnly) {
        var clean = s.split('?')[0].split('#')[0];
        var last = clean.split('/').pop() || '';
        if (last.indexOf('.') < 0) return false;
      }
      return true;
    }
  }
  function notify(raw, fallback){
    var id = ++counter;
    try { window.parent.postMessage({ type: 'od:preview-navigation', href: String(raw), id: id }, '*'); } catch (_) {}
    if (fallback) {
      pending[id] = { fallback: fallback, timer: setTimeout(function(){
        var p = pending[id];
        if (p) { delete pending[id]; try { p.fallback(); } catch (_) {} }
      }, 250) };
    }
    return id;
  }
  function wrapMethod(name){
    try {
      var proto = window.Location && Location.prototype;
      if (!proto) return;
      var original = proto[name];
      Object.defineProperty(proto, name, {
        configurable: true, writable: true,
        value: function(url){
          if (isInterceptable(url, false)) {
            var self = this;
            notify(url, function(){ if (typeof original === 'function') return original.call(self, url); });
            return;
          }
          if (typeof original === 'function') return original.call(this, url);
          return undefined;
        }
      });
    } catch (_) {}
  }
  wrapMethod('assign');
  wrapMethod('replace');
  try {
    var desc = Object.getOwnPropertyDescriptor(Location.prototype, 'href');
    if (desc && desc.get && desc.set) {
      var originalSet = desc.set;
      var originalGet = desc.get;
      Object.defineProperty(Location.prototype, 'href', {
        configurable: true, enumerable: desc.enumerable, get: originalGet,
        set: function(v){
          if (isInterceptable(v, false)) {
            var self = this;
            notify(v, function(){ return originalSet.call(self, v); });
            return;
          }
          return originalSet.call(this, v);
        }
      });
    }
  } catch (_) {}
  ['pushState', 'replaceState'].forEach(function(name){
    try {
      var h = window.history;
      var orig = h && h[name];
      if (typeof orig !== 'function') return;
      h[name] = function(state, title, url){
        if (url !== null && url !== undefined && isInterceptable(url, true)) notify(url, null);
        try { return orig.call(h, state, title, url); } catch (_) { return undefined; }
      };
    } catch (_) {}
  });
  try {
    var originalOpen = window.open;
    if (typeof originalOpen === 'function') {
      window.open = function(url, target){
        if (url !== null && url !== undefined) {
          var t = target === null || target === undefined || target === '' ? '_self' : String(target);
          if ((t === '_self' || t === '_top' || t === '_parent') && isInterceptable(url, true)) {
            notify(url, function(){ return originalOpen.call(window, url, target); });
            return null;
          }
        }
        return originalOpen.apply(window, arguments);
      };
    }
  } catch (_) {}
  document.addEventListener('click', function(e){
    if (bypass || e.defaultPrevented) return;
    var t = e.target;
    if (!t || !(t instanceof Element)) return;
    var routed = t.closest('[data-route]');
    if (routed) {
      var r = routed.getAttribute('data-route');
      if (r) notify(r, null);
      return;
    }
    var link = t.closest('a[href]');
    if (!link || link.hasAttribute('download')) return;
    var linkTarget = link.getAttribute('target');
    if (linkTarget !== null && linkTarget !== '_self') return;
    var href = link.getAttribute('href');
    if (href && isInterceptable(href, true)) {
      e.preventDefault();
      notify(href, function(){ bypass = true; try { link.click(); } finally { bypass = false; } });
    }
  }, true);
  document.addEventListener('submit', function(e){
    if (bypass || e.defaultPrevented) return;
    var form = e.target;
    if (!(form instanceof HTMLFormElement)) return;
    var action = form.getAttribute('action');
    if (action && isInterceptable(action, true)) {
      e.preventDefault();
      var submitter = e.submitter || undefined;
      notify(action, function(){
        bypass = true;
        try { if (typeof form.requestSubmit === 'function') form.requestSubmit(submitter); } finally { bypass = false; }
      });
    }
  }, true);
})();</script>`;
/**
 * In-memory Storage fallback — mirrors `tryShim` in the contracts sandbox
 * shim. Isolated previews (sandbox without allow-same-origin) throw on any
 * localStorage access; without this shim a single storage read at startup
 * crashes the whole screen to blank. State stays inside the preview
 * document and resets on reload, which is the correct prototype semantic.
 */
export const PREVIEW_STORAGE_SHIM_SCRIPT = `<script data-od-storage-shim>(function(){
  function makeStore(){
    var data = {};
    var api = {
      getItem: function(k){ return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
      setItem: function(k, v){ data[k] = String(v); },
      removeItem: function(k){ delete data[k]; },
      clear: function(){ data = {}; },
      key: function(i){ return Object.keys(data)[i] || null; }
    };
    Object.defineProperty(api, 'length', { get: function(){ return Object.keys(data).length; } });
    return api;
  }
  function tryShim(name){
    var works = false;
    try { works = !!window[name] && typeof window[name].getItem === 'function'; void window[name].length; }
    catch (_) { works = false; }
    if (works) return;
    try { Object.defineProperty(window, name, { configurable: true, value: makeStore() }); }
    catch (_) { try { window[name] = makeStore(); } catch (__) {} }
  }
  tryShim('localStorage');
  tryShim('sessionStorage');
})();</script>`;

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
  ${PREVIEW_STORAGE_SHIM_SCRIPT}
  ${PREVIEW_NAVIGATION_BRIDGE_SCRIPT}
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
