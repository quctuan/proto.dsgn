import { describe, expect, it } from 'vitest';
import { applyReactInitialScreen } from '../../app/_workbench/react-virtual-screens';

const source = [
  "import { useState } from 'react';",
  "type ScreenId = 'orders-list' | 'order-detail' | 'shipping-dispatch';",
  'export function App() {',
  "  const [screen, setScreen] = useState<ScreenId>('orders-list');",
  '  return <main><h1>Orders</h1></main>;',
  '}',
  '',
].join('\n');

describe('applyReactInitialScreen', () => {
  it('keeps every following offset unchanged when the target id is longer', () => {
    // 'shipping-dispatch' is longer than the initial 'orders-list' literal;
    // a plain swap would shift the JSX below and break oid resolution.
    const next = applyReactInitialScreen(source, 'shipping-dispatch', ['orders-list', 'shipping-dispatch']);
    expect(next.indexOf('<main>')).toBe(source.indexOf('<main>'));
    expect(next.indexOf('Orders')).toBe(source.indexOf('Orders'));
    const name = '_odInit' + '_'.repeat("'orders-list'".length - '_odInit'.length);
    expect(next).toContain(`const ${name} = "shipping-dispatch";`);
    expect(next).toContain(`useState<ScreenId>(${name})`);
  });

  it('keeps the transformed source the same length when the target id is shorter', () => {
    const next = applyReactInitialScreen(source, 'detail');
    expect(next.length).toBe(source.length);
    expect(next.indexOf('<main>')).toBe(source.indexOf('<main>'));
    expect(next).toContain('useState<ScreenId>("detail"');
  });

  it('leaves the source untouched when there is no screen state to rewrite', () => {
    const plain = 'export const value = 1;\n';
    expect(applyReactInitialScreen(plain, 'order-detail')).toBe(plain);
  });
});
