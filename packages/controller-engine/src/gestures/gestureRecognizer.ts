import { clamp } from '@motionplay/shared';
import type { GestureSample } from '@motionplay/shared';
import { DEFAULT_THRESHOLDS, type GestureThresholds, type MotionFrame } from './gestureTypes.js';

export type GesturePhase = 'idle' | 'preparing' | 'swinging' | 'completed' | 'cooldown';

interface Peaks {
  yaw: number;
  chop: number;
  twist: number;
  magnitude: number;
}

/** Quiet re-arm line as a fraction of the swing threshold (hysteresis). */
const QUIET = 0.42;
/** Angular speed that starts tracking a possible swing. */
const PREPARE = 0.6;
/** Fire once speed has fallen this far below the swing's own peak — i.e. right after contact. */
const PAST_PEAK = 0.78;
/** A swing that is still accelerating this long is fired anyway, so a long wind-up never stalls. */
const MAX_SWING_MS = 320;

/**
 * Classifies one physical motion into at most one gesture.
 *
 * State machine: IDLE → PREPARING → SWINGING → (emit) → COOLDOWN → IDLE.
 *
 * The shot is emitted at the peak of the swing — the moment a real racket meets the ball —
 * rather than after the arm has fully stopped. That removes 100–200 ms of perceived lag.
 *
 * Classification uses grip-independent world rates, so a forehand is a forehand whether the
 * phone is held upright like a handle or flat like a paddle:
 *  - yaw   (turn about the vertical)        → forehand (+) / backhand (−)
 *  - chop  (top of the phone driving down)  → overhead smash
 *  - twist (roll about the phone's long axis, or an upward lift) → flick / drop / loft
 *
 * Ordinary tilting never fires a shot: only fast rotation does.
 */
export class GestureRecognizer {
  private thresholds: GestureThresholds;
  private phase: GesturePhase = 'idle';
  private trackStarted = 0;
  private peaks: Peaks = { yaw: 0, chop: 0, twist: 0, magnitude: 0 };
  private cooldownUntil = 0;
  private moveTracking = false;
  private moveStarted = 0;
  private movePeak = { x: 0, y: 0, z: 0, up: 0 };
  private moveCooldownUntil = 0;
  private moveReleased = true;
  private lastGesture: GestureSample | null = null;
  private lastIntensity = 0;
  private handedness: 1 | -1 = 1;

  constructor(thresholds: GestureThresholds = DEFAULT_THRESHOLDS) {
    this.thresholds = thresholds;
  }

  setThresholds(thresholds: GestureThresholds): void {
    this.thresholds = thresholds;
  }

  /** Left-handed players swing their forehand clockwise. */
  setHandedness(hand: 'right' | 'left'): void {
    this.handedness = hand === 'left' ? -1 : 1;
  }

  getPhase(): GesturePhase {
    return this.phase;
  }

  getLastGesture(): GestureSample | null {
    return this.lastGesture;
  }

  getLastIntensity(): number {
    return this.lastIntensity;
  }

  reset(): void {
    this.phase = 'idle';
    this.cooldownUntil = 0;
    this.moveTracking = false;
    this.moveCooldownUntil = 0;
    this.moveReleased = true;
    this.lastGesture = null;
    this.lastIntensity = 0;
  }

  push(frame: MotionFrame): GestureSample | null {
    const angular = frame.magnitude;
    const swingLine = this.thresholds.swingDegPerSec;
    const quietLine = swingLine * QUIET;
    const prepareLine = swingLine * PREPARE;

    if (this.phase === 'cooldown' || frame.t < this.cooldownUntil) {
      this.phase = 'cooldown';
      if (angular < quietLine && frame.t >= this.cooldownUntil) this.phase = 'idle';
      return null;
    }

    if (this.phase === 'idle') {
      if (angular >= prepareLine) {
        this.phase = 'preparing';
        this.trackStarted = frame.t;
        this.peaks = { yaw: 0, chop: 0, twist: 0, magnitude: 0 };
        this.observe(frame);
        if (angular >= swingLine) this.phase = 'swinging';
        return null;
      }
      return this.observeMovement(frame, angular, swingLine);
    }

    if (this.phase === 'preparing') {
      this.observe(frame);
      if (angular >= swingLine) {
        this.phase = 'swinging';
        return null;
      }
      if (angular < quietLine || frame.t - this.trackStarted > 600) this.phase = 'idle';
      return null;
    }

    if (this.phase === 'swinging') {
      this.observe(frame);
      const duration = frame.t - this.trackStarted;
      const pastPeak = angular < this.peaks.magnitude * PAST_PEAK;
      const tooLong = duration >= MAX_SWING_MS;
      if (!pastPeak && !tooLong) return null;
      if (duration < this.thresholds.minDurationMs && !tooLong) return null;

      const gesture = this.classifySwing(duration);
      if (gesture) {
        this.lastGesture = gesture;
        this.lastIntensity = gesture.intensity;
        this.cooldownUntil = frame.t + this.thresholds.cooldownMs;
        this.phase = 'cooldown';
        return gesture;
      }
      // Not a clean shot: wait for the arm to settle before re-arming.
      this.cooldownUntil = frame.t + 120;
      this.phase = 'cooldown';
      return null;
    }

    this.phase = 'idle';
    return null;
  }

  private observe(frame: MotionFrame): void {
    const keep = (current: number, next: number) => (Math.abs(next) > Math.abs(current) ? next : current);
    this.peaks.yaw = keep(this.peaks.yaw, frame.rates.yaw);
    this.peaks.chop = keep(this.peaks.chop, frame.rates.chop);
    this.peaks.twist = keep(this.peaks.twist, frame.rates.twist);
    this.peaks.magnitude = Math.max(this.peaks.magnitude, frame.magnitude);
  }

  private classifySwing(duration: number): GestureSample | null {
    const yaw = this.peaks.yaw * this.handedness;
    const absYaw = Math.abs(yaw);
    const absChop = Math.abs(this.peaks.chop);
    const absTwist = Math.abs(this.peaks.twist);
    const peak = this.peaks.magnitude;
    const swing = this.thresholds.swingDegPerSec;
    if (peak < swing * 0.85) return null;

    const dominant = Math.max(absYaw, absChop, absTwist);
    const dominance = dominant / (absYaw + absChop + absTwist + 0.001);
    const margin = clamp((peak - swing) / swing, 0, 1.5) / 1.5;
    const confidence = clamp(0.4 + 0.35 * dominance + 0.25 * margin, 0, 1);
    if (confidence < this.thresholds.minConfidence) return null;

    let type: GestureSample['type'];
    if (this.peaks.chop > 0 && absChop >= absYaw * 0.9 && absChop >= absTwist * 0.8) {
      type = 'OVERHEAD_SMASH';
    } else if (absYaw >= absTwist * 0.75 && absYaw >= absChop * 0.6) {
      type = yaw >= 0 ? 'FOREHAND_SWING' : 'BACKHAND_SWING';
    } else if (absTwist >= absYaw && duration <= 260) {
      type = 'QUICK_FLICK';
    } else if (this.peaks.chop < 0 && absChop >= absYaw) {
      // Upward lift (underarm scoop) — a drop / push / loft.
      type = 'QUICK_FLICK';
    } else if (absTwist >= absYaw && absTwist >= absChop) {
      // A long wrist roll is the player turning the racket face to aim, not a shot.
      return null;
    } else {
      type = yaw >= 0 ? 'FOREHAND_SWING' : 'BACKHAND_SWING';
    }

    return {
      type,
      intensity: clamp(peak / (this.thresholds.smashDegPerSec * 1.35), 0.15, 1),
      confidence,
      source: 'motion',
    };
  }

  private observeMovement(frame: MotionFrame, angular: number, swingLine: number): GestureSample | null {
    const mag = Math.hypot(frame.linear.x, frame.linear.y, frame.linear.z);
    if (angular > swingLine * 0.7) return null;
    if (frame.t < this.moveCooldownUntil || !this.moveReleased) {
      if (mag < this.thresholds.movementAccel * 0.5) this.moveReleased = true;
      return null;
    }

    const { x, y, z } = frame.linear;
    const vertical = x * frame.up.x + y * frame.up.y + z * frame.up.z;
    if (mag < this.thresholds.movementAccel) {
      if (this.moveTracking) {
        const duration = frame.t - this.moveStarted;
        this.moveTracking = false;
        if (duration >= 40) {
          const gesture = this.classifyMovement();
          if (gesture) {
            this.moveCooldownUntil = frame.t + 360;
            this.moveReleased = false;
            return gesture;
          }
        }
      }
      return null;
    }

    if (!this.moveTracking) {
      this.moveTracking = true;
      this.moveStarted = frame.t;
      this.movePeak = { x: 0, y: 0, z: 0, up: 0 };
    }
    if (Math.abs(x) > Math.abs(this.movePeak.x)) this.movePeak.x = x;
    if (Math.abs(y) > Math.abs(this.movePeak.y)) this.movePeak.y = y;
    if (Math.abs(z) > Math.abs(this.movePeak.z)) this.movePeak.z = z;
    if (Math.abs(vertical) > Math.abs(this.movePeak.up)) this.movePeak.up = vertical;
    return null;
  }

  private classifyMovement(): GestureSample | null {
    const absX = Math.abs(this.movePeak.x);
    const absZ = Math.abs(this.movePeak.z);
    const vertical = this.movePeak.up;
    const peak = Math.max(absX, absZ, Math.abs(vertical));
    if (peak < this.thresholds.movementAccel) return null;
    let type: GestureSample['type'];
    if (vertical > this.thresholds.movementAccel * 0.85 && vertical >= absX && vertical >= absZ) type = 'JUMP';
    else if (absX >= absZ) type = this.movePeak.x >= 0 ? 'RIGHT_MOVEMENT' : 'LEFT_MOVEMENT';
    else type = this.movePeak.z >= 0 ? 'BACKWARD_MOVEMENT' : 'FORWARD_MOVEMENT';
    return {
      type,
      intensity: clamp(peak / (this.thresholds.movementAccel * 2.2), 0.2, 1),
      confidence: 0.62,
      source: 'motion',
    };
  }
}
