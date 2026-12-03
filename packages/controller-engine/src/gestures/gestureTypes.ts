import { clamp } from '@motionplay/shared';
import type { GestureType } from '@motionplay/shared';

export interface GestureThresholds {
  swingDegPerSec: number;
  smashDegPerSec: number;
  flickDegPerSec: number;
  minDurationMs: number;
  cooldownMs: number;
  minConfidence: number;
  movementAccel: number;
}

/**
 * Medium defaults tuned for comfortable living-room swings.
 * Previous 220°/s floor rejected many real phone swings; 150°/s still ignores idle tilt.
 */
export const DEFAULT_THRESHOLDS: GestureThresholds = {
  swingDegPerSec: 150,
  smashDegPerSec: 280,
  flickDegPerSec: 200,
  minDurationMs: 40,
  cooldownMs: 280,
  minConfidence: 0.42,
  movementAccel: 7,
};

export function thresholdsFromPeak(peakDegPerSec: number): GestureThresholds {
  const swing = clamp(peakDegPerSec * 0.48, 110, 420);
  return {
    swingDegPerSec: swing,
    smashDegPerSec: clamp(peakDegPerSec * 0.82, swing + 35, 720),
    flickDegPerSec: clamp(peakDegPerSec * 0.62, 140, 520),
    minDurationMs: 40,
    cooldownMs: 280,
    minConfidence: 0.42,
    movementAccel: 7,
  };
}

export interface MotionFrame {
  t: number;
  /** Grip-independent swing rates in deg/s (see processing/orientationMath#swingRates). */
  rates: { yaw: number; chop: number; twist: number };
  /** Total angular speed in deg/s. */
  magnitude: number;
  /** Linear acceleration in m/s², device frame. Used for step/jump gestures. */
  linear: { x: number; y: number; z: number };
  /** Unit vector that points "up" in device coordinates. */
  up: { x: number; y: number; z: number };
}

const SWING_GESTURES = new Set<GestureType>([
  'FOREHAND_SWING',
  'BACKHAND_SWING',
  'OVERHEAD_SMASH',
  'QUICK_FLICK',
]);

export function isSwingGesture(type: GestureType): boolean {
  return SWING_GESTURES.has(type);
}
