import { describe, expect, it } from 'vitest';

import { auditInteractionFiles } from '../../src/artifacts/interaction-audit.js';

describe('auditInteractionFiles', () => {
  it('flags dead buttons, placeholder links, locked controlled inputs, and handler-less tabs', () => {
    const result = auditInteractionFiles({
      'src/App.tsx': `
        export default function Screen() {
          return (
            <main>
              <button>Chọn gói</button>
              <a href="#">Chi tiết</a>
              <a href="javascript:void(0)">Mở</a>
              <input value={query} placeholder="Tìm kiếm" />
              <div role="tab">Data</div>
            </main>
          );
        }`,
    });
    expect(result.ok).toBe(false);
    expect(result.deadControlCount).toBe(5);
    expect(result.findings.map((f) => f.kind)).toEqual(['button', 'link', 'link', 'input', 'tab']);
    expect(result.findings[0]).toMatchObject({ file: 'src/App.tsx', label: 'Chọn gói' });
  });

  it('accepts wired controls of every common shape', () => {
    const result = auditInteractionFiles({
      'src/App.tsx': `
        export default function Screen({ onPick, query, setQuery }) {
          return (
            <main>
              <button onClick={() => onPick('vd120')}>Chọn gói</button>
              <form onSubmit={(e) => e.preventDefault()}>
                <button type="submit">Lưu</button>
                <button>Lưu form</button>
                <input name="q" defaultValue="" />
              </form>
              <a href="/orders">Đơn hàng</a>
              <a data-route="detail">Chi tiết</a>
              <input value={query} onChange={(e) => setQuery(e.target.value)} />
              <button {...rest}>Props</button>
              <button disabled>Đang tải</button>
              <button type="tab" role="tab" onClick={() => setTab('data')}>Data</button>
            </main>
          );
        }`,
      'index.html': `
        <form action="/search"><input name="q" /><button>Tìm</button></form>
        <a href="https://example.com/help">Trợ giúp</a>`,
    });
    expect(result.ok).toBe(true);
    expect(result.deadControlCount).toBe(0);
  });

  it('flags an unhandled html search input outside a form but not a form-wrapped one', () => {
    const result = auditInteractionFiles({
      'screen.html': '<input placeholder="Tìm mã đơn" /><button>Chọn gói</button>',
    });
    expect(result.findings.map((f) => f.kind)).toEqual(['input', 'button']);
  });

  it('ignores vendored proto-source components and non-source files', () => {
    const result = auditInteractionFiles({
      'src/components/ui/proto-source/abc/button.tsx': 'export const B = () => <button>X</button>;',
      'README.md': '<button>Docs</button>',
      'src/App.tsx': '<button onClick={() => go()}>OK</button>',
    });
    expect(result.scannedFileCount).toBe(1);
    expect(result.ok).toBe(true);
  });

  it('flags navigation targets that do not exist in the project file set', () => {
    const result = auditInteractionFiles(
      {
        'index.html': `
          <a href="xac-nhan.html?pkg=VD120M">Đăng ký</a>
          <a href="mat-tich.html">Mất tích</a>
          <button data-route="ket-qua.html" onclick="location.assign('thanh-toan.html')">Thanh toán</button>
          <a href="https://example.com/help.html">External</a>
          <a href="#section">Anchor</a>`,
      },
      { knownFiles: ['index.html', 'xac-nhan.html', 'ket-qua.html'] },
    );
    const missing = result.findings.filter((f) => f.reason.includes('not found'));
    expect(missing.map((f) => f.label).sort()).toEqual(['mat-tich.html', 'thanh-toan.html']);
  });

  it('handles multiline JSX attribute lists', () => {
    const wired = auditInteractionFiles({
      'src/App.tsx': '<button\n  type="button"\n  onClick={() => buy()}\n>\n  Chọn gói\n</button>',
    });
    const dead = auditInteractionFiles({
      'src/App.tsx': '<button\n  type="button"\n  className="primary"\n>\n  Chọn gói\n</button>',
    });
    expect(wired.ok).toBe(true);
    expect(dead.deadControlCount).toBe(1);
    expect(dead.findings[0]?.line).toBe(1);
    expect(dead.findings[0]?.label).toBe('Chọn gói');
  });
});
