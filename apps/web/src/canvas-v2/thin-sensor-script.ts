import { findRealTagOffset, HTML_TAG_PATTERNS } from '@open-design/contracts/runtime/html-injection-points';

/**
 * Thin Iframe Sensor script injected into React+Tailwind preview documents.
 *
 * Design rules:
 * - Zero visual overlay DOM inside the iframe (all boxes, handles, guides render on Host).
 * - Zero MutationObserver on document.body (avoids layout thrashing during React re-renders).
 * - Uses `document.elementsFromPoint(x, y)` for exact nested hit-stack resolution.
 * - Delegates 60fps optimistic preview edits to `window.__protoPreview`.
 */

export function buildThinSensorScript(frameId: string): string {
  return `(() => {
  const FRAME_ID = ${JSON.stringify(frameId)};
  let enabled = true;
  let trackedSelectedOid = null;
  let trackedHoverOid = null;
  let pendingHoverFrame = 0;
  let pendingMeasureFrame = 0;
  let lastPointerEvent = null;
  let activeInlineEdit = null;

  function escapeOid(oid) {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
      return CSS.escape(oid);
    }
    return String(oid).replace(/["\\\\]/g, '\\\\$&');
  }

  function findByOid(oid) {
    if (!oid) return null;
    return document.querySelector('[data-oid="' + escapeOid(oid) + '"]');
  }

  function toRect(el) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  }

  function isTextLeaf(el) {
    if (!el) return false;
    if (el.children.length > 0) return false;
    const tag = el.tagName.toLowerCase();
    if (['img', 'svg', 'input', 'textarea', 'select', 'canvas', 'video', 'hr', 'br'].includes(tag)) {
      return false;
    }
    return true;
  }

  function collectHitStack(clientX, clientY) {
    const raw = document.elementsFromPoint(clientX, clientY);
    const seen = new Set();
    const stack = [];
    for (const node of raw) {
      if (!(node instanceof Element)) continue;
      const oid = node.getAttribute('data-oid');
      if (!oid || seen.has(oid)) continue;
      seen.add(oid);
      const dynAttr = node.getAttribute('data-od-dynamic') || '';
      stack.push({
        oid,
        tagName: node.tagName.toLowerCase(),
        dynamicFlags: dynAttr ? dynAttr.split(',').filter(Boolean) : [],
        rect: toRect(node),
        isTextLeaf: isTextLeaf(node),
      });
    }
    return stack;
  }

  function readComputedSummary(el) {
    if (!el) return null;
    const cs = window.getComputedStyle(el);
    return {
      display: cs.display,
      position: cs.position,
      flexDirection: cs.flexDirection,
      flexWrap: cs.flexWrap,
      justifyContent: cs.justifyContent,
      alignItems: cs.alignItems,
      gap: cs.gap,
      paddingTop: cs.paddingTop,
      paddingRight: cs.paddingRight,
      paddingBottom: cs.paddingBottom,
      paddingLeft: cs.paddingLeft,
      marginTop: cs.marginTop,
      marginRight: cs.marginRight,
      marginBottom: cs.marginBottom,
      marginLeft: cs.marginLeft,
      width: Math.round(el.getBoundingClientRect().width) + 'px',
      height: Math.round(el.getBoundingClientRect().height) + 'px',
      minHeight: cs.minHeight,
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      lineHeight: cs.lineHeight,
      letterSpacing: cs.letterSpacing,
      textAlign: cs.textAlign,
      color: cs.color,
      backgroundColor: cs.backgroundColor,
      borderRadius: cs.borderRadius,
      borderWidth: cs.borderTopWidth,
      borderTopWidth: cs.borderTopWidth,
      borderRightWidth: cs.borderRightWidth,
      borderBottomWidth: cs.borderBottomWidth,
      borderLeftWidth: cs.borderLeftWidth,
      borderStyle: cs.borderTopStyle,
      borderColor: cs.borderTopColor,
      opacity: cs.opacity,
    };
  }

  function readParentInfo(el) {
    if (!el) return null;
    let parent = el.parentElement;
    while (parent && !parent.getAttribute('data-oid')) {
      parent = parent.parentElement;
    }
    if (!parent) return null;
    const parentOid = parent.getAttribute('data-oid');
    if (!parentOid) return null;
    const cs = window.getComputedStyle(parent);
    const siblings = [];
    for (const child of Array.from(parent.children)) {
      const cid = child.getAttribute('data-oid');
      if (!cid) continue;
      siblings.push({ oid: cid, rect: toRect(child) });
    }
    return {
      oid: parentOid,
      display: cs.display,
      flexDirection: cs.flexDirection,
      rect: toRect(parent),
      siblings,
    };
  }

  function post(payload) {
    window.parent.postMessage({ ...payload, frameId: FRAME_ID }, '*');
  }

  function sendRects() {
    pendingMeasureFrame = 0;
    const selEl = findByOid(trackedSelectedOid);
    const hovEl = findByOid(trackedHoverOid);
    post({
      type: 'proto-canvas-v2:rects',
      selectedRect: toRect(selEl),
      hoverRect: toRect(hovEl),
      parentInfo: readParentInfo(selEl),
      computedSummary: readComputedSummary(selEl),
    });
  }

  function scheduleMeasure() {
    if (pendingMeasureFrame) return;
    pendingMeasureFrame = requestAnimationFrame(sendRects);
  }

  function finishInlineText(commit) {
    if (!activeInlineEdit) return;
    const { el, oid, originalText } = activeInlineEdit;
    activeInlineEdit = null;
    el.removeAttribute('contenteditable');
    el.style.removeProperty('outline');
    const nextValue = (el.textContent || '').trim();
    if (!commit) {
      el.textContent = originalText;
      post({ type: 'proto-canvas-v2:inline-text-cancel', oid });
    } else {
      post({ type: 'proto-canvas-v2:inline-text-commit', oid, value: nextValue });
    }
    scheduleMeasure();
  }

  function startInlineText(oid) {
    const el = findByOid(oid);
    if (!el || !isTextLeaf(el)) return;
    if (activeInlineEdit) finishInlineText(true);
    const originalText = el.textContent || '';
    activeInlineEdit = { el, oid, originalText };
    el.setAttribute('contenteditable', 'plaintext-only');
    if (el.getAttribute('contenteditable') !== 'plaintext-only') {
      el.setAttribute('contenteditable', 'true');
    }
    el.style.setProperty('outline', 'none');
    el.focus();
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  window.addEventListener('pointermove', (event) => {
    if (!enabled || activeInlineEdit) return;
    lastPointerEvent = event;
    if (pendingHoverFrame) return;
    pendingHoverFrame = requestAnimationFrame(() => {
      pendingHoverFrame = 0;
      if (!lastPointerEvent) return;
      const stack = collectHitStack(lastPointerEvent.clientX, lastPointerEvent.clientY);
      post({
        type: 'proto-canvas-v2:hover',
        stack,
        altKey: lastPointerEvent.altKey,
      });
    });
  }, true);

  window.addEventListener('pointerleave', () => {
    if (!enabled) return;
    post({ type: 'proto-canvas-v2:hover', stack: [], altKey: false });
  });

  window.addEventListener('click', (event) => {
    if (!enabled) return;
    if (activeInlineEdit && activeInlineEdit.el.contains(event.target)) return;
    if (activeInlineEdit) finishInlineText(true);
    event.preventDefault();
    event.stopPropagation();
    const stack = collectHitStack(event.clientX, event.clientY);
    post({
      type: 'proto-canvas-v2:select',
      stack,
      modifiers: {
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      },
      detail: event.detail || 1,
    });
  }, true);

  window.addEventListener('keydown', (event) => {
    if (!activeInlineEdit) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      finishInlineText(false);
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      finishInlineText(true);
    }
  }, true);

  window.addEventListener('blur', () => {
    if (activeInlineEdit) finishInlineText(true);
  }, true);

  window.addEventListener('scroll', scheduleMeasure, true);
  window.addEventListener('resize', scheduleMeasure);

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object' || data.frameId !== FRAME_ID) return;
    switch (data.type) {
      case 'proto-canvas-v2:set-mode':
        enabled = Boolean(data.enabled);
        if (!enabled && activeInlineEdit) finishInlineText(false);
        break;
      case 'proto-canvas-v2:measure':
        trackedSelectedOid = data.selectedOid || null;
        trackedHoverOid = data.hoverOid || null;
        scheduleMeasure();
        break;
      case 'proto-canvas-v2:start-inline-text':
        startInlineText(data.oid);
        break;
      case 'proto-canvas-v2:optimistic':
        if (window.__protoPreview) {
          window.__protoPreview.applyOptimistic(data.oid, data.patch);
          scheduleMeasure();
        }
        break;
      case 'proto-canvas-v2:clear-optimistic':
        if (window.__protoPreview) {
          window.__protoPreview.clearOptimistic(data.oid);
          scheduleMeasure();
        }
        break;
      case 'proto-canvas-v2:set-freeze': {
        const STYLE_ID = 'od-annotation-freeze-style';
        const existing = document.getElementById(STYLE_ID);
        if (data.frozen) {
          if (!existing) {
            const style = document.createElement('style');
            style.id = STYLE_ID;
            style.textContent = '*, *::before, *::after { animation-play-state: paused !important; transition: none !important; scroll-behavior: auto !important; }';
            (document.head || document.documentElement).appendChild(style);
          }
          document.querySelectorAll('video').forEach((v) => {
            if (!v.paused) { v.dataset.odFrozenVideo = 'true'; try { v.pause(); } catch {} }
          });
        } else {
          if (existing) existing.remove();
          document.querySelectorAll('video[data-od-frozen-video="true"]').forEach((v) => {
            delete v.dataset.odFrozenVideo; try { v.play(); } catch {}
          });
        }
        break;
      }
    }
  });

  function announceReady() {
    post({
      type: 'proto-canvas-v2:ready',
      viewport: { width: window.innerWidth, height: window.innerHeight },
    });
    if (trackedSelectedOid || trackedHoverOid) scheduleMeasure();
  }

  if (document.readyState === 'complete') {
    requestAnimationFrame(announceReady);
  } else {
    window.addEventListener('load', () => requestAnimationFrame(announceReady), { once: true });
  }
})();`;
}

/**
 * Injects the Thin Iframe Sensor script right before `</body>` of a bundled preview HTML document,
 * using structural HTML boundary scanning to avoid matching tags inside strings or scripts.
 */
export function injectThinSensorIntoHtml(html: string, frameId: string): string {
  const safeScript = buildThinSensorScript(frameId).replace(/<\/script/gi, '<\\/script');
  const tag = `\n  <script data-proto-canvas-sensor="v2">\n${safeScript}\n  </script>\n`;
  const closeBody = findRealTagOffset(html, HTML_TAG_PATTERNS.bodyClose);
  if (closeBody === -1) return `${html}${tag}`;
  return `${html.slice(0, closeBody)}${tag}${html.slice(closeBody)}`;
}
