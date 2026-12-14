'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { GameCatalogEntry, GameId } from '@motionplay/shared';
import { GameShot } from './GameShot';

const MOVES: Record<GameId, string[]> = {
  badminton: ['Tilt to glide across court', 'Overhead swing = smash', 'Wrist flick = drop shot'],
  'table-tennis': ['Tilt to place the bat', 'Turn the phone face to aim', 'Swing after the bounce'],
  tennis: ['Tilt to cover the baseline', 'Overhead swing to serve', 'Forehand · backhand · smash'],
  cricket: ['Swing to drive, pull or loft', 'Bowl with your phone in 2P', 'Runs come from where the ball goes'],
};

const VENUE: Record<GameId, string> = {
  badminton: 'Indoor arena',
  'table-tennis': 'Neon night session',
  tennis: 'Grass centre court',
  cricket: 'Floodlit stadium',
};

/**
 * Expanding poster wall: four tall game posters side by side; the one you hover or focus opens
 * up to show the venue, the moves and the play buttons. Stacks vertically on small screens.
 */
export function GamePosters({ games }: { games: readonly GameCatalogEntry[] }) {
  const [active, setActive] = useState(0);
  return (
    <section id="games" className="scroll-mt-20" aria-labelledby="games-title">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="font-mono text-[11px] tracking-[0.24em] text-signal">CHOOSE YOUR ARENA</p>
          <h2 id="games-title" className="mt-3 font-display text-5xl font-bold leading-[0.95] tracking-tight sm:text-6xl">
            Four sports.
            <br />
            <span className="hero-gradient-text">One phone.</span>
          </h2>
        </div>
        <p className="max-w-sm text-sm leading-6 text-mist">
          Hover a poster to open it. Every game plays solo against the CPU or head-to-head — each player scans their own
          QR code.
        </p>
      </div>

      <div className="mt-10 flex flex-col gap-3 lg:h-[560px] lg:flex-row">
        {games.map((game, i) => {
          const open = i === active;
          const id = game.id as GameId;
          return (
            <div
              key={game.id}
              role="group"
              aria-label={game.title}
              tabIndex={0}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              className="poster group relative min-h-[220px] overflow-hidden rounded-[28px] border outline-none transition-[flex-grow,border-color,box-shadow] duration-700 ease-[cubic-bezier(0.2,0.8,0.2,1)] focus-visible:ring-2 focus-visible:ring-accent lg:min-h-0"
              style={{
                flexGrow: open ? 3.4 : 1,
                flexBasis: 0,
                borderColor: open ? game.accent : 'rgba(255,255,255,0.08)',
                boxShadow: open ? `0 30px 80px -30px ${game.accent}` : 'none',
              }}
            >
              <GameShot
                gameId={game.id}
                className={`absolute inset-0 h-full w-full object-cover transition duration-[1200ms] ${open ? 'scale-100' : 'scale-125 saturate-50'}`}
              />
              <div className={`absolute inset-0 transition-opacity duration-700 ${open ? 'opacity-100' : 'opacity-0'} bg-gradient-to-t from-ink via-ink/55 to-transparent`} />
              <div className={`absolute inset-0 transition-opacity duration-700 ${open ? 'opacity-0' : 'opacity-100'} bg-ink/65`} />

              {/* Collapsed: big number + vertical title */}
              <div className={`absolute inset-0 flex flex-col items-center justify-between py-6 transition-opacity duration-500 ${open ? 'opacity-0' : 'opacity-100'}`}>
                <span className="font-mono text-xs tracking-[0.2em]" style={{ color: game.accent }}>
                  0{i + 1}
                </span>
                <span className="poster-vertical font-display text-3xl font-bold tracking-tight text-foam">{game.title}</span>
                <span className="h-2 w-2 rounded-full" style={{ background: game.accent, boxShadow: `0 0 12px ${game.accent}` }} />
              </div>

              {/* Open: details */}
              <div
                className={`absolute inset-x-0 bottom-0 p-6 transition-all duration-700 sm:p-8 ${
                  open ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-6 opacity-0'
                }`}
                aria-hidden={!open}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full px-3 py-1 font-mono text-[10px] font-semibold tracking-[0.16em] text-ink" style={{ background: game.accent }}>
                    0{i + 1} · {VENUE[id].toUpperCase()}
                  </span>
                  <span className="rounded-full border border-white/20 bg-black/40 px-3 py-1 font-mono text-[10px] tracking-[0.16em] text-foam/80 backdrop-blur">
                    {game.pointsLabel.toUpperCase()}
                  </span>
                </div>
                <h3 className="mt-4 font-display text-5xl font-bold tracking-tight sm:text-6xl">{game.title}</h3>
                <p className="mt-3 max-w-lg text-sm leading-6 text-foam/80">{game.summary}</p>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {MOVES[id].map((move) => (
                    <li key={move} className="rounded-full border border-white/15 bg-black/40 px-3 py-1.5 text-xs text-foam/90 backdrop-blur">
                      {move}
                    </li>
                  ))}
                </ul>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link
                    href={`/play/${game.id}?mode=single`}
                    tabIndex={open ? 0 : -1}
                    className="group/btn relative overflow-hidden rounded-full px-6 py-3 text-sm font-bold text-ink transition hover:scale-[1.03]"
                    style={{ background: game.accent, boxShadow: `0 10px 30px -8px ${game.accent}` }}
                  >
                    <span className="relative z-10">Solo vs CPU</span>
                    <span className="btn-shine absolute inset-0" />
                  </Link>
                  <Link
                    href={`/play/${game.id}?mode=versus`}
                    tabIndex={open ? 0 : -1}
                    className="rounded-full border border-white/30 bg-black/40 px-6 py-3 text-sm font-semibold text-foam backdrop-blur transition hover:border-white/60"
                  >
                    2 Players
                  </Link>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
