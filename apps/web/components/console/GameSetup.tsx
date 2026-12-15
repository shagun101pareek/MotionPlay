'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ClientEvents, ServerEvents, getGame } from '@motionplay/shared';
import type { Difficulty, GameId, PlayMode, RoomCreatedPayload, RoomErrorPayload } from '@motionplay/shared';
import { PairingPanel } from '@/components/lobby/PairingPanel';
import { Button } from '@/components/shared/Button';
import { Logo } from '@/components/shared/Logo';
import { useLanOrigin } from '@/hooks/useLanOrigin';
import { useSessionPresence } from '@/hooks/useSessionPresence';
import { useSocketStatus } from '@/hooks/useSocketStatus';
import { clearHostRoom, markAutostart, writeHostRoom, type HostRoomRecord } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { controllerUrl } from '@/lib/urls';
import { GameShot } from './GameShot';

const difficulties: Difficulty[] = ['easy', 'medium', 'hard'];

/** Same three words in every game, so "Medium" means the same step up everywhere. */
function difficultyLabel(level: Difficulty): string {
  return level.charAt(0).toUpperCase() + level.slice(1);
}

/** Three-step grip / move / hit guide shown under the game shot before the match. */
const HOW_TO_PLAY: Record<string, Array<{ title: string; text: string }>> = {
  cricket: [
    { title: 'Hold it like a bat', text: 'Grip the phone at the bottom, screen facing you, like a bat handle.' },
    { title: 'Watch the delivery', text: 'Wait for the ball to come to you before you commit.' },
    { title: 'Time the swing', text: 'Swing as the ball arrives. Faster swings hit harder.' },
  ],
  default: [
    { title: 'Hold it like a racket', text: 'Grip the phone at the bottom, screen facing you.' },
    { title: 'Tilt to move', text: 'Lean the phone left or right to get to the ball.' },
    { title: 'Swing to hit', text: 'Swing as the ball reaches you. Faster swings hit harder.' },
  ],
};

export function GameSetup({ gameId, initialMode = 'single' }: { gameId: GameId; initialMode?: PlayMode }) {
  const game = getGame(gameId);
  const router = useRouter();
  const server = useSocketStatus();
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [room, setRoom] = useState<HostRoomRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<PlayMode>(initialMode);
  const { onLocalhost, lanOrigin } = useLanOrigin();
  const [links, setLinks] = useState<Record<1 | 2, string | null>>({ 1: null, 2: null });
  const presence = useSessionPresence(room ? room.roomId : '', 'host');

  useEffect(() => {
    setLinks(room ? { 1: controllerUrl(room.roomId, lanOrigin, 1), 2: controllerUrl(room.roomId, lanOrigin, 2) } : { 1: null, 2: null });
  }, [room, lanOrigin]);

  const createRoom = () => {
    setCreating(true);
    setError(null);
    const socket = getSocket();
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      socket.off(ServerEvents.ROOM_CREATED, onCreated);
      socket.off(ServerEvents.ROOM_ERROR, onError);
      socket.off('connect', emit);
      setCreating(false);
    };
    const onCreated = (payload: RoomCreatedPayload) => {
      finish();
      // Prefer the room payload, but never lose the game the user selected on this page.
      const resolvedGameId = payload.gameId === gameId ? payload.gameId : gameId;
      const record: HostRoomRecord = {
        roomId: payload.roomId,
        sessionToken: payload.sessionToken,
        expiresAt: payload.expiresAt,
        gameId: resolvedGameId,
        difficulty: payload.difficulty ?? difficulty,
        mode: payload.mode ?? mode,
      };
      writeHostRoom(record);
      setRoom(record);
    };
    const onError = (payload: RoomErrorPayload) => {
      if (payload.roomId) return;
      finish();
      setError(payload.message);
    };
    const emit = () => socket.emit(ClientEvents.CREATE_ROOM, { gameId, mode, difficulty });
    const timer = window.setTimeout(() => {
      finish();
      setError('The game server did not respond. Start it with npm run dev and try again.');
    }, 6_000);
    socket.on(ServerEvents.ROOM_CREATED, onCreated);
    socket.on(ServerEvents.ROOM_ERROR, onError);
    if (socket.connected) emit();
    else socket.once('connect', emit);
  };

  const cancel = useCallback(() => {
    if (room) {
      const socket = getSocket();
      if (socket.connected) socket.emit(ClientEvents.LEAVE_ROOM, { roomId: room.roomId });
      clearHostRoom();
    }
    setRoom(null);
  }, [room]);

  useEffect(() => {
    if (!room) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [room, cancel]);

  const openMatch = (autostart: boolean) => {
    if (!room) return;
    if (autostart) markAutostart(room.roomId);
    // Encode the selected game in the URL so the match shell cannot invent another sport.
    router.push(`/game/${room.roomId}?game=${encodeURIComponent(room.gameId)}&mode=${room.mode ?? mode}`);
  };

  const offline = server === 'offline';
  const modes = [
    { value: 'single' as const, title: 'Solo vs CPU', hint: 'One phone', icon: <PhoneIcon count={1} /> },
    { value: 'versus' as const, title: '2 Players', hint: 'One phone each', icon: <PhoneIcon count={2} /> },
  ];

  return (
    <div className="relative min-h-dvh overflow-hidden bg-ink">
      <div
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{ background: `radial-gradient(60% 50% at 20% 10%, ${game.accentSoft} 0%, transparent 70%)` }}
        aria-hidden
      />
      <header className="relative mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/">
          <Logo />
        </Link>
        <Link href="/" className="text-sm text-mist transition hover:text-foam">
          All games
        </Link>
      </header>
      <main className="relative mx-auto grid max-w-6xl gap-10 px-6 pb-16 pt-2 lg:grid-cols-[1.15fr_0.85fr] lg:gap-14">
        <div className="lg:pt-8">
          <div className="relative overflow-hidden rounded-[28px] ring-1 ring-white/10">
            <GameShot gameId={gameId} priority alt={`${game.title} in play`} className="aspect-[16/10] w-full object-cover" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-ink/80 to-transparent" aria-hidden />
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-3">
            <Spec label="Controller" value={game.control} />
            <Spec label="Match" value={game.pointsLabel} />
            <Spec label="Players" value={game.players} />
          </dl>
          <section aria-labelledby="how-title" className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <h2 id="how-title" className="text-[11px] tracking-[0.14em] text-mist">HOW TO PLAY</h2>
            <ol className="mt-3 grid gap-4 sm:grid-cols-3">
              {(HOW_TO_PLAY[gameId] ?? HOW_TO_PLAY.default)!.map((step, i) => (
                <li key={step.title} className="flex gap-3">
                  <span
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold text-ink"
                    style={{ background: game.accent }}
                    aria-hidden
                  >
                    {i + 1}
                  </span>
                  <span>
                    <span className="block text-sm font-medium text-foam">{step.title}</span>
                    <span className="mt-0.5 block text-xs leading-5 text-mist">{step.text}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="lg:pt-8">
          {room ? (
            <PairingPanel
              roomId={room.roomId}
              gameId={room.gameId ?? gameId}
              mode={room.mode ?? mode}
              links={links}
              controllers={presence.controllers}
              onStart={() => openMatch(true)}
              onPractice={() => openMatch(false)}
              onCancel={cancel}
            />
          ) : (
            <section aria-labelledby="setup-title">
              <p className="font-mono text-[11px] tracking-[0.22em] text-signal">{game.genre.toUpperCase()}</p>
              <h1 id="setup-title" className="mt-2 font-display text-5xl leading-tight">{game.title}</h1>
              <p className="mt-3 text-base leading-7 text-mist">{game.summary}</p>

              <fieldset className="mt-8">
                <legend className="text-sm font-medium text-foam">Who’s playing?</legend>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  {modes.map((option) => {
                    const active = mode === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setMode(option.value)}
                        className={`group relative flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-left transition ${
                          active ? 'bg-white/[0.06]' : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                        }`}
                        style={active ? { borderColor: game.accent, boxShadow: `0 0 0 1px ${game.accent}` } : undefined}
                      >
                        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${active ? 'text-ink' : 'bg-white/[0.06] text-mist'}`} style={active ? { background: game.accent } : undefined}>
                          {option.icon}
                        </span>
                        <span>
                          <span className="block text-base font-semibold text-foam">{option.title}</span>
                          <span className="block text-xs text-mist">{option.hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {mode === 'single' && (
                <fieldset className="mt-6">
                  <legend className="text-sm font-medium text-foam">CPU difficulty</legend>
                  <div className="mt-3 grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-white/[0.02] p-1">
                    {difficulties.map((level) => {
                      const active = difficulty === level;
                      return (
                        <button
                          key={level}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setDifficulty(level)}
                          className={`rounded-xl px-3 py-2.5 text-sm font-medium transition ${active ? 'bg-white text-ink shadow' : 'text-mist hover:text-foam'}`}
                        >
                          {difficultyLabel(level)}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              <Button className="mt-8 w-full py-4 text-base" onClick={createRoom} disabled={creating || offline}>
                {creating ? 'Creating session…' : 'Create session'}
                {!creating && (
                  <svg viewBox="0 0 24 24" className="ml-2 h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                )}
              </Button>
              <p className="mt-3 text-center text-xs text-mist">
                {offline ? 'The game server is offline. Start it with npm run dev.' : 'Next: scan a QR code to turn your phone into the controller.'}
              </p>
              {error && <p className="mt-3 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
              {onLocalhost && !lanOrigin && (
                <p className="mt-3 rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-xs leading-5 text-warn">
                  Open this page from the computer’s network address (not localhost) so your phone can reach it.
                </p>
              )}

              <p className="mt-8 border-t border-white/10 pt-4 text-xs leading-5 text-mist">
                <span className="text-foam/80">No phone?</span> Play on the keyboard —{' '}
                {mode === 'versus' ? 'P1: WASD + F/G/T · P2: arrows + , . /' : 'arrows to move, J / K / L to swing'}.
              </p>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

function Spec({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
      <dt className="text-[11px] tracking-[0.14em] text-mist">{label.toUpperCase()}</dt>
      <dd className="mt-1 text-sm leading-5 text-foam">{value}</dd>
    </div>
  );
}

function PhoneIcon({ count }: { count: 1 | 2 }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {count === 1 ? (
        <>
          <rect x="7" y="3" width="10" height="18" rx="2.5" />
          <path d="M11 17.5h2" />
        </>
      ) : (
        <>
          <rect x="3" y="5" width="8" height="15" rx="2" />
          <rect x="13" y="4" width="8" height="15" rx="2" />
          <path d="M6.5 17h1M16.5 16h1" />
        </>
      )}
    </svg>
  );
}
