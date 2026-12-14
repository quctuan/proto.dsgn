// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkbenchPageSnapshot } from '@open-design/contracts';
import {
  applyReactInitialScreen,
  discoverReactVirtualScreens,
  extractReactScreenIdsFromSource,
  isBootstrapEntryFile,
} from '../../app/_workbench/react-virtual-screens';
import { workbenchPageScreens } from '../../app/_workbench/workbench-page-shell';
import { UserFlowWorkspace } from '../../src/user-flow/UserFlowWorkspace';

vi.mock('@xyflow/react', () => ({
  Background: () => null,
  Controls: () => null,
  Handle: () => null,
  MarkerType: { ArrowClosed: 'arrowclosed' },
  Position: { Left: 'left', Right: 'right' },
  ReactFlow: ({ nodes, nodeTypes }: {
    nodes: Array<{ id: string; type: string; data: unknown; selected: boolean }>;
    nodeTypes: Record<string, ComponentType<{ data: unknown; selected: boolean }>>;
  }) => (
    <div>
      {nodes.map(node => {
        const Component = nodeTypes[node.type]!;
        return <Component key={node.id} data={node.data} selected={node.selected} />;
      })}
    </div>
  ),
}));

afterEach(() => cleanup());

const ORDER_APP_SOURCE = `
import React, { useState } from 'react';

type ScreenId =
  | 'orders-list'
  | 'create-order'
  | 'order-detail'
  | 'shipping-dispatch'
  | 'return-refund';

export default function App() {
  const [orders, setOrders] = useState([]);
  const [screen, setScreen] = useState<ScreenId>('orders-list');
  const [searchQuery, setSearchQuery] = useState('');
  if (screen === 'create-order') return <div>Tạo đơn hàng mới</div>;
  if (screen === 'order-detail') return <div>Chi tiết đơn hàng</div>;
  if (screen === 'shipping-dispatch') return <div>Điều phối & Giao hàng</div>;
  if (screen === 'return-refund') return <div>Xử lý hoàn trả</div>;
  return <div>Danh sách đơn hàng</div>;
}
`;

const ORDER_FLOW = {
  version: 1,
  spec: '## Luồng quản lý đơn hàng',
  steps: [
    { id: 'orders-list', label: 'Danh sách đơn hàng', hint: '', kind: 'screen', screenId: 'src/App.tsx', candidates: ['src/App.tsx'], position: { x: 0, y: 0 } },
    { id: 'create-order', label: 'Tạo đơn hàng mới', hint: '', kind: 'screen', screenId: 'src/App.tsx', candidates: ['src/App.tsx'], position: { x: 320, y: 0 } },
    { id: 'order-detail', label: 'Chi tiết đơn hàng', hint: '', kind: 'screen', screenId: 'src/App.tsx', candidates: ['src/App.tsx'], position: { x: 320, y: 120 } },
    { id: 'shipping-dispatch', label: 'Điều phối & Giao hàng', hint: '', kind: 'screen', screenId: 'src/App.tsx', candidates: ['src/App.tsx'], position: { x: 640, y: 0 } },
    { id: 'return-refund', label: 'Xử lý hoàn trả', hint: '', kind: 'screen', screenId: 'src/App.tsx', candidates: ['src/App.tsx'], position: { x: 640, y: 120 } },
  ],
  branches: [],
  removedBranches: [],
};

function makeSnapshot(withFlow = true): WorkbenchPageSnapshot {
  return {
    entryFile: 'src/App.tsx',
    screens: [
      { id: 'src/App.tsx', file: 'src/App.tsx' },
      { id: 'src/main.tsx', file: 'src/main.tsx' },
    ],
    files: {
      'src/App.tsx': ORDER_APP_SOURCE,
      'src/main.tsx': `import App from './App'; export default App;`,
      ...(withFlow ? { 'user-flow.json': JSON.stringify(ORDER_FLOW) } : {}),
    },
    board: null,
    flow: withFlow ? ORDER_FLOW : null,
  };
}

describe('react-virtual-screens', () => {
  it('detects bootstrap entry files like src/main.tsx and excludes them when App exists', () => {
    expect(isBootstrapEntryFile('src/main.tsx')).toBe(true);
    expect(isBootstrapEntryFile('main.jsx')).toBe(true);
    expect(isBootstrapEntryFile('src/App.tsx')).toBe(false);

    const model = workbenchPageScreens(makeSnapshot(true), false);
    expect(model.screens.some(item => item.file === 'src/main.tsx')).toBe(false);
    expect(model.screens.map(item => item.key)).toEqual([
      'orders-list',
      'create-order',
      'order-detail',
      'shipping-dispatch',
      'return-refund',
    ]);
    expect(model.name('orders-list')).toBe('Danh sách đơn hàng');
    expect(model.name('create-order')).toBe('Tạo đơn hàng mới');
    expect(model.name('shipping-dispatch')).toBe('Điều phối & Giao hàng');
    expect(model.entryKey).toBe('orders-list');
    expect(model.virtualScreen('return-refund')).toBe('return-refund');
    expect(model.file('return-refund')).toBe('src/App.tsx');
  });

  it('discovers screens from React source even without user-flow.json', () => {
    expect(extractReactScreenIdsFromSource(ORDER_APP_SOURCE)).toEqual([
      'orders-list',
      'create-order',
      'order-detail',
      'shipping-dispatch',
      'return-refund',
    ]);
    const discovered = discoverReactVirtualScreens(makeSnapshot(false), 'src/App.tsx');
    expect(discovered).toHaveLength(5);
    expect(discovered[1]).toMatchObject({
      id: 'create-order',
      file: 'src/App.tsx',
      label: 'Create order',
      virtualScreen: 'create-order',
    });
  });

  it('rewrites only the screen useState initial value without shifting lines', () => {
    const patched = applyReactInitialScreen(ORDER_APP_SOURCE, 'shipping-dispatch', [
      'orders-list',
      'create-order',
      'order-detail',
      'shipping-dispatch',
      'return-refund',
    ]);
    expect(patched).toContain(`useState<ScreenId>("shipping-dispatch")`);
    expect(patched).toContain(`useState('')`);
    expect(patched.split('\n').length).toBe(ORDER_APP_SOURCE.split('\n').length);
  });

  it('UserFlowWorkspace links steps to virtual screens, renders async thumbnails, and opens the exact screen', async () => {
    const openScreen = vi.fn();
    const renderAsyncThumbnail = vi.fn(async (item: { id: string; label: string }) => `<h1>${item.label}</h1>`);
    const model = workbenchPageScreens(makeSnapshot(true), false);
    const flowScreens = model.screens.map(item => ({
      id: item.id,
      label: model.name(item.key),
      width: 900,
      height: 600,
    }));

    render(
      <UserFlowWorkspace
        active
        projectId="proj-orders"
        files={[]}
        screens={flowScreens}
        renderThumbnail={() => ''}
        renderAsyncThumbnail={renderAsyncThumbnail}
        openScreen={openScreen}
        pageAdapter={{
          scopeKey: 'proj-orders/page-1/head/flow',
          document: ORDER_FLOW,
          sourceFiles: makeSnapshot(true).files,
        }}
      />,
    );

    const openCreateBtn = await screen.findByRole('button', { name: 'Open Tạo đơn hàng mới in Preview' });
    await waitFor(() => expect(renderAsyncThumbnail).toHaveBeenCalledWith(expect.objectContaining({ id: 'create-order' })));

    fireEvent.click(openCreateBtn);
    expect(openScreen).toHaveBeenCalledExactlyOnceWith('create-order');
  });
});
