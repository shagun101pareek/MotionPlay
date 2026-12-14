import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MotionController } from './MotionController.js';
import { GravitySeparator, resolveAcceleration } from './sensors/accelerometer.js';
import { shortestAngleDelta } from './sensors/orientation.js';
import { LowPass } from './processing/sensorFilter.js';
import { normalizeMotion, orientMotion } from './processing/motionNormalizer.js';
import { GestureRecognizer } from './gestures/gestureRecognizer.js';
import type { MotionFrame } from './gestures/gestureTypes.js';
import { thresholdsFromPeak } from './gestures/gestureTypes.js';
import { CalibrationManager } from './calibration/calibrationManager.js';
import { PointerTracker } from './input/pointerTracker.js';
import { mapBadminton, mapTableTennis } from './index.js';
import { emptyControllerState } from '@motionplay/shared';
import type { GestureSample } from '@motionplay/shared';
import type { SensorCapabilities } from './sensors/sensorCapabilities.js';
import type { RawSensorSample } from './types/sensorData.js';
import type { Scheduler } from './types/inputEvents.js';

const ZERO = { alpha: 0, beta: 0, gamma: 0 };

type Rates = MotionFrame['rates'];
const STILL: Rates = { yaw: 0, chop: 0, twist: 0 };

function frame(partial: Partial<MotionFrame> & Pick<MotionFrame, 't'>): MotionFrame {
  const rates = partial.rates ?? STILL;
  return {
    rates,
    magnitude: Math.hypot(rates.yaw, rates.chop, rates.twist),
    linear: { x: 0, y: 0, z: 0 },
    up: { x: 0, y: 1, z: 0 },
    ...partial,
  };
}

/** Holds `rates` for `duration` ms, then lets the arm stop. Returns the gesture, if any. */
function swing(recognizer: GestureRecognizer, rates: Rates, duration: number, start = 0): GestureSample | null {
  let hit: GestureSample | null = null;
  for (let t = 0; t < duration; t += 16) {
    hit = recognizer.push(frame({ t: start + t, rates })) ?? hit;
  }
  return recognizer.push(frame({ t: start + duration })) ?? hit;
}

class ManualScheduler implements Scheduler {
  private queue: Array<{ at: number; fn: () => void }> = [];
  now = 0;

  delay(ms: number, fn: () => void): void {
    this.queue.push({ at: this.now + ms, fn });
  }

  clear(): void {
    this.queue = [];
  }

  flush(ms: number): void {
    this.now += ms;
    const due = this.queue.filter((item) => item.at <= this.now);
    this.queue = this.queue.filter((item) => item.at > this.now);
    for (const item of due) item.fn();
  }
}

function sample(partial: Partial<RawSensorSample>): RawSensorSample {
  return {
    timestamp: 0,
    orientation: null,
    rotationRate: null,
    acceleration: null,
    accelerationIncludingGravity: null,
    ...partial,
  };
}

test('shortestAngleDelta wraps a heading instead of reporting a full turn', () => {
  assert.equal(shortestAngleDelta(10, 350), 20);
  assert.equal(shortestAngleDelta(350, 10), -20);
});

test('low pass eases toward the sample', () => {
  const filter = new LowPass(0.5);
  assert.equal(filter.push(0), 0);
  assert.equal(filter.push(10), 5);
});

test('gravity stays in the baseline and does not become linear acceleration', () => {
  const separator = new GravitySeparator();
  const still = { x: 0, y: -9.8, z: 0 };
  const first = resolveAcceleration(null, still, separator);
  assert.deepEqual(first.linear, { x: 0, y: 0, z: 0 });
  assert.equal(first.estimated, true);
  const settled = resolveAcceleration(null, still, separator);
  assert.ok(Math.abs(settled.linear.y) < 0.01);
  const spiked = resolveAcceleration(null, { x: 0, y: 2, z: 0 }, separator);
  assert.ok(spiked.linear.y > 8);
  const deviceLinear = resolveAcceleration({ x: 1, y: 2, z: 3 }, still, separator);
  assert.deepEqual(deviceLinear.linear, { x: 1, y: 2, z: 3 });
  assert.equal(deviceLinear.estimated, false);
});

test('portrait tilt normalizes to a full horizontal deflection', () => {
  const oriented = orientMotion({
    orientation: { alpha: 0, beta: 0, gamma: 26 },
    rotation: ZERO,
    linear: { x: 0, y: 0, z: 0 },
    neutral: ZERO,
    portrait: true,
  });
  const motion = normalizeMotion({ oriented, sensitivity: 1, deadZone: 0 });
  assert.equal(motion.horizontal, 1);
  assert.equal(motion.vertical, 0);
});

test('landscape tilt uses the pitched axis for horizontal movement', () => {
  const oriented = orientMotion({
    orientation: { alpha: 0, beta: 26, gamma: 0 },
    rotation: ZERO,
    linear: { x: 0, y: 0, z: 0 },
    neutral: ZERO,
    portrait: false,
  });
  const motion = normalizeMotion({ oriented, sensitivity: 1, deadZone: 0 });
  assert.equal(motion.horizontal, 1);
});

test('a forehand is one gesture, and the rest of that swing does not fire again', () => {
  const recognizer = new GestureRecognizer();
  // Rising then falling yaw: the shot fires at the peak, not after the arm stops.
  const profile = [80, 200, 340, 420, 380, 260, 150, 60];
  let first: GestureSample | null = null;
  let firedAt = -1;
  profile.forEach((yaw, i) => {
    const hit = recognizer.push(frame({ t: i * 16, rates: { yaw, chop: 0, twist: 0 } }));
    if (hit && !first) {
      first = hit;
      firedAt = i;
    }
  });
  assert.equal((first as GestureSample | null)?.type, 'FOREHAND_SWING');
  assert.ok(firedAt <= 5, `fired at frame ${firedAt}, i.e. during the swing`);
  let extras = 0;
  for (let t = 140; t < 420; t += 16) {
    if (recognizer.push(frame({ t, rates: { yaw: 320, chop: 0, twist: 0 } }))) extras += 1;
  }
  assert.equal(extras, 0);
  for (let t = 420; t < 760; t += 16) recognizer.push(frame({ t }));
  const second = swing(recognizer, { yaw: -320, chop: 0, twist: 0 }, 96, 760);
  assert.equal(second?.type, 'BACKHAND_SWING');
});

test('an overhead pitch is a smash, and a tiny wobble is not a shot', () => {
  const recognizer = new GestureRecognizer();
  const smash = swing(recognizer, { yaw: 30, chop: 460, twist: 20 }, 96);
  assert.equal(smash?.type, 'OVERHEAD_SMASH');
  assert.ok((smash?.intensity ?? 0) > 0.5);

  const quiet = new GestureRecognizer();
  const wobble = swing(quiet, { yaw: 40, chop: 0, twist: 0 }, 120);
  assert.equal(wobble, null);
});

test('a mixed spin resolves to exactly one shot, never two', () => {
  const recognizer = new GestureRecognizer();
  let count = 0;
  for (let t = 0; t < 300; t += 16) {
    if (recognizer.push(frame({ t, rates: { yaw: 200, chop: 200, twist: 200 } }))) count += 1;
  }
  if (recognizer.push(frame({ t: 300 }))) count += 1;
  assert.ok(count <= 1);
});

test('left-handed players get forehands and backhands the right way round', () => {
  const left = new GestureRecognizer();
  left.setHandedness('left');
  assert.equal(swing(left, { yaw: 320, chop: 0, twist: 0 }, 96)?.type, 'BACKHAND_SWING');
  const right = new GestureRecognizer();
  assert.equal(swing(right, { yaw: 320, chop: 0, twist: 0 }, 96)?.type, 'FOREHAND_SWING');
});

test('a short wrist twist is a flick and a long, slow roll is not', () => {
  const flick = swing(new GestureRecognizer(), { yaw: 0, chop: 0, twist: 340 }, 80);
  assert.equal(flick?.type, 'QUICK_FLICK');
  const steer = swing(new GestureRecognizer(), { yaw: 0, chop: 0, twist: 340 }, 420);
  assert.equal(steer, null);
});

test('a sideways acceleration burst is a movement gesture', () => {
  const recognizer = new GestureRecognizer();
  let hit: GestureSample | null = null;
  for (let t = 0; t < 64; t += 16) {
    hit = recognizer.push(frame({ t, linear: { x: 12, y: 0, z: 0 } })) ?? hit;
  }
  hit = recognizer.push(frame({ t: 80 })) ?? hit;
  assert.equal(hit?.type, 'RIGHT_MOVEMENT');
});

test('calibration raises the swing threshold from the sample swing', () => {
  const manager = new CalibrationManager();
  manager.begin();
  const neutral = manager.captureNeutral({ alpha: 20, beta: 40, gamma: -5 }, 10);
  assert.equal(neutral.ok, true);
  manager.beginSwingCapture(20);
  manager.observeSwing(40, 30);
  const weak = manager.finishSwingCapture(40);
  assert.equal(weak.ok, false);
  manager.beginSwingCapture(50);
  manager.observeSwing(360, 80);
  const strong = manager.finishSwingCapture(100);
  assert.equal(strong.ok, true);
  assert.ok(strong.profile.thresholds.swingDegPerSec > 140);
  assert.deepEqual(thresholdsFromPeak(360).swingDegPerSec, strong.profile.thresholds.swingDegPerSec);
});

test('pointer taps, double taps, and swipes stay distinct', () => {
  const pointer = new PointerTracker();
  pointer.down(0, 0, 0);
  assert.equal(pointer.up(4, 2, 80)?.kind, 'tap');
  pointer.down(0, 0, 200);
  assert.equal(pointer.up(1, 1, 260)?.kind, 'doubletap');
  pointer.down(0, 0, 1_000);
  assert.equal(pointer.up(80, 4, 1_100)?.direction, 'right');
  pointer.down(10, 10, 2_000);
  assert.equal(pointer.up(12, 12, 2_600)?.kind, 'longpress');
});

test('badminton and table tennis keep vertical tilt for height, shots stay gesture-only', () => {
  const state = emptyControllerState();
  state.movement = { horizontal: 0.4, vertical: -0.2 };
  const gesture: GestureSample = { type: 'FOREHAND_SWING', intensity: 0.8, confidence: 0.9, source: 'motion' };
  assert.equal(mapBadminton(state, gesture).moveY, -0.2);
  assert.equal(mapBadminton(state, gesture).shot, 'forehand');
  assert.equal(mapTableTennis(state, gesture).moveY, -0.2);
  assert.equal(mapTableTennis(state, gesture).moveX, 0.4);
  assert.equal(mapTableTennis(state, null).shot, null);
});

test('the controller reaches a calibrated tilt and emits one forehand', () => {
  const scheduler = new ManualScheduler();
  let clock = 1_000;
  const controller = new MotionController({ clock: () => clock, scheduler });
  controller.initialize();
  controller.setDeadZone(0);
  controller.pushSample(sample({ timestamp: clock, orientation: { alpha: 0, beta: 0, gamma: 0 } }));
  controller.calibrate();
  // Multi-sample recenter — advance the scheduler through the capture window.
  for (let i = 0; i < 10; i += 1) {
    clock += 40;
    scheduler.now = clock;
    controller.pushSample(sample({ timestamp: clock, orientation: { alpha: 0, beta: 0, gamma: 0 } }));
    scheduler.flush(40);
  }
  let horizontal = 0;
  // A natural lean: ~80°/s into a 26° tilt, then hold it.
  for (let i = 0; i < 30; i += 1) {
    clock += 16;
    const events = controller.pushSample(
      sample({ timestamp: clock, orientation: { alpha: 0, beta: 0, gamma: Math.min(26, i * 1.3) }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } }),
    );
    const state = events.find((event) => event.type === 'state');
    if (state && state.type === 'state') horizontal = state.state.movement.horizontal;
  }
  assert.ok(horizontal > 0.9, `horizontal ${horizontal}`);

  const gestures: GestureSample[] = [];
  const collect = (events: ReturnType<MotionController['pushSample']>) => {
    for (const event of events) {
      if (event.type === 'gesture') gestures.push(event.gesture);
    }
  };
  for (let i = 0; i < 8; i += 1) {
    clock += 16;
    collect(
      controller.pushSample(
        sample({
          timestamp: clock,
          orientation: { alpha: 0, beta: 0, gamma: 26 },
          rotationRate: { alpha: 500, beta: 0, gamma: 0 },
        }),
      ),
    );
  }
  for (let i = 0; i < 6; i += 1) {
    clock += 16;
    collect(
      controller.pushSample(
        sample({
          timestamp: clock,
          orientation: { alpha: 0, beta: 0, gamma: 26 },
          rotationRate: { alpha: 0, beta: 0, gamma: 0 },
        }),
      ),
    );
  }
  assert.equal(gestures.length, 1);
  assert.equal(gestures[0]?.type, 'FOREHAND_SWING');
  clock += 40;
  const again = controller.pushSample(
    sample({
      timestamp: clock,
      orientation: { alpha: 0, beta: 0, gamma: 26 },
      rotationRate: { alpha: 500, beta: 0, gamma: 0 },
    }),
  );
  assert.equal(again.some((event) => event.type === 'gesture'), false);
});

test('touch fallback pulses the action button and does not invent rotation', () => {
  const scheduler = new ManualScheduler();
  const controller = new MotionController({ clock: () => scheduler.now, scheduler });
  controller.pointerDown(0, 0);
  scheduler.now = 90;
  const gesture = controller.pointerUp(2, 1);
  assert.equal(gesture?.kind, 'tap');
  assert.equal(controller.getState().buttons.action, true);
  assert.equal(controller.getState().sensors.rotation, false);
  scheduler.flush(120);
  assert.equal(controller.getState().buttons.action, false);
});

test('missing rotation is reported as unavailable instead of a live sensor', () => {
  const controller = new MotionController({ clock: () => 0 });
  let capabilities: SensorCapabilities | null = null;
  controller.subscribe((event) => {
    if (event.type === 'capabilities') capabilities = event.capabilities;
  });
  for (let i = 0; i < 12; i += 1) {
    controller.pushSample(
      sample({
        timestamp: i,
        accelerationIncludingGravity: { x: 0, y: -9.8, z: 0 },
      }),
    );
  }
  assert.equal(capabilities?.rotationRate, false);
  assert.equal(capabilities?.linearAcceleration, false);
  assert.equal(capabilities?.accelerationIncludingGravity, true);
  assert.equal(controller.getState().sensors.rotation, false);
});

test('neutral capture averages multiple samples and rejects identity skip when orientation is known', () => {
  const manager = new CalibrationManager();
  manager.begin();
  manager.beginNeutralCapture(0);
  for (let i = 0; i < 10; i += 1) {
    manager.observeNeutral({ alpha: 10, beta: 55 + (i % 3) - 1, gamma: -8 }, i * 40);
  }
  const result = manager.captureNeutral(null, 400);
  assert.equal(result.ok, true);
  assert.ok(result.profile.neutral.beta > 50);
  assert.equal(result.profile.neutralCaptured, true);

  const skipped = new CalibrationManager();
  skipped.noteOrientation({ alpha: 0, beta: 70, gamma: 5 });
  const defaults = skipped.completeWithDefaults(10);
  assert.equal(defaults.profile.neutralCaptured, true);
  assert.ok(defaults.profile.neutral.beta > 60);
});

test('dead zone zeroes small tilts and smoothing does not invent motion', () => {
  const oriented = orientMotion({
    orientation: { alpha: 0, beta: 0, gamma: 0.4 },
    rotation: ZERO,
    linear: { x: 0, y: 0, z: 0 },
    neutral: ZERO,
    portrait: true,
  });
  const motion = normalizeMotion({ oriented, sensitivity: 1, deadZone: 0.05 });
  assert.equal(motion.horizontal, 0);
});

test('gesture state machine cools down before the next swing', () => {
  const recognizer = new GestureRecognizer();
  const first = swing(recognizer, { yaw: 300, chop: 0, twist: 0 }, 96);
  assert.equal(first?.type, 'FOREHAND_SWING');
  assert.equal(recognizer.getPhase(), 'cooldown');
  const during = swing(recognizer, { yaw: -300, chop: 0, twist: 0 }, 96, 120);
  assert.equal(during, null);
});

test('derived rate only activates after rotationRate is confirmed unavailable', () => {
  let clock = 0;
  const controller = new MotionController({ clock: () => clock });
  for (let i = 0; i < 12; i += 1) {
    clock = i;
    controller.pushSample(
      sample({
        timestamp: clock,
        orientation: { alpha: 0, beta: 0, gamma: 0 },
        accelerationIncludingGravity: { x: 0, y: -9.8, z: 0 },
      }),
    );
  }
  assert.equal(controller.getCapabilities().rotationRate, false);
  const gestures: string[] = [];
  for (let i = 0; i < 26; i += 1) {
    clock += 16;
    const events = controller.pushSample(
      sample({
        timestamp: clock,
        // A gentle lean (~90°/s), as when walking the player across the court.
        orientation: { alpha: 0, beta: 0, gamma: Math.min(40, i * 1.5) },
      }),
    );
    for (const event of events) {
      if (event.type === 'gesture') gestures.push(event.gesture.type);
    }
  }
  // Soft tilts must not become shots even with derived rate.
  assert.equal(gestures.length, 0);
  assert.equal(controller.getDiagnostics().usingDerivedRate, true);
});

test('a compass heading crossing 359° → 0° never jerks the stick or fires a shot', () => {
  let clock = 0;
  const scheduler = new ManualScheduler();
  const controller = new MotionController({ clock: () => clock, scheduler });
  controller.initialize();
  controller.setDeadZone(0);
  const at = (alpha: number) =>
    controller.pushSample(sample({ timestamp: clock, orientation: { alpha, beta: 0, gamma: 0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } }));
  at(358);
  controller.calibrate();
  for (let i = 0; i < 10; i += 1) {
    clock += 40;
    scheduler.now = clock;
    at(i % 2 ? 359.5 : 0.5);
    scheduler.flush(40);
  }
  let worst = 0;
  let shots = 0;
  for (let i = 0; i < 40; i += 1) {
    clock += 16;
    const events = at(i % 2 ? 359.2 : 0.8);
    for (const event of events) {
      if (event.type === 'state') worst = Math.max(worst, Math.abs(event.state.movement.horizontal), Math.abs(event.state.racketAngle));
      if (event.type === 'gesture') shots += 1;
    }
  }
  assert.ok(worst < 0.1, `stick jumped to ${worst}`);
  assert.equal(shots, 0);
});

test('an upright racket grip (beta ≈ 90°) still gives a stable stick and a forehand', () => {
  let clock = 0;
  const scheduler = new ManualScheduler();
  const controller = new MotionController({ clock: () => clock, scheduler });
  controller.initialize();
  controller.setDeadZone(0);
  // Near beta 90 the Euler gamma flips wildly; the rotation-matrix pose must not.
  const grip = (gamma: number, rate = 0) =>
    controller.pushSample(
      sample({ timestamp: clock, orientation: { alpha: 30, beta: 89, gamma }, rotationRate: { alpha: 0, beta: 0, gamma: rate } }),
    );
  grip(2);
  controller.calibrate();
  for (let i = 0; i < 10; i += 1) {
    clock += 40;
    scheduler.now = clock;
    grip(i % 2 ? 60 : -60);
    scheduler.flush(40);
  }
  let worst = 0;
  for (let i = 0; i < 30; i += 1) {
    clock += 16;
    for (const event of grip(i % 2 ? 70 : -70)) {
      if (event.type === 'state') worst = Math.max(worst, Math.abs(event.state.movement.horizontal));
    }
  }
  assert.ok(worst < 0.25, `gimbal flip leaked into the stick: ${worst}`);
  const shots: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    clock += 16;
    for (const event of grip(0, i < 6 ? 480 : 0)) if (event.type === 'gesture') shots.push(event.gesture.type);
  }
  assert.deepEqual(shots, ['FOREHAND_SWING']);
});

test('stick curve: precise near centre, full at the edge, never reverses', async () => {
  const { stickCurve } = await import('./MotionController.js');
  assert.equal(stickCurve(0), 0);
  assert.equal(stickCurve(1), 1);
  assert.ok(stickCurve(0.2) < 0.2, 'small tilts are softened');
  let last = -1;
  for (let m = 0; m <= 1.0001; m += 0.01) {
    const v = stickCurve(Math.min(1, m));
    assert.ok(v >= last, 'monotonic');
    last = v;
  }
});
