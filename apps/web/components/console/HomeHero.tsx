'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { GameCatalogEntry } from '@motionplay/shared';
import { GameShot } from './GameShot';
import { useTilt } from './useTilt';

const CYCLE_MS = 6000;
const STATS = [
  { value: '4', label: 'sports' },
  { value: '2', label: 'players' },
  { value: 'No app', label: 'just scan & swing' },
  { value: '60Hz', label: 'motion' },
];

/**
 * Full-bleed cinematic hero: the live game renders fill the screen and cross-fade, the scene
 * parallaxes with the pointer, neon light beams sweep across, and a phone floats in front leaning
 * with your mouse — the same tilt that steers you in game.
 */
export function HomeHero({ games }: { games: readonly GameCatalogEntry[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const tilt = useTilt<HTMLElement>(3);
  const game = games[index] ?? games[0]!;

  useEffect(() => {
    if (paused || tilt.reduced || games.length < 2) return;
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % games.length), CYCLE_MS);
    return () => window.clearTimeout(timer);
  }, [index, paused, tilt.reduced, games.length]);

  return (
    <section
      ref={tilt.ref}
      onPointerMove={tilt.onPointerMove}
      onPointerLeave={tilt.onPointerLeave}
      className="hero-cinema relative isolate flex min-h-[100svh] items-end overflow-hidden"
      style={{ ['--hero-accent' as string]: game.accent }}
    >
      {/* Live renders */}
      <div className="absolute inset-0 -z-20">
        {games.map((g, i) => (
          <div key={g.id} className="absolute inset-0 transition-opacity duration-1000" style={{ opacity: i === index ? 1 : 0 }} aria-hidden>
            <GameShot
              gameId={g.id}
              priority={i === 0}
              className={`hero-parallax h-full w-full object-cover ${i === index && !tilt.reduced ? 'kenburns-slow' : ''}`}
            />
          </div>
        ))}
      </div>
      {/* Grade: readable text on the left, fade into the page at the bottom. */}
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(5,6,12,0.94)_0%,rgba(5,6,12,0.72)_38%,rgba(5,6,12,0.15)_70%,rgba(5,6,12,0.35)_100%)]" />
      <div className="absolute inset-x-0 bottom-0 -z-10 h-2/5 bg-gradient-to-t from-ink via-ink/70 to-transparent" />
      <div className="absolute inset-x-0 top-0 -z-10 h-40 bg-gradient-to-b from-ink/80 to-transparent" />
      <div className="neon-beam neon-beam-a -z-10" />
      <div className="neon-beam neon-beam-b -z-10" />
      <div className="hero-scan pointer-events-none absolute inset-0 -z-10" />

      <div className="relative mx-auto grid w-full max-w-7xl items-end gap-10 px-6 pb-14 pt-32 lg:grid-cols-[1.25fr_0.75fr]">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 font-mono text-[11px] tracking-[0.2em] text-foam/80 backdrop-blur">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            YOUR PHONE IS THE CONTROLLER
          </p>
          <h1 className="mt-6 font-display text-[clamp(3rem,7.2vw,7rem)] font-bold leading-[0.86] tracking-[-0.03em]">
            <span className="block">Play beyond</span>
            <span className="hero-gradient-text block">the screen.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-foam/75">
            Scan a QR code, hold your phone like a racket or bat, and swing for real. Badminton, table tennis, tennis
            and cricket — solo against the CPU or head-to-head with a friend.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              href={`/play/${game.id}?mode=single`}
              className="group relative overflow-hidden rounded-full px-7 py-4 text-sm font-bold text-ink transition hover:scale-[1.03]"
              style={{ background: game.accent, boxShadow: `0 0 0 1px ${game.accent}, 0 12px 40px -6px ${game.accent}aa` }}
            >
              <span className="relative z-10">Play {game.title} now</span>
              <span className="btn-shine absolute inset-0" />
            </Link>
            <a
              href="#games"
              className="rounded-full border border-white/20 bg-white/5 px-7 py-4 text-sm font-semibold text-foam backdrop-blur transition hover:border-white/50 hover:bg-white/10"
            >
              Browse all sports
            </a>
          </div>
          <dl className="mt-12 grid max-w-xl grid-cols-4 gap-4 border-t border-white/10 pt-6">
            {STATS.map((stat) => (
              <div key={stat.label}>
                <dt className="sr-only">{stat.label}</dt>
                <dd className="font-display text-3xl font-semibold text-foam sm:text-4xl">{stat.value}</dd>
                <dd className="mt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-mist">{stat.label}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="relative hidden h-full flex-col items-end justify-end gap-6 lg:flex">
          <div className="phone-float-hero">
            <div className="rounded-[30px] border border-white/25 bg-black/60 p-3 backdrop-blur-xl" style={{ boxShadow: `0 30px 80px -20px ${game.accent}aa` }}>
              <div className="flex h-56 w-28 flex-col items-center rounded-[22px] border border-white/10 bg-gradient-to-b from-[#16182c] to-ink">
                <div className="mt-3 h-1.5 w-10 rounded-full bg-white/20" />
                <p className="mt-5 font-mono text-[8px] tracking-[0.2em]" style={{ color: game.accent }}>P1 · LINKED</p>
                <div className="mt-6 flex h-16 w-16 items-center justify-center rounded-full border-2" style={{ borderColor: game.accent }}>
                  <span className="h-5 w-5 rounded-full" style={{ background: game.accent, boxShadow: `0 0 18px ${game.accent}` }} />
                </div>
                <p className="mt-6 font-display text-xs font-semibold text-foam">SWING</p>
              </div>
            </div>
          </div>
          <div
            className="flex w-full max-w-sm gap-2 rounded-2xl border border-white/10 bg-black/40 p-2 backdrop-blur-xl"
            role="tablist"
            aria-label="Featured game"
            onPointerEnter={() => setPaused(true)}
            onPointerLeave={() => setPaused(false)}
          >
            {games.map((g, i) => (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={g.title}
                onClick={() => setIndex(i)}
                className="group relative h-14 flex-1 overflow-hidden rounded-xl border transition"
                style={{ borderColor: i === index ? g.accent : 'rgba(255,255,255,0.08)' }}
              >
                <GameShot gameId={g.id} thumb className="h-full w-full object-cover opacity-80 transition group-hover:scale-110 group-hover:opacity-100" />
                {i === index && (
                  <span
                    key={`${g.id}-${paused}`}
                    className={`absolute bottom-0 left-0 h-0.5 ${paused || tilt.reduced ? 'w-full' : 'progress-fill'}`}
                    style={{ background: g.accent, animationDuration: `${CYCLE_MS}ms` }}
                  />
                )}
              </button>
            ))}
          </div>
          <p key={game.id} className="animate-rise font-mono text-[11px] tracking-[0.2em] text-foam/60">
            NOW SHOWING · <span style={{ color: game.accent }}>{game.title.toUpperCase()}</span>
          </p>
        </div>
      </div>
    </section>
  );
}

/** Endless sports ticker between sections. */
export function SportsMarquee() {
  const words = ['BADMINTON', 'TABLE TENNIS', 'LAWN TENNIS', 'CRICKET', 'SWING FOR REAL', 'TWO PHONES · ONE SCREEN'];
  const row = [...words, ...words];
  return (
    <div className="relative overflow-hidden border-y border-white/10 bg-[linear-gradient(90deg,rgba(141,123,255,0.12),rgba(255,79,216,0.08),rgba(62,198,255,0.12))] py-4" aria-hidden>
      <div className="marquee flex w-max gap-10 whitespace-nowrap">
        {row.map((word, i) => (
          <span key={i} className="flex items-center gap-10 font-display text-2xl font-semibold italic tracking-tight text-foam/85 sm:text-3xl">
            {word}
            <span className="h-2 w-2 rotate-45 bg-accent" />
          </span>
        ))}
      </div>
    </div>
  );
}
