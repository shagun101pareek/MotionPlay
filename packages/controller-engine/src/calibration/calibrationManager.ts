import type { OrientationSample } from '@motionplay/shared';
import { DEFAULT_THRESHOLDS, thresholdsFromPeak, type GestureThresholds } from '../gestures/gestureTypes.js';
import { eulerToMatrix, type Mat3 } from '../processing/orientationMath.js';

export type CalibrationPhase = 'uncalibrated' | 'neutral' | 'swing' | 'ready';

export interface CalibrationProfile {
  neutral: OrientationSample;
  thresholds: GestureThresholds;
  swingPeakDegPerSec: number;
  swingCaptured: boolean;
  neutralCaptured: boolean;
  updatedAt: number;
}

export interface CalibrationResult {
  ok: boolean;
  reason?: string;
  profile: CalibrationProfile;
}

const IDENTITY: OrientationSample = { alpha: 0, beta: 0, gamma: 0 };
const NEUTRAL_WINDOW_MS = 420;
const MIN_NEUTRAL_SAMPLES = 8;
const RECENTER_WINDOW_MS = 280;
const MIN_RECENTER_SAMPLES = 5;

export function defaultProfile(now = 0): CalibrationProfile {
  return {
    neutral: { ...IDENTITY },
    thresholds: { ...DEFAULT_THRESHOLDS },
    swingPeakDegPerSec: 0,
    swingCaptured: false,
    neutralCaptured: false,
    updatedAt: now,
  };
}

/** Angle in degrees of the rotation that takes pose `a` to pose `b`. */
function rotationDistance(a: Mat3, b: Mat3): number {
  let trace = 0;
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 3; col += 1) trace += a[row * 3 + col] * b[row * 3 + col];
  }
  return Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) * (180 / Math.PI);
}

/**
 * Neutral pose = the medoid sample: the real measured orientation closest to all others.
 * Distances are true rotation angles, so it is immune to alpha's 0/360 wrap and to the
 * gamma/beta flip near an upright grip (two Euler triples, one physical pose).
 * Outliers (a twitch during capture) can never become the neutral.
 */
function averageOrientation(samples: OrientationSample[]): OrientationSample | null {
  if (samples.length === 0) return null;
  const matrices = samples.map((sample) => eulerToMatrix(sample.alpha, sample.beta, sample.gamma));
  let best = 0;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let i = 0; i < matrices.length; i += 1) {
    let cost = 0;
    for (let j = 0; j < matrices.length; j += 1) {
      if (i !== j) cost += rotationDistance(matrices[i]!, matrices[j]!);
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return { ...samples[best]! };
}

/**
 * Collects a short stream of orientation samples and averages a stable neutral pose.
 * A single noisy reading is never treated as the entire baseline.
 */
export class CalibrationManager {
  private profile: CalibrationProfile = defaultProfile();
  private phase: CalibrationPhase = 'uncalibrated';
  private swingPeak = 0;
  private capturingSwing = false;
  private swingStartedAt = 0;
  private neutralSamples: OrientationSample[] = [];
  private collectingNeutral = false;
  private neutralStartedAt = 0;
  private recentering = false;
  private recenterSamples: OrientationSample[] = [];
  private recenterStartedAt = 0;
  private lastKnownOrientation: OrientationSample | null = null;

  getPhase(): CalibrationPhase {
    return this.phase;
  }

  getProfile(): CalibrationProfile {
    return {
      ...this.profile,
      neutral: { ...this.profile.neutral },
      thresholds: { ...this.profile.thresholds },
    };
  }

  begin(): void {
    this.phase = 'neutral';
    this.capturingSwing = false;
    this.swingPeak = 0;
    this.neutralSamples = [];
    this.collectingNeutral = false;
    this.neutralStartedAt = 0;
    this.recentering = false;
    this.recenterSamples = [];
  }

  /** Start buffering orientation for a multi-sample neutral capture. */
  beginNeutralCapture(now: number): void {
    this.collectingNeutral = true;
    this.neutralStartedAt = now;
    this.neutralSamples = [];
    this.phase = 'neutral';
  }

  observeNeutral(orientation: OrientationSample | null, now: number): void {
    if (orientation) this.lastKnownOrientation = { ...orientation };
    if (this.recentering) {
      if (now - this.recenterStartedAt > RECENTER_WINDOW_MS + 80) return;
      if (orientation) this.recenterSamples.push({ ...orientation });
      return;
    }
    if (!this.collectingNeutral || !orientation) return;
    if (now - this.neutralStartedAt > NEUTRAL_WINDOW_MS + 80) return;
    this.neutralSamples.push({ ...orientation });
  }

  isCollectingNeutral(): boolean {
    return this.collectingNeutral || this.recentering;
  }

  noteOrientation(orientation: OrientationSample | null): void {
    if (orientation) this.lastKnownOrientation = { ...orientation };
  }

  /**
   * Finalize neutral from buffered samples, or fall back to a single provided sample
   * when the caller still uses the one-shot API (tests).
   */
  captureNeutral(orientation: OrientationSample | null, now: number): CalibrationResult {
    let samples = this.neutralSamples;
    if (samples.length < MIN_NEUTRAL_SAMPLES && orientation) {
      samples = [...samples, orientation];
    }
    this.collectingNeutral = false;

    if (samples.length === 0) {
      return {
        ok: false,
        reason: 'No orientation sample yet. Hold the phone still and try again.',
        profile: this.getProfile(),
      };
    }

    const neutral = averageOrientation(samples);
    if (!neutral) {
      return {
        ok: false,
        reason: 'Sensor readings were too unstable. Hold still and capture again.',
        profile: this.getProfile(),
      };
    }

    this.profile = {
      ...this.profile,
      neutral,
      neutralCaptured: true,
      updatedAt: now,
    };
    this.neutralSamples = [];
    this.phase = 'swing';
    return { ok: true, profile: this.getProfile() };
  }

  beginSwingCapture(now: number): void {
    this.capturingSwing = true;
    this.swingPeak = 0;
    this.swingStartedAt = now;
    this.phase = 'swing';
  }

  observeSwing(magnitude: number, now: number): void {
    if (!this.capturingSwing) return;
    if (now - this.swingStartedAt > 2_500) return;
    if (magnitude > this.swingPeak) this.swingPeak = magnitude;
  }

  finishSwingCapture(now: number): CalibrationResult {
    this.capturingSwing = false;
    if (this.swingPeak < 70) {
      return {
        ok: false,
        reason: 'That motion was too small to measure. Swing once more, or continue with the default thresholds.',
        profile: this.getProfile(),
      };
    }
    this.profile = {
      ...this.profile,
      thresholds: thresholdsFromPeak(this.swingPeak),
      swingPeakDegPerSec: this.swingPeak,
      swingCaptured: true,
      updatedAt: now,
    };
    this.phase = 'ready';
    return { ok: true, profile: this.getProfile() };
  }

  /**
   * Finish calibration with default swing thresholds.
   * If neutral was never captured, uses the last known orientation so we never leave identity neutral
   * while the phone is held upright (which would saturate vertical movement).
   */
  completeWithDefaults(now: number): CalibrationResult {
    this.capturingSwing = false;
    this.collectingNeutral = false;
    this.recentering = false;

    let neutral = this.profile.neutral;
    let neutralCaptured = this.profile.neutralCaptured;
    if (!neutralCaptured && this.lastKnownOrientation) {
      neutral = { ...this.lastKnownOrientation };
      neutralCaptured = true;
    }

    this.profile = {
      ...this.profile,
      neutral,
      neutralCaptured,
      thresholds: this.profile.swingCaptured ? this.profile.thresholds : { ...DEFAULT_THRESHOLDS },
      updatedAt: now,
    };
    this.phase = 'ready';
    return {
      ok: true,
      reason: neutralCaptured ? undefined : 'No orientation yet — tilt may feel off until you recenter.',
      profile: this.getProfile(),
    };
  }

  /** Begin a multi-sample recenter without disconnecting. */
  beginRecenter(now: number): void {
    this.recentering = true;
    this.recenterStartedAt = now;
    this.recenterSamples = [];
  }

  /** Finalize recenter from buffered samples (or single sample fallback). */
  finishRecenter(orientation: OrientationSample | null, now: number): CalibrationResult {
    let samples = this.recenterSamples;
    if (samples.length < MIN_RECENTER_SAMPLES && orientation) {
      samples = [...samples, orientation];
    }
    this.recentering = false;
    this.recenterSamples = [];

    if (samples.length === 0 && !orientation) {
      return {
        ok: false,
        reason: 'Turn motion on and hold the phone still, then set the center.',
        profile: this.getProfile(),
      };
    }

    const neutral = averageOrientation(samples.length > 0 ? samples : orientation ? [orientation] : []) ?? orientation;
    if (!neutral) {
      return {
        ok: false,
        reason: 'Sensor readings were too unstable. Hold still and try again.',
        profile: this.getProfile(),
      };
    }

    this.profile = {
      ...this.profile,
      neutral: { ...neutral },
      neutralCaptured: true,
      updatedAt: now,
    };
    if (this.phase === 'uncalibrated' || this.phase === 'neutral') this.phase = 'ready';
    return { ok: true, profile: this.getProfile() };
  }

  /** One-shot recenter for tests / legacy callers. Prefer beginRecenter + finishRecenter. */
  recenter(orientation: OrientationSample | null, now: number): CalibrationResult {
    if (!orientation) {
      return {
        ok: false,
        reason: 'Turn motion on and hold the phone still, then set the center.',
        profile: this.getProfile(),
      };
    }
    this.profile = {
      ...this.profile,
      neutral: { ...orientation },
      neutralCaptured: true,
      updatedAt: now,
    };
    if (this.phase === 'uncalibrated' || this.phase === 'neutral') this.phase = 'ready';
    return { ok: true, profile: this.getProfile() };
  }

  isCapturingSwing(): boolean {
    return this.capturingSwing;
  }

  isRecentering(): boolean {
    return this.recentering;
  }

  getRecenterWindowMs(): number {
    return RECENTER_WINDOW_MS;
  }
}
