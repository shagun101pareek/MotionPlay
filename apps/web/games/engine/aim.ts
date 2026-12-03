/**
 * Shot solver shared by every ball game.
 *
 * Root cause this replaces: shots used to be launched with fixed velocities that ignored where
 * the ball would land. Whole shot types (smash, clear, drop) landed out or in the net by
 * construction, so a player who clearly hit the ball "scored" for the opponent.
 *
 * Now a shot chooses *where* it should land (inside the court), and this solver finds the launch
 * velocity that gets it there under the game's own physics (drag, spin), while clearing the net.
 * Mistakes come only from the deliberate execution error a game adds for a mistimed swing.
 */

export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface SolveOptions<B extends Body> {
  /** Ball state at contact; only position (and any spin fields) are used. */
  start: B;
  /** Landing point to hit. */
  target: { x: number; z: number };
  /** Height of the playing surface the ball lands on. */
  groundY: number;
  /** Desired time of flight in seconds. Longer = loftier arc. */
  flightTime: number;
  /** The game's own integrator — no collisions, just flight. */
  step: (body: B, dt: number) => B;
  gravity?: number;
  /** Net plane (z) and the height the ball must clear there. */
  net?: { z: number; top: number; margin: number };
  /** Hard cap on launch speed (m/s). */
  maxSpeed?: number;
}

export interface SolvedShot {
  vx: number;
  vy: number;
  vz: number;
  /** Predicted landing point and flight time with the solved velocity. */
  landing: { x: number; z: number; t: number };
  /** Height when crossing the net plane (NaN if no net / never crossed). */
  netHeight: number;
}

const SIM_DT = 1 / 240;

interface Flight {
  x: number;
  z: number;
  t: number;
  netHeight: number;
}

function simulate<B extends Body>(options: SolveOptions<B>, v: { vx: number; vy: number; vz: number }): Flight {
  let body: B = { ...options.start, vx: v.vx, vy: v.vy, vz: v.vz };
  let netHeight = Number.NaN;
  const maxT = options.flightTime * 4 + 2;
  for (let t = 0; t < maxT; t += SIM_DT) {
    const next = options.step(body, SIM_DT);
    if (options.net && Number.isNaN(netHeight)) {
      const a = body.z - options.net.z;
      const b = next.z - options.net.z;
      if (a * b <= 0 && a !== b) {
        const f = a / (a - b);
        netHeight = body.y + (next.y - body.y) * f;
      }
    }
    if (next.y <= options.groundY && next.vy < 0) {
      const f = (body.y - options.groundY) / Math.max(1e-6, body.y - next.y);
      return {
        x: body.x + (next.x - body.x) * f,
        z: body.z + (next.z - body.z) * f,
        t: t + SIM_DT * f,
        netHeight,
      };
    }
    body = next;
  }
  return { x: body.x, z: body.z, t: maxT, netHeight };
}

function capSpeed(v: { vx: number; vy: number; vz: number }, max: number): { vx: number; vy: number; vz: number } {
  const speed = Math.hypot(v.vx, v.vy, v.vz);
  if (speed <= max) return v;
  const k = max / speed;
  return { vx: v.vx * k, vy: v.vy * k, vz: v.vz * k };
}

export function solveShot<B extends Body>(options: SolveOptions<B>): SolvedShot {
  const g = options.gravity ?? 9.81;
  const maxSpeed = options.maxSpeed ?? 60;
  let flightTime = options.flightTime;
  let best: SolvedShot | null = null;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const T = flightTime;
    const dy = options.groundY - options.start.y;
    let v = capSpeed(
      {
        vx: (options.target.x - options.start.x) / T,
        vy: (dy + 0.5 * g * T * T) / T,
        vz: (options.target.z - options.start.z) / T,
      },
      maxSpeed,
    );
    let flight = simulate(options, v);
    for (let i = 0; i < 10; i += 1) {
      const ex = options.target.x - flight.x;
      const ez = options.target.z - flight.z;
      if (Math.abs(ex) < 0.01 && Math.abs(ez) < 0.01) break;
      const t = Math.max(0.15, flight.t);
      // Drag makes the range respond sub-linearly; over-correct slightly and let the loop settle.
      v = capSpeed({ vx: v.vx + (ex / t) * 1.1, vy: v.vy, vz: v.vz + (ez / t) * 1.25 }, maxSpeed);
      flight = simulate(options, v);
    }

    const solved: SolvedShot = { ...v, landing: { x: flight.x, z: flight.z, t: flight.t }, netHeight: flight.netHeight };
    const clears =
      !options.net || Number.isNaN(flight.netHeight) || flight.netHeight >= options.net.top + options.net.margin;
    const error = Math.hypot(options.target.x - flight.x, options.target.z - flight.z);
    if (!best || (clears && error < 0.25) || (clears && !isClearing(best, options))) best = solved;
    if (clears && error < 0.25) return solved;
    // Too flat to clear the net (or unreachable): loft it.
    flightTime *= clears ? 0.9 : 1.22;
  }
  return best!;
}

function isClearing<B extends Body>(shot: SolvedShot, options: SolveOptions<B>): boolean {
  return !options.net || Number.isNaN(shot.netHeight) || shot.netHeight >= options.net.top + options.net.margin;
}

/** Deterministic-friendly random in [-1, 1]. Games may inject a seeded source for tests. */
export type Rng = () => number;
export const defaultRng: Rng = () => Math.random() * 2 - 1;

/**
 * Timing quality → landing error in metres.
 * A clean contact (quality ≥ 0.6) is placed exactly; a late/early one drifts, and a true mishit
 * can genuinely go long or wide. The game announces which, so the outcome is never mysterious.
 */
export function executionError(quality: number, scale: number, rng: Rng = defaultRng): { x: number; z: number } {
  const miss = Math.max(0, 0.6 - quality) / 0.6;
  const spread = miss * miss * scale;
  return { x: rng() * spread, z: rng() * spread * 0.8 };
}
