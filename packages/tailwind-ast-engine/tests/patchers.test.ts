import { describe, expect, it } from 'vitest';
import {
  applyAstPatches,
  inspectJsxNode,
  instrumentTsxForPreview,
} from '../src';

function getOidByTag(source: string, filePath: string, tagName: string, occurrence = 0): string {
  const { oids } = instrumentTsxForPreview(source, filePath);
  const matches = oids.filter((oid) => inspectJsxNode(source, oid)?.tagName === tagName);
  const target = matches[occurrence];
  if (!target) throw new Error(`No <${tagName}> at index ${occurrence}`);
  return target;
}

describe('Surgical AST patchers', () => {
  it('adds className attribute when missing on a JSX element', () => {
    const src = `export function Box() {\n  return <section><button>Click</button></section>;\n}\n`;
    const btnOid = getOidByTag(src, 'src/Box.tsx', 'button');

    const res = applyAstPatches(src, [
      {
        kind: 'set-tailwind-styles',
        oid: btnOid,
        styles: { padding: '16px', 'border-radius': '8px' },
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('<button className="p-4 rounded-lg">Click</button>');
  });

  it('merges styles cleanly on string-literal className without inline style=""', () => {
    const src = `export function Card() {\n  return <div className="p-4 bg-white rounded-md">Hello</div>;\n}\n`;
    const divOid = getOidByTag(src, 'src/Card.tsx', 'div');

    const res = applyAstPatches(src, [
      {
        kind: 'set-tailwind-styles',
        oid: divOid,
        styles: { padding: '24px', 'background-color': '#1b2430' },
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).not.toContain('style=');
    expect(res.source).toContain('className="rounded-md p-6 bg-[#1b2430]"');
  });

  it('patches first static string argument inside cn(...) while preserving conditional arguments', () => {
    const src = `export function Pill({ active }: { active: boolean }) {\n  return <span className={cn('px-2 py-1 text-sm', active && 'bg-blue-500 text-white')}>Tag</span>;\n}\n`;
    const spanOid = getOidByTag(src, 'src/Pill.tsx', 'span');

    const res = applyAstPatches(src, [
      {
        kind: 'set-tailwind-styles',
        oid: spanOid,
        styles: { 'padding-x': '16px', 'font-weight': '600' },
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain(`cn("py-1 text-sm px-4 font-semibold", active && 'bg-blue-500 text-white')`);
  });

  it('inserts a base static string arg into cn(...) when first argument is an expression', () => {
    const src = `export function Pill({ active }: { active: boolean }) {\n  return <span className={cn(active && 'bg-blue-500')}>Tag</span>;\n}\n`;
    const spanOid = getOidByTag(src, 'src/Pill.tsx', 'span');

    const res = applyAstPatches(src, [
      {
        kind: 'set-tailwind-styles',
        oid: spanOid,
        styles: { padding: '8px' },
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain(`cn("p-2", active && 'bg-blue-500')`);
  });

  it('patches static prefix inside template-literal className while preserving interpolation', () => {
    const src = 'export function Tag({ extra }: { extra: string }) {\n  return <div className={`p-2 rounded-md ${extra}`}>Item</div>;\n}\n';
    const divOid = getOidByTag(src, 'src/Tag.tsx', 'div');

    const res = applyAstPatches(src, [
      {
        kind: 'set-tailwind-styles',
        oid: divOid,
        styles: { padding: '16px', 'border-radius': '12px' },
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('className={`p-4 rounded-xl ${extra}`}');
  });

  it('rejects fully dynamic className expression with DYNAMIC_CLASS_USE_AI', () => {
    const src = `export function Dyn({ cls }: { cls: string }) {\n  return <div className={cls}>Hi</div>;\n}\n`;
    const divOid = getOidByTag(src, 'src/Dyn.tsx', 'div');

    const res = applyAstPatches(src, [
      {
        kind: 'set-tailwind-styles',
        oid: divOid,
        styles: { padding: '16px' },
      },
    ]);

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('DYNAMIC_CLASS_USE_AI');
    expect(res.source).toBe(src);
  });

  it('patches raw classes (add & remove) directly via set-raw-classes', () => {
    const src = `export const B = () => <button className="btn px-4 py-2 opacity-50">Go</button>;`;
    const btnOid = getOidByTag(src, 'src/B.tsx', 'button');

    const res = applyAstPatches(src, [
      {
        kind: 'set-raw-classes',
        oid: btnOid,
        add: ['shadow-md', 'px-6'],
        remove: ['opacity-50'],
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('className="btn py-2 shadow-md px-6"');
  });

  it('patches static JSX text while preserving surrounding indentation and escaping JSX chars', () => {
    const src = `export function Hero() {\n  return (\n    <h1>\n      Original Title\n    </h1>\n  );\n}\n`;
    const h1Oid = getOidByTag(src, 'src/Hero.tsx', 'h1');

    const res = applyAstPatches(src, [
      {
        kind: 'set-jsx-text',
        oid: h1Oid,
        value: 'Price < $10 {beta}',
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('      Price &lt; $10 &#123;beta&#125;\n');
  });

  it('replaces a sole dynamic expression with static text', () => {
    const src = `export function Greeting({ name }: { name: string }) {\n  return <h1>{name}</h1>;\n}\n`;
    const h1Oid = getOidByTag(src, 'src/Greeting.tsx', 'h1');

    const res = applyAstPatches(src, [
      {
        kind: 'set-jsx-text',
        oid: h1Oid,
        value: 'Static',
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('<h1>Static</h1>');
  });

  it('flattens mixed static and dynamic fragments into the edited text', () => {
    const src = `export function Heading({ count }: { count: number }) {\n  return <h2>Sản phẩm ({count})</h2>;\n}\n`;
    const h2Oid = getOidByTag(src, 'src/Heading.tsx', 'h2');

    const res = applyAstPatches(src, [{ kind: 'set-jsx-text', oid: h2Oid, value: 'Items' }]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('<h2>Items</h2>');
  });

  it('edits the sole text fragment inside nested markup without touching siblings', () => {
    const src = `export function Action() {\n  return <button><svg viewBox="0 0 8 8"><path d="M0 0h8" /></svg> Tạo đơn hàng</button>;\n}\n`;
    const btnOid = getOidByTag(src, 'src/Action.tsx', 'button');

    const res = applyAstPatches(src, [{ kind: 'set-jsx-text', oid: btnOid, value: 'New order' }]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('</svg> New order</button>');
  });

  it('flattens inline-only nested markup when the full text is edited', () => {
    const src = `export function Note() {\n  return <p><strong>Nested</strong> copy</p>;\n}\n`;
    const pOid = getOidByTag(src, 'src/Note.tsx', 'p');

    const res = applyAstPatches(src, [{ kind: 'set-jsx-text', oid: pOid, value: 'Plain copy' }]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('<p>Plain copy</p>');
  });

  it('rejects editing the text of a block container with several text children', () => {
    const src = `export function Card() {\n  return <div><p>One</p><p>Two</p></div>;\n}\n`;
    const divOid = getOidByTag(src, 'src/Card.tsx', 'div');

    const res = applyAstPatches(src, [{ kind: 'set-jsx-text', oid: divOid, value: 'Nope' }]);

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('DYNAMIC_TEXT_USE_AI');
  });

  it('reports static text for mixed static fragments and null for dynamic ones', () => {
    const mixed = `export function A() {\n  return <h2>Hello {'world'}</h2>;\n}\n`;
    expect(inspectJsxNode(mixed, getOidByTag(mixed, 'src/A.tsx', 'h2'))?.text).toBe('Hello world');

    const dynamic = `export function B({ name }: { name: string }) {\n  return <h2>Hello {name}</h2>;\n}\n`;
    const inspected = inspectJsxNode(dynamic, getOidByTag(dynamic, 'src/B.tsx', 'h2'));
    expect(inspected?.text).toBeNull();
    expect(inspected?.dynamicInfo.canDirectEditText).toBe(true);
  });

  it('updates, inserts, and removes JSX attributes via set-jsx-attrs', () => {
    const src = `export const Img = () => <img src="/old.png" alt="Old" title="Keep" />;`;
    const imgOid = getOidByTag(src, 'src/Img.tsx', 'img');

    const res = applyAstPatches(src, [
      {
        kind: 'set-jsx-attrs',
        oid: imgOid,
        attrs: {
          src: '/new.png',
          alt: null,
          loading: 'lazy',
        },
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('src="/new.png"');
    expect(res.source).not.toContain('alt=');
    expect(res.source).toContain('loading="lazy"');
    expect(res.source).toContain('title="Keep"');
  });

  it('reorders sibling JSX elements while preserving surrounding whitespace and comments', () => {
    const src = [
      'export function List() {',
      '  // header comment',
      '  return (',
      '    <div className="flex gap-2">',
      '      <span>First</span>',
      '      <span>Second</span>',
      '      <span>Third</span>',
      '    </div>',
      '  );',
      '}',
      '',
    ].join('\n');

    const parentOid = getOidByTag(src, 'src/List.tsx', 'div');
    const thirdOid = getOidByTag(src, 'src/List.tsx', 'span', 2);

    const res = applyAstPatches(src, [
      {
        kind: 'reorder-jsx-child',
        parentOid,
        childOid: thirdOid,
        toIndex: 0,
      },
    ]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('// header comment');
    const firstIdx = res.source.indexOf('<span>First</span>');
    const thirdIdx = res.source.indexOf('<span>Third</span>');
    expect(thirdIdx).toBeGreaterThan(-1);
    expect(thirdIdx).toBeLessThan(firstIdx);
  });

  it('removes a JSX node cleanly via remove-jsx-node', () => {
    const src = [
      'export function Stack() {',
      '  return (',
      '    <div>',
      '      <p>Keep me</p>',
      '      <p>Delete me</p>',
      '    </div>',
      '  );',
      '}',
      '',
    ].join('\n');

    const secondP = getOidByTag(src, 'src/Stack.tsx', 'p', 1);
    const res = applyAstPatches(src, [{ kind: 'remove-jsx-node', oid: secondP }]);

    expect(res.ok).toBe(true);
    expect(res.source).toContain('<p>Keep me</p>');
    expect(res.source).not.toContain('Delete me');
  });
});
