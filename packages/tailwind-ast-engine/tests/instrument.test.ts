import { describe, expect, it } from 'vitest';
import {
  formatOid,
  inspectJsxNode,
  instrumentTsxForPreview,
  listJsxTree,
  parseOid,
} from '../src';

const SAMPLE_TSX = `import React from 'react';
import { cn } from './utils';

interface CardProps {
  items: { id: string; title: string }[];
  active: boolean;
  dynamicClass: string;
}

export function PricingSection({ items, active, dynamicClass }: CardProps) {
  return (
    <>
      <section className="flex flex-col gap-4 p-6">
        <h1 className="text-2xl font-bold">Pricing Plans</h1>
        <p className={cn('text-sm text-slate-600', active && 'font-semibold')}>
          Choose the plan that fits your team.
        </p>
        <div className={\`rounded-lg border \${active ? 'bg-white' : 'bg-slate-50'}\`}>
          <span className={dynamicClass}>Dynamic Badge</span>
        </div>
        <ul className="grid grid-cols-3 gap-4">
          {items.map((item) => (
            <li key={item.id} className="p-4 rounded-xl">
              <span>{item.title}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
`;

describe('instrumentTsxForPreview & inspection', () => {
  it('formats and parses ElementOid accurately including Windows/nested paths', () => {
    const oid = formatOid('src/components/Pricing.tsx', 120, 165);
    expect(oid).toBe('src/components/Pricing.tsx:120:165');
    expect(parseOid(oid)).toEqual({
      filePath: 'src/components/Pricing.tsx',
      start: 120,
      end: 165,
    });
    expect(parseOid('invalid-oid')).toBeNull();
    expect(parseOid('src/App.tsx:20:10')).toBeNull();
  });

  it('injects transient data-oid without mutating the original source string', () => {
    const originalCopy = `${SAMPLE_TSX}`;
    const result = instrumentTsxForPreview(SAMPLE_TSX, 'src/Pricing.tsx');

    expect(SAMPLE_TSX).toBe(originalCopy);
    expect(SAMPLE_TSX).not.toContain('data-oid');
    expect(result.code).toContain('data-oid="src/Pricing.tsx:');
    expect(result.oids.length).toBeGreaterThanOrEqual(7);
  });

  it('skips JSX Fragment shorthand and React.Fragment while instrumenting inner elements', () => {
    const src = `export const A = () => <><React.Fragment><div>Hi</div></React.Fragment></>;`;
    const result = instrumentTsxForPreview(src, 'src/A.tsx');
    expect(result.oids).toHaveLength(1);
    expect(result.code).toContain('<div data-oid="src/A.tsx:');
    expect(result.code).not.toContain('<React.Fragment data-oid');
  });

  it('flags .map() elements, cn()/template partial classes, and fully dynamic className expressions', () => {
    const result = instrumentTsxForPreview(SAMPLE_TSX, 'src/Pricing.tsx');

    // <p className={cn(...)}> -> partial
    expect(result.code).toMatch(/<p data-oid="[^"]+" data-od-dynamic="partial"/);
    // <div className={`...`}> -> partial
    expect(result.code).toMatch(/<div data-oid="[^"]+" data-od-dynamic="partial"/);
    // <span className={dynamicClass}> -> expr
    expect(result.code).toMatch(/<span data-oid="[^"]+" data-od-dynamic="expr"/);
    // <li key={item.id}> inside .map() -> map
    expect(result.code).toMatch(/<li data-oid="[^"]+" data-od-dynamic="map"/);
  });

  it('inspectJsxNode returns classes, text, attributes, lineRange, and dynamicInfo', () => {
    const { oids } = instrumentTsxForPreview(SAMPLE_TSX, 'src/Pricing.tsx');
    const inspectedNodes = oids.map((oid) => inspectJsxNode(SAMPLE_TSX, oid));

    const h1 = inspectedNodes.find((n) => n?.tagName === 'h1');
    expect(h1).toBeTruthy();
    expect(h1?.classes).toEqual(['text-2xl', 'font-bold']);
    expect(h1?.text).toBe('Pricing Plans');
    expect(h1?.dynamicInfo.canDirectEditStyle).toBe(true);
    expect(h1?.dynamicInfo.canDirectEditText).toBe(true);
    expect(h1?.dynamicInfo.inMapLoop).toBe(false);

    const dynamicSpan = inspectedNodes.find(
      (n) => n?.tagName === 'span' && n.dynamicInfo.classAttrKind === 'dynamic-expr',
    );
    expect(dynamicSpan).toBeTruthy();
    expect(dynamicSpan?.dynamicInfo.canDirectEditStyle).toBe(false);

    const mapItem = inspectedNodes.find((n) => n?.tagName === 'li');
    expect(mapItem?.dynamicInfo.inMapLoop).toBe(true);
    expect(mapItem?.dynamicInfo.canDirectEditStyle).toBe(true);

    const mapSpan = inspectedNodes.find(
      (n) => n?.tagName === 'span' && n.dynamicInfo.inMapLoop,
    );
    // Dynamic text inside a map is still directly editable (the patch
    // replaces the expression with static text); its static text is unknown.
    expect(mapSpan?.dynamicInfo.canDirectEditText).toBe(true);
    expect(mapSpan?.text).toBeNull();
  });

  it('listJsxTree builds an accurate nested layer tree for the inspector', () => {
    const tree = listJsxTree(SAMPLE_TSX, 'src/Pricing.tsx');
    expect(tree).toHaveLength(1);
    const section = tree[0]!;
    expect(section.tagName).toBe('section');
    expect(section.children.map((c) => c.tagName)).toEqual(['h1', 'p', 'div', 'ul']);
    expect(section.children[0]?.label).toBe('h1 "Pricing Plans"');
    expect(section.children[3]?.children[0]?.tagName).toBe('li');
    expect(section.children[3]?.children[0]?.dynamicInfo.inMapLoop).toBe(true);
  });
});
