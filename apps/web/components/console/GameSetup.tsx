'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ClientEvents, ServerEvents, getGame } from '@motionplay/shared';
import type { Difficulty, GameId, PlayMode, RoomCreatedPayload, RoomErrorPayload } from '@motionplay/shared';
import { PairingModal } from '@/components/lobby/PairingModal';
import { Button } from '@/components/shared/Button';
import { Logo } from '@/components/shared/Logo';
import { useLanOrigin } from '@/hooks/useLanOrigin';
import { useSessionPresence } from '@/hooks/useSessionPresence';
import { useSocketStatus } from '@/hooks/useSocketStatus';
import { clearHostRoom, markAutostart, writeHostRoom, type HostRoomRecord } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { controllerUrl } from '@/lib/urls';
import { GameArtwork } from './GameArtwork';

const difficulties: Difficulty[] = ['easy', 'medium', 'hard'];

function difficultyLabel(gameId: GameId, level: Difficulty): string {
  if (gameId !== 'table-tennis') return level.charAt(0).toUpperCase() + level.slice(1);
  if (level === 'easy') return 'Beginner';
  if (level === 'hard') return 'Advanced';
  return 'Intermediate';
}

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

  return (
    <div className="min-h-dvh bg-ink">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/">
          <Logo />
        </Link>
        <Link href="/" className="text-sm text-mist hover:text-foam">
          Library
        </Link>
      </header>
      <main className="mx-auto grid max-w-6xl items-center gap-10 px-6 pb-16 lg:grid-cols-[1.1fr_0.9fr]">
        <GameArtwork gameId={gameId} className="w-full rounded-[28px]" />
        <section>
          <p className="font-mono text-xs tracking-[0.22em] text-signal">{game.genre.toUpperCase()}</p>
          <h1 className="mt-3 font-display text-5xl">{game.title}</h1>
          <p className="mt-4 text-lg leading-8 text-mist">{game.summary}</p>
          <div className="mt-6">
            <p className="text-sm text-mist">Players</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(
                [
                  ['single', 'Solo vs CPU', 'One phone. Beat the computer.'],
                  ['versus', '2 Players', 'Two phones, head to head.'],
                ] as const
              ).map(([value, title, hint]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  onClick={() => setMode(value)}
                  className={`rounded-2xl border px-4 py-3 text-left transition ${mode === value ? 'border-transparent text-ink' : 'border-white/10 bg-navy text-foam hover:border-white/30'}`}
                  style={mode === value ? { background: game.accent } : undefined}
                >
                  <span className="block font-display text-lg">{title}</span>
                  <span className={`block text-xs ${mode === value ? 'text-ink/70' : 'text-mist'}`}>{hint}</span>
                </button>
              ))}
            </div>
          </div>
          <div className={`mt-5 ${mode === 'versus' ? 'opacity-50' : ''}`}>
            <p className="text-sm text-mist">CPU difficulty{mode === 'versus' ? ' (not used in 2-player)' : ''}</p>
            <div className="mt-2 flex gap-2">
              {difficulties.map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setDifficulty(level)}
                  className={`rounded-full px-4 py-2 text-sm ${difficulty === level ? 'bg-accent text-white' : 'bg-navy text-mist'}`}
                >
                  {difficultyLabel(gameId, level)}
                </button>
              ))}
            </div>
          </div>
          <dl className="mt-6 space-y-2 text-sm text-mist">
            <div className="flex justify-between gap-4"><dt>Mode</dt><dd className="text-foam">{mode === 'versus' ? 'Two players · one phone each' : 'Solo vs CPU'}</dd></div>
            <div className="flex justify-between gap-4"><dt>Controller</dt><dd className="text-foam">{game.control}</dd></div>
            <div className="flex justify-between gap-4"><dt>Match</dt><dd className="text-foam">{game.pointsLabel}</dd></div>
          </dl>
          <p className="mt-4 text-sm leading-6 text-mist">
            No phone handy? Keyboard controls work as a fallback{mode === 'versus' ? ' — P1 on WASD + F/G/T, P2 on arrows + , . /' : ' — arrows to move, J/K/L to swing'}.
          </p>
          {onLocalhost && (
            <p className="mt-4 text-sm leading-6 text-warn">
              {lanOrigin
                ? `The QR code will use ${lanOrigin} so a phone on this Wi-Fi can open it.`
                : 'Open this page from the computer’s LAN address so a phone can scan the code.'}
            </p>
          )}
          <Button className="mt-6" onClick={createRoom} disabled={creating || server === 'offline'}>
            {creating ? 'Creating session…' : 'Create session'}
          </Button>
          {error && <p className="mt-3 text-sm text-danger">{error}</p>}
        </section>
      </main>
      {room && (
        <PairingModal
          roomId={room.roomId}
          gameId={room.gameId ?? gameId}
          mode={room.mode ?? mode}
          links={links}
          controllers={presence.controllers}
          onStart={() => openMatch(true)}
          onPractice={() => openMatch(false)}
          onCancel={cancel}
        />
      )}
    </div>
  );
}
