'use client';

import { useEffect, useState } from 'react';
import { getServerBaseUrl, isLocalHostname } from '@/lib/urls';

/**
 * When the console is opened on localhost, a phone cannot reach "localhost". Ask the game server
 * for this machine's LAN address so QR codes point somewhere a phone on the same Wi-Fi can open.
 */
export function useLanOrigin(): { onLocalhost: boolean; lanOrigin: string | null } {
  const [onLocalhost, setOnLocalhost] = useState(false);
  const [lanOrigin, setLanOrigin] = useState<string | null>(null);

  useEffect(() => {
    const local = isLocalHostname(window.location.hostname);
    setOnLocalhost(local);
    if (!local) return;
    let cancelled = false;
    void fetch(`${getServerBaseUrl()}/network`)
      .then((response) => response.json())
      .then((data: { addresses?: string[] }) => {
        const address = data.addresses?.[0];
        if (!address || cancelled) return;
        const port = window.location.port ? `:${window.location.port}` : '';
        setLanOrigin(`${window.location.protocol}//${address}${port}`);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return { onLocalhost, lanOrigin };
}
