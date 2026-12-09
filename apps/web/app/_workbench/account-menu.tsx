'use client';

import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { HouseIcon } from '@phosphor-icons/react/dist/ssr/House';
import { SignOutIcon } from '@phosphor-icons/react/dist/ssr/SignOut';
import { useState } from 'react';
import { AgentIcon } from '../../src/components/AgentIcon';
import { MemberAvatar } from './member-avatar';
import { workbenchAgents, type WorkbenchAgentId } from './agent-options';
import styles from './account-menu.module.css';
import { DropdownContent, DropdownMenu, menuStyles } from './proto-menu';

export interface AccountMenuProps {
  userId?: string;
  userEmail?: string;
  userName?: string;
  placement?: 'header' | 'sidebar';
  activeAgentId?: WorkbenchAgentId;
  activeAgentReady?: boolean;
  onOpenAiAccounts?: () => void;
  homeHref?: string;
  onHomeClick?: ((event: React.MouseEvent<HTMLAnchorElement>) => void) | undefined;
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
  homeHref,
  onHomeClick,
  onSignOut,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const displayName = deriveDisplayName(userName, userEmail);
  const activeAgentLabel = workbenchAgents[activeAgentId] ?? 'Local AI';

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
    <div className={styles.root} data-placement={placement}>
      <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenu.Trigger asChild>
          <button type="button" className={styles.trigger}
            aria-label={`Account menu (${userEmail ?? displayName})`} title={userEmail ?? displayName}>
            <MemberAvatar className={styles.triggerAvatar} userId={userId} label={displayName} decorative />
            {placement === 'sidebar' && <span className={styles.triggerName}>{displayName}</span>}
            <CaretDownIcon className={styles.chevron} aria-hidden="true" />
          </button>
        </DropdownMenu.Trigger>

        <DropdownContent side={placement === 'sidebar' ? 'top' : 'bottom'}
          align={placement === 'sidebar' ? 'start' : 'end'} aria-label="Account menu" className={styles.menu}>
          <DropdownMenu.Label className={styles.profileSection}>
            <MemberAvatar className={styles.profileAvatar} userId={userId} label={displayName} decorative />
            <div className={styles.profileMeta}>
              <span className={styles.profileName}>{displayName}</span>
              {userEmail && <span className={styles.profileEmail}>{userEmail}</span>}
            </div>
          </DropdownMenu.Label>

          {onOpenAiAccounts && (
            <>
              <DropdownMenu.Separator className={menuStyles.menuSeparator} />
              <DropdownMenu.Item className={`${menuStyles.menuItem} ${styles.aiRow}`} onSelect={onOpenAiAccounts}>
                <span className={styles.aiPill}>
                  <AgentIcon id={activeAgentId} size={14} />
                  <span className={styles.aiLabel}>{activeAgentLabel}</span>
                  <span className={styles.statusDot} data-ready={activeAgentReady ? 'true' : 'false'} aria-hidden="true" />
                </span>
                <span className={styles.aiAction}>
                  <span>Change</span>
                  <CaretRightIcon size={13} aria-hidden="true" />
                </span>
              </DropdownMenu.Item>
            </>
          )}

          {homeHref && (
            <>
              <DropdownMenu.Separator className={menuStyles.menuSeparator} />
              <DropdownMenu.Item asChild className={menuStyles.menuItem}>
                <a href={homeHref} onClick={onHomeClick}>
                  <HouseIcon size={16} aria-hidden="true" />
                  <span>Home</span>
                </a>
              </DropdownMenu.Item>
            </>
          )}

          {onSignOut && (
            <>
              <DropdownMenu.Separator className={menuStyles.menuSeparator} />
              <DropdownMenu.Item className={menuStyles.menuItem} data-variant="destructive" disabled={signingOut}
                onSelect={event => {
                  event.preventDefault();
                  void handleSignOut();
                }}>
                <SignOutIcon size={16} aria-hidden="true" />
                <span>{signingOut ? 'Logging out…' : 'Log out'}</span>
              </DropdownMenu.Item>
            </>
          )}
        </DropdownContent>
      </DropdownMenu.Root>
    </div>
  );
}
