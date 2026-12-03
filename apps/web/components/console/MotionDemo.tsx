'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from './useTilt';

type Shot = 'Forehand' | 'Backhand' | 'Smash' | 'Drop shot';
type Move = 'Tilt' | 'Swing' | 'Rotate' | 'Tap';

const MOTIONS: Array<{ title: Move; body: string }> = [
  { title: 'Tilt', body: 'Lean the phone to cover the court or crease.' },
  { title: 'Swing', body: 'A real swing becomes a forehand, backhand, smash or drop — at its peak, not after.' },
  { title: 'Rotate', body: 'Wrist angle shapes shot direction and racket face.' },
  { title: 'Tap', body: 'Tap to serve, bowl or start. Touch buttons are there as a fallback.' },
];

/** px per ms of pointer speed that counts as a swing (≈ a quick flick of the wrist). */
const SWING_SPEED = 1.6;

/**
 * Try the controller with the mouse (or a finger): move over the pad to tilt the phone, flick fast
 * to swing — the pad classifies the stroke the way the phone does, by direction and speed —
 * and click to serve. The matching motion card lights up.
 */
export function MotionDemo() {
  const padRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const last = useRef<{ x: number; y: number; t: number } | null>(null);
  const cooldown = useRef(0);
  const [shot, setShot] = useState<{ kind: Shot | 'Serve'; power: number; id: number } | null>(null);
  const [active, setActive] = useState<Move | null>(null);
  const activeTimer = useRef(0);
  const reduced = useReducedMotion();

  const flash = useCallback((move: Move, ms = 700) => {
    setActive(move);
    window.clearTimeout(activeTimer.current);
    activeTimer.current = window.setTimeout(() => setActive(null), ms);
  }, []);

  useEffect(() => () => window.clearTimeout(activeTimer.current), []);

  const onMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const pad = padRef.current;
    const phone = phoneRef.current;
    if (!pad || !phone) return;
    const rect = pad.getBoundingClientRect();
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    if (!reduced) {
      phone.style.transform = `rotateY(${(nx * 28).toFixed(1)}deg) rotateX(${(-ny * 22).toFixed(1)}deg) rotateZ(${(nx * 6).toFixed(1)}deg)`;
    }
    const now = performance.now();
    const prev = last.current;
    last.current = { x: event.clientX, y: event.clientY, t: now };
    if (!prev) return;
    const dt = Math.max(1, now - prev.t);
    const vx = (event.clientX - prev.x) / dt;
    const vy = (event.clientY - prev.y) / dt;
    const speed = Math.hypot(vx, vy);
    if (speed > SWING_SPEED && now > cooldown.current) {
      cooldown.current = now + 450;
      const kind: Shot = Math.abs(vy) > Math.abs(vx) * 1.2 ? (vy < 0 ? 'Smash' : 'Drop shot') : vx > 0 ? 'Forehand' : 'Backhand';
      setShot({ kind, power: Math.min(1, speed / (SWING_SPEED * 3)), id: now });
      flash('Swing', 900);
      if (!reduced) {
        phone.animate(
          [
            { transform: phone.style.transform },
            { transform: `${phone.style.transform} rotateZ(${vx > 0 ? -35 : 35}deg) scale(1.06)` },
            { transform: phone.style.transform },
          ],
          { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' },
        );
      }
    } else if (speed > 0.05 && active !== 'Swing') {
      flash(Math.abs(nx) > 0.75 ? 'Rotate' : 'Tilt', 400);
    }
  };

  const onLeave = () => {
    last.current = null;
    if (phoneRef.current) phoneRef.current.style.transform = '';
  };

  const serve = () => {
    setShot({ kind: 'Serve', power: 0.6, id: performance.now() });
    flash('Tap');
  };

  return (
    <div className="mt-8 grid items-center gap-8 lg:grid-cols-[0.9fr_1.1fr]">
      <div
        ref={padRef}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        onPointerDown={serve}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            serve();
          } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            setShot({ kind: event.key === 'ArrowRight' ? 'Forehand' : 'Backhand', power: 0.7, id: performance.now() });
            flash('Swing', 900);
          }
        }}
        tabIndex={0}
        role="application"
        aria-label="Motion demo pad. Move the pointer to tilt, flick fast to swing, click to serve. With the keyboard: arrow keys swing, Enter serves."
        className="relative mx-auto flex h-80 w-full max-w-sm cursor-crosshair touch-none select-none items-center justify-center overflow-hidden rounded-[32px] border border-white/10 bg-[radial-gradient(circle_at_50%_35%,rgba(141,123,255,0.22),transparent_60%),linear-gradient(180deg,#121628,#0a0c14)] shadow-glow outline-none focus-visible:ring-2 focus-visible:ring-accent [perspective:900px]"
      >
        <div className="pointer-events-none absolute inset-8 rounded-full border border-signal/15" />
        <div className="pointer-events-none absolute inset-16 rounded-full border border-signal/10" />
        <div
          ref={phoneRef}
          className="pointer-events-none relative h-48 w-24 rounded-[22px] border border-white/25 bg-ink p-2.5 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.8)] transition-transform duration-150 ease-out [transform-style:preserve-3d]"
        >
          <div className="flex h-full flex-col items-center rounded-2xl bg-gradient-to-b from-panel to-ink">
            <div className="mt-3 h-1.5 w-10 rounded-full bg-white/15" />
            <div className="mt-9 flex h-12 w-12 items-center justify-center rounded-full border-2 border-accent/70">
              <span className="h-3 w-3 rounded-full bg-accent" />
            </div>
            <p className="mt-7 font-mono text-[9px] tracking-[0.16em] text-mist">SWING</p>
          </div>
        </div>
        {shot && (
          <div key={shot.id} className="swing-pop pointer-events-none absolute inset-x-0 top-6 text-center">
            <p className="font-display text-3xl font-semibold text-foam drop-shadow-[0_4px_20px_rgba(141,123,255,0.7)]">
              {shot.kind}!
            </p>
            <div className="mx-auto mt-2 h-1.5 w-32 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-signal to-accent" style={{ width: `${Math.round(shot.power * 100)}%` }} />
            </div>
          </div>
        )}
        <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center font-mono text-[10px] tracking-[0.16em] text-mist">
          MOVE TO TILT · FLICK TO SWING · CLICK TO SERVE
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {MOTIONS.map((motion) => {
          const on = active === motion.title;
          return (
            <div
              key={motion.title}
              className={`rounded-[22px] border px-5 py-5 transition duration-300 ${
                on ? 'scale-[1.02] border-accent/60 bg-accent/10 shadow-glow' : 'border-white/8 bg-panel/70'
              }`}
            >
              <h3 className="flex items-center gap-2 font-display text-xl text-accent">
                {motion.title}
                <span className={`h-2 w-2 rounded-full bg-signal transition-opacity ${on ? 'opacity-100' : 'opacity-0'}`} />
              </h3>
              <p className="mt-2 text-sm leading-6 text-mist">{motion.body}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
