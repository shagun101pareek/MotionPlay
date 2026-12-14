'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { GAME_CATALOG, getGame, getPlayableGames } from '@motionplay/shared';
import type { GameId } from '@motionplay/shared';
import { Logo } from '@/components/shared/Logo';
import { StatusPill } from '@/components/shared/StatusPill';
import { useSocketStatus } from '@/hooks/useSocketStatus';
import { readHistory, type MatchRecord } from '@/lib/history';
import { readHostRoom } from '@/lib/session';
import { getServerBaseUrl } from '@/lib/urls';
import { GameShot } from './GameShot';
import { GamePosters } from './GamePosters';
import { HomeHero, SportsMarquee } from './HomeHero';
import { MotionDemo } from './MotionDemo';
import { TiltCard } from './TiltCard';

const steps = [
  { n: '01', title: 'Pick your game', body: 'Choose badminton, table tennis, lawn tennis, or cricket from the library.' },
  { n: '02', title: 'Scan the QR code', body: 'Your phone opens a controller page instantly — no app install.' },
  { n: '03', title: 'Set your grip', body: 'Hold the phone like a racket or bat and tap once. Playing a friend? They scan their own code.' },
  { n: '04', title: 'Move, swing and play', body: 'Tilt to move. Swing to hit. The laptop renders the rally in real time.' },
];

export function ConsoleHome() {
  const server = useSocketStatus();
  const [history, setHistory] = useState<MatchRecord[]>([]);
  const [liveRoom, setLiveRoom] = useState<string | null>(null);
  const playable = useMemo(() => getPlayableGames(), []);

  useEffect(() => {
    setHistory(readHistory());
    const saved = readHostRoom();
    if (!saved) return;
    let cancelled = false;
    void fetch(`${getServerBaseUrl()}/rooms/${saved.roomId}`)
      .then((response) => {
        if (!response.ok) return;
        if (!cancelled) setLiveRoom(saved.roomId);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-ink text-foam">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_20%_0%,rgba(141,123,255,0.18),transparent_42%),radial-gradient(ellipse_at_85%_10%,rgba(62,198,255,0.12),transparent_38%),linear-gradient(180deg,#0a0c14_0%,#07080d_40%,#07080d_100%)]" />
      <div className="pointer-events-none absolute inset-0 opacity-[0.035] [background-image:linear-gradient(rgba(244,241,234,0.7)_1px,transparent_1px),linear-gradient(90deg,rgba(244,241,234,0.7)_1px,transparent_1px)] [background-size:48px_48px]" />

      <header className="absolute inset-x-0 top-0 z-30">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-5">
          <Link href="/" aria-label="MotionPlay home" className="rounded-full bg-black/25 px-3 py-1.5 backdrop-blur">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-1 rounded-full border border-white/10 bg-black/30 p-1 text-sm text-foam/75 backdrop-blur-md md:flex">
            <a href="#games" className="rounded-full px-4 py-1.5 transition hover:bg-white/10 hover:text-foam">Games</a>
            <a href="#how" className="rounded-full px-4 py-1.5 transition hover:bg-white/10 hover:text-foam">How it works</a>
            <a href="#pad" className="rounded-full px-4 py-1.5 transition hover:bg-white/10 hover:text-foam">Try a swing</a>
          </nav>
          <StatusPill live={server === 'online'}>
            {server === 'online' ? 'Console online' : server === 'offline' ? 'Console offline' : 'Connecting'}
          </StatusPill>
        </div>
      </header>

      <HomeHero games={playable} />
      <SportsMarquee />

      <main id="top" className="relative z-10 mx-auto max-w-7xl px-6 pb-24 pt-20">
        <GamePosters games={playable} />

        <section id="library" className="mt-24 scroll-mt-24">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] tracking-[0.22em] text-warn">NEXT ON COURT</p>
              <h2 className="mt-2 font-display text-3xl font-semibold sm:text-4xl">More arenas are coming</h2>
            </div>
            <p className="max-w-sm text-sm leading-6 text-mist">
              The same phone controller, new rules and new venues. These are in development.
            </p>
          </div>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {GAME_CATALOG.filter((game) => game.status !== 'playable').map((game, index) => {
              const playableCard = game.status === 'playable';
              const body = (
                <>
                  <GameShot
                    gameId={game.id}
                    className={`absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-[1.08] ${
                      playableCard ? '' : 'opacity-70 grayscale-[35%]'
                    }`}
                  />
                  <div className="relative mt-auto bg-gradient-to-t from-ink via-ink/85 to-transparent px-5 pb-5 pt-24">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-2xl transition-colors group-hover:text-accent">{game.title}</h3>
                      <span
                        className={`shrink-0 font-mono text-[10px] tracking-[0.14em] ${
                          playableCard ? 'text-signal' : 'text-warn'
                        }`}
                      >
                        {playableCard ? 'PLAYABLE' : 'COMING SOON'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-mist">{game.genre}</p>
                    <p className="mt-2 line-clamp-2 text-sm leading-6 text-mist">{game.summary}</p>
                    {playableCard ? (
                      <span className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-foam">
                        Play
                        <span className="transition-transform duration-300 group-hover:translate-x-1" aria-hidden>
                          →
                        </span>
                      </span>
                    ) : (
                      <span className="mt-4 inline-flex text-sm font-semibold text-mist">In development</span>
                    )}
                  </div>
                </>
              );

              const className =
                'group relative flex min-h-[300px] flex-col overflow-hidden rounded-[24px] border border-white/8 bg-navy outline-none hover:border-accent/40 hover:shadow-glow focus-visible:ring-2 focus-visible:ring-accent';

              return (
                <TiltCard
                  key={game.id}
                  href={playableCard ? `/play/${game.id}` : undefined}
                  className={playableCard ? className : `${className} cursor-default opacity-95`}
                  style={{ animationDelay: `${index * 50}ms` }}
                >
                  {body}
                </TiltCard>
              );
            })}
          </div>
        </section>

        <section id="how" className="mt-28 scroll-mt-24">
          <p className="font-mono text-[11px] tracking-[0.24em] text-accent">SETUP IN 30 SECONDS</p>
          <h2 className="mt-3 font-display text-5xl font-bold tracking-tight sm:text-6xl">
            Laptop is the arena.
            <br />
            <span className="hero-gradient-text">Phone is the racket.</span>
          </h2>
          <ol className="relative mt-12 grid gap-4 md:grid-cols-4">
            <span className="steps-line pointer-events-none absolute left-0 right-0 top-[38px] hidden h-px md:block" aria-hidden />
            {steps.map((step, i) => (
              <li
                key={step.n}
                className="step-card group relative rounded-[24px] border border-white/10 bg-white/[0.03] p-6 backdrop-blur transition duration-500 hover:-translate-y-1.5 hover:border-accent/50 hover:bg-white/[0.06]"
                style={{ animationDelay: `${i * 120}ms` }}
              >
                <span className="relative z-10 flex h-12 w-12 items-center justify-center rounded-2xl border border-accent/40 bg-ink font-display text-lg font-bold text-accent shadow-[0_0_24px_-4px_rgba(141,123,255,0.7)] transition group-hover:scale-110">
                  {step.n}
                </span>
                <h3 className="mt-6 font-display text-xl font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-mist">{step.body}</p>
              </li>
            ))}
          </ol>
          {liveRoom && (
            <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-[24px] border border-accent/30 bg-[linear-gradient(90deg,rgba(141,123,255,0.18),rgba(62,198,255,0.08))] px-6 py-5">
              <div>
                <p className="font-mono text-[11px] tracking-[0.2em] text-signal">SESSION STILL OPEN</p>
                <p className="mt-1 text-sm text-foam/85">Room {liveRoom} is still running on this browser.</p>
              </div>
              <Link href={`/game/${liveRoom}`} className="rounded-full bg-accent px-6 py-3 text-sm font-semibold text-white shadow-glow transition hover:brightness-110">
                Return to match
              </Link>
            </div>
          )}
        </section>

        <section id="pad" className="mt-28 scroll-mt-24">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] tracking-[0.24em] text-signal">TRY IT RIGHT HERE</p>
              <h2 className="mt-3 font-display text-5xl font-bold tracking-tight sm:text-6xl">
                Feel the <span className="hero-gradient-text">swing.</span>
              </h2>
              <p className="mt-2 max-w-md text-sm leading-6 text-mist">Try it here: move over the pad, then flick fast — it reads your swing the way the phone does.</p>
            </div>
          </div>
          <MotionDemo />
        </section>

        {history.length > 0 && (
          <section className="mt-20">
            <h2 className="font-display text-3xl">Recent matches</h2>
            <ul className="mt-5 divide-y divide-white/10">
              {history.map((match) => (
                <li key={match.id} className="flex items-center justify-between gap-4 py-4">
                  <span>
                    <span className="block font-medium">{titleFor(match.gameId)}</span>
                    <span className="text-sm text-mist">{new Date(match.playedAt).toLocaleString()}</span>
                  </span>
                  <span className="font-mono text-sm">
                    {match.result === 'win' ? 'Won' : 'Lost'} {match.player}–{match.opponent}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      <footer className="relative z-10 border-t border-white/10 bg-navy/40">
        <div className="mx-auto flex max-w-7xl flex-col gap-8 px-6 py-10 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Logo />
            <p className="mt-3 max-w-xs text-sm leading-6 text-mist">
              Motion-controlled sports on your laptop. Your phone is the controller.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 text-sm text-mist sm:grid-cols-3">
            <div>
              <p className="font-mono text-[10px] tracking-[0.18em] text-signal">LIBRARY</p>
              <ul className="mt-3 space-y-2">
                {playable.map((game) => (
                  <li key={game.id}>
                    <Link href={`/play/${game.id}`} className="hover:text-foam">{game.title}</Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-mono text-[10px] tracking-[0.18em] text-signal">GUIDE</p>
              <ul className="mt-3 space-y-2">
                <li><a href="#how" className="hover:text-foam">How it works</a></li>
                <li><a href="#games" className="hover:text-foam">Explore games</a></li>
                <li><a href="#pad" className="hover:text-foam">Try a swing</a></li>
              </ul>
            </div>
            <div>
              <p className="font-mono text-[10px] tracking-[0.18em] text-signal">BUILD</p>
              <p className="mt-3">MotionPlay v0.1.0</p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

function titleFor(id: GameId): string {
  try {
    return getGame(id).title;
  } catch {
    return id;
  }
}
