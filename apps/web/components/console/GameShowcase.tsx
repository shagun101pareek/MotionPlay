'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameCatalogEntry, GameId } from '@motionplay/shared';
import { GameShot } from './GameShot';
import { useTilt } from './useTilt';

const AUTOPLAY_MS = 7000;

const MOVES: Record<GameId, string[]> = {
  badminton: ['Tilt to glide across court', 'Overhead swing = smash', 'Wrist flick = drop shot'],
  'table-tennis': ['Tilt to place the bat', 'Turn the phone face to aim', 'Swing after the bounce'],
  tennis: ['Tilt to cover the baseline', 'Overhead swing to serve', 'Forehand · backhand · smash'],
  cricket: ['Swing to drive, pull or loft', 'Bowl with your phone in 2P', 'Runs come from where the ball goes'],
};

const VENUE: Record<GameId, string> = {
  badminton: 'Indoor arena · sprung wood court',
  'table-tennis': 'First-person · arena lights',
  tennis: 'Grass centre court · floodlights',
  cricket: 'Floodlit stadium · 11 fielders',
};

/** Interactive selector for the four playable games: hover, click, or use ← → to browse. */
export function GameShowcase({ games }: { games: readonly GameCatalogEntry[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const tilt = useTilt<HTMLDivElement>(4);
  const game = games[index] ?? games[0]!;
  const id = game.id as GameId;

  const move = useCallback(
    (delta: number) => setIndex((current) => (current + delta + games.length) % games.length),
    [games.length],
  );

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault();
        move(1);
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        move(-1);
      }
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, [move]);

  // Auto-advance like a console attract screen; any hover or focus inside pauses it.
  useEffect(() => {
    if (paused || tilt.reduced) return;
    const timer = window.setTimeout(() => move(1), AUTOPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [index, paused, tilt.reduced, move]);

  return (
    <section className="mt-20" aria-labelledby="showcase-title">
      <p className="font-mono text-[11px] tracking-[0.22em]" style={{ color: game.accent }}>
        CHOOSE YOUR SPORT
      </p>
      <h2 id="showcase-title" className="mt-2 font-display text-3xl sm:text-4xl">
        Four sports. One phone. Real swings.
      </h2>

      <div
        className="relative mt-6 overflow-hidden rounded-[32px] border border-white/10 transition-colors duration-500"
        style={{ background: `radial-gradient(140% 90% at 100% 0%, ${game.accentSoft} 0%, #0b0f1a 55%, #07080d 100%)` }}
        onPointerEnter={() => setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
      >
        <div className="grid lg:grid-cols-[1.25fr_0.75fr]">
          <div
            ref={tilt.ref}
            onPointerMove={tilt.onPointerMove}
            onPointerLeave={tilt.onPointerLeave}
            className="showcase-stage relative min-h-[260px] overflow-hidden lg:min-h-[420px]"
          >
            {games.map((g, i) => (
              <div
                key={g.id}
                className="absolute inset-0 transition-all duration-700"
                style={{ opacity: i === index ? 1 : 0, transform: i === index ? 'scale(1)' : 'scale(1.06)' }}
                aria-hidden={i !== index}
              >
                <GameShot
                  gameId={g.id}
                  alt={i === index ? `${g.title} in-game view` : undefined}
                  className={`parallax-img h-full w-full object-cover ${i === index && !tilt.reduced ? 'kenburns' : ''}`}
                />
              </div>
            ))}
            <div className="glare pointer-events-none absolute inset-0" />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#07080d]/90 max-lg:bg-gradient-to-t" />
            <span
              className="absolute left-5 top-5 rounded-full px-3 py-1 font-mono text-[10px] tracking-[0.18em] text-ink"
              style={{ background: game.accent }}
            >
              {VENUE[id].toUpperCase()}
            </span>
          </div>

          <div className="relative flex flex-col justify-between gap-6 p-6 sm:p-8">
            <div key={game.id} className="animate-rise">
              <p className="font-mono text-[11px] tracking-[0.2em] text-foam/60">
                {game.genre.toUpperCase()} · {game.players.toUpperCase()}
              </p>
              <h3 className="mt-2 font-display text-5xl" style={{ color: game.accent }}>
                {game.title}
              </h3>
              <p className="mt-3 text-sm leading-7 text-mist">{game.summary}</p>
              <ul className="mt-4 space-y-1.5 text-sm">
                {MOVES[id].map((line) => (
                  <li key={line} className="flex items-center gap-2 text-foam/85">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: game.accent }} />
                    {line}
                  </li>
                ))}
              </ul>
              <p className="mt-4 font-mono text-[11px] tracking-[0.14em] text-foam/50">{game.pointsLabel.toUpperCase()}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href={`/play/${game.id}?mode=single`}
                className="rounded-full px-6 py-3 text-sm font-semibold text-ink transition hover:brightness-110"
                style={{ background: game.accent, boxShadow: `0 0 32px ${game.accent}55` }}
              >
                Solo vs CPU
              </Link>
              <Link
                href={`/play/${game.id}?mode=versus`}
                className="rounded-full border border-white/20 bg-white/5 px-6 py-3 text-sm font-semibold text-foam transition hover:border-white/40"
              >
                2 Players
              </Link>
            </div>
          </div>
        </div>

        <div ref={listRef} role="tablist" aria-label="Playable games" className="grid grid-cols-2 border-t border-white/10 sm:grid-cols-4">
          {games.map((g, i) => {
            const active = i === index;
            return (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onPointerEnter={() => setIndex(i)}
                onFocus={() => setIndex(i)}
                onClick={() => setIndex(i)}
                className="group relative flex items-center gap-3 px-4 py-4 text-left outline-none transition focus-visible:bg-white/5"
              >
                <span className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-white/5">
                  {active && (
                    <span
                      key={`${g.id}-${paused}`}
                      className={`absolute inset-y-0 left-0 ${paused || tilt.reduced ? 'w-full' : 'progress-fill'}`}
                      style={{ background: g.accent, animationDuration: `${AUTOPLAY_MS}ms` }}
                    />
                  )}
                </span>
                <span
                  className="h-10 w-14 shrink-0 overflow-hidden rounded-lg border transition duration-300 group-hover:scale-105"
                  style={{ borderColor: active ? g.accent : 'rgba(255,255,255,0.1)' }}
                >
                  <GameShot gameId={g.id} thumb className="h-full w-full object-cover" />
                </span>
                <span>
                  <span className="block font-display text-lg leading-tight" style={{ color: active ? g.accent : undefined }}>
                    {g.title}
                  </span>
                  <span className="block text-[11px] text-mist">{g.players}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
