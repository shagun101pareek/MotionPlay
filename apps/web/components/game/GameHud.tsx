'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { ControllerSeats, GameCatalogEntry, PlayMode } from '@motionplay/shared';
import { Logo } from '@/components/shared/Logo';
import { requestGameAction, type CalloutTone, type GameSnapshot, type Side } from '@/lib/gameBridge';

const OPP_COLOR = '#ff4fd8';

/**
 * Arena HUD: angled neon scoreboard (you · goal/rally · opponent), controller status and
 * sound / pause / restart controls, plus big animated call-outs.
 */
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
  const live = snap.phase !== 'waiting' && snap.phase !== 'matchover';
  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-40 bg-gradient-to-b from-black/75 via-black/30 to-transparent" />
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[1fr_auto_1fr] items-start gap-3 px-4 pt-3 sm:px-6">
        <Link href="/" className="pointer-events-auto mt-2 justify-self-start rounded-full bg-black/30 px-3 py-1.5 backdrop-blur">
          <Logo />
        </Link>
        <Scoreboard game={game} snap={snap} />
        <div className="pointer-events-auto mt-1 flex flex-wrap items-center justify-end gap-2 justify-self-end">
          <ControllerPill controllers={controllers} versus={mode === 'versus'} />
          <div className="flex items-center gap-1 rounded-full border border-white/10 bg-black/45 p-1 backdrop-blur-md">
            <IconButton label={muted ? 'Unmute sound' : 'Mute sound'} onClick={onMute}>
              {muted ? <IconMuted /> : <IconSound />}
            </IconButton>
            <IconButton
              label={snap.phase === 'paused' ? 'Resume' : 'Pause'}
              disabled={!live}
              onClick={() => requestGameAction(snap.phase === 'paused' ? 'resume' : 'pause')}
            >
              {snap.phase === 'paused' ? <IconPlay /> : <IconPause />}
            </IconButton>
            <IconButton label="Restart match" onClick={() => requestGameAction('restart')}>
              <IconRestart />
            </IconButton>
          </div>
        </div>
      </header>
      <Callout text={snap.callout} hint={snap.calloutHint} tone={snap.calloutTone} seq={snap.calloutSeq} accent={game.accent} />
      {offline && <p className="absolute inset-x-0 top-36 z-10 px-6 text-center text-sm text-warn">{offline}</p>}
    </>
  );
}

function goalLabel(game: GameCatalogEntry): string {
  return (game.pointsLabel.split(/[,·]/)[0] ?? '').trim().toUpperCase();
}

function Scoreboard({ game, snap }: { game: GameCatalogEntry; snap: GameSnapshot }) {
  const left = snap.playerLabel || 'You';
  const right = snap.opponentLabel === 'CPU' ? 'Opponent' : snap.opponentLabel || 'Opponent';
  const second = secondLine(snap);
  // Tennis: during a game the point score (15/30/40/AD) is what matters, so it takes the big
  // digits and the games count rides alongside. At match end the games are the result.
  const pointsFirst = Boolean(snap.playerSub || snap.opponentSub) && snap.phase !== 'matchover';
  return (
    <div className="flex flex-col items-center">
      <div className="hud-board flex items-stretch" style={{ ['--hud-a' as string]: game.accent, ['--hud-b' as string]: OPP_COLOR }}>
        <ScoreCell label={left} value={snap.player} sub={snap.playerSub} pointsFirst={pointsFirst} color={game.accent} serving={snap.server === 'player'} flash={snap.lastPointTo === 'player'} side="player" />
        <div className="hud-center flex flex-col items-center justify-center gap-1.5 px-3 sm:px-5">
          <span className="rounded-lg bg-white/[0.07] px-3 py-1 font-display text-[13px] font-semibold tracking-[0.08em] text-foam sm:text-base">
            {goalLabel(game) || game.title.toUpperCase()}
          </span>
          {second && (
            <span key={second} className="animate-rise rounded-lg bg-white/[0.07] px-3 py-1 font-display text-[12px] font-medium tracking-[0.08em] text-foam/80 sm:text-sm">
              {second}
            </span>
          )}
        </div>
        <ScoreCell label={right} value={snap.opponent} sub={snap.opponentSub} pointsFirst={pointsFirst} color={OPP_COLOR} serving={snap.server === 'opponent'} flash={snap.lastPointTo === 'opponent'} side="opponent" />
      </div>
      <p className="mt-2 max-w-[56vw] truncate rounded-full bg-black/45 px-3.5 py-1 text-center text-sm font-medium text-foam/90 backdrop-blur" aria-live="polite">
        {snap.detail || phaseLabel(snap.phase)}
      </p>
    </div>
  );
}

function ScoreCell({
  label,
  value,
  sub,
  pointsFirst,
  color,
  serving,
  flash,
  side,
}: {
  label: string;
  value: number;
  sub: string;
  pointsFirst: boolean;
  color: string;
  serving: boolean;
  flash: boolean;
  side: Side;
}) {
  const big = pointsFirst ? sub || '0' : String(value);
  const small = pointsFirst ? `G ${value}` : sub;
  const [bump, setBump] = useState(0);
  const last = useRef(big);
  useEffect(() => {
    if (big !== last.current) {
      last.current = big;
      setBump((n) => n + 1);
    }
  }, [big]);
  return (
    <div
      className={`hud-cell hud-cell-${side} relative flex min-w-[108px] flex-col items-center justify-center px-6 py-2 sm:min-w-[140px]`}
      style={{ ['--cell' as string]: color }}
    >
      <span className="flex items-center gap-1.5 font-display text-sm font-semibold tracking-[0.06em] text-foam/90 sm:text-lg">
        {serving && <span className="serve-dot h-2 w-2 rounded-full" style={{ background: color, boxShadow: `0 0 10px ${color}` }} />}
        {label.toUpperCase()}
      </span>
      <span className="flex items-baseline gap-2">
        <span
          key={bump}
          className={`font-display text-4xl font-bold tabular-nums leading-none sm:text-6xl ${bump ? 'score-bump' : ''}`}
          style={{ color: '#ffffff', textShadow: flash ? `0 0 24px ${color}, 0 0 6px ${color}` : '0 2px 12px rgba(0,0,0,0.6)' }}
        >
          {big}
        </span>
        {small && (
          <span
            className="rounded-md px-1.5 py-0.5 font-display text-base font-semibold leading-none"
            style={{ background: `${color}33`, color }}
            title={pointsFirst ? 'Games won' : 'Points in this game'}
          >
            {small}
          </span>
        )}
      </span>
    </div>
  );
}

function ControllerPill({ controllers, versus }: { controllers: ControllerSeats; versus: boolean }) {
  const count = (controllers[1] ? 1 : 0) + (versus && controllers[2] ? 1 : 0);
  const need = versus ? 2 : 1;
  const ok = count >= need;
  const text = versus ? `${count}/2 Controllers` : ok ? 'Controller Connected' : 'Keyboard mode';
  return (
    <span
      className="flex items-center gap-2 rounded-full border bg-black/45 px-3.5 py-2 text-xs font-semibold text-foam backdrop-blur-md sm:text-sm"
      style={{ borderColor: ok ? 'rgba(74,222,128,0.35)' : 'rgba(255,255,255,0.12)' }}
      title={versus ? `P1 ${controllers[1] ? 'phone' : 'keys'} · P2 ${controllers[2] ? 'phone' : 'keys'}` : undefined}
    >
      <span className={`h-2.5 w-2.5 rounded-full ${ok ? 'bg-emerald-400 shadow-[0_0_10px_#34d399]' : 'bg-white/30'}`} />
      {text}
    </span>
  );
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-full text-foam/90 transition hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-35"
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </button>
  );
}

const IconSound = () => (
  <>
    <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
    <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" />
  </>
);
const IconMuted = () => (
  <>
    <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
    <path d="M17 9l5 6M22 9l-5 6" />
  </>
);
const IconPause = () => (
  <>
    <path d="M8 5v14M16 5v14" strokeWidth={3} />
  </>
);
const IconPlay = () => <path d="M7 5l12 7-12 7V5z" fill="currentColor" />;
const IconRestart = () => (
  <>
    <path d="M4 12a8 8 0 1 0 2.4-5.7" />
    <path d="M4 4v4.5h4.5" />
  </>
);

function Callout({ text, hint, tone, seq, accent }: { text: string; hint: string; tone: CalloutTone; seq: number; accent: string }) {
  if (!text || seq === 0) return null;
  const guess: CalloutTone = /OUT|NET|FAULT|BOWLED|CAUGHT|MISHIT|DROPPED|DOT/.test(text)
    ? 'bad'
    : /SIX|FOUR|WIN|ACE|SMASH|PERFECT|WINNER/.test(text)
      ? 'good'
      : 'neutral';
  const resolved = tone || guess;
  const color = resolved === 'bad' ? '#ff6b7f' : resolved === 'good' ? accent : '#f4f1ea';
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden" aria-live="assertive">
      <div key={seq} className={`hud-callout flex flex-col items-center gap-2 ${hint ? 'hud-callout-long' : ''}`}>
        <p className="whitespace-nowrap font-display text-3xl font-semibold tracking-[0.12em] text-white sm:text-5xl">{text}</p>
        <span className="hud-callout-bar h-[3px] w-16 rounded-full" style={{ background: color, boxShadow: `0 0 14px ${color}` }} />
        {hint && (
          <p className="whitespace-nowrap rounded-full bg-black/50 px-4 py-1.5 text-base font-medium text-foam backdrop-blur sm:text-lg">{hint}</p>
        )}
      </div>
    </div>
  );
}

/** Second pill under the goal: rally count, match context, or the phase. Empty when there is nothing to say. */
function secondLine(snap: GameSnapshot): string {
  if (snap.rally > 1 && (snap.phase === 'playing' || snap.phase === 'point')) return `RALLY ${snap.rally}`;
  if (snap.context) return snap.context.toUpperCase();
  if (snap.phase === 'playing' || snap.phase === 'point') return '';
  return phaseLabel(snap.phase).toUpperCase();
}

export function phaseLabel(phase: string): string {
  if (phase === 'paused') return 'Paused';
  if (phase === 'matchover') return 'Match over';
  if (phase === 'serve') return 'Serve';
  if (phase === 'playing' || phase === 'point') return 'Rally';
  return 'Ready';
}
