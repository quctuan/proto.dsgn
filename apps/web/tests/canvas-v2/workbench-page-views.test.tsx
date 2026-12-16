// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType, ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScreensBoard, type ScreensBoardPageAdapter } from '../../app/_workbench/screens-board';
import { renderPageScreen } from '../../app/_workbench/workbench-page-shell';
import type { WorkbenchPageDraft } from '../../app/_workbench/workbench-pages-client';
import { UserFlowWorkspace, type UserFlowPageAdapter } from '../../src/user-flow/UserFlowWorkspace';

vi.mock('@xyflow/react', () => ({
  useViewport: () => ({ x: 0, y: 0, zoom: 1 }),
  useReactFlow: () => ({ setCenter: vi.fn() }),
  useStore: () => 800,
  Background: () => null,
  Controls: () => null,
  Handle: () => null,
  MarkerType: { ArrowClosed: 'arrowclosed' },
  Position: { Left: 'left', Right: 'right' },
  ReactFlow: ({ nodes, nodeTypes, onNodesChange, onMoveEnd, nodesDraggable, children }: {
    nodes: Array<{ id: string; type: string; data: unknown; selected: boolean }>;
    nodeTypes: Record<string, ComponentType<{ data: unknown; selected: boolean }>>;
    onNodesChange: (changes: Array<{ type: string; id: string; position: { x: number; y: number } }>) => void;
    onMoveEnd: (event: unknown, viewport: { x: number; y: number; zoom: number }) => void;
    nodesDraggable: boolean;
    children: React.ReactNode;
  }) => <div>
    {nodes.map(node => {
      const Component = nodeTypes[node.type]!;
      return <Component key={node.id} data={node.data} selected={node.selected} />;
    })}
    {nodesDraggable && <button type="button" onClick={() => onNodesChange([
      { type: 'position', id: nodes[0]!.id, position: { x: 40, y: 60 } },
    ])}>Move node</button>}
    <button type="button" onClick={(event) => onMoveEnd(event, { x: 30, y: 50, zoom: 0.5 })}>Move viewport</button>
    <button type="button" onClick={() => onMoveEnd(null, { x: 30, y: 50, zoom: 0.5 })}>Auto-fit viewport</button>
    {children}
  </div>,
}));

const file = 'index.html';
const fence = { pageId: 'page-a', pageVersion: 'v1', baseRevisionId: 1 };
const afterA = { pageId: 'page-a', pageVersion: 'v2', headRevisionId: 2 };
const afterB = { ...afterA, pageId: 'page-b' };
const frameA = 'frame-a';
const frameB = 'frame-b';
const docs = { [file]: '<h1>Prototype</h1>' };
const boardDocument = (name: string) => ({
  names: { [frameA]: name, [frameB]: 'Second route' }, frameOffsets: {}, presets: {},
  groupOffset: { x: 0, y: 0 }, groupName: 'Pages', sections: [], notes: [],
});
const boardProps: ComponentProps<typeof ScreensBoard> = {
  active: true, files: docs, screens: [frameA, frameB], projectKey: 'project', groupName: 'Project',
  revision: 1, screen: frameA, onSelect: vi.fn(), onPreview: vi.fn(), annotationRequest: null,
  onStorageError: vi.fn(), onOpenAnnotations: vi.fn(), annotationOutputDetail: 'compact',
  visualEdit: false, onVisualTool: vi.fn(), onVisualToolExit: vi.fn(), onVisualPick: vi.fn(), onVisualHover: vi.fn(),
  onCreateAnnotation: vi.fn(),
};
const identifyFrame: NonNullable<ScreensBoardPageAdapter['identifyFrame']> = key => ({
  frameId: key, screenId: 'screen-' + key, file, route: '/' + key,
});

const flow = (label: string) => ({
  version: 1, spec: '', steps: [
    { id: 'overview', label, hint: '', kind: 'screen', screenId: file, candidates: [file], position: { x: 0, y: 0 } },
  ], branches: [], removedBranches: [],
});
const flowProps: ComponentProps<typeof UserFlowWorkspace> = {
  active: true, projectId: 'project', files: [], screens: [{ id: file, label: 'Prototype', width: 1280, height: 840 }],
  renderThumbnail: () => '', openScreen: vi.fn(),
};

function observeDraft() {
  let draft: WorkbenchPageDraft | null = null;
  return {
    update(_scopeKey: string, value: WorkbenchPageDraft | null) { draft = value; },
    active: () => draft,
  };
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Page views cannot access legacy storage.'); }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Page-bound Screens', () => {
  it('targets a specific frame sharing its source file and exposes only read actions on history', async () => {
    const props = {
      ...boardProps,
      onSelect: vi.fn(),
      pageAdapter: {
        document: boardDocument('First route'), scopeKey: 'project/page-a/revision-1/screens', identifyFrame,
        frameTarget: { requestId: 'jump', frameId: frameB }, canAnnotate: false,
      },
    };
    const { container } = render(<ScreensBoard {...props} />);
    const target = await screen.findByRole('button', { name: 'Frame name: Second route' });
    await waitFor(() => expect(target).toHaveFocus());
    expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(frameB);
    const frame = container.querySelector('[data-frame-id="frame-b"]')!;
    const srcdoc = frame.querySelector<HTMLIFrameElement>('iframe[title="Second route"]')?.srcdoc;
    expect(new DOMParser().parseFromString(srcdoc ?? '', 'text/html').querySelector('h1')?.textContent).toBe('Prototype');
    fireEvent.keyDown(target, { key: 'F2' });
    expect(screen.queryByRole('textbox', { name: 'Rename frame' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Annotation' })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps a conflicting layout local and discards it to the refreshed Page', async () => {
    const observer = observeDraft();
    const save = vi.fn<NonNullable<ScreensBoardPageAdapter['save']>>()
      .mockRejectedValue(new Error('Reload the Page.'));
    const adapter = { document: boardDocument('First route'), scopeKey: 'project/page-a/head/screens',
      base: fence, save, onDraftChange: observer.update, identifyFrame };
    const view = render(<ScreensBoard {...boardProps} pageAdapter={adapter} />);
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Frame name: First route' }), { key: 'F2' });
    const input = screen.getByRole('textbox', { name: 'Rename frame' });
    fireEvent.change(input, { target: { value: 'My draft' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload the Page.');
    expect(observer.active()).toMatchObject({ dirty: true, saving: false });
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ names: { [frameA]: 'My draft', [frameB]: 'Second route' } }), fence);

    view.rerender(<ScreensBoard {...boardProps} pageAdapter={{ ...adapter,
      document: boardDocument('Remote name'), base: { ...fence, pageVersion: 'v2', baseRevisionId: 2 },
    }} />);
    expect(screen.getByRole('button', { name: 'Frame name: My draft' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(await screen.findByRole('button', { name: 'Frame name: Remote name' })).toBeVisible();
    expect(observer.active()?.dirty).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('flushes viewport changes with the originating Page fence while leaving the other Page alone', async () => {
    const saveA = vi.fn<NonNullable<ScreensBoardPageAdapter['save']>>().mockResolvedValue(afterA);
    const saveB = vi.fn<NonNullable<ScreensBoardPageAdapter['save']>>().mockResolvedValue(afterB);
    const view = render(<ScreensBoard {...boardProps} pageAdapter={{ document: boardDocument('Page A'),
      scopeKey: 'project/page-a/head/screens', base: fence, save: saveA, identifyFrame,
    }} />);
    await screen.findByRole('button', { name: 'Frame name: Page A' });
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    view.rerender(<ScreensBoard {...boardProps} pageAdapter={{ document: boardDocument('Page B'),
      scopeKey: 'project/page-b/head/screens', base: { ...fence, pageId: 'page-b' }, save: saveB, identifyFrame,
    }} />);
    expect(await screen.findByRole('button', { name: 'Frame name: Page B' })).toBeVisible();
    await waitFor(() => expect(saveA).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ viewport: expect.objectContaining({ zoom: expect.any(Number) }) }), fence,
    ));
    expect(saveB).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('keeps a migrated HTML preview on its project asset scope when inlining a nested stylesheet', () => {
  const base = 'http://localhost/api/projects/project/preview/scope/';
  const entryFile = 'screens/index.html';
  const snapshot = {
    entryFile, board: null, flow: null, screens: [{ id: entryFile, file: entryFile }],
    files: {
      [entryFile]: '<link rel="stylesheet" href="../theme/nested/page.css"><img src="../assets/hero.png">',
      'theme/nested/page.css': 'body { background-image: url(../images/texture.png); }',
    },
  };
  const html = renderPageScreen(snapshot, entryFile, entryFile, false, base);
  const preview = new DOMParser().parseFromString(html, 'text/html');
  const documentBase = preview.querySelector('base')?.getAttribute('href') ?? '';
  expect(documentBase).toBe(base + 'screens/');
  expect(new URL(preview.querySelector('img')!.getAttribute('src')!, documentBase).href).toBe(base + 'assets/hero.png');
  const styles = [...preview.querySelectorAll('style')].map(style => style.textContent).join('\n');
  expect(styles).toContain(base + 'theme/images/texture.png');
  expect(renderPageScreen(snapshot, entryFile, entryFile)).not.toContain(base);
});

describe('Page-bound User Flow', () => {
  it('holds a local draft on version conflict and updates to the authoritative flow on Discard', async () => {
    const observer = observeDraft();
    const save = vi.fn<NonNullable<UserFlowPageAdapter['save']>>().mockRejectedValue(new Error('Reload the Page.'));
    const adapter = { document: flow('Initial flow'), scopeKey: 'project/page-a/head/flow',
      base: fence, save, onDraftChange: observer.update, sourceFiles: docs,
    };
    const view = render(<UserFlowWorkspace {...flowProps} pageAdapter={adapter} />);
    await screen.findByText('Initial flow');
    fireEvent.click(screen.getByRole('button', { name: 'Move viewport' }));
    expect(screen.getByRole('button', { name: 'Save flow' })).toBeDisabled();
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Auto-fit viewport' }));
    expect(observer.active()?.dirty).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Move node' }));
    expect(observer.active()?.dirty).toBe(true);
    await act(async () => expect(await observer.active()?.save()).toBe(false));
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload the Page.');
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      steps: [expect.objectContaining({ position: { x: 40, y: 60 } })],
    }), fence);
    view.rerender(<UserFlowWorkspace {...flowProps} pageAdapter={{ ...adapter,
      document: flow('Authoritative flow'), base: { ...fence, pageVersion: 'v2', baseRevisionId: 2 },
    }} />);
    expect(screen.getByText('Initial flow')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(await screen.findByText('Authoritative flow')).toBeVisible();
    expect(observer.active()?.dirty).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reads the embedded historical flow, keeps its viewport read-only and opens its own screen', async () => {
    const observer = observeDraft();
    const openScreen = vi.fn();
    render(<UserFlowWorkspace {...flowProps} openScreen={openScreen} pageAdapter={{
      scopeKey: 'project/page-a/revision-1/flow', document: null, onDraftChange: observer.update,
      sourceFiles: { [file]: docs[file], 'user-flow.json': JSON.stringify(flow('Pinned flow')) },
    }} />);
    expect(await screen.findByText('Pinned flow')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Move viewport' }));
    expect(observer.active()?.dirty).toBe(false);
    expect(screen.queryByRole('button', { name: /regenerate|save flow/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /open prototype/i }));
    expect(openScreen).toHaveBeenCalledExactlyOnceWith(file);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('loads the saved Atlas graph with its original steps, links and positions', async () => {
    const save = vi.fn<NonNullable<UserFlowPageAdapter['save']>>().mockResolvedValue(afterA);
    render(<UserFlowWorkspace {...flowProps} projectId="atlas" pageAdapter={{
      scopeKey: 'atlas/page-a/head/flow', base: fence, save, sourceFiles: docs,
      document: {
        positions: { guide: { x: 200, y: 75 } },
        decisions: [{ id: 'decide', label: 'Choose a trail', position: { x: 80, y: 90 } }],
        links: [{ id: 'next', source: 'guide', target: 'decide', label: 'Continue' }],
      },
    }} />);
    expect(await screen.findByText('Choose a trail')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Move viewport' }));
    expect(screen.getByRole('button', { name: 'Save flow' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Move node' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save flow' }));
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      steps: expect.arrayContaining([expect.objectContaining({ id: 'guide', position: { x: 200, y: 75 } })]),
      branches: [{ id: 'next', source: 'guide', target: 'decide', label: 'Continue' }],
    }), fence));
  });
});
