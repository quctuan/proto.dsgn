// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AgentMessageActions,
  formatChatTimestamp,
  InlineUserMessageEditor,
  UserMessageActions,
} from '../../app/_workbench/chat-message-actions';

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

afterEach(() => cleanup());

describe('formatChatTimestamp', () => {
  it('formats same-day timestamps as time only, within a week with weekday, and omits invalid values', () => {
    const now = new Date(2026, 11, 15, 14, 5).getTime(); // Tue Dec 15 2026 2:05 PM
    const sameDay = new Date(2026, 11, 15, 13, 59).getTime();
    const yesterday = new Date(2026, 11, 14, 17, 32).getTime();
    const older = new Date(2026, 11, 1, 9, 15).getTime();

    expect(formatChatTimestamp(sameDay, now)).toMatch(/1:59\s*PM/i);
    expect(formatChatTimestamp(yesterday, now)).toMatch(/Monday\s+5:32\s*PM/i);
    expect(formatChatTimestamp(older, now)).toMatch(/Dec\s+1,\s*9:15\s*AM/i);
    expect(formatChatTimestamp(undefined, now)).toBe('');
    expect(formatChatTimestamp(0, now)).toBe('');
  });
});

describe('UserMessageActions & AgentMessageActions', () => {
  it('renders timestamp, copy, and edit for user messages and handles clipboard copy', async () => {
    const onEdit = vi.fn();
    const ts = Date.now();
    render(
      <UserMessageActions
        text="Vẽ màn hình mua gói cước My VNPT"
        timestamp={ts}
        canEdit
        onEdit={onEdit}
      />,
    );

    const toolbar = screen.getByRole('toolbar', { name: 'Message actions' });
    expect(toolbar.querySelector('time')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Copy message' }));
    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Vẽ màn hình mua gói cước My VNPT'),
    );
    expect(screen.getByRole('button', { name: 'Copied message' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit message' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('renders copy, reply, and timestamp for agent messages in order', async () => {
    const onReply = vi.fn();
    const ts = Date.now();
    render(
      <AgentMessageActions
        text="Đã tạo đủ 3 màn hình."
        timestamp={ts}
        canReply
        onReply={onReply}
      />,
    );

    const toolbar = screen.getByRole('toolbar', { name: 'Agent message actions' });
    const children = Array.from(toolbar.children);
    expect(children[0]).toHaveAttribute('aria-label', 'Copy response');
    expect(children[1]).toHaveAttribute('aria-label', 'Reply to message');
    expect(children[2]?.tagName).toBe('TIME');

    fireEvent.click(screen.getByRole('button', { name: 'Copy response' }));
    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Đã tạo đủ 3 màn hình.'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reply to message' }));
    expect(onReply).toHaveBeenCalledTimes(1);
  });
});

describe('InlineUserMessageEditor', () => {
  it('submits edited text on Enter and cancels on Escape', () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    render(
      <InlineUserMessageEditor
        initialValue="Original prompt"
        busy={false}
        onCancel={onCancel}
        onSave={onSave}
      />,
    );

    const input = screen.getByRole('textbox', { name: 'Edit message' });
    fireEvent.change(input, { target: { value: 'Updated prompt' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSave).toHaveBeenCalledWith('Updated prompt');

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
