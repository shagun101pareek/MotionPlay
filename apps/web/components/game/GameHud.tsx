'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { ControllerSeats, GameCatalogEntry, PlayMode } from '@motionplay/shared';
import { Logo } from '@/components/shared/Logo';
import type { GameSnapshot, Side } from '@/lib/gameBridge';

const P2_COLOR = '#f4f1ea';

/** Broadcast-style scoreboard, big call-outs, and per-player controller status. */
export function GameHud({
  game,
  snap,
  mode,
  controllers,
  muted,
  onMute,
  offline,
}: {
  game: GameCatalogEntry;
  snap: GameSnapshot;
  mode: PlayMode;
  controllers: ControllerSeats;
  muted: boolean;
  onMute: () => void;
  offline: string | null;
}) {
  return (
    <>
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-4 bg-gradient-to-b from-black/70 via-black/30 to-transparent px-4 pb-10 pt-4 sm:px-6">
        <Link href="/" className="pointer-events-auto">
          <Logo />
        </Link>
        <Scoreboard game={game} snap={snap} />
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="flex gap-2">
            <SeatChip slot={1} live={controllers[1]} color={game.accent} />
            {mode === 'versus' && <SeatChip slot={2} live={controllers[2]} color={P2_COLOR} />}
          </div>
          <button type="button" className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-foam/80 hover:bg-white/20" onClick={onMute}>
            {muted ? 'Sound off' : 'Sound on'}
          </button>
        </div>
      </header>
      <Callout text={snap.callout} seq={snap.calloutSeq} accent={game.accent} />
      {offline && <p className="absolute inset-x-0 top-28 z-10 px-6 text-center text-sm text-warn">{offline}</p>}
    </>
  );
}

function Scoreboard({ game, snap }: { game: GameCatalogEntry; snap: GameSnapshot }) {
  const left = snap.playerLabel || 'You';
  const right = snap.opponentLabel || 'CPU';
  return (
    <div className="flex flex-col items-center">
      <p className="font-mono text-[10px] tracking-[0.24em] text-foam/60">{game.title.toUpperCase()}</p>
      <div className="mt-1.5 flex items-stretch overflow-hidden rounded-2xl border border-white/10 bg-black/55 shadow-2xl backdrop-blur-md">
        <ScoreCell label={left} value={snap.player} sub={snap.playerSub} color={game.accent} serving={snap.server === 'player'} flash={snap.lastPointTo === 'player'} side="player" />
        <div className="w-px bg-white/10" />
        <ScoreCell label={right} value={snap.opponent} sub={snap.opponentSub} color={P2_COLOR} serving={snap.server === 'opponent'} flash={snap.lastPointTo === 'opponent'} side="opponent" />
      </div>
      <p className="mt-2 max-w-[60vw] truncate text-center text-sm font-medium text-foam/90" aria-live="polite">
        {snap.detail || phaseLabel(snap.phase)}
      </p>
      {snap.context && <p className="mt-0.5 font-mono text-[11px] tracking-[0.12em] text-foam/60">{snap.context}</p>}
    </div>
  );
}

function ScoreCell({
  label,
  value,
  sub,
  color,
  serving,
  flash,
  side,
}: {
  label: string;
  value: number;
  sub: string;
  color: string;
  serving: boolean;
  flash: boolean;
  side: Side;
}) {
  const [bump, setBump] = useState(0);
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setBump((n) => n + 1);
    }
  }, [value]);
  return (
    <div className={`flex min-w-[124px] items-center gap-3 px-4 py-2 ${side === 'opponent' ? 'flex-row-reverse text-right' : ''}`}>
      <div className="flex flex-col">
        <span className="flex items-center gap-1.5 font-mono text-[11px] tracking-[0.16em]" style={{ color }}>
          {side === 'player' && serving && <span className="serve-dot h-1.5 w-1.5 rounded-full" style={{ background: color }} />}
          {label.toUpperCase()}
          {side === 'opponent' && serving && <span className="serve-dot h-1.5 w-1.5 rounded-full" style={{ background: color }} />}
        </span>
        {sub && (
          <span className="mt-0.5 rounded-md bg-white/10 px-1.5 py-0.5 text-center font-display text-lg leading-none text-foam" title="Points in this game">
            {sub}
          </span>
        )}
      </div>
      <span
        key={bump}
        className={`font-display text-4xl tabular-nums leading-none ${bump ? 'score-bump' : ''}`}
        style={{ color: flash ? color : '#f4f1ea' }}
      >
        {value}
      </span>
    </div>
  );
}

function SeatChip({ slot, live, color }: { slot: 1 | 2; live: boolean; color: string }) {
  return (
    <span
      className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium"
      style={{ borderColor: live ? color : 'rgba(255,255,255,0.15)', color: live ? color : 'rgba(244,241,234,0.55)' }}
      title={live ? `Player ${slot} phone linked` : `Player ${slot} on keyboard`}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: live ? color : 'rgba(255,255,255,0.3)' }} />
      P{slot} {live ? 'phone' : 'keys'}
    </span>
  );
}

function Callout({ text, seq, accent }: { text: string; seq: number; accent: string }) {
  if (!text || seq === 0) return null;
  const bad = /OUT|NET|FAULT|BOWLED|CAUGHT|MISHIT|DROPPED|DOT/.test(text);
  const color = bad ? '#ff6b7f' : /SIX|FOUR|WIN|ACE|SMASH|PERFECT|WINNER/.test(text) ? accent : '#f4f1ea';
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden" aria-live="assertive">
      <p
        key={seq}
        className="hud-callout whitespace-nowrap font-display text-6xl italic sm:text-8xl"
        style={{ color, ['--callout-glow' as string]: `${color}88` }}
      >
        {text}
      </p>
    </div>
  );
}

export function phaseLabel(phase: string): string {
  if (phase === 'paused') return 'Paused';
  if (phase === 'matchover') return 'Match over';
  if (phase === 'serve') return 'Serve';
  if (phase === 'playing' || phase === 'point') return 'Rally';
  return 'Ready';
}
