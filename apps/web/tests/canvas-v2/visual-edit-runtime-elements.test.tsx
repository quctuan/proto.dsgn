// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workbenchTarget } from '../../app/_workbench/visual-selection';
import { VisualEditPanel } from '../../src/components/VisualEditPanel';

const RUNTIME_SOURCE = `<!doctype html>
<html>
  <head><title>Packages</title></head>
  <body>
    <div id="app"></div>
    <script>
      document.getElementById('app').innerHTML =
        '<main><nav><button type="button" style="background-color: rgb(48, 121, 255); color: #ffffff">Đăng ký</button></nav></main>';
    </script>
  </body>
</html>`;

beforeEach(() => {
  Element.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, bottom: 38, right: 79, width: 79, height: 38, toJSON: () => ({}) }) as DOMRect;
});
afterEach(() => cleanup());

function renderPanel(source: string, target: Parameters<typeof VisualEditPanel>[0]['target']) {
  const persist = vi.fn().mockResolvedValue(true);
  const preview = vi.fn();
  render(
    <VisualEditPanel
      source={source}
      fileName="index.html"
      target={target}
      ancestry={[]}
      candidates={[]}
      busy={false}
      readOnly={false}
      error=""
      previewError=""
      preview={preview}
      persist={persist}
      register={vi.fn()}
      onClose={vi.fn()}
      onClearSelection={vi.fn()}
      onOidRemap={vi.fn()}
      history={{ undo: false, redo: false, run: vi.fn() }}
      pick={vi.fn()}
    />,
  );
  return { persist, preview };
}

describe('VisualEditPanel on a JS-rendered HTML page', () => {
  it('stays editable for runtime-rendered elements and persists color edits as runtime overrides', async () => {
    const dom = new JSDOM(RUNTIME_SOURCE, { runScripts: 'dangerously', url: 'https://preview.test/' });
    const button = dom.window.document.querySelector('button')!;
    const target = workbenchTarget(button);
    expect(target.id).toMatch(/^runtime-path-/);
    expect(button.getAttribute('data-od-id')).toBe(target.id);

    const { persist } = renderPanel(RUNTIME_SOURCE, target);

    // The whole page must not be locked behind the no-source banner.
    expect(screen.queryByText(/no unique HTML source/)).not.toBeInTheDocument();

    const bgInput = screen.getByLabelText('Background fill');
    expect(bgInput).not.toBeDisabled();
    fireEvent.change(bgInput, { target: { value: '#FF5040' } });

    const saveBtn = screen.getByRole('button', { name: 'Save' });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1));

    const savedSource = persist.mock.calls[0]![1] as string;
    expect(savedSource).toContain(`[data-od-id="${target.id}"]`);
    expect(savedSource).toContain('background-color: #FF5040 !important');

    const reloaded = new JSDOM(savedSource, { runScripts: 'dangerously', url: 'https://preview.test/' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const reloadedButton = reloaded.window.document.querySelector('button');
    expect(reloadedButton?.getAttribute('data-od-id')).toBe(target.id);
    expect(reloaded.window.getComputedStyle(reloadedButton!).backgroundColor).toBe('rgb(255, 80, 64)');
    dom.window.close();
    reloaded.window.close();
  });
});
