'use client';

import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { HouseIcon } from '@phosphor-icons/react/dist/ssr/House';
import { SignOutIcon } from '@phosphor-icons/react/dist/ssr/SignOut';
import { useEffect, useId, useRef, useState } from 'react';
import { AgentIcon } from '../../src/components/AgentIcon';
import { MemberAvatar } from './member-avatar';
import { workbenchAgents, type WorkbenchAgentId } from './agent-options';
import styles from './account-menu.module.css';

export interface AccountMenuProps {
  userId?: string;
  userEmail?: string;
  userName?: string;
  placement?: 'header' | 'sidebar';
  activeAgentId?: WorkbenchAgentId;
  activeAgentReady?: boolean;
  onOpenAiAccounts?: () => void;
  onGoHome?: () => void;
  homeHref?: string;
  onSignOut?: () => void | Promise<void>;
}

function deriveDisplayName(userName?: string, userEmail?: string): string {
  const trimmedName = userName?.trim();
  if (trimmedName) return trimmedName;
  const email = userEmail?.trim();
  if (!email) return 'Account';
  const local = email.split('@')[0] ?? email;
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length === 0) return email;
  return parts
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function AccountMenu({
  userId,
  userEmail,
  userName,
  placement = 'header',
  activeAgentId = 'codex',
  activeAgentReady = false,
  onOpenAiAccounts,
  onGoHome,
  homeHref = '/',
  onSignOut,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const displayName = deriveDisplayName(userName, userEmail);
  const activeAgentLabel = workbenchAgents[activeAgentId] ?? 'Local AI';

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();

    function handlePointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (!rootRef.current?.contains(document.activeElement)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = Array.from(
        menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [],
      );
      if (items.length === 0) return;
      event.preventDefault();
      const currentIdx = items.indexOf(document.activeElement as HTMLElement);
      const nextIdx =
        event.key === 'ArrowDown'
          ? (currentIdx + 1) % items.length
          : (currentIdx - 1 + items.length) % items.length;
      items[nextIdx]?.focus();
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  async function handleSignOut() {
    if (!onSignOut || signingOut) return;
    setSigningOut(true);
    try {
      await onSignOut();
      setOpen(false);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div ref={rootRef} className={styles.root} data-placement={placement} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-label={`Account menu (${userEmail ?? displayName})`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={userEmail ?? displayName}
        onClick={() => setOpen((prev) => !prev)}
      >
        <MemberAvatar className={styles.triggerAvatar} userId={userId} label={displayName} decorative />
        {placement === 'sidebar' && <span className={styles.triggerName}>{displayName}</span>}
        <CaretDownIcon className={styles.chevron} aria-hidden="true" />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Account menu"
          className={styles.menu}
        >
          <div className={styles.profileSection}>
            <MemberAvatar className={styles.profileAvatar} userId={userId} label={displayName} decorative />
            <div className={styles.profileMeta}>
              <span className={styles.profileName}>{displayName}</span>
              {userEmail && <span className={styles.profileEmail}>{userEmail}</span>}
            </div>
          </div>

          {onOpenAiAccounts && (
            <>
              <div className={styles.divider} role="separator" />
              <div className={styles.section}>
                <button
                  type="button"
                  role="menuitem"
                  className={styles.aiRow}
                  onClick={() => {
                    setOpen(false);
                    onOpenAiAccounts();
                  }}
                >
                  <span className={styles.aiPill}>
                    <AgentIcon id={activeAgentId} size={14} />
                    <span className={styles.aiLabel}>{activeAgentLabel}</span>
                    <span
                      className={styles.statusDot}
                      data-ready={activeAgentReady ? 'true' : 'false'}
                      aria-hidden="true"
                    />
                  </span>
                  <span className={styles.aiAction}>
                    <span>Change</span>
                    <CaretRightIcon size={13} aria-hidden="true" />
                  </span>
                </button>
              </div>
            </>
          )}

          <div className={styles.divider} role="separator" />
          <div className={styles.section}>
            {onGoHome ? (
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                onClick={() => {
                  setOpen(false);
                  onGoHome();
                  triggerRef.current?.focus();
                }}
              >
                <HouseIcon aria-hidden="true" />
                <span>Home</span>
              </button>
            ) : (
              <a
                role="menuitem"
                href={homeHref}
                className={styles.menuItem}
                onClick={() => setOpen(false)}
              >
                <HouseIcon aria-hidden="true" />
                <span>Home</span>
              </a>
            )}
          </div>

          {onSignOut && (
            <>
              <div className={styles.divider} role="separator" />
              <div className={styles.section}>
                <button
                  type="button"
                  role="menuitem"
                  className={`${styles.menuItem} ${styles.logoutItem}`}
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                >
                  <SignOutIcon aria-hidden="true" />
                  <span>{signingOut ? 'Logging out…' : 'Log out'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
