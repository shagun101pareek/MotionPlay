import {
  MAX_SENSITIVITY,
  MIN_SENSITIVITY,
  clamp,
  clampUnit,
  emptyControllerState,
} from '@motionplay/shared';
import type { Axis3, ControllerState, GestureSample, GestureType, OrientationSample } from '@motionplay/shared';
import { CalibrationManager, type CalibrationResult } from './calibration/calibrationManager.js';
import type { CalibrationPhase } from './calibration/calibrationManager.js';
import { GestureRecognizer, type GesturePhase } from './gestures/gestureRecognizer.js';
import type { MotionFrame } from './gestures/gestureTypes.js';
import { PointerTracker, type PointerGesture, type SwipeDirection } from './input/pointerTracker.js';
import { OneEuroFilter } from './processing/oneEuro.js';
import { eulerToMatrix, poseOf, swingRates, yawBetween, type Mat3, type SwingRates } from './processing/orientationMath.js';
import { GravitySeparator, resolveAcceleration } from './sensors/accelerometer.js';
import { createBrowserSensorSource, type SensorSource } from './sensors/browserSensors.js';
import type { SensorCapabilities } from './sensors/sensorCapabilities.js';
import type { ControllerEngineEvent, PermissionStatus, Scheduler } from './types/inputEvents.js';
import type { RawSensorSample } from './types/sensorData.js';

const ZERO_EULER: OrientationSample = { alpha: 0, beta: 0, gamma: 0 };
const ZERO_AXIS: Axis3 = { x: 0, y: 0, z: 0 };
const UP: Axis3 = { x: 0, y: 1, z: 0 };
const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** Degrees of lean / pitch / turn that reach full deflection at sensitivity 1. */
const LEAN_SPAN = 24;
const PITCH_SPAN = 30;
const YAW_SPAN = 40;
/**
 * Console-style response curve (0 = linear). Small tilts give fine, precise placement; a big lean
 * still reaches full speed. Without it, hand tremor near centre made the player twitch.
 */
export const STICK_EXPO = 0.32;

/** Maps 0..1 → 0..1, monotonic, with stickCurve(1) = 1. */
export function stickCurve(m: number): number {
  return m * (1 - STICK_EXPO) + m * m * m * STICK_EXPO;
}

const SWIPE_GESTURE: Record<SwipeDirection, GestureType> = {
  left: 'LEFT_MOVEMENT',
  right: 'RIGHT_MOVEMENT',
  forward: 'FORWARD_MOVEMENT',
  backward: 'BACKWARD_MOVEMENT',
};

export interface SensitivityAxes {
  horizontal: number;
  vertical: number;
  racket: number;
}

export interface MotionDiagnostics {
  gamma: number;
  beta: number;
  alpha: number;
  rotation: OrientationSample;
  acceleration: Axis3;
  neutral: OrientationSample;
  movement: { horizontal: number; vertical: number };
  racketAngle: number;
  sensitivity: SensitivityAxes;
  deadZone: number;
  gesturePhase: GesturePhase;
  lastGesture: string | null;
  lastIntensity: number;
  rotationAvailable: boolean;
  usingDerivedRate: boolean;
  calibrated: boolean;
}

export interface MotionControllerOptions {
  source?: SensorSource;
  clock?: () => number;
  scheduler?: Scheduler;
}

function timeoutScheduler(): Scheduler {
  const handles = new Set<ReturnType<typeof setTimeout>>();
  return {
    delay(ms, fn) {
      const handle = setTimeout(() => {
        handles.delete(handle);
        fn();
      }, ms);
      handles.add(handle);
    },
    clear() {
      for (const handle of handles) clearTimeout(handle);
      handles.clear();
    },
  };
}

function normalizeUp(gravity: Axis3 | null): Axis3 | null {
  if (!gravity) return null;
  const magnitude = Math.hypot(gravity.x, gravity.y, gravity.z);
  if (magnitude < 5 || magnitude > 15) return null;
  return { x: -gravity.x / magnitude, y: -gravity.y / magnitude, z: -gravity.z / magnitude };
}

/**
 * Turns phone sensors and touch into a game-agnostic controller stream.
 * Continuous tilt (movement) and discrete swings (gestures) are independent pipelines.
 */
export class MotionController {
  private readonly source: SensorSource;
  private readonly clock: () => number;
  private readonly scheduler: Scheduler;
  private readonly calibration = new CalibrationManager();
  private readonly gestures = new GestureRecognizer();
  private readonly pointers = new PointerTracker();
  private readonly gravity = new GravitySeparator();
  // Adaptive smoothing on continuous, wrap-free quantities (never on raw Euler angles).
  private readonly leanFilter = new OneEuroFilter(1.1, 0.03);
  private readonly pitchFilter = new OneEuroFilter(1.1, 0.03);
  private readonly yawFilter = new OneEuroFilter(0.9, 0.02);
  private readonly listeners = new Set<(event: ControllerEngineEvent) => void>();

  private running = false;
  private permission: PermissionStatus = 'unknown';
  private capabilities: SensorCapabilities;
  private sensitivity: SensitivityAxes = { horizontal: 1, vertical: 1, racket: 1 };
  private deadZone = 0.035;
  private screenAngle = 0;
  private sequence = 0;
  private state: ControllerState = emptyControllerState();
  private rawOrientation: OrientationSample | null = null;
  private matrix: Mat3 | null = null;
  private matrixTime = 0;
  private neutralMatrix: Mat3 = IDENTITY;
  private neutralPose = { lean: 0, pitch: 0 };
  private pose = { lean: 0, pitch: 0, yaw: 0 };
  private rates: SwingRates = { yaw: 0, chop: 0, twist: 0, magnitude: 0 };
  private rotation: OrientationSample = { ...ZERO_EULER };
  private linear: Axis3 = { ...ZERO_AXIS };
  private up: Axis3 = { ...UP };
  private rotationAvailable = false;
  private usingDerivedRate = false;
  private accelerationAvailable = false;
  private heldStick = { h: 0, v: 0 };
  private stick: { x: number | null; y: number | null } = { x: null, y: null };
  private motionSamples = 0;
  private sawRotation = false;
  private sawLinear = false;
  private sawGravity = false;
  private touchCooldownUntil = 0;
  private swingHoldUntil = 0;
  private lastGestureLabel: string | null = null;

  constructor(options: MotionControllerOptions = {}) {
    this.source = options.source ?? createBrowserSensorSource();
    this.clock = options.clock ?? Date.now;
    this.scheduler = options.scheduler ?? timeoutScheduler();
    this.capabilities = this.source.probe();
  }

  initialize(): SensorCapabilities {
    this.capabilities = this.source.probe();
    this.emit({ type: 'capabilities', capabilities: this.capabilities });
    return this.getCapabilities();
  }

  async requestPermissions(): Promise<PermissionStatus> {
    const status = await this.source.requestPermissions();
    this.permission = status;
    this.emit({ type: 'permission', status });
    if (status === 'denied') {
      this.emit({ type: 'error', message: 'Motion access was denied. Use the touch controls on this screen.' });
    } else if (status === 'unsupported') {
      this.emit({ type: 'error', message: 'This browser has no motion sensors. Use the touch controls.' });
    } else if (status === 'insecure') {
      this.emit({ type: 'error', message: 'Motion sensors need a secure page. Use the touch controls on this connection.' });
    }
    return status;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.source.start((sample) => this.pushSample(sample));
  }

  stop(): void {
    this.running = false;
    this.source.stop();
    this.scheduler.clear();
    this.pointers.cancel();
  }

  /** Multi-sample recenter without disconnecting. */
  calibrate(): CalibrationResult {
    const now = this.clock();
    this.calibration.beginRecenter(now);
    this.emitCalibration();
    const started = now;
    const windowMs = this.calibration.getRecenterWindowMs();
    const poll = () => {
      const t = this.clock();
      this.calibration.observeNeutral(this.rawOrientation, t);
      if (t - started < windowMs) {
        this.scheduler.delay(40, poll);
        return;
      }
      const result = this.calibration.finishRecenter(this.rawOrientation, t);
      this.afterCalibration(result);
    };
    this.scheduler.delay(40, poll);
    return {
      ok: true,
      reason: 'Recentering…',
      profile: this.calibration.getProfile(),
    };
  }

  beginCalibration(): void {
    this.calibration.begin();
    this.emitCalibration();
  }

  captureNeutral(): CalibrationResult {
    // Buffer ~420ms of orientation samples, then average a stable neutral (rejects outliers).
    this.calibration.beginNeutralCapture(this.clock());
    this.emitCalibration();
    const started = this.clock();
    const poll = () => {
      const now = this.clock();
      this.calibration.observeNeutral(this.rawOrientation, now);
      if (now - started < 420) {
        this.scheduler.delay(40, poll);
        return;
      }
      const result = this.calibration.captureNeutral(this.rawOrientation, now);
      this.afterCalibration(result);
    };
    this.scheduler.delay(40, poll);
    return {
      ok: true,
      reason: 'Sampling neutral orientation…',
      profile: this.calibration.getProfile(),
    };
  }

  beginSwingCapture(): void {
    this.calibration.beginSwingCapture(this.clock());
    this.emitCalibration();
  }

  finishSwingCapture(): CalibrationResult {
    const result = this.calibration.finishSwingCapture(this.clock());
    this.afterCalibration(result);
    return result;
  }

  completeWithDefaults(): CalibrationResult {
    const result = this.calibration.completeWithDefaults(this.clock());
    this.afterCalibration(result);
    return result;
  }

  getCapabilities(): SensorCapabilities {
    return { ...this.capabilities };
  }

  getCalibration() {
    return { phase: this.calibration.getPhase(), profile: this.calibration.getProfile() };
  }

  getPermission(): PermissionStatus {
    return this.permission;
  }

  getDiagnostics(): MotionDiagnostics {
    const profile = this.calibration.getProfile();
    return {
      gamma: this.pose.lean - this.neutralPose.lean,
      beta: this.pose.pitch - this.neutralPose.pitch,
      alpha: this.pose.yaw,
      rotation: { ...this.rotation },
      acceleration: { ...this.linear },
      neutral: { ...profile.neutral },
      movement: { ...this.state.movement },
      racketAngle: this.state.racketAngle,
      sensitivity: { ...this.sensitivity },
      deadZone: this.deadZone,
      gesturePhase: this.gestures.getPhase(),
      lastGesture: this.lastGestureLabel,
      lastIntensity: this.gestures.getLastIntensity(),
      rotationAvailable: this.rotationAvailable,
      usingDerivedRate: this.usingDerivedRate,
      calibrated: profile.neutralCaptured,
    };
  }

  subscribe(listener: (event: ControllerEngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setSensitivity(value: number): void {
    const next = clamp(value, MIN_SENSITIVITY, MAX_SENSITIVITY);
    this.sensitivity = { horizontal: next, vertical: next, racket: next };
    this.republish(this.clock());
  }

  setSensitivityAxes(axes: Partial<SensitivityAxes>): void {
    this.sensitivity = {
      horizontal: clamp(axes.horizontal ?? this.sensitivity.horizontal, MIN_SENSITIVITY, MAX_SENSITIVITY),
      vertical: clamp(axes.vertical ?? this.sensitivity.vertical, MIN_SENSITIVITY, MAX_SENSITIVITY),
      racket: clamp(axes.racket ?? this.sensitivity.racket, MIN_SENSITIVITY, MAX_SENSITIVITY),
    };
    this.republish(this.clock());
  }

  setDeadZone(value: number): void {
    this.deadZone = clamp(value, 0, 0.3);
    this.republish(this.clock());
  }

  setPortrait(portrait: boolean): void {
    this.setScreenAngle(portrait ? 0 : 90);
  }

  /** screen.orientation.angle — 0, 90, 180 or 270. Keeps "left" meaning the player's left in any hold. */
  setScreenAngle(angle: number): void {
    const normalized = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
    if (normalized === this.screenAngle) return;
    this.screenAngle = normalized;
    this.refreshNeutral();
    this.resetFilters();
    this.republish(this.clock());
  }

  setHandedness(hand: 'right' | 'left'): void {
    this.gestures.setHandedness(hand);
  }

  getState(): ControllerState {
    return this.state;
  }

  setPointerMovement(horizontal: number | null, vertical: number | null): void {
    this.stick = {
      x: horizontal === null ? null : clampUnit(horizontal),
      y: vertical === null ? null : clampUnit(vertical),
    };
    this.republish(this.clock());
  }

  setButton(button: 'action' | 'special', pressed: boolean): void {
    if (this.state.buttons[button] === pressed) return;
    const timestamp = this.clock();
    const sequence = this.nextSequence();
    this.state = {
      ...this.state,
      buttons: { ...this.state.buttons, [button]: pressed },
      sequence,
      timestamp,
    };
    this.emit({ type: 'button', button, pressed, sequence, timestamp });
    this.emit({ type: 'state', state: this.state });
  }

  triggerGesture(type: GestureType, intensity = 0.7, confidence = 1): GestureSample | null {
    const timestamp = this.clock();
    if (timestamp < this.touchCooldownUntil) return null;
    this.touchCooldownUntil = timestamp + 180;
    const gesture: GestureSample = {
      type,
      intensity: clamp(intensity, 0, 1),
      confidence: clamp(confidence, 0, 1),
      source: 'touch',
    };
    this.lastGestureLabel = type;
    this.emit({ type: 'gesture', gesture, sequence: this.nextSequence(), timestamp });
    return gesture;
  }

  pointerDown(x: number, y: number): void {
    this.pointers.down(x, y, this.clock());
  }

  pointerMove(x: number, y: number): void {
    this.pointers.move(x, y);
  }

  pointerUp(x: number, y: number): PointerGesture | null {
    const gesture = this.pointers.up(x, y, this.clock());
    if (!gesture) return null;
    if (gesture.kind === 'tap') this.pulse('action');
    else if (gesture.kind === 'doubletap' || gesture.kind === 'longpress') this.pulse('special');
    else if (gesture.kind === 'swipe' && gesture.direction) this.applySwipe(gesture.direction);
    return gesture;
  }

  pointerCancel(): void {
    this.pointers.cancel();
  }

  /** Feeds one sensor sample. Browser listeners call this; tests call it directly. */
  pushSample(sample: RawSensorSample): ControllerEngineEvent[] {
    const emitted: ControllerEngineEvent[] = [];
    const listen = (event: ControllerEngineEvent) => emitted.push(event);
    this.listeners.add(listen);
    this.ingest(sample);
    this.listeners.delete(listen);
    return emitted;
  }

  private ingest(sample: RawSensorSample): void {
    this.noteCapabilities(sample);
    const t = sample.timestamp;

    if (sample.orientation) {
      const { alpha, beta, gamma } = sample.orientation;
      if (alpha !== null && beta !== null && gamma !== null && [alpha, beta, gamma].every(Number.isFinite)) {
        this.rawOrientation = { alpha, beta, gamma };
        this.calibration.noteOrientation(this.rawOrientation);
        const previous = this.matrix;
        const previousTime = this.matrixTime;
        this.matrix = eulerToMatrix(alpha, beta, gamma);
        this.matrixTime = t;
        const pose = poseOf(this.matrix, this.screenAngle);
        this.pose = {
          lean: this.leanFilter.push(pose.lean, t),
          pitch: this.pitchFilter.push(pose.pitch, t),
          yaw: this.yawFilter.push(yawBetween(this.neutralMatrix, this.matrix), t),
        };
        if (this.capabilities.rotationRate === false && previous && t > previousTime) {
          this.deriveRates(previous, this.matrix, (t - previousTime) / 1000);
        }
      }
    }

    // True gyro sample: this is the only input to the swing recognizer when a gyro exists.
    let gyroFrame = false;
    const rate = sample.rotationRate;
    if (rate && rate.alpha !== null && rate.beta !== null && rate.gamma !== null && [rate.alpha, rate.beta, rate.gamma].every(Number.isFinite)) {
      this.rotation = { alpha: rate.alpha, beta: rate.beta, gamma: rate.gamma };
      this.rates = swingRates(this.matrix ?? this.neutralMatrix, this.rotation, this.screenAngle);
      this.rotationAvailable = true;
      this.usingDerivedRate = false;
      gyroFrame = true;
    }

    const resolved = resolveAcceleration(sample.acceleration, sample.accelerationIncludingGravity, this.gravity);
    if (sample.acceleration || sample.accelerationIncludingGravity) {
      this.linear = resolved.linear;
      this.accelerationAvailable = resolved.available;
      const up = normalizeUp(resolved.gravity);
      if (up) this.up = up;
    }

    if (this.calibration.isCollectingNeutral()) {
      this.calibration.observeNeutral(this.rawOrientation, t);
    }
    if (this.calibration.isCapturingSwing() && (gyroFrame || this.usingDerivedRate)) {
      this.calibration.observeSwing(this.rates.magnitude, t);
    }

    const feedGesture = gyroFrame || (this.usingDerivedRate && Boolean(sample.orientation));
    this.publish(t, feedGesture);
  }

  /** Fallback for phones without a gyro rate: angular velocity from successive orientation matrices. */
  private deriveRates(previous: Mat3, current: Mat3, dt: number): void {
    if (dt <= 0.004 || dt > 0.25) return;
    // Rd = R_t · R_{t-1}^T ≈ I + [ω]× dt (world frame).
    const d = (row: number, col: number) =>
      current[row * 3] * previous[col * 3] + current[row * 3 + 1] * previous[col * 3 + 1] + current[row * 3 + 2] * previous[col * 3 + 2];
    const rad = 180 / Math.PI;
    const wx = ((d(2, 1) - d(1, 2)) / 2 / dt) * rad;
    const wy = ((d(0, 2) - d(2, 0)) / 2 / dt) * rad;
    const wz = ((d(1, 0) - d(0, 1)) / 2 / dt) * rad;
    // World → device: ω_device = R^T ω_world. Orientation deltas are noisier than a gyro, so soften.
    const soften = 0.7;
    const dx = (current[0] * wx + current[3] * wy + current[6] * wz) * soften;
    const dy = (current[1] * wx + current[4] * wy + current[7] * wz) * soften;
    const dz = (current[2] * wx + current[5] * wy + current[8] * wz) * soften;
    this.rotation = { alpha: dz, beta: dx, gamma: dy };
    this.rates = swingRates(current, this.rotation, this.screenAngle);
    this.rotationAvailable = true;
    this.usingDerivedRate = true;
  }

  private republish(timestamp: number): void {
    this.publish(timestamp, false);
  }

  private scale(deltaDeg: number, span: number, sensitivity: number): number {
    const full = span / clamp(sensitivity, MIN_SENSITIVITY, MAX_SENSITIVITY);
    const raw = clampUnit(deltaDeg / full);
    const magnitude = Math.abs(raw);
    if (magnitude <= this.deadZone) return 0;
    // Re-scale past the dead zone so there is no jump at its edge, then apply the stick curve.
    return Math.sign(raw) * stickCurve(clampUnit((magnitude - this.deadZone) / (1 - this.deadZone)));
  }

  private publish(timestamp: number, feedGesture: boolean): void {
    const leanDelta = this.pose.lean - this.neutralPose.lean;
    const pitchDelta = this.pose.pitch - this.neutralPose.pitch;
    let horizontal = this.scale(leanDelta, LEAN_SPAN, this.sensitivity.horizontal);
    let vertical = this.scale(pitchDelta, PITCH_SPAN, this.sensitivity.vertical);
    // Turning the face clockwise (seen from above) aims right.
    const racketAngle = this.scale(-this.pose.yaw, YAW_SPAN, this.sensitivity.racket);

    // A swing physically tilts the phone. Hold the pre-swing stick so a shot never also lurches the player.
    const phase = this.gestures.getPhase();
    const swinging = phase === 'swinging' || phase === 'preparing' || timestamp < this.swingHoldUntil;
    if (swinging) {
      horizontal = this.heldStick.h;
      vertical = this.heldStick.v;
    } else {
      this.heldStick = { h: horizontal, v: vertical };
    }

    const sequence = this.nextSequence();
    this.state = {
      orientation: {
        alpha: clamp(this.pose.yaw, -180, 180),
        beta: clamp(pitchDelta, -180, 180),
        gamma: clamp(leanDelta, -180, 180),
      },
      rotation: {
        alpha: clamp(this.rates.twist, -2000, 2000),
        beta: clamp(this.rates.chop, -2000, 2000),
        gamma: clamp(this.rates.yaw, -2000, 2000),
      },
      acceleration: {
        x: clamp(this.accelerationAvailable ? this.linear.x : 0, -80, 80),
        y: clamp(this.accelerationAvailable ? this.linear.y : 0, -80, 80),
        z: clamp(this.accelerationAvailable ? this.linear.z : 0, -80, 80),
      },
      movement: {
        horizontal: this.stick.x ?? horizontal,
        vertical: this.stick.y ?? vertical,
      },
      racketAngle,
      buttons: this.state.buttons,
      sensors: {
        orientation: this.matrix !== null,
        rotation: this.rotationAvailable,
        acceleration: this.accelerationAvailable,
      },
      sequence,
      timestamp,
    };
    this.emit({ type: 'state', state: this.state });

    if (!feedGesture || !this.rotationAvailable) return;
    const frame: MotionFrame = {
      t: timestamp,
      rates: { yaw: this.rates.yaw, chop: this.rates.chop, twist: this.rates.twist },
      magnitude: this.rates.magnitude,
      linear: this.accelerationAvailable ? this.linear : ZERO_AXIS,
      up: this.up,
    };
    const gesture = this.gestures.push(frame);
    if (!gesture) return;
    this.lastGestureLabel = gesture.type;
    this.swingHoldUntil = timestamp + 220;
    this.emit({ type: 'gesture', gesture, sequence: this.nextSequence(), timestamp });
  }

  /** Neutral pose from the calibration profile (raw Euler) → matrix + grip-independent pose. */
  private refreshNeutral(): void {
    const profile = this.calibration.getProfile();
    if (!profile.neutralCaptured) {
      this.neutralMatrix = this.matrix ?? IDENTITY;
    } else {
      const n = profile.neutral;
      this.neutralMatrix = eulerToMatrix(n.alpha, n.beta, n.gamma);
    }
    const pose = poseOf(this.neutralMatrix, this.screenAngle);
    this.neutralPose = { lean: pose.lean, pitch: pose.pitch };
  }

  private noteCapabilities(sample: RawSensorSample): void {
    let changed = false;
    const next = { ...this.capabilities };
    if (sample.acceleration || sample.accelerationIncludingGravity || sample.rotationRate) {
      this.motionSamples += 1;
    }
    if (sample.rotationRate && [sample.rotationRate.alpha, sample.rotationRate.beta, sample.rotationRate.gamma].some((value) => typeof value === 'number' && Number.isFinite(value))) {
      this.sawRotation = true;
      if (next.rotationRate !== true) {
        next.rotationRate = true;
        changed = true;
      }
    } else if (!this.sawRotation && this.motionSamples >= 12 && next.rotationRate !== false) {
      next.rotationRate = false;
      changed = true;
    }
    if (sample.acceleration && [sample.acceleration.x, sample.acceleration.y, sample.acceleration.z].some((value) => typeof value === 'number')) {
      this.sawLinear = true;
      if (next.linearAcceleration !== true) {
        next.linearAcceleration = true;
        changed = true;
      }
    } else if (!this.sawLinear && this.motionSamples >= 12 && next.linearAcceleration !== false) {
      next.linearAcceleration = false;
      changed = true;
    }
    if (
      sample.accelerationIncludingGravity &&
      [sample.accelerationIncludingGravity.x, sample.accelerationIncludingGravity.y, sample.accelerationIncludingGravity.z].some((value) => typeof value === 'number')
    ) {
      this.sawGravity = true;
      if (next.accelerationIncludingGravity !== true) {
        next.accelerationIncludingGravity = true;
        changed = true;
      }
    } else if (!this.sawGravity && this.motionSamples >= 12 && next.accelerationIncludingGravity !== false) {
      next.accelerationIncludingGravity = false;
      changed = true;
    }
    if (!changed) return;
    this.capabilities = next;
    this.emit({ type: 'capabilities', capabilities: this.getCapabilities() });
  }

  private applySwipe(direction: SwipeDirection): void {
    this.triggerGesture(SWIPE_GESTURE[direction], 0.7, 0.8);
    const impulse =
      direction === 'left'
        ? { x: -0.85, y: 0 }
        : direction === 'right'
          ? { x: 0.85, y: 0 }
          : direction === 'forward'
            ? { x: 0, y: 0.85 }
            : { x: 0, y: -0.85 };
    this.stick = impulse;
    this.republish(this.clock());
    this.scheduler.delay(160, () => {
      if (this.stick.x === impulse.x && this.stick.y === impulse.y) {
        this.stick = { x: null, y: null };
        this.republish(this.clock());
      }
    });
  }

  private pulse(button: 'action' | 'special'): void {
    this.setButton(button, true);
    this.scheduler.delay(120, () => this.setButton(button, false));
  }

  private afterCalibration(result: CalibrationResult): void {
    this.gestures.setThresholds(result.profile.thresholds);
    this.gestures.reset();
    this.refreshNeutral();
    this.resetFilters();
    this.heldStick = { h: 0, v: 0 };
    this.emitCalibration();
    this.republish(this.clock());
    if (!result.ok && result.reason) this.emit({ type: 'error', message: result.reason });
    else if (result.ok && result.reason) this.emit({ type: 'error', message: result.reason });
  }

  private resetFilters(): void {
    this.leanFilter.reset();
    this.pitchFilter.reset();
    this.yawFilter.reset();
    this.gravity.reset();
    if (this.matrix) {
      const pose = poseOf(this.matrix, this.screenAngle);
      this.pose = { lean: pose.lean, pitch: pose.pitch, yaw: yawBetween(this.neutralMatrix, this.matrix) };
    }
  }

  private emitCalibration(): void {
    this.emit({
      type: 'calibration',
      phase: this.calibration.getPhase(),
      profile: this.calibration.getProfile(),
    });
  }

  private nextSequence(): number {
    this.sequence += 1;
    return this.sequence;
  }

  private emit(event: ControllerEngineEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}


export type { CalibrationPhase, GesturePhase };
