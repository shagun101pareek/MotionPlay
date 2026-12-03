'use client';

import { getGame, slotsForMode } from '@motionplay/shared';
import type { ControllerSeats, GameId, PlayMode } from '@motionplay/shared';
import { Button } from '@/components/shared/Button';
import { PlayerQr } from './PlayerQr';

export function PairingModal({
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
  const ready = slots.every((slot) => controllers[slot]);
  const waitingFor = slots.filter((slot) => !controllers[slot]);

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/80 p-4 backdrop-blur-sm sm:items-center" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pairing-title"
        className="w-full max-w-4xl rounded-[28px] border border-white/10 bg-navy/95 p-6 shadow-glow"
        style={{ backgroundImage: `radial-gradient(120% 80% at 0% 0%, ${game.accentSoft} 0%, transparent 60%)` }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] tracking-[0.22em]" style={{ color: game.accent }}>
              {game.title.toUpperCase()} · {mode === 'versus' ? '2 PLAYERS' : 'SOLO VS CPU'}
            </p>
            <h2 id="pairing-title" className="mt-2 font-display text-3xl">
              {mode === 'versus' ? 'Each player scans their own code' : 'Scan to turn your phone into the controller'}
            </h2>
          </div>
          <button type="button" onClick={onCancel} className="rounded-full px-3 py-1 text-sm text-mist hover:text-foam">
            Close
          </button>
        </div>

        <div className={`mt-6 grid items-start gap-8 ${slots.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-[auto_1fr]'}`}>
          {slots.map((slot) => (
            <PlayerQr key={slot} slot={slot} link={links[slot]} linked={controllers[slot]} accent={game.accent} size={slots.length === 2 ? 190 : 220} />
          ))}
          {slots.length === 1 && (
            <ol className="space-y-3 text-sm leading-6 text-mist">
              <li>
                <span className="text-foam">1.</span> Open the phone camera and scan the code.
              </li>
              <li>
                <span className="text-foam">2.</span> Tap <span className="text-foam">Enable motion</span>, then hold the phone like a {game.id === 'cricket' ? 'bat handle' : 'racket grip'}.
              </li>
              <li>
                <span className="text-foam">3.</span> Swing the phone to play. It buzzes when you hit, score or lose a point.
              </li>
            </ol>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
          <div>
            <p className="text-xs tracking-[0.16em] text-mist">ROOM</p>
            <p className="font-mono text-2xl tracking-[0.16em]">{roomId}</p>
          </div>
          <p className="text-sm text-mist" aria-live="polite">
            {ready ? 'All controllers linked — ready to play.' : `Waiting for ${waitingFor.map((slot) => `Player ${slot}`).join(' and ')}…`}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button onClick={onStart} disabled={!ready}>
              Start match
            </Button>
            <Button variant="ghost" onClick={onPractice}>
              {mode === 'versus' ? 'Play on keyboard' : 'Practice with keyboard'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
