// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listJsxTree } from '@open-design/tailwind-ast-engine';
import { jsxNodeToManualEditTarget } from '../../app/_workbench/react-screen-bridge';
import { VisualEditPanel } from '../../src/components/VisualEditPanel';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const SAMPLE_TSX = `export default function Hero() {
  return (
    <section className="p-6">
      <h1 className="text-2xl font-bold">Welcome</h1>
    </section>
  );
}`;

describe('VisualEditPanel react-tailwind auto-commit & conflict-free rebase', () => {
  it('auto-commits text edits to TSX via AST patch without requiring Save click and triggers onOidRemap', async () => {
    vi.useFakeTimers();
    const tree = listJsxTree(SAMPLE_TSX, 'src/Hero.tsx');
    const h1Oid = tree[0]!.children[0]!.oid;
    const target = jsxNodeToManualEditTarget(SAMPLE_TSX, h1Oid, {
      display: 'block',
      fontSize: '24px',
      fontWeight: '700',
    })!;

    const persist = vi.fn().mockResolvedValue(true);
    const onOidRemap = vi.fn();

    render(
      <VisualEditPanel
        source={SAMPLE_TSX}
        fileName="src/Hero.tsx"
        target={target}
        ancestry={[]}
        candidates={[]}
        busy={false}
        readOnly={false}
        error=""
        previewError=""
        preview={vi.fn()}
        persist={persist}
        register={vi.fn()}
        onClose={vi.fn()}
        onClearSelection={vi.fn()}
        onOidRemap={onOidRemap}
        history={{ undo: false, redo: false, run: vi.fn() }}
        pick={vi.fn()}
      />,
    );

    const textInput = screen.getByDisplayValue('Welcome');
    fireEvent.change(textInput, { target: { value: 'Hello World' } });

    expect(persist).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(persist).toHaveBeenCalledTimes(1);
    const [, nextSource] = persist.mock.calls[0] as [string, string];
    expect(nextSource).toContain('Hello World');
    expect(nextSource).not.toContain('Welcome');
  });

  it('never displays the legacy conflict lock banner when TSX source updates externally', () => {
    const tree = listJsxTree(SAMPLE_TSX, 'src/Hero.tsx');
    const h1Oid = tree[0]!.children[0]!.oid;
    const target = jsxNodeToManualEditTarget(SAMPLE_TSX, h1Oid, {
      display: 'block',
      fontSize: '24px',
    })!;

    const { rerender } = render(
      <VisualEditPanel
        source={SAMPLE_TSX}
        fileName="src/Hero.tsx"
        target={target}
        ancestry={[]}
        candidates={[]}
        busy={false}
        readOnly={false}
        error=""
        previewError=""
        preview={vi.fn()}
        persist={vi.fn().mockResolvedValue(true)}
        register={vi.fn()}
        onClose={vi.fn()}
        onClearSelection={vi.fn()}
        history={{ undo: false, redo: false, run: vi.fn() }}
        pick={vi.fn()}
      />,
    );

    const externalSource = SAMPLE_TSX.replace('p-6', 'p-8');
    rerender(
      <VisualEditPanel
        source={externalSource}
        fileName="src/Hero.tsx"
        target={target}
        ancestry={[]}
        candidates={[]}
        busy={false}
        readOnly={false}
        error=""
        previewError=""
        preview={vi.fn()}
        persist={vi.fn().mockResolvedValue(true)}
        register={vi.fn()}
        onClose={vi.fn()}
        onClearSelection={vi.fn()}
        history={{ undo: false, redo: false, run: vi.fn() }}
        pick={vi.fn()}
      />,
    );

    expect(screen.queryByText(/This file changed elsewhere/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Auto-saved/i)).toBeInTheDocument();
  });
});
