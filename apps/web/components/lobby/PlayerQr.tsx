'use client';

import { QRCodeSVG } from 'qrcode.react';

/** One controller seat: QR code, player badge, and a live "linked" state. */
export function PlayerQr({
  slot,
  link,
  linked,
  accent,
  size = 200,
  compact = false,
}: {
  slot: 1 | 2;
  link: string | null;
  linked: boolean;
  accent: string;
  size?: number;
  compact?: boolean;
}) {
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      /* The visible URL remains on screen when clipboard access is blocked. */
    }
  };
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center gap-2">
        <span
          className="grid h-7 w-7 place-items-center rounded-full font-display text-sm text-ink"
          style={{ background: slot === 1 ? accent : '#f4f1ea' }}
        >
          {slot}
        </span>
        <span className="font-mono text-[11px] tracking-[0.2em] text-mist">PLAYER {slot}</span>
      </div>
      <div className="relative rounded-3xl bg-foam p-3" style={{ boxShadow: linked ? `0 0 0 3px ${accent}` : undefined }}>
        {link ? (
          <QRCodeSVG value={link} size={size} bgColor="#f4f1ea" fgColor="#07080d" level="M" marginSize={1} />
        ) : (
          <div className="animate-pulse rounded-xl bg-ink/10" style={{ width: size, height: size }} />
        )}
        {!linked && <span className="scan-line pointer-events-none absolute left-5 right-5 h-0.5" style={{ background: accent }} />}
        {linked && (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-3xl bg-ink/70 text-center">
            <span className="text-3xl" aria-hidden>
              ✓
            </span>
            <span className="font-display text-xl text-foam">Phone linked</span>
          </span>
        )}
      </div>
      {!compact && link && (
        <button
          type="button"
          onClick={() => void copy()}
          className="max-w-[232px] truncate rounded-lg bg-ink/40 px-3 py-1.5 font-mono text-[10px] text-mist"
          title="Copy link"
        >
          {link}
        </button>
      )}
    </div>
  );
}
