// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceLayerTree, type VisualLayerNode } from '../../src/components/WorkspaceLayerTree';
import { applyManualEditPatch } from '../../src/edit-mode/source-patches';

afterEach(() => {
  cleanup();
});

const SAMPLE_TREE: VisualLayerNode[] = [
  {
    id: 'root-main',
    tagName: 'main',
    label: 'main',
    isContainer: true,
    children: [
      { id: 'card-1', tagName: 'article', label: 'article "Revenue"', isContainer: false, children: [] },
      { id: 'card-2', tagName: 'article', label: 'article "Signups"', isContainer: false, children: [] },
      { id: 'card-3', tagName: 'article', label: 'article "Retention"', isContainer: false, children: [] },
    ],
  },
];

describe('WorkspaceLayerTree & HTML reorder-element patch', () => {
  it('renders nested tree, filters layers, and triggers select, hover, reorder, visibility, and delete', () => {
    const onSelect = vi.fn();
    const onHover = vi.fn();
    const onReorder = vi.fn();
    const onToggleVisibility = vi.fn();
    const onDelete = vi.fn();

    render(
      <WorkspaceLayerTree
        tree={SAMPLE_TREE}
        selectedId="card-2"
        onSelect={onSelect}
        onHover={onHover}
        onReorder={onReorder}
        onToggleVisibility={onToggleVisibility}
        onDelete={onDelete}
      />,
    );

    const card2Btn = screen.getByRole('button', { name: /Signups/i });
    expect(card2Btn).toHaveAttribute('aria-current', 'true');

    fireEvent.click(screen.getByRole('button', { name: /Revenue/i }));
    expect(onSelect).toHaveBeenCalledWith('card-1');

    const moveUpButtons = screen.getAllByRole('button', { name: 'Move article up' });
    fireEvent.click(moveUpButtons[1]!);
    expect(onReorder).toHaveBeenCalledWith('card-2', 'up');

    const hideButtons = screen.getAllByRole('button', { name: 'Hide article' });
    fireEvent.click(hideButtons[1]!);
    expect(onToggleVisibility).toHaveBeenCalledWith('card-2', true);

    const deleteButtons = screen.getAllByRole('button', { name: 'Delete article' });
    fireEvent.click(deleteButtons[1]!);
    expect(onDelete).toHaveBeenCalledWith('card-2');

    // Filter search
    fireEvent.change(screen.getByLabelText('Filter layers'), { target: { value: 'Retention' } });
    expect(screen.getByRole('button', { name: /Retention/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Revenue/i })).not.toBeInTheDocument();
  });

  it('reorders sibling HTML elements cleanly via reorder-element patch', () => {
    const html = `<!doctype html><html><body><section><div data-od-id="a">First</div><div data-od-id="b">Second</div><div data-od-id="c">Third</div></section></body></html>`;
    const up = applyManualEditPatch(html, { id: 'c', kind: 'reorder-element', direction: 'up' });
    expect(up.ok).toBe(true);
    expect(up.source.indexOf('Third')).toBeLessThan(up.source.indexOf('Second'));

    const down = applyManualEditPatch(html, { id: 'a', kind: 'reorder-element', direction: 'down' });
    expect(down.ok).toBe(true);
    expect(down.source.indexOf('Second')).toBeLessThan(down.source.indexOf('First'));
  });
});
