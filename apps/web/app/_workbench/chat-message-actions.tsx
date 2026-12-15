'use client';

import { ArrowBendUpLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowBendUpLeft';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { CopyIcon } from '@phosphor-icons/react/dist/ssr/Copy';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { useEffect, useRef, useState } from 'react';
import { showSystemToast } from './system-toast';
import styles from './chat-message-actions.module.css';

const timeFormatter = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
});

const weekdayTimeFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  hour: 'numeric',
  minute: '2-digit',
});

const dateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const fullDateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export function formatChatTimestamp(timestamp?: number, now = Date.now()): string {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return '';
  const date = new Date(timestamp);
  const current = new Date(now);
  const sameDay =
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate();
  if (sameDay) return timeFormatter.format(date);

  const startOfToday = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);
  if (diffDays > 0 && diffDays < 7) return weekdayTimeFormatter.format(date);
  return dateTimeFormatter.format(date);
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback.
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function UserMessageActions({
  text,
  timestamp,
  canEdit,
  editDisabledReason,
  onEdit,
}: {
  text: string;
  timestamp?: number;
  canEdit: boolean;
  editDisabledReason?: string;
  onEdit: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const formattedTime = formatChatTimestamp(timestamp);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    const ok = await copyTextToClipboard(text);
    if (!ok) {
      showSystemToast('Could not copy message.', { tone: 'error' });
      return;
    }
    setCopied(true);
    showSystemToast('Copied message.', { tone: 'success' });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div
      className={styles.actions}
      data-align="end"
      data-active={copied ? 'true' : undefined}
      role="toolbar"
      aria-label="Message actions"
    >
      {formattedTime && (
        <time
          className={styles.timestamp}
          dateTime={new Date(timestamp!).toISOString()}
          title={fullDateTimeFormatter.format(new Date(timestamp!))}
        >
          {formattedTime}
        </time>
      )}
      <button
        type="button"
        className={styles.actionButton}
        data-copied={copied ? 'true' : undefined}
        aria-label={copied ? 'Copied message' : 'Copy message'}
        title={copied ? 'Copied' : 'Copy'}
        onClick={() => void handleCopy()}
      >
        {copied ? <CheckIcon size={14} weight="bold" aria-hidden="true" /> : <CopyIcon size={14} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className={styles.actionButton}
        aria-label="Edit message"
        title={canEdit ? 'Edit' : editDisabledReason || 'Edit unavailable'}
        disabled={!canEdit}
        onClick={onEdit}
      >
        <PencilSimpleIcon size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function AgentMessageActions({
  text,
  timestamp,
  canReply,
  onReply,
}: {
  text: string;
  timestamp?: number;
  canReply: boolean;
  onReply: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const formattedTime = formatChatTimestamp(timestamp);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    const ok = await copyTextToClipboard(text);
    if (!ok) {
      showSystemToast('Could not copy response.', { tone: 'error' });
      return;
    }
    setCopied(true);
    showSystemToast('Copied response.', { tone: 'success' });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div
      className={styles.actions}
      data-align="start"
      data-active={copied ? 'true' : undefined}
      role="toolbar"
      aria-label="Agent message actions"
    >
      <button
        type="button"
        className={styles.actionButton}
        data-copied={copied ? 'true' : undefined}
        aria-label={copied ? 'Copied response' : 'Copy response'}
        title={copied ? 'Copied' : 'Copy'}
        onClick={() => void handleCopy()}
      >
        {copied ? <CheckIcon size={14} weight="bold" aria-hidden="true" /> : <CopyIcon size={14} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className={styles.actionButton}
        aria-label="Reply to message"
        title={canReply ? 'Reply' : 'Reply unavailable'}
        disabled={!canReply}
        onClick={onReply}
      >
        <ArrowBendUpLeftIcon size={14} aria-hidden="true" />
      </button>
      {formattedTime && (
        <time
          className={styles.timestamp}
          dateTime={new Date(timestamp!).toISOString()}
          title={fullDateTimeFormatter.format(new Date(timestamp!))}
        >
          {formattedTime}
        </time>
      )}
    </div>
  );
}

export function InlineUserMessageEditor({
  initialValue,
  busy,
  onCancel,
  onSave,
}: {
  initialValue: string;
  busy: boolean;
  onCancel: () => void;
  onSave: (nextMessage: string) => void;
}) {
  const [draft, setDraft] = useState(initialValue);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [draft]);

  const trimmed = draft.trim();
  const canSubmit = Boolean(trimmed) && !busy;

  return (
    <form
      className={styles.editBox}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) onSave(trimmed);
      }}
    >
      <textarea
        ref={textareaRef}
        className={styles.editInput}
        aria-label="Edit message"
        rows={2}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
            return;
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            if (canSubmit) onSave(trimmed);
          }
        }}
      />
      <div className={styles.editFooter}>
        <button type="button" className={styles.editCancel} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className={styles.editSend} disabled={!canSubmit}>
          Send
        </button>
      </div>
    </form>
  );
}
