import { clamp } from '@motionplay/shared';

export const CRICKET = {
  length: 20.12,
  halfWidth: 1.83,
  stumpZ: 1.15,
  stumpHeight: 0.71,
  creaseZ: 2.4,
  bowlZ: 18.6,
  runTarget: 30,
  maxWickets: 3,
  strikeRadius: 1.65,
} as const;

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export type ShotName = 'drive' | 'pull' | 'defend' | 'loft';

export function stepBall(ball: Ball, dt: number): Ball {
  const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
  const drag = 0.01 * speed;
  const vx = ball.vx - ball.vx * drag * dt;
  const vy = ball.vy - ball.vy * drag * dt - 9.8 * dt;
  const vz = ball.vz - ball.vz * drag * dt;
  return { x: ball.x + vx * dt, y: ball.y + vy * dt, z: ball.z + vz * dt, vx, vy, vz };
}

export function bounceBall(ball: Ball): Ball {
  return {
    ...ball,
    y: 0,
    vy: Math.abs(ball.vy) * 0.55,
    vx: ball.vx * 0.96,
    vz: ball.vz * 0.97,
  };
}

export function bowlDelivery(line: number, length: number, pace: number): Ball {
  const x = clamp(line, -CRICKET.halfWidth + 0.15, CRICKET.halfWidth - 0.15);
  const releaseY = 2.1;
  const targetZ = clamp(length, CRICKET.stumpZ + 0.4, CRICKET.creaseZ + 2.5);
  const flight = Math.max(0.55, (CRICKET.bowlZ - targetZ) / pace);
  const drop = releaseY + 0.5 * 9.8 * flight * flight * 0.35;
  return {
    x,
    y: releaseY,
    z: CRICKET.bowlZ,
    vx: (Math.random() - 0.5) * 0.4,
    vy: -drop / flight,
    vz: -pace,
  };
}

export function inStrikeZone(ball: Ball, batterX: number): boolean {
  return (
    ball.z > CRICKET.stumpZ - 0.2 &&
    ball.z < CRICKET.creaseZ + 1.1 &&
    ball.y > 0.15 &&
    ball.y < 2.4 &&
    Math.abs(ball.x - batterX) < CRICKET.strikeRadius
  );
}

export function hitStumps(ball: Ball): boolean {
  return (
    ball.z <= CRICKET.stumpZ + 0.12 &&
    ball.z >= CRICKET.stumpZ - 0.25 &&
    Math.abs(ball.x) < 0.22 &&
    ball.y < CRICKET.stumpHeight + 0.15
  );
}

/** Timing quality 0..1 from how centered the contact is. */
export function timingQuality(ball: Ball, batterX: number): number {
  const zIdeal = CRICKET.creaseZ - 0.15;
  const zErr = Math.abs(ball.z - zIdeal) / 1.2;
  const xErr = Math.abs(ball.x - batterX) / CRICKET.strikeRadius;
  const heightErr = Math.abs(ball.y - 0.75) / 1.2;
  return clamp(1 - (zErr * 0.45 + xErr * 0.35 + heightErr * 0.2), 0, 1);
}

export function strikeBall(ball: Ball, shot: ShotName, intensity: number, angle: number, quality: number): Ball {
  const power = 8 + intensity * 14 * (0.45 + quality * 0.55);
  const loft =
    shot === 'loft' ? 0.55 + intensity * 0.45 : shot === 'pull' ? 0.35 + intensity * 0.25 : shot === 'defend' ? 0.12 : 0.22 + intensity * 0.15;
  const side = clamp(angle, -1, 1) * (shot === 'pull' ? 6 : 3.5);
  return {
    ...ball,
    y: Math.max(ball.y, 0.55),
    vx: side + (Math.random() - 0.5) * (1.2 - quality),
    vy: power * loft,
    vz: power * (shot === 'defend' ? 0.35 : 0.85 + quality * 0.35),
  };
}

export function scoreFromContact(quality: number, shot: ShotName, intensity: number): number {
  if (quality < 0.28) return 0;
  if (shot === 'defend') return quality > 0.55 ? 1 : 0;
  const lofted = shot === 'loft' || (shot === 'pull' && intensity > 0.7);
  if (quality > 0.82 && lofted) return 6;
  if (quality > 0.72) return 4;
  if (quality > 0.55) return 2;
  if (quality > 0.38) return 1;
  return 0;
}

export function pastBoundary(ball: Ball): boolean {
  return ball.z > CRICKET.length + 2 || Math.abs(ball.x) > CRICKET.halfWidth + 8 || ball.z < -4;
}

export function clampBatter(x: number): number {
  return clamp(x, -CRICKET.halfWidth + 0.25, CRICKET.halfWidth - 0.25);
}
