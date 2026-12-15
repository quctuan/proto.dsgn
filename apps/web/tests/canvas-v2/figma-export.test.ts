// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { applySemanticLayerNames, collectDocumentFontFaces, semanticLayerName } from '../../app/_workbench/figma-export';

function rootOf(html: string): Element {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host;
}

describe('semanticLayerName', () => {
  it('prefers author intent, then component name, then visible label', () => {
    const root = rootOf(`
      <button aria-label="Đóng hộp thoại">×</button>
      <button data-component="Button">Đăng ký</button>
      <button data-component="IconButton" aria-label="Làm mới">↻</button>
      <button>Chọn gói VD120M</button>
      <span data-figma-name="Custom Name">x</span>`);
    const [close, pkg, icon, plain, custom] = Array.from(root.children);
    expect(semanticLayerName(close!)).toBe('Đóng hộp thoại');
    expect(semanticLayerName(pkg!)).toBe('Button · Đăng ký');
    expect(semanticLayerName(icon!)).toBe('Làm mới');
    expect(semanticLayerName(plain!)).toBe('Chọn gói VD120M');
    expect(semanticLayerName(custom!)).toBe('Custom Name');
  });

  it('names headings, fields, images, and landmarks by their designer-facing labels', () => {
    const root = rootOf(`
      <h2>Gói cước đề xuất</h2>
      <label for="phone">Số điện thoại</label><input id="phone" placeholder="Nhập số" />
      <label>Mã gói <input placeholder="VD120M" /></label>
      <img alt="Ảnh minh họa gói cước" src="x.png" />
      <section><h3>Ưu đãi hôm nay</h3><p>text</p></section>
      <div class="flex gap-4 p-2"><span>generic</span></div>`);
    const heading = root.querySelector('h2')!;
    const phone = root.querySelector('#phone')!;
    const wrapped = root.querySelectorAll('label')[1]!;
    const img = root.querySelector('img')!;
    const section = root.querySelector('section')!;
    const generic = root.querySelector('div')!;
    expect(semanticLayerName(heading)).toBe('Gói cước đề xuất');
    expect(semanticLayerName(phone)).toBe('Số điện thoại');
    expect(semanticLayerName(wrapped.querySelector('input')!)).toBe('Mã gói');
    expect(semanticLayerName(img)).toBe('Ảnh minh họa gói cước');
    expect(semanticLayerName(section)).toBe('Section · Ưu đãi hôm nay');
    expect(semanticLayerName(generic)).toBeUndefined();
  });

  it('truncates overlong labels', () => {
    const root = rootOf(`<button>${'x'.repeat(120)}</button>`);
    const name = semanticLayerName(root.firstElementChild!);
    expect(name!.length).toBeLessThanOrEqual(48);
    expect(name!.endsWith('…')).toBe(true);
  });
});

describe('applySemanticLayerNames', () => {
  it('renames traced nodes from their DOM semantics and leaves the rest untouched', () => {
    const root = rootOf(`
      <div><button data-component="PkgCard">Đăng ký</button></div>
      <div><span>plain text</span></div>`);
    const nodeChanges = [
      { guid: { sessionID: 0, localID: 1 }, name: 'Container', type: 'FRAME' },
      { guid: { sessionID: 0, localID: 2 }, name: 'Button', type: 'FRAME' },
      { guid: { sessionID: 0, localID: 3 }, name: 'Container', type: 'FRAME' },
      { guid: { sessionID: 0, localID: 4 }, name: 'Hello', type: 'TEXT' },
    ] as unknown as Parameters<typeof applySemanticLayerNames>[0]['nodeChanges'];
    const figmaDocument = { nodeChanges } as unknown as Parameters<typeof applySemanticLayerNames>[0];
    applySemanticLayerNames(figmaDocument, [
      { guid: { sessionID: 0, localID: 1 }, kind: 'frame', tag: 'div', domPath: ':scope > div:nth-child(1)', rect: { x: 0, y: 0, width: 1, height: 1 } },
      { guid: { sessionID: 0, localID: 2 }, kind: 'frame', tag: 'button', domPath: ':scope > div:nth-child(1) > button:nth-child(1)', rect: { x: 0, y: 0, width: 1, height: 1 } },
      { guid: { sessionID: 0, localID: 3 }, kind: 'frame', tag: 'div', domPath: ':scope > div:nth-child(2)', rect: { x: 0, y: 0, width: 1, height: 1 } },
      { guid: { sessionID: 0, localID: 4 }, kind: 'text', tag: '#text', domPath: ':scope > div:nth-child(2) > span:nth-child(1)::text[0]', rect: { x: 0, y: 0, width: 1, height: 1 } },
    ], root);
    expect(nodeChanges[0]).toMatchObject({ name: 'Container' });
    expect(nodeChanges[1]).toMatchObject({ name: 'PkgCard · Đăng ký', autoRename: false });
    expect(nodeChanges[2]).toMatchObject({ name: 'Container' });
    expect(nodeChanges[3]).toMatchObject({ name: 'Hello' });
  });
});

describe('collectDocumentFontFaces', () => {
  it('reads @font-face declarations from the preview document stylesheets', () => {
    const style = document.createElement('style');
    style.textContent = `
      @font-face { font-family: 'SF Pro Display'; font-weight: 400; src: url('/fonts/sf-regular.otf') format('opentype'); }
      @font-face { font-family: "SF Pro Display"; font-weight: 700; font-style: italic; src: url("/fonts/sf-bold-italic.otf") format("opentype"); }`;
    document.head.appendChild(style);
    try {
      const faces = collectDocumentFontFaces(document);
      const sf = faces.filter((face) => face.family === 'sf pro display');
      expect(sf).toHaveLength(2);
      expect(sf[0]).toMatchObject({ weightMin: 400, weightMax: 400, italic: false });
      expect(sf[0]!.urls[0]).toContain('/fonts/sf-regular.otf');
      expect(sf[1]).toMatchObject({ weightMin: 700, italic: true });
    } finally {
      style.remove();
    }
  });
});
