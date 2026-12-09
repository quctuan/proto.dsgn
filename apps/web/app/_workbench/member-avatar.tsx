import { useState } from 'react';
import { collaboratorColor, collaboratorInitials } from '../../src/runtime/cloud-realtime';
import styles from './member-avatar.module.css';

export function MemberAvatar({ userId, label, className, decorative = false }: {
  userId?: string;
  label: string;
  className?: string;
  decorative?: boolean;
}) {
  const identity = userId || label;
  const [imageFailed, setImageFailed] = useState(false);
  return (
    <span className={className ? `${className} ${styles.avatar}` : styles.avatar} style={{ backgroundColor: collaboratorColor(identity) }}
      title={decorative ? undefined : label} role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label} aria-hidden={decorative || undefined}>
      {imageFailed ? collaboratorInitials(label) : (
        <img src="/workbench-avatars/default.png" alt="" decoding="async" onError={() => setImageFailed(true)} />
      )}
    </span>
  );
}
