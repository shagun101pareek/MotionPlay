import { clamp } from '@motionplay/shared';
import { executionError, solveShot } from '../engine/aim';

/** Official table dimensions, in meters. The player stands on the negative-Z end. */
export const TABLE = {
  length: 2.74,
  width: 1.525,
  halfLength: 1.37,
  halfWidth: 0.7625,
  surfaceY: 0.76,
  netHeight: 0.1525,
  netOverhang: 0.1525,
  ballRadius: 0.02,
  gravity: 9.81,
  drag: 0.04,
  magnus: 0.16,
  restitution: 0.86,
  matchPoints: 11,
  winBy: 2,
} as const;

/** Lateral reach from aim line to ball center (meters). Generous for playability. */
export const STRIKE_REACH = 0.95;
/** Racket face half-width used for swept collision assist. */
export const RACKET_HALF_WIDTH = 0.16;
/** Racket face half-height. */
export const RACKET_HALF_HEIGHT = 0.1;
/** How far behind the table end the player contact pocket extends. */
export const PLAYER_REACH_Z = 0.85;

export type Side = 'player' | 'opponent';
export type TableShot = 'forehand' | 'backhand' | 'smash' | 'flick';

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  topspin: number;
}

export interface ShotInput {
  kind: TableShot;
  intensity: number;
  angle: number;
  aimError: number;
  height: number;
  side: Side;
}

export interface StepEvent {
  ball: Ball;
  event: 'none' | 'table' | 'net' | 'floor';
  side: Side | null;
  letClip: boolean;
}

export type Flight = 'serve' | 'rally';

export interface RallyFacts {
  flight: Flight;
  hitter: Side;
  bounces: Record<Side, number>;
  letClip: boolean;
}

export interface Ruling {
  result: 'play' | 'let' | 'point';
  winner: Side | null;
  reason: string;
}

const PLAY: Ruling = { result: 'play', winner: null, reason: '' };

export function otherSide(side: Side): Side {
  return side === 'player' ? 'opponent' : 'player';
}

export function tableSide(z: number): Side {
  return z < 0 ? 'player' : 'opponent';
}

export function onTable(x: number, z: number): boolean {
  return Math.abs(x) <= TABLE.halfWidth && Math.abs(z) <= TABLE.halfLength;
}

export function emptyFacts(flight: Flight, hitter: Side): RallyFacts {
  return { flight, hitter, bounces: { player: 0, opponent: 0 }, letClip: false };
}

export function tossBall(side: Side, x: number): Ball {
  const sign = side === 'player' ? -1 : 1;
  return {
    x: clamp(x, -TABLE.halfWidth, TABLE.halfWidth),
    y: TABLE.surfaceY + 0.28,
    z: sign * (TABLE.halfLength + 0.18),
    vx: 0,
    vy: 0,
    vz: 0,
    spin: 0,
    topspin: 0,
  };
}

export function serveStrike(ball: Ball, shot: ShotInput): Ball {
  const sign = shot.side === 'player' ? 1 : -1;
  const intensity = clamp(shot.intensity, 0.35, 1);
  return {
    x: ball.x,
    y: Math.max(ball.y, TABLE.surfaceY + 0.26),
    z: ball.z,
    vx: shot.aimError * 0.55 + shot.angle * 0.35,
    vy: 0.85 + shot.height * 0.2,
    vz: sign * (2.45 + intensity * 0.35),
    spin: shot.angle * 0.9,
    topspin: 0.55 + intensity * 0.25,
  };
}

/**
 * Return a ball toward a chosen landing spot on the far half.
 *
 * Root cause this replaces: returns used fixed velocities, so smashes landed long ~100% of the time
 * and any off-centre contact (aimError) sprayed the ball off the table — the point then went to
 * the opponent even though the player clearly hit it. Now the shot picks a target on the table and
 * the solver finds the launch velocity under this game's own drag/spin integrator. Only a genuinely
 * mistimed contact (|aimError| near 1) adds placement error, and a true mishit is an explicit miss.
 */
export function strike(ball: Ball, shot: ShotInput, random: () => number = Math.random): Ball {
  const sign = shot.side === 'player' ? 1 : -1;
  const intensity = clamp(shot.intensity, 0.2, 1);
  const contactZ = shot.side === 'player' ? Math.min(ball.z, -0.25) : Math.max(ball.z, 0.25);
  const contactY = Math.max(ball.y, TABLE.surfaceY + TABLE.ballRadius + 0.08);
  const spin = clamp(shot.angle, -1, 1) * 0.6 + (shot.kind === 'forehand' ? 0.08 : shot.kind === 'backhand' ? -0.08 : 0);
  const topspin = shot.kind === 'smash' ? 0.7 : shot.kind === 'flick' ? 0.3 : 0.95 + intensity * 0.25;
  const start: Ball = { x: ball.x, y: contactY, z: contactZ, vx: 0, vy: 0, vz: 0, spin, topspin };

  const depth =
    shot.kind === 'smash' ? 0.8 : shot.kind === 'flick' ? 0.4 : 0.55 + intensity * 0.2 + (shot.height - 0.5) * 0.1;
  // Racket angle steers placement (aim the face where you want the ball to go).
  const lateral = clamp(shot.angle, -1, 1) * TABLE.halfWidth * 0.75 * sign;
  const quality = clamp(1 - Math.abs(shot.aimError) * 0.85, 0, 1);
  const r = () => random() * 2 - 1;
  const error = executionError(quality, 0.7, r);
  let targetX = clamp(lateral, -TABLE.halfWidth * 0.82, TABLE.halfWidth * 0.82) + error.x;
  let targetZ = sign * clamp(TABLE.halfLength * depth + error.z, 0.22, TABLE.halfLength - 0.06);
  if (quality < 0.2) {
    // A frame-edge mishit: clearly off the end or the side, never a mysterious "in".
    if (random() < 0.5) targetX = Math.sign(r() || 1) * (TABLE.halfWidth + 0.25);
    else targetZ = sign * (TABLE.halfLength + 0.3);
  }
  const flightTime = shot.kind === 'smash' ? 0.36 - intensity * 0.05 : shot.kind === 'flick' ? 0.72 : 0.56 - intensity * 0.08;
  const solved = solveShot({
    start,
    target: { x: targetX, z: targetZ },
    groundY: TABLE.surfaceY + TABLE.ballRadius,
    flightTime,
    step: integrate,
    gravity: TABLE.gravity,
    net: { z: 0, top: TABLE.surfaceY + TABLE.netHeight + TABLE.ballRadius, margin: quality < 0.2 ? 0 : 0.025 },
    maxSpeed: 16,
  });
  return { ...start, vx: solved.vx, vy: solved.vy, vz: solved.vz };
}

/** True when the ball is in a hittable pocket for this side. */
export function canStrike(ball: Ball, aimX: number, side: Side, requireBounce = true, bounces?: Record<Side, number>): boolean {
  if (requireBounce && bounces && bounces[side] < 1) return false;
  const depth =
    side === 'player'
      ? ball.z < 0.12 && ball.z > -TABLE.halfLength - PLAYER_REACH_Z
      : ball.z > 0.28 && ball.z < TABLE.halfLength + PLAYER_REACH_Z;
  const coming =
    side === 'player'
      ? ball.vz < 2.8 || ball.z < -0.28
      : ball.vz > -2.8 || ball.z > 0.28;
  const height = ball.y > TABLE.surfaceY - 0.04 && ball.y < TABLE.surfaceY + 1.15;
  return depth && coming && height && Math.abs(ball.x - aimX) <= STRIKE_REACH;
}

/**
 * Continuous (swept) collision assist between two ball samples and a racket aim line.
 * Avoids missing fast balls that tunnel through a single-frame overlap test.
 */
export function sweptCanStrike(
  prev: Ball,
  next: Ball,
  aimX: number,
  side: Side,
  requireBounce = true,
  bounces?: Record<Side, number>,
): boolean {
  if (canStrike(next, aimX, side, requireBounce, bounces)) return true;
  if (canStrike(prev, aimX, side, requireBounce, bounces)) return true;
  // Sample midpoint — catches tunneling between substeps.
  const mid: Ball = {
    x: (prev.x + next.x) * 0.5,
    y: (prev.y + next.y) * 0.5,
    z: (prev.z + next.z) * 0.5,
    vx: (prev.vx + next.vx) * 0.5,
    vy: (prev.vy + next.vy) * 0.5,
    vz: (prev.vz + next.vz) * 0.5,
    spin: next.spin,
    topspin: next.topspin,
  };
  return canStrike(mid, aimX, side, requireBounce, bounces);
}

/** Planar distance from racket aim to ball (for diagnostics / hit assist). */
export function racketBallDistance(ball: Ball, aimX: number, side: Side): number {
  const racketZ = side === 'player' ? Math.min(ball.z, -0.4) : Math.max(ball.z, 0.4);
  const dx = ball.x - aimX;
  const dz = ball.z - racketZ;
  const dy = ball.y - (TABLE.surfaceY + 0.18);
  return Math.hypot(dx, dy * 0.6, dz * 0.35);
}

/**
 * Forgiving hit assist: a valid swing connects when the ball is close enough,
 * even if the strict bounce gate has not quite opened yet (early contact after own-half approach).
 */
export function hitAssistReady(
  ball: Ball,
  aimX: number,
  side: Side,
  bounces: Record<Side, number>,
  swingAge: number,
): boolean {
  // Rules: the ball must bounce once on the receiver's half before it may be struck (no volleys).
  if (bounces[side] < 1) return false;
  if (canStrike(ball, aimX, side, true, bounces)) return true;
  const depth =
    side === 'player'
      ? ball.z < -0.15 && ball.z > -TABLE.halfLength - 0.55
      : ball.z > 0.4 && ball.z < TABLE.halfLength + 0.55;
  const close = Math.abs(ball.x - aimX) <= STRIKE_REACH * 0.72;
  const height = ball.y > TABLE.surfaceY + 0.02 && ball.y < TABLE.surfaceY + 0.95;
  const approaching =
    side === 'player' ? ball.vz < 0.5 : ball.vz > -0.5;
  // Only assist after the ball has crossed mid-table toward us.
  const pastMid = side === 'player' ? ball.z < -0.2 : ball.z > 0.2;
  return depth && close && height && approaching && pastMid && swingAge < 0.85;
}

export function stepTableTennis(ball: Ball, dt: number): StepEvent {
  if (dt <= 0) return { ball, event: 'none', side: null, letClip: false };
  const prev = ball;
  let next = integrate(ball, dt);
  let event: StepEvent['event'] = 'none';
  let side: Side | null = null;
  let letClip = false;

  if ((prev.z < 0 && next.z >= 0) || (prev.z > 0 && next.z <= 0)) {
    const dz = next.z - prev.z;
    const t = dz === 0 ? 0 : (0 - prev.z) / dz;
    const x = prev.x + (next.x - prev.x) * t;
    const y = prev.y + (next.y - prev.y) * t;
    const netTop = TABLE.surfaceY + TABLE.netHeight;
    const halfNet = TABLE.halfWidth + TABLE.netOverhang;
    if (Math.abs(x) <= halfNet + TABLE.ballRadius && y <= netTop + TABLE.ballRadius * 0.6 && y >= TABLE.surfaceY - 0.01) {
      if (y >= netTop - 0.018) {
        letClip = true;
        next = { ...next, vy: next.vy * 0.95, vz: next.vz * 0.98 };
      } else {
        next = {
          ...next,
          x,
          y,
          z: Math.sign(prev.z || 1) * (TABLE.ballRadius + 0.01),
          vz: -next.vz * 0.22,
          vy: Math.min(next.vy, 0) * 0.3,
          vx: next.vx * 0.45,
          topspin: next.topspin * 0.2,
          spin: next.spin * 0.2,
        };
        event = 'net';
      }
    }
  }

  const surface = TABLE.surfaceY + TABLE.ballRadius;
  if (next.y <= surface && next.vy <= 0 && onTable(next.x, next.z) && prev.y >= surface - 0.004) {
    const travel = Math.sign(next.vz || prev.vz || 1);
    next = {
      ...next,
      y: surface,
      vy: Math.abs(next.vy) * TABLE.restitution,
      vx: next.vx * 0.92 + next.spin * 0.03,
      vz: next.vz * 0.95 + next.topspin * 0.28 * travel,
      topspin: next.topspin * 0.55,
      spin: next.spin * 0.7,
    };
    if (event !== 'net') {
      event = 'table';
      side = tableSide(next.z === 0 ? prev.z : next.z);
    }
  }

  if (next.y <= TABLE.ballRadius && next.vy <= 0 && !onTable(next.x, next.z) && prev.y > TABLE.ballRadius + 0.001) {
    next = {
      ...next,
      y: TABLE.ballRadius,
      vy: Math.abs(next.vy) * 0.18,
      vx: next.vx * 0.45,
      vz: next.vz * 0.45,
    };
    if (event === 'none') event = 'floor';
  }

  return { ball: next, event, side, letClip };
}

export function onBounce(facts: RallyFacts, side: Side): { facts: RallyFacts; ruling: Ruling } {
  const next: RallyFacts = {
    ...facts,
    bounces: { ...facts.bounces, [side]: facts.bounces[side] + 1 },
  };
  return { facts: next, ruling: judgeBounce(next, side) };
}

export function ruleNet(facts: RallyFacts): Ruling {
  return { result: 'point', winner: otherSide(facts.hitter), reason: 'Net' };
}

export function ruleDead(facts: RallyFacts): Ruling {
  const receiver = otherSide(facts.hitter);
  if (facts.bounces[receiver] >= 1) return { result: 'point', winner: facts.hitter, reason: 'Point' };
  if (facts.flight === 'serve' && facts.bounces[facts.hitter] < 1) {
    return { result: 'point', winner: receiver, reason: 'Fault' };
  }
  return { result: 'point', winner: receiver, reason: 'Out' };
}

export function winnerOf(player: number, opponent: number): Side | null {
  if (player >= TABLE.matchPoints && player - opponent >= TABLE.winBy) return 'player';
  if (opponent >= TABLE.matchPoints && opponent - player >= TABLE.winBy) return 'opponent';
  return null;
}

export function serverFor(player: number, opponent: number, initial: Side = 'player'): Side {
  const total = player + opponent;
  const deuce = player >= TABLE.matchPoints - 1 && opponent >= TABLE.matchPoints - 1;
  const turns = deuce ? total : Math.floor(total / 2);
  return turns % 2 === 0 ? initial : otherSide(initial);
}

export function predictLandingX(ball: Ball, side: Side): number {
  let sample = ball;
  for (let i = 0; i < 90; i += 1) {
    const step = stepTableTennis(sample, 1 / 90);
    sample = step.ball;
    if (!Number.isFinite(sample.x)) return 0;
    if (step.event === 'table' && step.side === side) return clamp(sample.x, -TABLE.halfWidth, TABLE.halfWidth);
    if (step.event === 'floor' || step.event === 'net') break;
  }
  return clamp(sample.x, -TABLE.halfWidth, TABLE.halfWidth);
}

function judgeBounce(facts: RallyFacts, side: Side): Ruling {
  const receiver = otherSide(facts.hitter);
  if (facts.flight === 'serve') {
    if (side === facts.hitter && facts.bounces[facts.hitter] > 1) return { result: 'point', winner: receiver, reason: 'Fault' };
    if (side === receiver && facts.bounces[facts.hitter] < 1) return { result: 'point', winner: receiver, reason: 'Fault' };
    if (side === receiver && facts.bounces[receiver] > 1) return { result: 'point', winner: facts.hitter, reason: 'Point' };
    if (side === receiver && facts.letClip && facts.bounces[facts.hitter] >= 1 && facts.bounces[receiver] === 1) {
      return { result: 'let', winner: null, reason: 'Let' };
    }
    return PLAY;
  }
  if (side === facts.hitter) return { result: 'point', winner: receiver, reason: 'Out' };
  if (facts.bounces[receiver] > 1) return { result: 'point', winner: facts.hitter, reason: 'Double bounce' };
  return PLAY;
}

export function integrate(ball: Ball, dt: number): Ball {
  const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
  const drag = TABLE.drag * speed;
  let vx = ball.vx - ball.vx * drag * dt;
  let vy = ball.vy - ball.vy * drag * dt;
  let vz = ball.vz - ball.vz * drag * dt;
  const planar = Math.hypot(vx, vz);
  vy -= TABLE.gravity * dt;
  vy -= ball.topspin * TABLE.magnus * planar * dt;
  vx += ball.spin * TABLE.magnus * vz * dt;
  vz -= ball.spin * TABLE.magnus * vx * dt * 0.12;
  const nextSpeed = Math.hypot(vx, vy, vz);
  if (nextSpeed > 18) {
    const scale = 18 / nextSpeed;
    vx *= scale;
    vy *= scale;
    vz *= scale;
  }
  return {
    ...ball,
    x: ball.x + vx * dt,
    y: ball.y + vy * dt,
    z: ball.z + vz * dt,
    vx,
    vy,
    vz,
  };
}
