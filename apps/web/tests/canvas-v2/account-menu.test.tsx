// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountMenu } from '../../app/_workbench/account-menu';

afterEach(() => {
  cleanup();
});

describe('AccountMenu', () => {
  it('opens dropdown with user info, active AI account, Home when homeHref is provided, and Log out', () => {
    const onOpenAiAccounts = vi.fn();
    const onSignOut = vi.fn();

    render(
      <AccountMenu
        userId="user-1"
        userEmail="design@proto.dsgn"
        userName="Tuấn Vương"
        activeAgentId="codex"
        activeAgentReady={true}
        homeHref="/?view=files"
        onOpenAiAccounts={onOpenAiAccounts}
        onSignOut={onSignOut}
      />,
    );

    const trigger = screen.getByRole('button', { name: /Account menu/i });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByText('Tuấn Vương')).toBeInTheDocument();
    expect(screen.getByText('design@proto.dsgn')).toBeInTheDocument();

    const aiItem = screen.getByRole('menuitem', { name: /Codex/i });
    expect(aiItem).toHaveTextContent('Change');
    fireEvent.click(aiItem);
    expect(onOpenAiAccounts).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const homeLink = screen.getByRole('menuitem', { name: 'Home' });
    expect(homeLink).toHaveAttribute('href', '/?view=files');

    const logoutBtn = screen.getByRole('menuitem', { name: 'Log out' });
    fireEvent.click(logoutBtn);
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('shows Update Proto inside the dropdown when showProtoUpdate is set and an update is available', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        supported: true,
        state: 'idle',
        currentCommit: 'aaaaaaa1111',
        remoteCommit: 'bbbbbbb2222',
        updateAvailable: true,
      }),
    })));
    try {
      render(<AccountMenu userName="Local" onOpenAiAccounts={vi.fn()} showProtoUpdate />);
      // Trigger carries the update dot before the menu is even opened.
      expect(await screen.findByLabelText('Proto update available')).toBeInTheDocument();

      const trigger = screen.getByRole('button', { name: /Account menu/i });
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
      expect(screen.getByRole('menuitem', { name: /Update Proto/i })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /Codex/i })).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('omits Home when homeHref is not provided, supports arrow navigation and returns focus on Escape', async () => {
    render(<AccountMenu userEmail="quoc.tuan@gmail.com" onOpenAiAccounts={vi.fn()} onSignOut={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: /Account menu/i });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const menu = screen.getByRole('menu');
    expect(screen.getByText('Quoc Tuan')).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Home' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(menu);

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /Codex/i }));

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
