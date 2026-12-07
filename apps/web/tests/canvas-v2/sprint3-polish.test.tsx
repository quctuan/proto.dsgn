// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatElementScopedPrompt,
  type AgentStreamEvent,
  type ElementContextPayload,
} from '@open-design/contracts';
import { LocalCLIDriver } from '../../src/runtime/agent-execution-adapter';
import { useAtomicFileHistory } from '../../src/canvas-v2/useAtomicFileHistory';
import { RadialColorPicker } from '../../src/components/RadialColorPicker';
import { VisualEditPanel } from '../../src/components/VisualEditPanel';
import type { ManualEditTarget } from '../../src/edit-mode/types';

afterEach(() => {
  cleanup();
});

const SAMPLE_CTX: ElementContextPayload = {
  filePath: 'src/App.tsx',
  oid: 'src/App.tsx:120:180',
  tagName: 'button',
  cssSelector: 'main > section > button',
  tailwindClasses: ['px-4', 'py-2', 'bg-blue-600'],
  textPreview: 'Get Started',
  boundingBox: { x: 120, y: 240, width: 140, height: 42 },
};

describe('Sprint 3 — AgentExecutionAdapter & LocalCLIDriver', () => {
  it('formats structured ElementContextPayload into an element-scoped prompt', () => {
    const prompt = formatElementScopedPrompt(
      'Make it pill shaped with a subtle shadow',
      SAMPLE_CTX,
    );
    expect(prompt).toContain('Element-Scoped Visual Edit');
    expect(prompt).toContain('src/App.tsx');
    expect(prompt).toContain('src/App.tsx:120:180');
    expect(prompt).toContain('px-4 py-2 bg-blue-600');
    expect(prompt).toContain('Make it pill shaped with a subtle shadow');
  });

  it('streams started and completed events through LocalCLIDriver', async () => {
    const events: AgentStreamEvent[] = [];
    const dispatchPrompt = vi.fn(async (formatted: string) => {
      expect(formatted).toContain('src/App.tsx:120:180');
      expect(formatted).toContain('Make it pill shaped');
    });

    const driver = new LocalCLIDriver({ dispatchPrompt }, 'codex');
    for await (const event of driver.runEditTask({
      projectId: 'proj-1',
      prompt: 'Make it pill shaped',
      selectedElement: SAMPLE_CTX,
    })) {
      events.push(event);
    }

    expect(dispatchPrompt).toHaveBeenCalledTimes(1);
    expect(events.map((e) => e.type)).toEqual(['started', 'completed']);
    expect(events[0]!.type === 'started' ? events[0]!.mode : '').toBe('local-cli');
  });
});

describe('Sprint 3 — Unified Atomic Undo/Redo (useAtomicFileHistory)', () => {
  it('supports atomic multi-step undo/redo, clears redo on new edit, and isolates per-file stacks', async () => {
    let current = 'v0';
    const apply = vi.fn(async (_base: string, target: string) => {
      current = target;
      return true;
    });

    const { result, rerender } = renderHook(({ fileKey }) => useAtomicFileHistory(fileKey), {
      initialProps: { fileKey: 'src/App.tsx' },
    });

    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);

    act(() => {
      result.current.record('src/App.tsx', 'v0', 'v1');
      current = 'v1';
      result.current.record('src/App.tsx', 'v1', 'v2');
      current = 'v2';
    });

    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);

    // Undo v2 -> v1
    await act(async () => {
      await result.current.run('src/App.tsx', current, apply, false);
    });
    expect(current).toBe('v1');
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(true);

    // Switching to another file has an independent empty history
    rerender({ fileKey: 'src/Card.tsx' });
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);

    // Switching back restores src/App.tsx history
    rerender({ fileKey: 'src/App.tsx' });
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(true);

    // Redo v1 -> v2
    await act(async () => {
      await result.current.run('src/App.tsx', current, apply, true);
    });
    expect(current).toBe('v2');
    expect(result.current.canRedo).toBe(false);
  });
});

describe('Sprint 3 — RadialColorPicker Design System Tokens & Tailwind Swatches', () => {
  it('renders @theme Design System tokens and Tailwind quick palette swatches', () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const onChange = vi.fn();

    render(
      <RadialColorPicker
        value="#2563eb"
        anchorEl={anchor}
        label="Background fill"
        tokens={[
          { name: 'primary', previewColor: '#2563eb', value: '#2563eb' },
          { name: 'brand-accent', previewColor: '#0f766e', value: '#0f766e' },
        ]}
        onChange={onChange}
        onClose={vi.fn()}
      />,
    );

    // Defaults to Tokens tab when tokens are provided
    expect(screen.getByTestId('radial-token-swatches')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Token brand-accent' }));
    expect(onChange).toHaveBeenLastCalledWith('#0f766e');

    // Switch to Tailwind palette tab
    fireEvent.click(screen.getByRole('tab', { name: 'Tailwind' }));
    expect(screen.getByTestId('radial-tailwind-swatches')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tailwind emerald-600' }));
    expect(onChange).toHaveBeenLastCalledWith('#059669');

    anchor.remove();
  });
});

describe('Sprint 3 — VisualEditPanel Cmd+K, Flex Wrap, 4-side Margin/Stroke & Polished Footer CTAs', () => {
  const htmlSource = `<!doctype html><html><body><div data-od-id="hero" id="hero" style="display:flex;border:1px solid #333;">Hello</div></body></html>`;

  const htmlTarget: ManualEditTarget = {
    id: 'hero',
    kind: 'container',
    label: 'div#hero',
    tagName: 'div',
    className: '',
    text: 'Hello',
    rect: { x: 10, y: 20, width: 320, height: 120 },
    fields: { text: 'Hello' },
    attributes: { id: 'hero', style: 'display:flex;border:1px solid #333;' },
    styles: {
      display: 'flex',
      position: 'static',
      fontFamily: 'Inter',
      fontSize: '16px',
      fontWeight: '400',
      color: '#111111',
      textAlign: 'left',
      lineHeight: '24px',
      letterSpacing: '0px',
      width: '320px',
      height: '120px',
      minHeight: '0px',
      gap: '8px',
      flexDirection: 'row',
      justifyContent: 'flex-start',
      alignItems: 'center',
      backgroundColor: '#ffffff',
      opacity: '1',
      padding: '16px',
      paddingTop: '16px',
      paddingRight: '16px',
      paddingBottom: '16px',
      paddingLeft: '16px',
      margin: '0px',
      marginTop: '0px',
      marginRight: '0px',
      marginBottom: '0px',
      marginLeft: '0px',
      border: '1px solid #333333',
      borderTopWidth: '1px',
      borderRightWidth: '1px',
      borderBottomWidth: '1px',
      borderLeftWidth: '1px',
      borderStyle: 'solid',
      borderColor: '#333333',
      borderRadius: '8px',
      transform: 'none',
    },
    isLayoutContainer: true,
    outerHtml: '<div id="hero" style="display:flex;border:1px solid #333;">Hello</div>',
  };

  it('opens Element-Scoped AI prompt on Cmd+K and exposes flex-wrap, 4-side margin/stroke, and highlighted Compare/Review CTAs', () => {
    const openAI = vi.fn();
    render(
      <VisualEditPanel
        source={htmlSource}
        fileName="index.html"
        target={htmlTarget}
        ancestry={[]}
        candidates={[]}
        busy={false}
        readOnly={false}
        error={null}
        previewError=""
        preview={vi.fn()}
        persist={vi.fn(async () => true)}
        pick={vi.fn()}
        onClose={vi.fn()}
        register={vi.fn()}
        openAI={openAI}
        history={{ undo: true, redo: false, run: vi.fn() }}
        onClearSelection={vi.fn()}
      />,
    );

    // Cmd+K toggles Element-Scoped AI prompt bar
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const promptInput = screen.getByLabelText('Ask AI to edit div');
    expect(promptInput).toBeInTheDocument();
    fireEvent.change(promptInput, { target: { value: 'Add subtle glass blur' } });
    fireEvent.submit(promptInput.closest('form')!);
    expect(openAI).toHaveBeenCalledTimes(1);
    expect(openAI.mock.calls[0]![0]).toContain('Element-Scoped Visual Edit');
    expect(openAI.mock.calls[0]![0]).toContain('Add subtle glass blur');

    // Flex wrap toggle creates a dirty edit and surfaces highlighted Review & Compare buttons
    const wrapBtn = screen.getByRole('button', { name: 'Flex wrap' });
    expect(wrapBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(wrapBtn);
    expect(wrapBtn).toHaveAttribute('aria-pressed', 'true');

    const reviewBtn = screen.getByRole('button', { name: /1 change · Review/i });
    expect(reviewBtn).toBeInTheDocument();
    const compareBtn = screen.getByRole('button', { name: 'Compare' });
    expect(compareBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(compareBtn);
    expect(screen.getByRole('button', { name: 'Show draft' })).toHaveAttribute('aria-pressed', 'true');

    // 4-side Margin & Stroke width expand toggles
    fireEvent.click(screen.getByRole('button', { name: 'Toggle margin controls' }));
    fireEvent.click(screen.getByRole('button', { name: 'Individual margin sides' }));
    expect(screen.getByLabelText('Margin top')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Individual stroke widths' }));
    expect(screen.getByLabelText('Border top')).toBeInTheDocument();
  });
});
