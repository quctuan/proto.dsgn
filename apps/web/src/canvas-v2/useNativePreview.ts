import { useEffect, useState } from 'react';

const NATIVE_SESSION_MARKER = 'src/components/ui/proto-source/session.json';
const SESSION_POLL_MS = 30_000;
const UUID_PATTERN = /^[a-f0-9-]{36}$/;
const LOOPBACK_URL_PATTERN = /^http:\/\/127\.0\.0\.1:\d+$/;

async function lookupLiveNativeUrl(
  files: Record<string, string>,
  signal: AbortSignal,
): Promise<string | undefined> {
  const raw = files[NATIVE_SESSION_MARKER];
  if (!raw) return undefined;

  const { token, signature } = JSON.parse(raw) as { token?: unknown; signature?: unknown };
  if (typeof token !== 'string' || !UUID_PATTERN.test(token) || typeof signature !== 'string') {
    return undefined;
  }

  const canonical = JSON.stringify(
    Object.entries(files)
      .filter(([file]) => file !== NATIVE_SESSION_MARKER)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const computedSignature = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (computedSignature !== signature) return undefined;

  const response = await fetch(`/api/workbench/preview-session/${token}`, {
    signal,
    cache: 'no-store',
  });
  if (!response.ok) return undefined;

  const payload = (await response.json()) as { url?: unknown };
  if (typeof payload.url === 'string' && LOOPBACK_URL_PATTERN.test(payload.url)) {
    return payload.url;
  }
  return undefined;
}

/**
 * Resolves a live daemon-owned native preview URL for the current Page snapshot.
 * Never loads a URL supplied by project data; automatically falls back to the
 * built-in React bundler when files are edited or when the session expires.
 */
export function useNativePreview(files: Record<string, string>, enabled: boolean): string | undefined {
  const [session, setSession] = useState<{ files: Record<string, string>; url: string }>();

  useEffect(() => {
    if (!enabled || !files[NATIVE_SESSION_MARKER]) return;
    const controller = new AbortController();
    let timer: number | undefined;

    async function verifySession(): Promise<void> {
      const url = await lookupLiveNativeUrl(files, controller.signal).catch(() => undefined);
      if (controller.signal.aborted) return;
      setSession(url ? { files, url } : undefined);
      if (url) {
        timer = window.setTimeout(() => void verifySession(), SESSION_POLL_MS);
      }
    }

    void verifySession();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [enabled, files]);

  return enabled && session?.files === files ? session.url : undefined;
}
