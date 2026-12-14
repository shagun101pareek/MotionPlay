'use client';

import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';

/** One controller seat: a framed QR code with a clear live status underneath. */
export function PlayerQr({
  slot,
  link,
  linked,
  accent,
  size = 200,
  compact = false,
  label,
}: {
  slot: 1 | 2;
  link: string | null;
  linked: boolean;
  accent: string;
  size?: number;
  compact?: boolean;
  /** Shown above the code (e.g. "Player 1"). Omit for a single seat. */
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* Clipboard blocked: the code itself still works. */
    }
  };
  const seatColor = slot === 1 ? accent : '#f4f1ea';

  return (
    <div className="flex flex-col items-center gap-3">
      {label && (
        <span className="inline-flex items-center gap-2 text-sm font-medium text-foam">
          <span className="grid h-6 w-6 place-items-center rounded-full font-display text-xs font-semibold text-ink" style={{ background: seatColor }}>
            {slot}
          </span>
          {label}
        </span>
      )}
      <div
        className="relative rounded-[22px] bg-white p-4 transition-shadow duration-300"
        style={{ boxShadow: linked ? `0 0 0 3px ${accent}, 0 18px 50px -18px ${accent}` : '0 18px 50px -24px rgba(0,0,0,0.9)' }}
      >
        <QrCorners color={linked ? accent : 'rgba(255,255,255,0.35)'} />
        {link ? (
          <QRCodeSVG value={link} size={size} bgColor="#ffffff" fgColor="#07080d" level="M" marginSize={0} />
        ) : (
          <div className="animate-pulse rounded-lg bg-ink/10" style={{ width: size, height: size }} />
        )}
        {linked && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-[22px] bg-white/[0.94] text-ink">
            <span className="grid h-12 w-12 place-items-center rounded-full text-white" style={{ background: accent }}>
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
            <span className="font-display text-lg font-semibold">Phone connected</span>
          </div>
        )}
      </div>
      <div className="flex items-center gap-3 text-xs">
        <span className={`inline-flex items-center gap-1.5 font-medium ${linked ? 'text-emerald-300' : 'text-mist'}`} aria-live="polite">
          <span className="relative flex h-2 w-2">
            {!linked && <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: accent }} />}
            <span className={`relative inline-flex h-2 w-2 rounded-full ${linked ? 'bg-emerald-400' : ''}`} style={linked ? undefined : { background: accent }} />
          </span>
          {linked ? 'Connected' : 'Waiting for phone'}
        </span>
        {!compact && link && !linked && (
          <>
            <span className="h-3 w-px bg-white/15" aria-hidden />
            <button type="button" onClick={() => void copy()} className="font-medium text-mist underline-offset-4 transition hover:text-foam hover:underline" title={link}>
              {copied ? 'Link copied' : 'Copy link'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Viewfinder corners: makes the code read as "scan me" without any extra copy. */
function QrCorners({ color }: { color: string }) {
  const corner = 'pointer-events-none absolute h-7 w-7 border-[3px] transition-colors duration-300';
  return (
    <>
      <span className={`${corner} -left-2 -top-2 rounded-tl-[18px] border-b-0 border-r-0`} style={{ borderColor: color }} />
      <span className={`${corner} -right-2 -top-2 rounded-tr-[18px] border-b-0 border-l-0`} style={{ borderColor: color }} />
      <span className={`${corner} -bottom-2 -left-2 rounded-bl-[18px] border-r-0 border-t-0`} style={{ borderColor: color }} />
      <span className={`${corner} -bottom-2 -right-2 rounded-br-[18px] border-l-0 border-t-0`} style={{ borderColor: color }} />
    </>
  );
}
