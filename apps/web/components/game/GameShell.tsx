'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ClientEvents, getGame, isDifficulty, isGameId, isPlayMode, slotsForMode } from '@motionplay/shared';
import type { Difficulty, GameId, PlayMode } from '@motionplay/shared';
import { PlayerQr } from '@/components/lobby/PlayerQr';
import { Button } from '@/components/shared/Button';
import { Logo } from '@/components/shared/Logo';
import { useGameSnapshot } from '@/hooks/useGameSnapshot';
import { useLanOrigin } from '@/hooks/useLanOrigin';
import { useSessionPresence } from '@/hooks/useSessionPresence';
import { gameAudio, gameBus, inputFor, matchLog, onGameAction, requestGameAction, resetAllInputs } from '@/lib/gameBridge';
import { attachHostRelay } from '@/lib/hostRelay';
import { pushHistory, recordBestRally } from '@/lib/history';
import { summarize, type MatchSummary } from '@/lib/matchSummary';
import { consumeAutostart, readHostRoom } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { controllerUrl, getServerBaseUrl } from '@/lib/urls';
import { GameHud } from './GameHud';
import { MatchStats } from './MatchStats';

const GameCanvas = dynamic(() => import('./GameCanvas'), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-ink" />,
});

const blockingCodes = new Set(['ROOM_NOT_FOUND', 'ROOM_EXPIRED', 'HOST_TAKEN', 'UNAUTHORIZED', 'INVALID_ROOM']);

interface Meta {
  gameId: GameId;
  difficulty: Difficulty;
  mode: PlayMode;
}

const HOW_TO: Record<GameId, { phone: string; keys: string }> = {
  badminton: {
    phone: 'Tilt to move around the court. Swing forehand, backhand, or overhead to smash. A quick flick plays a drop.',
    keys: 'Arrows move · J forehand · K backhand · L smash · U drop · Space serve',
  },
  'table-tennis': {
    phone: 'Tilt left/right to place your bat. Turn the phone face to aim. Swing as the ball bounces on your side.',
    keys: 'Arrows move · J forehand · K backhand · L smash · U push · Space serve',
  },
  tennis: {
    phone: 'Tilt to run. Swing forehand or backhand as the ball arrives; swing overhead to serve hard or smash.',
    keys: 'Arrows move · J forehand · K backhand · L smash · U drop · Space serve',
  },
  cricket: {
    phone: 'Batting: tilt to shuffle, swing to drive, swing back across to pull, overhead to loft. Bowling: tilt to aim, swing to bowl.',
    keys: 'Arrows move · J drive · K pull · L loft · Shift block · Space bowl',
  },
};

export function GameShell({
  roomId,
  preferredGameId = null,
  preferredMode = null,
}: {
  roomId: string;
  preferredGameId?: GameId | null;
  preferredMode?: PlayMode | null;
}) {
  const presence = useSessionPresence(roomId, 'host');
  const snap = useGameSnapshot();
  const { lanOrigin } = useLanOrigin();
  const [muted, setMuted] = useState(false);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [links, setLinks] = useState<Record<1 | 2, string | null>>({ 1: null, 2: null });
  const recorded = useRef(false);
  const [summary, setSummary] = useState<{ stats: MatchSummary; best: number; newBest: boolean } | null>(null);
  const metaSource = useRef<'none' | 'query' | 'storage' | 'api' | 'presence'>('none');

  useEffect(() => {
    metaSource.current = 'none';
    setMeta(null);
    setMetaError(null);
    const mode: PlayMode = preferredMode ?? 'single';
    // URL hint from setup is the strongest local signal of which sport was selected.
    if (preferredGameId && isGameId(preferredGameId)) {
      metaSource.current = 'query';
      setMeta({ gameId: preferredGameId, difficulty: 'medium', mode });
    }
    const saved = readHostRoom();
    if (saved && saved.roomId === roomId.toUpperCase() && isGameId(saved.gameId)) {
      metaSource.current = 'storage';
      setMeta({
        gameId: saved.gameId,
        difficulty: isDifficulty(saved.difficulty) ? saved.difficulty : 'medium',
        mode: saved.mode ?? mode,
      });
    }
    let cancelled = false;
    void fetch(`${getServerBaseUrl()}/rooms/${roomId}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { gameId?: string; difficulty?: string; mode?: string } | null) => {
        if (cancelled) return;
        if (!data) {
          if (metaSource.current === 'none') setMetaError('This room has no game metadata.');
          return;
        }
        if (!isGameId(data.gameId)) {
          setMetaError(`Unknown game in this room: ${String(data.gameId ?? 'missing')}`);
          return;
        }
        metaSource.current = 'api';
        setMetaError(null);
        setMeta({
          gameId: data.gameId,
          difficulty: isDifficulty(data.difficulty) ? data.difficulty : 'medium',
          mode: isPlayMode(data.mode) ? data.mode : mode,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [roomId, preferredGameId, preferredMode]);

  useEffect(() => {
    // Presence may confirm the room game, but must never invent a game when the id is still null.
    if (!presence.joined || !isGameId(presence.gameId)) return;
    metaSource.current = 'presence';
    setMetaError(null);
    setMeta((current) => {
      const next: Meta = {
        gameId: presence.gameId as GameId,
        difficulty: presence.difficulty || current?.difficulty || 'medium',
        mode: presence.mode || current?.mode || 'single',
      };
      return current && current.gameId === next.gameId && current.difficulty === next.difficulty && current.mode === next.mode ? current : next;
    });
  }, [presence.joined, presence.gameId, presence.difficulty, presence.mode]);

  useEffect(() => {
    setLinks({ 1: controllerUrl(presence.roomId, lanOrigin, 1), 2: controllerUrl(presence.roomId, lanOrigin, 2) });
  }, [presence.roomId, lanOrigin]);

  // Phone ↔ game link: per-seat input routing, haptic feedback, lifecycle commands.
  useEffect(() => attachHostRelay(getSocket(), presence.roomId), [presence.roomId]);

  useEffect(() => {
    return onGameAction((action) => {
      const socket = getSocket();
      if (!socket.connected) {
        setActionError('The game server is offline, so the match cannot start.');
        return;
      }
      setActionError(null);
      const event = action === 'pause' ? ClientEvents.PAUSE_GAME : action === 'restart' ? ClientEvents.RESTART_GAME : ClientEvents.START_GAME;
      socket.emit(event, { roomId: presence.roomId });
    });
  }, [presence.roomId]);

  useEffect(() => {
    if (!presence.joined) return;
    if (!consumeAutostart(presence.roomId)) return;
    getSocket().emit(ClientEvents.START_GAME, { roomId: presence.roomId });
  }, [presence.joined, presence.roomId]);

  useEffect(() => {
    inputFor(1).setConnected(presence.controllers[1]);
    inputFor(2).setConnected(presence.controllers[2]);
  }, [presence.controllers]);

  useEffect(() => {
    return () => {
      resetAllInputs();
      gameBus.reset();
    };
  }, []);

  useEffect(() => {
    if (snap.phase !== 'matchover') {
      recorded.current = false;
      setSummary(null);
    }
    if (!meta || snap.phase !== 'matchover' || !snap.winner || recorded.current) return;
    recorded.current = true;
    const stats = summarize(matchLog.get());
    const best = stats.points > 0 ? recordBestRally(meta.gameId, stats.longestRally) : { best: 0, isNew: false };
    setSummary({ stats, best: best.best, newBest: best.isNew });
    pushHistory({
      gameId: meta.gameId,
      result: snap.winner === 'player' ? 'win' : 'loss',
      player: snap.player,
      opponent: snap.opponent,
    });
  }, [meta, snap.phase, snap.winner, snap.player, snap.opponent]);

  if (!presence.valid || (presence.errorCode && blockingCodes.has(presence.errorCode))) {
    return (
      <main className="flex min-h-dvh flex-col items-start justify-center px-8">
        <Logo />
        <h1 className="mt-8 font-display text-4xl">This session is unavailable.</h1>
        <p className="mt-3 max-w-md text-mist">{presence.valid ? presence.error : 'That room code is not valid.'}</p>
        <Link href="/" className="mt-6 rounded-full bg-accent px-5 py-3 text-sm font-semibold text-white">
          Back to console
        </Link>
      </main>
    );
  }

  if (metaError && !meta) {
    return (
      <main className="flex min-h-dvh flex-col items-start justify-center px-8">
        <Logo />
        <h1 className="mt-8 font-display text-4xl">This game cannot be loaded.</h1>
        <p className="mt-3 max-w-md text-mist">{metaError}</p>
        <Link href="/" className="mt-6 rounded-full bg-accent px-5 py-3 text-sm font-semibold text-white">
          Back to console
        </Link>
      </main>
    );
  }

  const game = meta ? getGame(meta.gameId) : null;
  const mode = meta?.mode ?? 'single';
  const slots = slotsForMode(mode);
  const missing = slots.filter((slot) => !presence.controllers[slot]);
  const offline = actionError || (presence.connection === 'offline' ? 'Reconnecting… the match keeps running on this screen.' : null);
  const toggleMute = () => {
    gameAudio.muted = !gameAudio.muted;
    setMuted(gameAudio.muted);
  };

  return (
    <div className="relative h-dvh overflow-hidden bg-ink">
      {meta && <GameCanvas key={`${meta.gameId}:${meta.mode}`} gameId={meta.gameId} difficulty={meta.difficulty} mode={meta.mode} />}
      {game && meta && (
        <GameHud game={game} snap={snap} mode={mode} controllers={presence.controllers} muted={muted} onMute={toggleMute} offline={offline} />
      )}

      {game && meta && snap.phase === 'waiting' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-gradient-to-t from-black/85 via-black/55 to-black/30 p-4">
          <div className="w-full max-w-3xl rounded-[28px] border border-white/10 bg-navy/80 p-6 text-center backdrop-blur-md">
            <p className="font-mono text-xs tracking-[0.22em]" style={{ color: game.accent }}>
              ROOM {presence.roomId} · {mode === 'versus' ? '2 PLAYERS' : 'SOLO VS CPU'}
            </p>
            <h2 className="mt-2 font-display text-5xl">{game.title}</h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-mist">
              {missing.length === 0 ? HOW_TO[meta.gameId].phone : HOW_TO[meta.gameId].keys}
            </p>
            {missing.length > 0 && (
              <div className="mt-5 flex flex-wrap items-start justify-center gap-8">
                {missing.map((slot) => (
                  <PlayerQr key={slot} slot={slot} link={links[slot]} linked={false} accent={game.accent} size={150} compact />
                ))}
              </div>
            )}
            <Button className="mt-6" onClick={() => requestGameAction('start')}>
              {missing.length === 0 ? 'Start match' : 'Start with keyboard'}
            </Button>
            <p className="mt-3 text-xs text-mist">Or swing a linked phone to start.</p>
          </div>
        </div>
      )}
      {snap.phase === 'paused' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-ink/60 backdrop-blur-sm">
          <div className="text-center">
            <h2 className="font-display text-5xl">Paused</h2>
            <div className="mt-6 flex justify-center gap-3">
              <Button onClick={() => requestGameAction('resume')}>Resume</Button>
              <Button variant="ghost" onClick={() => requestGameAction('restart')}>
                Restart
              </Button>
            </div>
          </div>
        </div>
      )}
      {game && snap.phase === 'matchover' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-gradient-to-t from-black/85 to-black/40 p-4">
          <div className="w-full max-w-2xl text-center">
            <p className="font-mono text-xs tracking-[0.22em]" style={{ color: game.accent }}>
              FULL TIME · {snap.player} – {snap.opponent}
            </p>
            <h2 className="mt-3 font-display text-6xl">{snap.detail || 'Match over'}</h2>
            {summary && summary.stats.points > 0 && (
              <MatchStats
                stats={summary.stats}
                best={summary.best}
                newBest={summary.newBest}
                accent={game.accent}
                playerLabel={snap.playerLabel || 'You'}
                solo={mode === 'single'}
              />
            )}
            <div className="mt-6 flex justify-center gap-3">
              <Button onClick={() => requestGameAction('restart')}>Play again</Button>
              <Link href={`/play/${game.id}`} className="rounded-full bg-white/10 px-5 py-3 text-sm font-semibold text-foam hover:bg-white/20">
                Change mode
              </Link>
              <Link href="/" className="rounded-full bg-white/10 px-5 py-3 text-sm font-semibold text-foam hover:bg-white/20">
                Lobby
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
