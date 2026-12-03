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
import { GameShowcase } from './GameShowcase';
import { HeroStage } from './HeroStage';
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

      <header className="relative z-20 mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-5">
        <Link href="/" aria-label="MotionPlay home">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-mist md:flex">
          <a href="#top" className="hover:text-foam">Home</a>
          <a href="#library" className="hover:text-foam">Explore Games</a>
          <a href="#how" className="hover:text-foam">How It Works</a>
        </nav>
        <StatusPill live={server === 'online'}>
          {server === 'online' ? 'Console online' : server === 'offline' ? 'Console offline' : 'Connecting'}
        </StatusPill>
      </header>

      <main id="top" className="relative z-10 mx-auto max-w-6xl px-6 pb-24">
        <section className="grid items-center gap-10 pt-6 lg:grid-cols-[1.05fr_0.95fr] lg:pt-10">
          <div className="animate-rise">
            <p className="font-mono text-[11px] tracking-[0.28em] text-signal">YOUR PHONE. YOUR MOVEMENT. YOUR GAME.</p>
            <h1 className="mt-4 max-w-xl font-display text-5xl font-semibold leading-[0.94] sm:text-7xl">
              Play Beyond the Screen.
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-8 text-mist">
              Turn your smartphone into a motion-powered controller and experience sports games in an entirely new way.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#library" className="rounded-full bg-accent px-6 py-3 text-sm font-semibold text-white shadow-glow transition hover:brightness-110">
                Explore Games
              </a>
              <a href="#how" className="rounded-full border border-white/15 bg-white/5 px-6 py-3 text-sm font-semibold backdrop-blur transition hover:border-signal/40 hover:text-signal">
                How It Works
              </a>
            </div>
          </div>

          <div className="relative animate-rise">
            <HeroStage games={playable} />
          </div>
        </section>

        <GameShowcase games={playable} />

        <section id="library" className="mt-24 scroll-mt-24">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] tracking-[0.22em] text-signal">LIBRARY</p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl">Sports game console</h2>
            </div>
            <p className="max-w-sm text-sm leading-6 text-mist">
              Four fully playable sports, solo or head-to-head with two phones. More racket titles on the way.
            </p>
          </div>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {GAME_CATALOG.map((game, index) => {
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

        <section id="how" className="mt-24 scroll-mt-24 grid gap-10 lg:grid-cols-[0.95fr_1.05fr]">
          <div>
            <p className="font-mono text-[11px] tracking-[0.22em] text-accent">SETUP</p>
            <h2 className="mt-2 font-display text-3xl sm:text-4xl">How it works</h2>
            <ol className="mt-8 space-y-6">
              {steps.map((step) => (
                <li key={step.n} className="grid grid-cols-[auto_1fr] gap-4">
                  <span className="font-mono text-xs tracking-[0.16em] text-signal">{step.n}</span>
                  <span>
                    <span className="block font-medium">{step.title}</span>
                    <span className="mt-1 block text-sm leading-6 text-mist">{step.body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <div className="self-start rounded-[28px] border border-white/10 bg-gradient-to-br from-navy to-panel px-6 py-7">
            <p className="font-mono text-[11px] tracking-[0.2em] text-signal">SESSION</p>
            <h3 className="mt-2 font-display text-2xl">
              {liveRoom ? 'A session is still open' : 'Ready when you are'}
            </h3>
            <p className="mt-3 text-sm leading-6 text-mist">
              {liveRoom
                ? `Room ${liveRoom} is still on this browser. Return to keep playing, or start a new title from the library.`
                : 'Create a session from any playable game. The QR code pairs your phone as the motion controller.'}
            </p>
            {liveRoom && (
              <Link href={`/game/${liveRoom}`} className="mt-5 inline-flex rounded-full bg-accent px-5 py-3 text-sm font-semibold text-white">
                Return to match
              </Link>
            )}
          </div>
        </section>

        <section className="mt-24">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] tracking-[0.22em] text-signal">CONTROLLER</p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl">Phone becomes the pad</h2>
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
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-10 sm:flex-row sm:items-start sm:justify-between">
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
                <li><a href="#library" className="hover:text-foam">Explore games</a></li>
                <li><a href="#top" className="hover:text-foam">About</a></li>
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
