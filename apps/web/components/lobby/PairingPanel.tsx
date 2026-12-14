'use client';

import { getGame, slotsForMode } from '@motionplay/shared';
import type { ControllerSeats, GameId, PlayMode } from '@motionplay/shared';
import { Button } from '@/components/shared/Button';
import { PlayerQr } from './PlayerQr';

/**
 * Step 2 of starting a match: connect the phone(s). Rendered in place of the setup form, so the
 * flow reads as one page — pick a mode, then scan — rather than a dialog stacked over a form.
 */
export function PairingPanel({
  roomId,
  gameId,
  mode,
  links,
  controllers,
  onStart,
  onPractice,
  onCancel,
}: {
  roomId: string;
  gameId: GameId;
  mode: PlayMode;
  links: Record<1 | 2, string | null>;
  controllers: ControllerSeats;
  onStart: () => void;
  onPractice: () => void;
  onCancel: () => void;
}) {
  const game = getGame(gameId);
  const slots = slotsForMode(mode);
  const versus = slots.length === 2;
  const ready = slots.every((slot) => controllers[slot]);
  const linkedCount = slots.filter((slot) => controllers[slot]).length;
  const grip = game.id === 'cricket' ? 'a bat handle' : 'a racket grip';

  return (
    <section aria-labelledby="pairing-title" className="animate-rise">
      <button
        type="button"
        onClick={onCancel}
        className="-ml-2 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-sm text-mist transition hover:text-foam"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M15 6l-6 6 6 6" />
        </svg>
        Back to setup
      </button>

      <p className="mt-5 font-mono text-[11px] tracking-[0.22em]" style={{ color: game.accent }}>
        STEP 2 OF 2 · CONNECT {versus ? 'PHONES' : 'YOUR PHONE'}
      </p>
      <h1 id="pairing-title" className="mt-2 font-display text-4xl leading-tight">
        {versus ? 'Each player scans a code' : 'Scan with your phone'}
      </h1>
      <p className="mt-2 text-base text-mist">
        {versus ? 'Point each phone’s camera at its own code. ' : 'Point your phone’s camera at the code. '}
        It becomes your {game.id === 'cricket' ? 'bat' : 'racket'} — no app needed.
      </p>

      <div className={`mt-8 grid justify-items-center gap-8 ${versus ? 'grid-cols-2' : 'sm:grid-cols-[auto_1fr] sm:items-center sm:justify-items-start'}`}>
        {slots.map((slot) => (
          <PlayerQr
            key={slot}
            slot={slot}
            link={links[slot]}
            linked={controllers[slot]}
            accent={game.accent}
            size={versus ? 168 : 196}
            label={versus ? `Player ${slot}` : undefined}
          />
        ))}
        {!versus && (
          <ol className="w-full space-y-4">
            <Step n={1} accent={game.accent} done={controllers[1]}>
              Scan the code with the camera app
            </Step>
            <Step n={2} accent={game.accent} done={controllers[1]}>
              Tap <span className="font-medium text-foam">Enable motion</span> on the phone
            </Step>
            <Step n={3} accent={game.accent}>
              Hold it like {grip} and swing to play
            </Step>
          </ol>
        )}
      </div>

      <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-xs tracking-[0.16em] text-mist">ROOM</span>
            <span className="rounded-lg bg-white/[0.06] px-2.5 py-1 font-mono text-base tracking-[0.18em] text-foam">{roomId}</span>
          </div>
          <span className="text-xs text-mist">Phone and computer on the same Wi-Fi</span>
        </div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button onClick={onStart} disabled={!ready} className="sm:min-w-[200px]">
            {ready ? 'Start match' : versus ? `Waiting for phones · ${linkedCount}/2` : 'Waiting for phone…'}
          </Button>
          <button type="button" onClick={onPractice} className="whitespace-nowrap rounded-full px-4 py-3 text-sm font-medium text-mist transition hover:text-foam">
            {versus ? 'Use keyboards instead' : 'Use keyboard instead'}
          </button>
        </div>
      </div>
    </section>
  );
}

function Step({ n, accent, done = false, children }: { n: number; accent: string; done?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 text-sm text-mist">
      <span
        className="grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-semibold transition-colors"
        style={done ? { background: accent, borderColor: accent, color: '#07080d' } : { borderColor: 'rgba(255,255,255,0.18)', color: '#f4f1ea' }}
      >
        {done ? '✓' : n}
      </span>
      <span>{children}</span>
    </li>
  );
}
