import { DEFAULT_SOCKET_PORT } from '@motionplay/shared';

export function getServerBaseUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SOCKET_URL?.replace(/\/$/, '');
  if (explicit) return explicit;
  const port = process.env.NEXT_PUBLIC_SOCKET_PORT || String(DEFAULT_SOCKET_PORT);
  if (typeof window === 'undefined') return `http://127.0.0.1:${port}`;
  const { protocol, hostname } = window.location;
  return `${protocol}//${hostname}:${port}`;
}

export function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
}

/** Phone link for a controller seat. Player 2's link carries `?p=2` so the server seats it separately. */
export function controllerUrl(roomId: string, lanOrigin?: string | null, slot: 1 | 2 = 1): string {
  const path = `/controller/${roomId}${slot === 2 ? '?p=2' : ''}`;
  const configured = process.env.NEXT_PUBLIC_PUBLIC_ORIGIN?.replace(/\/$/, '');
  if (configured) return `${configured}${path}`;
  if (typeof window === 'undefined') return path;
  if (lanOrigin && isLocalHostname(window.location.hostname)) return `${lanOrigin}${path}`;
  return `${window.location.origin}${path}`;
}
