/**
 * Rotation math for phone controllers.
 *
 * Why not raw Euler angles: `deviceorientation` alpha wraps 359°→0°, and gamma flips sign
 * whenever beta passes ±90° — exactly the "phone held upright like a racket handle" grip.
 * Filtering or differencing those raw angles produces sudden jumps that look like random input.
 *
 * Everything here is built from the full rotation matrix instead, and every pose quantity is
 * measured against the world "up" axis, so it is continuous for any grip and independent of
 * compass heading drift.
 */

export type Vec3 = [number, number, number];
/** Row-major 3×3 rotation matrix. Columns are the device axes expressed in the earth frame (Z up). */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

/** W3C DeviceOrientation: R = Rz(alpha) · Rx(beta) · Ry(gamma), device → earth. */
export function eulerToMatrix(alphaDeg: number, betaDeg: number, gammaDeg: number): Mat3 {
  const a = alphaDeg * DEG;
  const b = betaDeg * DEG;
  const g = gammaDeg * DEG;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const cb = Math.cos(b);
  const sb = Math.sin(b);
  const cg = Math.cos(g);
  const sg = Math.sin(g);
  return [
    ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg,
    sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg,
    -cb * sg, sb, cb * cg,
  ];
}

export function column(m: Mat3, index: 0 | 1 | 2): Vec3 {
  return [m[index], m[3 + index], m[6 + index]];
}

export function mulVec(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

function clampUnitScalar(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/**
 * Device axes as the user sees them on screen.
 * `screenAngle` is screen.orientation.angle: 0 portrait, 90 landscape (top of phone on the left), 270 the other way.
 */
export function screenAxes(m: Mat3, screenAngle: number): { right: Vec3; up: Vec3; normal: Vec3 } {
  const x = column(m, 0);
  const y = column(m, 1);
  const z = column(m, 2);
  const t = screenAngle * DEG;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return {
    right: [x[0] * c - y[0] * s, x[1] * c - y[1] * s, x[2] * c - y[2] * s],
    up: [x[0] * s + y[0] * c, x[1] * s + y[1] * c, x[2] * s + y[2] * c],
    normal: z,
  };
}

export interface Pose {
  /** Degrees. Positive when the right edge of the screen dips — "lean right". Grip independent. */
  lean: number;
  /**
   * Degrees. 0 when the screen stands upright, +90 when it lies flat facing the sky.
   * Measured in the vertical plane of the phone, so it never flips sign for an upright grip.
   */
  pitch: number;
}

export function poseOf(m: Mat3, screenAngle: number): Pose {
  const axes = screenAxes(m, screenAngle);
  const lean = -Math.asin(clampUnitScalar(axes.right[2])) * RAD;
  const pitch = Math.atan2(axes.normal[2], axes.up[2]) * RAD;
  return { lean, pitch };
}

/** Quaternion [w, x, y, z] from a rotation matrix. */
export function matrixToQuat(m: Mat3): [number, number, number, number] {
  const trace = m[0] + m[4] + m[8];
  let w: number;
  let x: number;
  let y: number;
  let z: number;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    w = 0.25 * s;
    x = (m[7] - m[5]) / s;
    y = (m[2] - m[6]) / s;
    z = (m[3] - m[1]) / s;
  } else if (m[0] > m[4] && m[0] > m[8]) {
    const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2;
    w = (m[7] - m[5]) / s;
    x = 0.25 * s;
    y = (m[1] + m[3]) / s;
    z = (m[2] + m[6]) / s;
  } else if (m[4] > m[8]) {
    const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2;
    w = (m[2] - m[6]) / s;
    x = (m[1] + m[3]) / s;
    y = 0.25 * s;
    z = (m[5] + m[7]) / s;
  } else {
    const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
    w = (m[3] - m[1]) / s;
    x = (m[2] + m[6]) / s;
    y = (m[5] + m[7]) / s;
    z = 0.25 * s;
  }
  return [w, x, y, z];
}

function quatMul(a: [number, number, number, number], b: [number, number, number, number]): [number, number, number, number] {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}

/**
 * Turn about the world vertical between two poses, in degrees (swing–twist decomposition).
 * Positive is counter-clockwise seen from above. Wrap-safe: never jumps at 0°/360°.
 */
export function yawBetween(neutral: Mat3, current: Mat3): number {
  const qn = matrixToQuat(neutral);
  const qc = matrixToQuat(current);
  const inv: [number, number, number, number] = [qn[0], -qn[1], -qn[2], -qn[3]];
  const rel = quatMul(qc, inv);
  let angle = 2 * Math.atan2(rel[3], rel[0]) * RAD;
  while (angle > 180) angle -= 360;
  while (angle < -180) angle += 360;
  return angle;
}

export interface SwingRates {
  /** deg/s about world up. Positive = counter-clockwise from above (a right-hander's forehand). */
  yaw: number;
  /** deg/s. Positive when the top of the phone is chopping downward (overhead smash). */
  chop: number;
  /** deg/s about the phone's own long axis (wrist roll / flick). */
  twist: number;
  /** Overall angular speed, deg/s. */
  magnitude: number;
}

/**
 * Converts the gyro's device-frame angular velocity (W3C rotationRate: alpha about Z,
 * beta about X, gamma about Y) into grip-independent swing components.
 */
export function swingRates(
  m: Mat3,
  rate: { alpha: number; beta: number; gamma: number },
  screenAngle: number,
): SwingRates {
  const device: Vec3 = [rate.beta, rate.gamma, rate.alpha];
  const world = mulVec(m, device);
  const axes = screenAxes(m, screenAngle);
  const up = axes.up;
  // Velocity of the phone's top edge: ω × up. Its vertical component < 0 means chopping down.
  const tipVz = world[0] * up[1] - world[1] * up[0];
  const twist = world[0] * up[0] + world[1] * up[1] + world[2] * up[2];
  return {
    yaw: world[2],
    chop: -tipVz,
    twist,
    magnitude: Math.hypot(rate.alpha, rate.beta, rate.gamma),
  };
}

/** Circular mean of angles in degrees — the plain mean of 359° and 1° is 180°, which is wrong. */
export function circularMeanDeg(values: number[]): number {
  if (values.length === 0) return 0;
  let s = 0;
  let c = 0;
  for (const value of values) {
    s += Math.sin(value * DEG);
    c += Math.cos(value * DEG);
  }
  return Math.atan2(s, c) * RAD;
}
