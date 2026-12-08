import { useState } from 'react';
import { collaboratorColor, collaboratorInitials } from '../../src/runtime/cloud-realtime';
import styles from './member-avatar.module.css';

function avatarPath(identity: string) {
  let hash = 2166136261;
  for (let index = 0; index < identity.length; index += 1) {
    hash = Math.imul(hash ^ identity.charCodeAt(index), 16777619);
  }
  return `/workbench-avatars/${String((hash >>> 0) % 10).padStart(2, '0')}.png`;
}

export function MemberAvatar({ userId, label, className, decorative = false }: {
  userId?: string;
  label: string;
  className?: string;
  decorative?: boolean;
}) {
  const identity = userId || label;
  const path = avatarPath(identity);
  const [failedPath, setFailedPath] = useState<string>();
  return (
    <span className={className ? `${className} ${styles.avatar}` : styles.avatar} style={{ backgroundColor: collaboratorColor(identity) }}
      title={decorative ? undefined : label} role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label} aria-hidden={decorative || undefined}>
      {failedPath === path ? collaboratorInitials(label) : (
        <img src={path} alt="" decoding="async" onError={() => setFailedPath(path)} />
      )}
    </span>
  );
}
