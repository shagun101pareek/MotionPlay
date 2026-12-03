'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { GameCatalogEntry } from '@motionplay/shared';
import { GameShot } from './GameShot';
import { useTilt } from './useTilt';

const CYCLE_MS = 5200;

/**
 * Hero "laptop screen": real renders of each game cross-fade on a timer, the whole screen tilts
 * toward the pointer, and the phone in front leans the opposite way — the same tilt you use to
 * steer in game. Hover pauses the cycle; the dots pick a game.
 */
export function HeroStage({ games }: { games: readonly GameCatalogEntry[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const { ref, onPointerMove, onPointerLeave, reduced } = useTilt<HTMLDivElement>(7);
  const game = games[index] ?? games[0]!;

  useEffect(() => {
    if (paused || reduced || games.length < 2) return;
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % games.length), CYCLE_MS);
    return () => window.clearTimeout(timer);
  }, [index, paused, reduced, games.length]);

  return (
    <div
      ref={ref}
      className="hero-stage relative [perspective:1200px]"
      onPointerMove={onPointerMove}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => {
        onPointerLeave();
        setPaused(false);
      }}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div
        className="pointer-events-none absolute -inset-8 rounded-[40px] blur-2xl transition-colors duration-700"
        style={{ background: `radial-gradient(circle at 50% 45%, ${game.accent}44, transparent 65%)` }}
      />
      <div className="tilt-surface relative overflow-hidden rounded-[28px] border border-white/10 bg-navy shadow-glow">
        <div className="relative aspect-[16/9]">
          {games.map((g, i) => (
            <div
              key={g.id}
              className="absolute inset-0 transition-opacity duration-700"
              style={{ opacity: i === index ? 1 : 0 }}
              aria-hidden={i !== index}
            >
              <GameShot
                gameId={g.id}
                priority={i === 0}
                className={`parallax-img h-full w-full object-cover ${i === index && !reduced ? 'kenburns' : ''}`}
              />
            </div>
          ))}
          <div className="glare pointer-events-none absolute inset-0" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-ink via-ink/60 to-transparent" />
          <div key={game.id} className="animate-rise absolute bottom-5 left-5">
            <p className="font-mono text-[10px] tracking-[0.2em]" style={{ color: game.accent }}>
              LIVE ENGINE RENDER
            </p>
            <Link href={`/play/${game.id}`} className="mt-1 block font-display text-2xl hover:underline">
              {game.title}
            </Link>
          </div>
          <div className="absolute right-4 top-4 rounded-full bg-ink/60 px-2.5 py-2 backdrop-blur">
            <div className="flex gap-1.5" role="tablist" aria-label="Preview game">
              {games.map((g, i) => (
                <button
                  key={g.id}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  aria-label={g.title}
                  onClick={() => setIndex(i)}
                  className="relative h-1.5 overflow-hidden rounded-full bg-white/20 transition-all duration-300"
                  style={{ width: i === index ? 28 : 10 }}
                >
                  {i === index && (
                    <span
                      key={`${g.id}-${paused}`}
                      className={`absolute inset-y-0 left-0 rounded-full ${paused || reduced ? 'w-full' : 'progress-fill'}`}
                      style={{ background: g.accent, animationDuration: `${CYCLE_MS}ms` }}
                    />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* The phone leans with the pointer — the same tilt that steers your player. */}
      <div className="phone-float absolute -bottom-6 -right-2 sm:right-4">
        <div
          className="rounded-[22px] border border-white/20 bg-panel/95 p-2.5 shadow-glow backdrop-blur"
          style={{ boxShadow: `0 20px 50px -12px ${game.accent}66` }}
        >
          <div className="flex h-32 w-[68px] flex-col items-center rounded-2xl border border-white/15 bg-ink">
            <div className="mt-2 h-1.5 w-8 rounded-full bg-white/20" />
            <div
              className="mt-5 flex h-11 w-11 items-center justify-center rounded-full border-2 transition-colors duration-700"
              style={{ borderColor: game.accent }}
            >
              <span className="h-3 w-3 rounded-full transition-colors duration-700" style={{ background: game.accent }} />
            </div>
            <p className="mt-4 font-mono text-[7px] tracking-[0.14em] text-mist">P1 · SWING</p>
          </div>
        </div>
      </div>
    </div>
  );
}
