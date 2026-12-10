// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  WorkbenchPageSwitcher,
  type WorkbenchPageSwitcherProps,
} from '../../app/_workbench/workbench-page-switcher';

const draft = { pageId: 'draft', name: 'Draft', position: 0, archivedAt: null };
const checkout = { pageId: 'checkout', name: 'Checkout', position: 1, archivedAt: null };
const onboarding = { pageId: 'onboarding', name: 'Onboarding', position: 2, archivedAt: null };
const archived = { pageId: 'archived', name: 'Checkout', position: 3, archivedAt: '2026-12-09T00:00:00Z' };

function setup(overrides: Partial<WorkbenchPageSwitcherProps> = {}) {
  let props: WorkbenchPageSwitcherProps = {
    pages: [onboarding, checkout, draft],
    activePageId: draft.pageId,
    canManage: true,
    onSelect: vi.fn(),
    onCreate: vi.fn(async () => {}),
    onRename: vi.fn(async () => {}),
    onReorder: vi.fn(async () => {}),
    onArchive: vi.fn(async () => {}),
    onRestore: vi.fn(async () => {}),
    ...overrides,
  };
  const view = render(<WorkbenchPageSwitcher {...props} />);
  const trigger = screen.getByRole('button', { name: props.pages.find(page => page.pageId === props.activePageId)?.name ?? 'Pages' });
  return {
    trigger,
    open: () => {
      fireEvent.click(trigger);
      return screen.getByRole('dialog', { name: 'Pages' });
    },
    update: (updated: Partial<WorkbenchPageSwitcherProps>) => {
      props = { ...props, ...updated };
      view.rerender(<WorkbenchPageSwitcher {...props} />);
    },
    callbacks: props,
  };
}

function actionMenu(name: string) {
  const button = screen.getByRole('button', { name: 'Actions for ' + name });
  fireEvent.pointerDown(button, { button: 0, ctrlKey: false });
  return screen.getByRole('menu');
}

function activeRows() {
  return within(screen.getByRole('list', { name: 'Active Pages' })).getAllByRole('listitem');
}

afterEach(cleanup);

describe('WorkbenchPageSwitcher', () => {
  it('sorts the controlled list, marks the active Page and restores trigger focus on selection and Escape', () => {
    const { callbacks, trigger, open, update } = setup();
    const panel = open();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveFocus();
    expect(activeRows().map(row => row.textContent)).toEqual(['Draft', 'Checkout', 'Onboarding']);
    expect(within(panel).getByRole('button', { name: 'Draft' })).toHaveAttribute('aria-current', 'page');

    fireEvent.click(within(panel).getByRole('button', { name: 'Checkout' }));
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith('checkout');
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAccessibleName('Draft');
    update({ activePageId: checkout.pageId });
    expect(trigger).toHaveAccessibleName('Checkout');
    fireEvent.keyDown(open(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('keeps long names accessible and permits read-only selection', () => {
    const longName = 'Thanh toán ' + 'LongNameWithoutSpaces'.repeat(12);
    const { callbacks, trigger, open } = setup({ pages: [{ ...draft, name: longName }, checkout, archived], canManage: false });
    expect(trigger).toHaveAccessibleName(longName);
    const panel = within(open());
    expect(panel.getByRole('button', { name: longName })).toHaveTextContent(longName);
    expect(panel.queryByRole('button', { name: 'New' })).toBeNull();
    expect(panel.queryByRole('button', { name: /Actions for/ })).toBeNull();
    fireEvent.click(panel.getByText('Archived Pages'));
    expect(panel.queryByRole('button', { name: /Restore/ })).toBeNull();
    fireEvent.click(panel.getByRole('button', { name: 'Checkout' }));
    expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith('checkout');
  });

  it('shows loading, read failure with retry, and empty states', () => {
    const { open, update } = setup({ pages: [], activePageId: null, loadState: { status: 'loading' } });
    const panel = within(open());
    expect(panel.getByText('Loading Pages…')).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'New' })).toHaveAttribute('aria-disabled', 'true');
    const onRetry = vi.fn();
    update({ loadState: { status: 'error', message: 'Pages could not be loaded.', onRetry } });
    expect(panel.getByRole('alert')).toHaveTextContent('Pages could not be loaded.');
    fireEvent.click(panel.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
    update({ loadState: undefined });
    expect(panel.getByText('No active Pages.')).toBeInTheDocument();
  });

  it('validates create, preserves a failed draft and lets the caller keep composer focus', async () => {
    const onCreate = vi.fn<WorkbenchPageSwitcherProps['onCreate']>()
      .mockRejectedValueOnce(new Error('Connection lost. Try again.'));
    const { callbacks, open } = setup({ onCreate });
    const panel = within(open());
    fireEvent.click(panel.getByRole('button', { name: 'New' }));
    const name = panel.getByRole('textbox', { name: 'Page name' });
    const save = panel.getByRole('button', { name: 'Create Page' });
    expect(name).toHaveFocus();
    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.click(save);
    expect(name).toHaveAccessibleDescription('Enter a Page name.');
    fireEvent.change(name, { target: { value: ' dRaFT ' } });
    fireEvent.click(save);
    expect(name).toHaveAccessibleDescription('This name is already in use. Choose another name.');
    expect(onCreate).not.toHaveBeenCalled();

    fireEvent.change(name, { target: { value: '  Thanh toán  ' } });
    fireEvent.click(save);
    expect(await panel.findByText('Connection lost. Try again.')).toBeVisible();
    expect(name).toHaveValue('  Thanh toán  ');
    expect(onCreate).toHaveBeenNthCalledWith(1, 'Thanh toán');

    const composer = document.createElement('button');
    document.body.append(composer);
    try {
      let finish!: () => void;
      onCreate.mockImplementationOnce(() => new Promise<void>(resolve => {
        finish = () => { composer.focus(); resolve(); };
      }));
      fireEvent.click(save);
      fireEvent.click(save);
      expect(onCreate).toHaveBeenCalledTimes(2);
      expect(name).toHaveAttribute('readonly');
      await act(async () => finish());
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(composer).toHaveFocus();
      expect(callbacks.onSelect).not.toHaveBeenCalled();
    } finally {
      composer.remove();
    }
  });

  it('renames by stable ID, updates from controlled props and restores focus to the row actions', async () => {
    const { open, update, callbacks, trigger } = setup();
    open();
    fireEvent.click(within(actionMenu('Draft')).getByRole('menuitem', { name: 'Rename' }));
    const input = screen.getByRole('textbox', { name: 'Page name' });
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Draft');
    fireEvent.change(input, { target: { value: '  Sketch  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename Page' }));
    await waitFor(() => expect(input).not.toBeInTheDocument());
    expect(callbacks.onRename).toHaveBeenCalledExactlyOnceWith('draft', 'Sketch');
    expect(trigger).toHaveAccessibleName('Draft');
    update({ pages: [{ ...draft, name: 'Sketch' }, checkout, onboarding] });
    expect(trigger).toHaveAccessibleName('Sketch');
    expect(screen.getByRole('button', { name: 'Actions for Sketch' })).toHaveFocus();
  });

  it('supports keyboard reordering, preserves saved order on failure and retries', async () => {
    const onReorder = vi.fn<WorkbenchPageSwitcherProps['onReorder']>()
      .mockRejectedValueOnce(new Error('Pages changed. Try again.'))
      .mockResolvedValueOnce(undefined);
    const { open, update, trigger } = setup({ onReorder });
    open();
    const actions = screen.getByRole('button', { name: 'Actions for Checkout' });
    actions.focus();
    fireEvent.keyDown(actions, { key: 'ArrowDown' });
    const menu = within(screen.getByRole('menu'));
    const rename = menu.getByRole('menuitem', { name: 'Rename' });
    await waitFor(() => expect(rename).toHaveFocus());
    fireEvent.keyDown(rename, { key: 'ArrowDown' });
    const moveUp = menu.getByRole('menuitem', { name: 'Move up' });
    await waitFor(() => expect(moveUp).toHaveFocus());
    fireEvent.keyDown(moveUp, { key: 'Enter' });
    expect(await screen.findByText('Pages changed. Try again.')).toBeVisible();
    expect(onReorder).toHaveBeenNthCalledWith(1, ['checkout', 'draft', 'onboarding']);
    expect(activeRows().map(row => within(row).getAllByRole('button')[0]?.textContent)).toEqual(['Draft', 'Checkout', 'Onboarding']);
    await waitFor(() => expect(actions).toHaveFocus());

    fireEvent.click(within(actionMenu('Checkout')).getByRole('menuitem', { name: 'Move up' }));
    expect(await screen.findByText('Checkout moved to position 1 of 3.')).toBeInTheDocument();
    update({ pages: [{ ...checkout, position: 0 }, { ...draft, position: 1 }, onboarding] });
    expect(activeRows().map(row => row.textContent)).toEqual(['Checkout', 'Draft', 'Onboarding']);
    expect(trigger).toHaveAccessibleName('Draft');
  });

  it('drops a grip above or below a row and sends only the active IDs', async () => {
    const { open, callbacks } = setup({ pages: [draft, onboarding, archived, checkout] });
    open();
    const [first, second, last] = activeRows();
    const dataTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() };
    function drag(source: HTMLElement, target: HTMLElement, y: number) {
      const grip = source.querySelector('[draggable="true"]')!;
      vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 300, 40));
      fireEvent.dragStart(grip, { dataTransfer });
      for (const type of ['dragOver', 'drop'] as const) {
        const event = createEvent[type](target, { dataTransfer });
        Object.defineProperty(event, 'clientY', { value: y });
        fireEvent(target, event);
      }
    }

    drag(first!, last!, 135);
    expect(callbacks.onReorder).toHaveBeenNthCalledWith(1, ['checkout', 'onboarding', 'draft']);
    await screen.findByText('Draft moved to position 3 of 3.');
    drag(last!, second!, 105);
    expect(callbacks.onReorder).toHaveBeenNthCalledWith(2, ['draft', 'onboarding', 'checkout']);
    await screen.findByText('Onboarding moved to position 2 of 3.');
  });

  it('confirms archive, preserves the dialog on failure, and protects the last active Page', async () => {
    const onArchive = vi.fn<WorkbenchPageSwitcherProps['onArchive']>()
      .mockRejectedValueOnce(new Error('Could not save. Try again.'))
      .mockResolvedValueOnce(undefined);
    const { open, update, trigger } = setup({ onArchive });
    const panel = open();
    const confirm = () => {
      fireEvent.click(within(actionMenu('Draft')).getByRole('menuitem', { name: 'Archive' }));
      return screen.getByRole('alertdialog', { name: 'Archive Page?' });
    };
    expect(within(confirm()).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(onArchive).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Actions for Draft' })).toHaveFocus();

    const dialog = confirm();
    const save = within(dialog).getByRole('button', { name: 'Archive Page' });
    fireEvent.click(save);
    expect(await within(dialog).findByText('Could not save. Try again.')).toBeVisible();
    fireEvent.click(save);
    update({ pages: [{ ...draft, archivedAt: archived.archivedAt }, checkout, onboarding], activePageId: checkout.pageId });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(onArchive).toHaveBeenCalledTimes(2);
    expect(onArchive).toHaveBeenLastCalledWith('draft');
    expect(panel).toHaveFocus();
    expect(trigger).toHaveAccessibleName('Checkout');
    update({ pages: [checkout] });
    expect(within(actionMenu('Checkout')).getByRole('menuitem', { name: /Archive/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it.each([true, false])('restores with a replacement name when a conflict is detected locally (%s)', async local => {
    const onRestore = vi.fn<WorkbenchPageSwitcherProps['onRestore']>()
      .mockRejectedValueOnce(new Error('This name was just taken. Choose another name.'))
      .mockResolvedValue(undefined);
    if (local) onRestore.mockReset().mockResolvedValue(undefined);
    const { open, update } = setup({ pages: local ? [draft, checkout, archived] : [draft, archived], onRestore });
    const panel = open();
    fireEvent.click(within(panel).getByText('Archived Pages'));
    fireEvent.click(within(panel).getByRole('button', { name: 'Restore Checkout' }));
    const input = await within(panel).findByRole('textbox', { name: 'Page name' });
    expect(input).toHaveFocus();
    expect(input).toHaveAccessibleDescription(local ? 'This name is already in use. Choose another name.' : 'This name was just taken. Choose another name.');
    expect(input).toHaveValue('Checkout');
    if (local) expect(onRestore).not.toHaveBeenCalled();
    else expect(onRestore).toHaveBeenNthCalledWith(1, 'archived');
    fireEvent.change(input, { target: { value: ' Previous checkout  ' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Restore Page' }));
    update({ pages: [draft, checkout, { ...archived, name: 'Previous checkout', archivedAt: null }] });
    await waitFor(() => expect(input).not.toBeInTheDocument());
    expect(onRestore).toHaveBeenLastCalledWith('archived', 'Previous checkout');
    expect(panel).toHaveFocus();
  });
});
