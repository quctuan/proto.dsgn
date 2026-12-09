// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentInfo } from '@open-design/contracts';
import { defaultWorkbenchModel } from '../../app/_workbench/agent-options';
import { WorkbenchModelPicker } from '../../app/_workbench/workbench-model-picker';

afterEach(cleanup);

describe('Workbench model options', () => {
  it('keeps the selected model and applies Reasoning and Speed independently', () => {
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
      close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
    });
    const onClose = vi.fn();
    const agents: AgentInfo[] = [{
      id: 'codex', bin: 'codex', name: 'Codex', available: true, authStatus: 'ok',
      models: [{
        id: 'gpt-test', label: 'GPT Test', reasoningOptions: [
          { id: 'none', label: 'None' }, { id: 'minimal', label: 'Minimal' }, { id: 'low', label: 'Low' },
          { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }, { id: 'xhigh', label: 'Extra High' },
        ],
        serviceTierOptions: [{ id: 'default', label: 'Standard' }, { id: 'fast', label: 'Fast' }],
      }],
    }];

    function Picker() {
      const trigger = useRef<HTMLButtonElement>(null);
      const [value, setValue] = useState({ ...defaultWorkbenchModel('codex'), modelId: 'gpt-test' });
      return <>
        <button ref={trigger} type="button">Choose model</button>
        <WorkbenchModelPicker id="picker" trigger={trigger} agents={agents} value={value}
          onChange={setValue} onClose={onClose} renderConnection={() => null} />
      </>;
    }

    render(<Picker />);
    const reasoning = screen.getByRole('region', { name: 'Reasoning' });
    const speed = screen.getByRole('region', { name: 'Speed' });
    expect(within(reasoning).getByText('GPT Test')).toBeVisible();
    expect(within(reasoning).getByRole('button', { name: 'Default' })).toHaveAttribute('aria-pressed', 'true');
    const extraHigh = within(reasoning).getByRole('button', { name: 'Extra High' });
    fireEvent.click(extraHigh);
    fireEvent.click(within(speed).getByRole('button', { name: 'Fast' }));
    expect(extraHigh).toHaveAttribute('aria-pressed', 'true');
    expect(within(speed).getByRole('button', { name: 'Fast' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('option', { name: /GPT Test/ })).toHaveAttribute('aria-selected', 'true');
    expect(onClose).not.toHaveBeenCalled();
  });
});
