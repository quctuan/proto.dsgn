// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listJsxTree } from '@open-design/tailwind-ast-engine';
import { CanvasBreadcrumb } from '../../src/canvas-v2/CanvasBreadcrumb';
import { HostSelectionOverlay } from '../../src/canvas-v2/HostSelectionOverlay';
import { LayerTreePanel } from '../../src/canvas-v2/LayerTreePanel';
import { injectThinSensorIntoHtml } from '../../src/canvas-v2/thin-sensor-script';
import type { ParentLayoutInfo } from '../../src/canvas-v2/protocol';

afterEach(() => {
  cleanup();
});

const SAMPLE_JSX = `export default function Demo() {
  return (
    <main className="p-6">
      <header className="flex gap-4">
        <h1>Dashboard</h1>
        <button>Export</button>
      </header>
    </main>
  );
}`;

const DYNAMIC_JSX = `export default function List({ items, active }: { items: string[]; active: boolean }) {
  return (
    <section>
      <div className={active ? 'bg-primary' : 'bg-muted'}>Banner</div>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}`;

describe('HostSelectionOverlay, LayerTreePanel, CanvasBreadcrumb & Sensor injection', () => {
  it('renders selected box, tag dimensions, dynamic Loop badge, and 8 resize handles', () => {
    render(
      <HostSelectionOverlay
        selectedOid="src/App.tsx:40:80"
        selectedTagName="li"
        selectedDynamicFlags={['map']}
        selectedRect={{ x: 50, y: 60, width: 200, height: 80 }}
        hoverOid={null}
        hoverTagName={null}
        hoverRect={null}
        parentInfo={null}
        altPressed={false}
        onResizePreview={vi.fn()}
        onResizeCommit={vi.fn()}
        onResizeCancel={vi.fn()}
        onReorderCommit={vi.fn()}
      />,
    );

    expect(screen.getByTestId('overlay-selected-box')).toBeInTheDocument();
    expect(screen.getByTestId('overlay-dynamic-badge')).toHaveTextContent('Loop (.map)');
    expect(screen.getByTestId('overlay-selected-toolbar')).toHaveTextContent('200 × 80');
    expect(screen.getAllByRole('button', { name: /Resize/i })).toHaveLength(8);
  });

  it('renders hover highlight box for hovered non-selected elements', () => {
    render(
      <HostSelectionOverlay
        selectedOid="src/App.tsx:40:80"
        selectedTagName="button"
        selectedDynamicFlags={[]}
        selectedRect={{ x: 50, y: 60, width: 100, height: 40 }}
        hoverOid="src/App.tsx:90:120"
        hoverTagName="header"
        hoverRect={{ x: 0, y: 0, width: 600, height: 80 }}
        parentInfo={null}
        altPressed={false}
        onResizePreview={vi.fn()}
        onResizeCommit={vi.fn()}
        onResizeCancel={vi.fn()}
        onReorderCommit={vi.fn()}
      />,
    );

    expect(screen.getByTestId('overlay-hover-box')).toBeInTheDocument();
    expect(screen.getByTestId('overlay-hover-box')).toHaveTextContent('header');
  });

  it('renders Figma-style Alt+Hover red spacing guides when altPressed is true', () => {
    render(
      <HostSelectionOverlay
        selectedOid="src/App.tsx:40:80"
        selectedTagName="button"
        selectedDynamicFlags={[]}
        selectedRect={{ x: 100, y: 100, width: 100, height: 40 }}
        hoverOid="src/App.tsx:90:120"
        hoverTagName="button"
        hoverRect={{ x: 224, y: 100, width: 100, height: 40 }}
        parentInfo={null}
        altPressed={true}
        onResizePreview={vi.fn()}
        onResizeCommit={vi.fn()}
        onResizeCancel={vi.fn()}
        onReorderCommit={vi.fn()}
      />,
    );

    const guides = screen.getAllByTestId('overlay-spacing-guide');
    expect(guides).toHaveLength(1);
    expect(guides[0]).toHaveTextContent('24px');
  });

  it('exposes accessible single-pointer reorder controls alongside drag handle for flex/grid siblings', () => {
    const onReorderCommit = vi.fn();
    const parentInfo: ParentLayoutInfo = {
      oid: 'src/App.tsx:10:30',
      display: 'flex',
      flexDirection: 'row',
      rect: { x: 0, y: 0, width: 320, height: 60 },
      siblings: [
        { oid: 'src/App.tsx:40:60', rect: { x: 0, y: 0, width: 100, height: 60 } },
        { oid: 'src/App.tsx:70:90', rect: { x: 110, y: 0, width: 100, height: 60 } },
        { oid: 'src/App.tsx:100:120', rect: { x: 220, y: 0, width: 100, height: 60 } },
      ],
    };

    render(
      <HostSelectionOverlay
        selectedOid="src/App.tsx:70:90"
        selectedTagName="article"
        selectedDynamicFlags={[]}
        selectedRect={{ x: 110, y: 0, width: 100, height: 60 }}
        hoverOid={null}
        hoverTagName={null}
        hoverRect={null}
        parentInfo={parentInfo}
        altPressed={false}
        onResizePreview={vi.fn()}
        onResizeCommit={vi.fn()}
        onResizeCancel={vi.fn()}
        onReorderCommit={onReorderCommit}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Move element earlier' }));
    expect(onReorderCommit).toHaveBeenCalledWith('src/App.tsx:10:30', 'src/App.tsx:70:90', 0);

    fireEvent.click(screen.getByRole('button', { name: 'Move element later' }));
    expect(onReorderCommit).toHaveBeenCalledWith('src/App.tsx:10:30', 'src/App.tsx:70:90', 2);
  });

  it('syncs hover and selection bidirectionally in LayerTreePanel and filters by query', () => {
    const tree = listJsxTree(SAMPLE_JSX, 'src/Demo.tsx');
    const buttonOid = tree[0]!.children[0]!.children[1]!.oid;
    const onSelect = vi.fn();
    const onHover = vi.fn();

    render(
      <LayerTreePanel
        tree={tree}
        selectedOid={buttonOid}
        hoverOid={null}
        onSelect={onSelect}
        onHover={onHover}
      />,
    );

    const h1Btn = screen.getByRole('button', { name: /h1/i });
    fireEvent.mouseEnter(h1Btn.closest('div')!);
    expect(onHover).toHaveBeenCalled();

    fireEvent.click(h1Btn);
    expect(onSelect).toHaveBeenCalledWith(tree[0]!.children[0]!.children[0]!.oid);

    // Filter layers
    fireEvent.change(screen.getByLabelText('Filter layers'), { target: { value: 'Export' } });
    expect(screen.getByRole('button', { name: /button/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /h1/i })).not.toBeInTheDocument();
  });

  it('displays dynamic Loop and Dyn badges in LayerTreePanel for .map and dynamic className nodes', () => {
    const tree = listJsxTree(DYNAMIC_JSX, 'src/List.tsx');
    render(
      <LayerTreePanel
        tree={tree}
        selectedOid={null}
        hoverOid={null}
        onSelect={vi.fn()}
        onHover={vi.fn()}
      />,
    );

    expect(screen.getByText('Loop')).toBeInTheDocument();
    expect(screen.getByText('Dyn')).toBeInTheDocument();
  });

  it('renders full ancestor trail in CanvasBreadcrumb and lets user jump to parent', () => {
    const tree = listJsxTree(SAMPLE_JSX, 'src/Demo.tsx');
    const headerOid = tree[0]!.children[0]!.oid;
    const buttonOid = tree[0]!.children[0]!.children[1]!.oid;
    const onSelect = vi.fn();
    const onHover = vi.fn();

    render(
      <CanvasBreadcrumb
        tree={tree}
        selectedOid={buttonOid}
        onSelect={onSelect}
        onHover={onHover}
      />,
    );

    expect(screen.getByRole('button', { name: 'main' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'header' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'button' })).toHaveAttribute('aria-current', 'location');

    fireEvent.click(screen.getByRole('button', { name: 'header' }));
    expect(onSelect).toHaveBeenCalledWith(headerOid);
  });

  it('injects thin sensor script cleanly before </body> with zero MutationObserver usage', () => {
    const html = '<!doctype html><html><body><div id="root"></div></body></html>';
    const injected = injectThinSensorIntoHtml(html, 'frame-test-1');

    expect(injected).toContain('data-proto-canvas-sensor="v2"');
    expect(injected).toContain('elementsFromPoint');
    expect(injected).toContain('"frame-test-1"');
    expect(injected).not.toContain('MutationObserver');
    expect(injected.indexOf('data-proto-canvas-sensor')).toBeLessThan(injected.lastIndexOf('</body>'));
  });

  it('uses structural HTML boundary lookup so literal </body> inside <script> does not corrupt injection', () => {
    const html =
      '<!doctype html><html><body><div id="root"></div><script>const decoy = "</body>";</script></body></html>';
    const injected = injectThinSensorIntoHtml(html, 'frame-test-2');

    const decoyIdx = injected.indexOf('const decoy = "</body>";');
    const sensorIdx = injected.indexOf('data-proto-canvas-sensor="v2"');
    const realCloseIdx = injected.lastIndexOf('</body>');
    expect(decoyIdx).toBeGreaterThan(-1);
    expect(sensorIdx).toBeGreaterThan(decoyIdx);
    expect(sensorIdx).toBeLessThan(realCloseIdx);
  });
});
