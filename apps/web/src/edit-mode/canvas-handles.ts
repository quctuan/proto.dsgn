export type HandleProperty =
  | 'width'
  | 'height'
  | 'paddingTop'
  | 'paddingRight'
  | 'paddingBottom'
  | 'paddingLeft'
  | 'rowGap'
  | 'columnGap';
export type HandleValues = Partial<Record<HandleProperty, number>>;
export type GesturePhase = 'preview' | 'commit' | 'cancel';

// Also embedded in isolated HTML previews. Keep runtime dependencies inside this function.
export function mountCanvasHandles(
  el: HTMLElement,
  frame: HTMLIFrameElement | null,
  notify: (phase: GesturePhase, values: HandleValues) => void,
) {
  const doc = el.ownerDocument;
  const view = doc.defaultView!;
  const host = frame?.parentElement ?? doc.documentElement;
  const ui = host.ownerDocument;
  const layer = ui.createElement('div');
  layer.dataset.visualHandles = '';
  layer.style.cssText =
    'position:' +
    (frame ? 'absolute' : 'fixed') +
    ';inset:0;overflow:hidden;pointer-events:none;z-index:2147483646';
  host.appendChild(layer);
  const measurement = ui.createElement('span');
  measurement.style.cssText =
    'position:absolute;display:none;pointer-events:none;padding:3px 6px;border-radius:4px;background:#202022;color:#fff;font:11px/16px system-ui;white-space:nowrap;z-index:1';
  layer.appendChild(measurement);
  const paddingSides = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;
  type Handle = {
    id: string;
    key: HandleProperty;
    axis: 'x' | 'y' | 'both';
    sign: number;
    x: number;
    y: number;
    label: string;
  };
  type Drag = {
    handle: Handle;
    pointer: number;
    x: number;
    y: number;
    scale: number;
    start: HandleValues;
    last: HandleValues;
    original: string;
    applied: string;
  };
  let drag: Drag | null = null;
  const buttons = new Map<string, HTMLElement>();
  let pending = 0;
  const schedule = () => {
    if (!pending)
      pending = view.requestAnimationFrame(() => {
        pending = 0;
        paint();
      });
  };
  function finish(commit: boolean) {
    if (!drag) return;
    const { pointer, original, applied, last, start } = drag;
    drag = null;
    measurement.style.display = 'none';
    if (el.style.cssText === applied) el.style.cssText = original;
    if (layer.hasPointerCapture(pointer)) layer.releasePointerCapture(pointer);
    const changed = Object.entries(last).some(([k, v]) => v !== start[k as HandleProperty]);
    notify(commit && changed ? 'commit' : 'cancel', last);
    schedule();
  }
  function paint() {
    if (!el.isConnected || (frame && frame.contentDocument !== doc)) {
      finish(false);
      layer.hidden = true;
      return;
    }
    const rect = el.getBoundingClientRect();
    const css = view.getComputedStyle(el);
    const scale = frame ? frame.getBoundingClientRect().width / (frame.offsetWidth || 1) : 1;
    const handles: Handle[] = [];
    const { left, top, right, bottom, width, height } = rect;
    const cx = left + width / 2,
      cy = top + height / 2;
    const add = (
      key: HandleProperty,
      axis: Handle['axis'],
      sign: number,
      x: number,
      y: number,
      label: string,
      id: string = key,
    ) => {
      const property = key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
      if (el.style.getPropertyPriority(property) || (axis === 'both' && el.style.getPropertyPriority('height')))
        return;
      const value = parseFloat(css[key]);
      const title = axis === 'both' || !Number.isFinite(value) ? label : label + ' · ' + Math.round(value) + ' px';
      handles.push({ id, key, axis, sign, x, y, label: title });
    };
    let transformed = false;
    for (let parent: Element | null = el; parent; parent = parent.parentElement) {
      const transform = view.getComputedStyle(parent);
      const rotated = transform.rotate && !['none', '0deg'].includes(transform.rotate);
      const scaled = transform.scale && !['none', '1', '1 1', '1 1 1'].includes(transform.scale);
      if (transform.transform !== 'none' || rotated || scaled) {
        transformed = true;
        break;
      }
    }
    if (width > 0 && height > 0 && !transformed && css.display !== 'contents') {
      if (parseFloat(css.width) > 0 && parseFloat(css.height) > 0) {
        add('width', 'both', 1, right - 3 / scale, bottom - 3 / scale, 'Resize to fixed pixels');
        if (el.tagName !== 'IMG') {
          add(
            'width',
            'x',
            1,
            right - 3 / scale,
            top + height / 4,
            'Width · Resize to fixed pixels',
            'resizeWidth',
          );
          add('height', 'y', 1, left + width / 4, bottom - 3 / scale, 'Height · Resize to fixed pixels');
        }
      }
      // Hide inner padding handles on tiny elements (< 44x32) so they never overlap resize handles
      if (width >= 44 && height >= 32) {
        add(
          'paddingLeft',
          'x',
          1,
          left + Math.min(width / 3, Math.max(4 / scale, parseFloat(css.paddingLeft) / 2)),
          cy,
          'Padding left',
        );
        add(
          'paddingRight',
          'x',
          -1,
          right - Math.min(width / 3, Math.max(4 / scale, parseFloat(css.paddingRight) / 2)),
          cy,
          'Padding right',
        );
        add(
          'paddingTop',
          'y',
          1,
          cx,
          top + Math.min(height / 3, Math.max(4 / scale, parseFloat(css.paddingTop) / 2)),
          'Padding top',
        );
        add(
          'paddingBottom',
          'y',
          -1,
          cx,
          bottom - Math.min(height / 3, Math.max(4 / scale, parseFloat(css.paddingBottom) / 2)),
          'Padding bottom',
        );
      }
      if (/flex|grid/.test(css.display)) {
        const children = Array.from(el.children)
          .filter((c) => !['absolute', 'fixed'].includes(view.getComputedStyle(c).position))
          .map((c) => c.getBoundingClientRect())
          .filter((r) => r.width && r.height);
        for (const axis of ['x', 'y'] as const) {
          let best = Infinity;
          let point: [number, number] | undefined;
          for (const a of children)
            for (const b of children) {
              const d = axis === 'x' ? b.left - a.right : b.top - a.bottom;
              const lo = axis === 'x' ? Math.max(a.top, b.top) : Math.max(a.left, b.left);
              const hi = axis === 'x' ? Math.min(a.bottom, b.bottom) : Math.min(a.right, b.right);
              if (a === b || hi <= lo || d < -0.01 || d >= best) continue;
              best = d;
              point =
                axis === 'x' ? [(a.right + b.left) / 2, (lo + hi) / 2] : [(lo + hi) / 2, (a.bottom + b.top) / 2];
            }
          if (point)
            add(
              axis === 'x' ? 'columnGap' : 'rowGap',
              axis,
              1,
              point[0],
              point[1],
              axis === 'x' ? 'Column gap' : 'Row gap',
            );
        }
      }
    }
    for (const [key, button] of buttons)
      if (!handles.some((h) => h.id === key)) {
        button.remove();
        buttons.delete(key);
      }
    for (const h of handles) {
      let button = buttons.get(h.id);
      if (!button) {
        button = ui.createElement('span');
        button.dataset.handle = h.id;
        const color =
          h.key === 'width' || h.key === 'height' ? '#517bd4' : h.key.endsWith('Gap') ? '#8951b5' : '#cb457b';
        button.style.cssText =
          'position:absolute;pointer-events:auto;touch-action:none;box-sizing:border-box;transform:translate(-50%,-50%);background:white;border:2px solid ' +
          color +
          ';border-radius:4px;cursor:' +
          (h.axis === 'both' ? 'nwse-resize' : h.axis === 'x' ? 'ew-resize' : 'ns-resize') +
          ';width:' +
          (h.axis === 'y' ? 15 : 8) +
          'px;height:' +
          (h.axis === 'x' ? 15 : 8) +
          'px';
        button.onpointerdown = (e) => {
          if (e.button !== 0 || drag) return;
          e.preventDefault();
          e.stopPropagation();
          const current = view.getComputedStyle(el);
          const ratio = frame ? frame.getBoundingClientRect().width / frame.offsetWidth : 1;
          const start: HandleValues = { [h.key]: parseFloat(current[h.key]) || 0 };
          if (h.axis === 'both') start.height = parseFloat(current.height);
          if (h.key.startsWith('padding')) {
            for (const side of paddingSides) start[side] = parseFloat(current[side]) || 0;
          }
          (e.currentTarget as HTMLElement).removeAttribute('title');
          drag = {
            handle: h,
            pointer: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            scale: ratio,
            start,
            last: {},
            original: el.style.cssText,
            applied: el.style.cssText,
          };
          layer.setPointerCapture(e.pointerId);
        };
        layer.appendChild(button);
        buttons.set(h.id, button);
      }
      if (!drag && button.title !== h.label) button.title = h.label;
      const f = frame?.getBoundingClientRect(),
        l = frame && layer.getBoundingClientRect();
      button.style.left = (f && l ? f.left - l.left : 0) + h.x * scale + 'px';
      button.style.top = (f && l ? f.top - l.top : 0) + h.y * scale + 'px';
    }
  }
  layer.onpointermove = (e) => {
    if (!drag || drag.pointer !== e.pointerId) return;
    e.stopPropagation();
    const { handle: h, start, scale } = drag;
    const dx = (e.clientX - drag.x) / scale,
      dy = (e.clientY - drag.y) / scale;
    if (!Object.keys(drag.last).length && Math.abs(dx) + Math.abs(dy) < 2) return;
    const rawVal = Math.max(
      h.key === 'width' || h.key === 'height' ? 1 : 0,
      Math.round(start[h.key]! + h.sign * (h.axis === 'y' ? dy : dx)),
    );
    // Hold Shift on single-axis resize / padding / gap to snap cleanly to 4px Tailwind scale
    const snappedVal =
      h.axis !== 'both' && e.shiftKey
        ? Math.max(h.key === 'width' || h.key === 'height' ? 4 : 0, Math.round(rawVal / 4) * 4)
        : rawVal;
    const next: HandleValues = {
      [h.key]: snappedVal,
    };
    if (h.axis === 'both') {
      next.height = Math.max(1, Math.round(start.height! + dy));
      if (e.shiftKey || el.tagName === 'IMG') {
        const ratio =
          Math.abs(dx / start.width!) >= Math.abs(dy / start.height!)
            ? next.width! / start.width!
            : next.height / start.height!;
        next.width = Math.max(1, Math.round(start.width! * ratio));
        next.height = Math.max(1, Math.round(start.height! * ratio));
      }
    }
    const paddingIndex = paddingSides.findIndex((side) => side === h.key);
    if (paddingIndex >= 0 && e.altKey) {
      const sides = e.shiftKey ? paddingSides : [paddingSides[(paddingIndex + 2) % 4]!];
      for (const side of sides) {
        if (!el.style.getPropertyPriority(side.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())))
          next[side] = next[h.key];
      }
    }
    if (el.style.cssText === drag.applied) el.style.cssText = drag.original;
    for (const [key, value] of Object.entries(next)) el.style[key as HandleProperty] = value + 'px';
    const rect = layer.getBoundingClientRect();
    measurement.textContent = h.axis === 'both' ? next.width + ' × ' + next.height + ' px' : next[h.key] + ' px';
    measurement.style.display = 'block';
    measurement.style.left =
      Math.max(0, Math.min(e.clientX - rect.left + 12, rect.width - measurement.offsetWidth)) + 'px';
    measurement.style.top =
      Math.max(0, Math.min(e.clientY - rect.top + 16, rect.height - measurement.offsetHeight)) + 'px';
    drag.last = next;
    drag.applied = el.style.cssText;
    notify('preview', next);
    schedule();
  };
  layer.onpointerup = (e) => {
    if (drag?.pointer === e.pointerId) {
      e.preventDefault();
      e.stopPropagation();
      finish(true);
    }
  };
  layer.onpointercancel = layer.onlostpointercapture = () => finish(false);
  layer.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const escape = (e: KeyboardEvent) => {
    if (drag && e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      finish(false);
    }
  };
  const win = ui.defaultView!;
  win.addEventListener('keydown', escape, true);
  if (view !== win) view.addEventListener('keydown', escape, true);
  view.addEventListener('scroll', schedule, true);
  const observer = new ResizeObserver(schedule);
  observer.observe(el);
  observer.observe(host);
  const mutations = new MutationObserver(schedule);
  mutations.observe(el, { attributes: true, childList: true, subtree: true });
  if (frame) mutations.observe(frame, { attributes: true });
  paint();
  return () => {
    finish(false);
    observer.disconnect();
    mutations.disconnect();
    view.cancelAnimationFrame(pending);
    win.removeEventListener('keydown', escape, true);
    view.removeEventListener('keydown', escape, true);
    view.removeEventListener('scroll', schedule, true);
    layer.remove();
  };
}
