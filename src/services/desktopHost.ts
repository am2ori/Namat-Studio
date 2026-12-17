/**
 * Bridge to the Windows desktop host (desktop-host/UtsPdfStudioHost.cs).
 *
 * The host injects a random per-run token into index.html as
 * `<meta name="uts-host-token">`. Every /api/* call must send it back in the
 * `X-UTS-Token` header; without it the host answers 403. In a normal browser or
 * installed PWA there is no such meta tag, so no host calls are made at all.
 */

const TOKEN_HEADER = 'X-UTS-Token';

let cachedToken: string | null | undefined;

export function getHostToken(): string | null {
  if (cachedToken !== undefined) return cachedToken;
  const meta = typeof document !== 'undefined' ? document.querySelector('meta[name="uts-host-token"]') : null;
  const value = meta?.getAttribute('content')?.trim();
  cachedToken = value ? value : null;
  return cachedToken;
}

export function isDesktopHost(): boolean {
  return getHostToken() !== null;
}

/** fetch() against the host API with the session token attached. Rejects when no host is present. */
export function hostFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getHostToken();
  if (!token) return Promise.reject(new Error('Desktop host is not available'));
  const headers = new Headers(init.headers);
  headers.set(TOKEN_HEADER, token);
  return fetch(path, { ...init, headers });
}
