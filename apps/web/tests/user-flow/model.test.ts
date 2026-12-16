import { arrange, journey, route, stateOf } from '../../src/user-flow/journey';
import { reviewSources } from '../../src/user-flow/source-review';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { flowChanges, proposeFlow, readUserFlow, screenLabel } from '../../src/user-flow/model';

const spec = readFileSync(new URL('../fixtures/user-flow-checkout/checkout-spec.md', import.meta.url), 'utf8');
const screens = [
  'index.html', 'delivery.html', 'checkout.html', 'order-confirmed.html',
  'payment-failed.html', 'order-status-ready.html', 'order-status-shipping.html',
].map(id => ({ id, label: screenLabel(id), width: 1200, height: 900 }));

describe('User Flow generation', () => {
  it('binds exact states, preserves branches and exposes missing and ambiguous screens', () => {
    const flow = proposeFlow(spec, screens);
    expect(flow.branches.filter(edge => edge.source === 'checkout')).toMatchObject([
      { target: 'confirmed', label: 'Payment accepted' },
      { target: 'failed', label: 'Card declined' },
    ]);
    expect(flow.branches).toContainEqual(expect.objectContaining({ source: 'failed', target: 'checkout' }));
    expect(flow.steps).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'confirmed', screenId: 'order-confirmed.html' }),
      expect.objectContaining({ id: 'failed', screenId: 'payment-failed.html' }),
      expect.objectContaining({ id: 'support', kind: 'screen', screenId: null, candidates: [] }),
      expect.objectContaining({ id: 'reserve', kind: 'business', screenId: null }),
      expect.objectContaining({ id: 'status', screenId: null, candidates: ['order-status-ready.html', 'order-status-shipping.html'] }),
    ]));
    expect(new Set(flow.steps.map(step => JSON.stringify(step.position))).size).toBe(8);
  });

  it('retains manual edits and reports spec changes before apply', () => {
    const initial = proposeFlow(spec, screens);
    const checkout = initial.steps.find(step => step.id === 'checkout')!;
    checkout.position = { x: 620, y: 340 };
    checkout.label = 'Review order';
    checkout.manual = { label: true };
    initial.viewport = { x: 40, y: 70, zoom: .45 };
    const status = initial.steps.find(step => step.id === 'status')!;
    status.screenId = 'order-status-shipping.html';
    status.manual = { screen: true };
    const removed = initial.branches.find(edge => edge.source === 'failed' && edge.target === 'support')!;
    initial.removedBranches.push(removed.id);
    initial.branches = initial.branches.filter(edge => edge.id !== removed.id);
    const next = proposeFlow(spec.replace('Card declined', 'Payment rejected') + '\n## Refund requested {#refund}\nPayment failed -> Refund requested : Request refund', screens, initial);
    expect(next.steps.find(step => step.id === 'checkout')).toMatchObject({ label: checkout.label, position: checkout.position });
    expect(next.steps.find(step => step.id === 'status')?.screenId).toBe(status.screenId);
    expect(next.branches.some(edge => edge.id === removed.id)).toBe(false);
    expect(next.viewport).toEqual(initial.viewport);
    expect(flowChanges(initial, next)).toEqual(expect.arrayContaining([
      'Add step · Refund requested', 'Update connection · Review order → Payment failed · Payment rejected',
    ]));
    expect(readUserFlow(JSON.stringify(next))).toEqual(JSON.parse(JSON.stringify(next)));
  });

  it('supports numbered steps and rejects an invalid saved graph', () => {
    const flow = proposeFlow('1. Cart\n2. Delivery\n3. Checkout', screens);
    expect(flow.branches).toHaveLength(2);
    expect(flow.steps[2]?.screenId).toBe('checkout.html');
    expect(() => readUserFlow(JSON.stringify({ ...flow, branches: [{ id: 'broken', source: 'cart', target: 'missing', label: 'Next' }] }))).toThrow('Invalid flow file');
  });
});


describe('Journey review', () => {
  it('keeps checkout horizontal and hides only paths owned by the folded connection', () => {
    const flow = proposeFlow(spec, screens);
    const branch = flow.branches.find(e => e.target === 'failed')!;
    const graph = journey(flow, new Set([branch.id]));
    expect([...graph.visible]).toEqual(['cart', 'delivery', 'checkout', 'confirmed', 'reserve', 'status']);
    expect(flow.steps.filter(s => s.position.y > 0).map(s => s.id)).toEqual(['failed', 'support']);
    expect(arrange(flow)).toEqual(flow);
    expect(arrange(flow, proposeFlow('1. Old screen', []).steps)).toEqual(flow);
  });
  it('reserves room beneath portrait screens for the next branch', () => {
    const mobile = screens.map(screen => ({ ...screen, width: 402, height: 874 }));
    const flow = proposeFlow(spec, mobile);
    expect(flow.steps.find(step => step.id === 'failed')?.position.y).toBeGreaterThan(500);
  });
  it('keeps shared destinations visible and terminates on cycles', () => {
    const flow = proposeFlow('A -> Error : Fail\nA -> B : OK\nB -> C\nError -> C\nC -> A', []);
    const graph = journey(flow, new Set(['a:error:0']));
    expect([...graph.visible]).toEqual(['a', 'b', 'c']);
    expect(graph.primary.has('a:b:0')).toBe(true);
    expect(stateOf('Thanh toán thất bại')).toBe('Error');
    expect(stateOf('Thử lại')).toBe('Retry');
    expect(stateOf('Đang tải')).toBe('Loading');
  });
  it('routes around intermediate nodes and separates duplicate connections', () => {
    const boxes = [{ x: 460, y: 0, width: 244, height: 250 }];
    expect(route(244, 125, 920, 125, boxes, 0).y).toBeGreaterThan(260);
    expect(route(244, 125, 460, 125, [], 0).y).not.toBe(route(244, 125, 460, 125, [], 1).y);
  });
  it('recognizes literal React navigation, flags unresolved actions and ignores removed links', () => {
    const base = proposeFlow('## Checkout', screens);
    const files = { 'checkout.html': '<button onClick={() => navigate("delivery.html")}>Change address</button><a href="unknown.html">Help</a>' };
    const result = reviewSources(base, screens, files);
    expect(result.flow.branches[0]?.label).toBe('Change address');
    expect(result.notes).toEqual(['Checkout · Help → unknown.html']);
    expect(reviewSources({ ...base, removedBranches: [result.flow.branches[0]!.id] }, screens, files).flow.branches).toHaveLength(0);
  });
  it('proposes literal links without running markup or inventing dynamic targets', () => {
    const base = proposeFlow('## Checkout', screens);
    const result = reviewSources(base, screens, {
      'checkout.html': '<a href="./payment-failed.html">Declined</a><button>Pay</button><script>document.write(\'<a href="delivery.html">Fake</a>\')</script>',
    });
    expect(result.flow.branches).toMatchObject([{ label: 'Declined', inferred: true }]);
    expect(result.notes).toEqual(['Checkout · Pay → Destination unverified']);
    expect(base.steps).toHaveLength(1);
  });
});
