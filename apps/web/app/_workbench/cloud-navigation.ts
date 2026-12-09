import type { MouseEvent } from 'react';

// Keep the Cloud tab alive across internal routes so it retains its Local Agent connection.
export function followCloudLink(event: MouseEvent<HTMLAnchorElement>) {
  const link = event.currentTarget;
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  if (link.origin !== window.location.origin || link.pathname !== window.location.pathname) return;
  event.preventDefault();
  if (link.href === window.location.href) return;
  window.history.pushState(null, '', link.href);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
