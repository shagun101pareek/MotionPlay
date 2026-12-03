'use client';

import { useEffect, useRef, useState } from 'react';
import type { Difficulty, GameId, PlayMode } from '@motionplay/shared';
import { loadRuntime } from '@/games/runtime';
import { createFixedStepper, type GameRuntime } from '@/games/engine/runtime';

/** Hosts one game runtime: loads its chunk, runs a fixed-cap rAF loop, keeps the canvas sized. */
export function ThreeStage({ gameId, difficulty, mode }: { gameId: GameId; difficulty: Difficulty; mode: PlayMode }) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const parent = parentRef.current;
    if (!parent) return;
    let cancelled = false;
    let runtime: GameRuntime | null = null;
    let raf = 0;
    let observer: ResizeObserver | null = null;

    loadRuntime(gameId)
      .then((factory) => {
        if (cancelled) return;
        runtime = factory(parent, difficulty, mode);
        const active = runtime;
        observer = new ResizeObserver(() => active.resize(parent.clientWidth, parent.clientHeight));
        observer.observe(parent);
        active.resize(parent.clientWidth, parent.clientHeight);
        let last = performance.now();
        const advance = createFixedStepper();
        const loop = (now: number) => {
          raf = requestAnimationFrame(loop);
          const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
          last = now;
          advance(dt, (step) => active.update(step));
          active.render(dt, now / 1000);
        };
        raf = requestAnimationFrame(loop);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : 'This game failed to load.');
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      observer?.disconnect();
      runtime?.dispose();
    };
  }, [gameId, difficulty, mode]);

  return (
    <div ref={parentRef} className="relative h-full w-full overflow-hidden">
      {error && (
        <div className="absolute inset-0 grid place-items-center bg-black/70 p-6 text-center text-sm text-white/80" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
