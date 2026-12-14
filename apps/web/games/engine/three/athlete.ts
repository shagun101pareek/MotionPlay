import * as THREE from 'three';
import { canvasTexture, standard } from './stage';

export type Equipment = 'racket' | 'tennis' | 'paddle' | 'bat' | 'ball' | 'none';
export type SwingKind = 'forehand' | 'backhand' | 'smash' | 'flick' | 'serve' | 'bowl' | 'drive' | 'pull' | 'defend' | 'loft';

export interface AthleteLook {
  shirt: number;
  shorts: number;
  skin: number;
  hair: number;
  shoes?: number;
  /** Player colour (P1 / P2): headband, wristband, shirt trim and a faint ring under the feet. */
  ring: number;
  equipment: Equipment;
  hairStyle?: 'short' | 'ponytail';
}

export interface AthletePose {
  /** Physics position of the feet. */
  x: number;
  z: number;
  /** Facing: +1 toward +Z (near player), −1 toward −Z (far player). */
  facing: 1 | -1;
  /** Ground speed in m/s — drives the run cycle. */
  speed: number;
  /** Lateral velocity sign for side-stepping lean. */
  lateral: number;
  swing: SwingKind | null;
  /** 0 → 1 through the stroke; contact lands at CONTACT_T. */
  swingT: number;
  celebrate: number;
  dejected: number;
  /** Extra crouch 0..1 (ready stance, batting stance). */
  crouch: number;
  /** Optional ball position (physics): the body leans and turns toward it while striking. */
  ball?: { x: number; y: number; z: number };
}

/** Point of the stroke where the racket meets the ball. Engines snap swingT here on contact. */
export const CONTACT_T = 0.42;

const HIP_Y = 0.93;
const THIGH = 0.43;
const SHIN = 0.42;
const UPPER_ARM = 0.29;
const FOREARM = 0.25;

/**
 * Procedural athlete with real human proportions (≈1.78 m, 7.5 heads) and a full joint
 * hierarchy. Limbs are lathed from anatomical profiles (thigh → knee → calf → ankle), the torso
 * has a chest-to-waist taper with an elliptical cross-section, and kit, socks and shoes are
 * separate layers — so it reads as a sportsperson, not a capsule figure, with zero asset downloads.
 */
export class Athlete {
  readonly object = new THREE.Group();
  private readonly hips = new THREE.Group();
  private readonly spine = new THREE.Group();
  private readonly chest = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly shoulderR = new THREE.Group();
  private readonly elbowR = new THREE.Group();
  private readonly shoulderL = new THREE.Group();
  private readonly elbowL = new THREE.Group();
  private readonly hipR = new THREE.Group();
  private readonly kneeR = new THREE.Group();
  private readonly ankleR = new THREE.Group();
  private readonly hipL = new THREE.Group();
  private readonly kneeL = new THREE.Group();
  private readonly ankleL = new THREE.Group();
  readonly hand = new THREE.Group();
  private readonly handL = new THREE.Group();
  private readonly ponytail: THREE.Object3D | null = null;
  private readonly ring: THREE.Mesh;
  private readonly ringMaterial: THREE.MeshBasicMaterial;
  private readonly trimMaterial: THREE.MeshStandardMaterial;
  private readonly equipment: Equipment;
  private phase = 0;
  private lean = 0;
  private turn = 0;
  private readonly joints: THREE.Object3D[];
  private readonly smoothed: THREE.Vector3[];
  private hipsY = HIP_Y;
  private primed = false;

  constructor(look: AthleteLook) {
    this.equipment = look.equipment;
    const skin = new THREE.MeshPhysicalMaterial({ color: look.skin, roughness: 0.58, sheen: 0.25, sheenColor: new THREE.Color(0xffd9c4), sheenRoughness: 0.7 });
    const shirt = new THREE.MeshPhysicalMaterial({ color: look.shirt, roughness: 0.62, sheen: 0.8, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffffff) });
    const shorts = new THREE.MeshPhysicalMaterial({ color: look.shorts, roughness: 0.66, sheen: 0.5, sheenRoughness: 0.6 });
    const sock = standard(0xf3f3ef, 0.85);
    const shoe = standard(look.shoes ?? 0xf6f6f4, 0.45);
    const sole = standard(0x2b2d33, 0.7);
    const hair = standard(look.hair, 0.82);
    const dark = standard(0x121212, 0.35);
    this.trimMaterial = standard(look.ring, 0.5);

    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, scale?: [number, number, number]) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      if (scale) mesh.scale.set(...scale);
      parent.add(mesh);
      return mesh;
    };

    /* ------------------------------------------------------------ legs */
    for (const [hip, knee, ankle, side] of [
      [this.hipR, this.kneeR, this.ankleR, 1],
      [this.hipL, this.kneeL, this.ankleL, -1],
    ] as const) {
      hip.position.set(0.092 * side, -0.02, 0);
      add(hip, limb(THIGH, [0.079, 0.074, 0.064, 0.052]), skin, [1, 1, 0.94]);
      // Shorts leg: loose hem stopping mid-thigh.
      add(hip, sleeve(0.03, -0.22, 0.092, 0.088), shorts);
      knee.position.y = -THIGH;
      add(knee, limb(SHIN, [0.05, 0.057, 0.048, 0.036, 0.031]), skin, [1, 1, 0.95]);
      add(knee, sleeve(-0.26, -SHIN + 0.01, 0.046, 0.037), sock);
      ankle.position.y = -SHIN;
      ankle.add(createShoe(shoe, sole, this.trimMaterial));
      knee.add(ankle);
      hip.add(knee);
      this.hips.add(hip);
    }

    /* ----------------------------------------------------------- torso */
    this.hips.position.y = HIP_Y;
    add(this.hips, lathe([
      [0.0, -0.1],
      [0.11, -0.098],
      [0.15, -0.06],
      [0.158, 0.0],
      [0.155, 0.08],
      [0.15, 0.12],
      [0.0, 0.125],
    ]), shorts, [1, 1, 0.72]);
    // Waistband.
    add(this.hips, new THREE.TorusGeometry(0.152, 0.01, 6, 28), shorts, [1, 0.72, 1]).rotation.x = Math.PI / 2;

    this.spine.position.y = 0.1;
    this.hips.add(this.spine);
    this.chest.position.y = 0.16;
    this.spine.add(this.chest);
    // One torso shape from waist to shoulders (chest-to-waist taper, elliptical section). It lives
    // in the spine joint; the chest joint only carries arms, neck and head, so no seam can open.
    add(this.spine, lathe([
      [0.0, -0.05],
      [0.138, -0.046],
      [0.142, 0.05],
      [0.145, 0.14],
      [0.158, 0.22],
      [0.172, 0.3],
      [0.176, 0.36],
      [0.168, 0.405],
      [0.13, 0.445],
      [0.07, 0.474],
      [0.0, 0.48],
    ], 24), shirt, [1.1, 1, 0.67]);
    // Collar and side trim in the player colour.
    const collar = add(this.chest, new THREE.TorusGeometry(0.058, 0.011, 6, 22), this.trimMaterial, [1, 0.85, 1]);
    collar.position.set(0, 0.31, 0.004);
    collar.rotation.x = Math.PI / 2 - 0.22;

    const neck = add(this.chest, lathe([
      [0.0, 0.0],
      [0.054, 0.0],
      [0.047, 0.06],
      [0.048, 0.11],
      [0.0, 0.11],
    ], 14), skin);
    neck.position.y = 0.28;

    /* ------------------------------------------------------------ head */
    this.head.position.y = 0.355;
    this.chest.add(this.head);
    add(this.head, new THREE.SphereGeometry(0.1, 28, 22), skin, [0.86, 1.06, 0.98]).position.set(0, 0.095, 0);
    // Jaw and chin.
    add(this.head, new THREE.SphereGeometry(0.066, 20, 14), skin, [1.02, 0.85, 1]).position.set(0, 0.05, 0.01);
    const nose = add(this.head, new THREE.ConeGeometry(0.014, 0.03, 8), skin);
    nose.position.set(0, 0.088, 0.094);
    nose.rotation.x = Math.PI / 2 + 0.35;
    for (const side of [-1, 1]) {
      add(this.head, new THREE.SphereGeometry(0.02, 10, 8), skin, [0.55, 1, 0.8]).position.set(0.086 * side, 0.09, -0.004);
      add(this.head, new THREE.SphereGeometry(0.0085, 8, 6), dark).position.set(0.032 * side, 0.106, 0.084);
      const brow = add(this.head, new THREE.BoxGeometry(0.03, 0.006, 0.01), hair);
      brow.position.set(0.033 * side, 0.122, 0.089);
      brow.rotation.z = -0.12 * side;
    }
    // Hair: a fitted cap over the crown and back of the head.
    const hairCap = add(this.head, new THREE.SphereGeometry(0.106, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.6), hair, [0.9, 1.04, 1.03]);
    hairCap.position.set(0, 0.1, -0.006);
    hairCap.rotation.x = -0.72;
    // Headband in the player colour.
    const band = add(this.head, new THREE.CylinderGeometry(0.098, 0.1, 0.022, 28, 1, true), this.trimMaterial, [0.9, 1, 1.02]);
    band.position.set(0, 0.138, -0.012);
    band.rotation.x = -0.42;
    if (look.hairStyle === 'ponytail') {
      const tail = new THREE.Group();
      tail.position.set(0, 0.13, -0.1);
      add(tail, limb(0.16, [0.03, 0.034, 0.024, 0.012]), hair).rotation.x = 0;
      tail.rotation.x = 0.5;
      this.head.add(tail);
      this.ponytail = tail;
    }

    /* ------------------------------------------------------------ arms */
    for (const [shoulder, elbow, hand, side] of [
      // Physics +X is the player's right (the stage mirrors the world for display).
      [this.shoulderR, this.elbowR, this.hand, 1],
      [this.shoulderL, this.elbowL, this.handL, -1],
    ] as const) {
      shoulder.position.set(0.185 * side, 0.235, 0);
      // Raise first, then sweep horizontally: forehands and backhands travel around the body.
      shoulder.rotation.order = 'YXZ';
      add(shoulder, new THREE.SphereGeometry(0.06, 16, 12), shirt, [1, 0.95, 0.95]);
      add(shoulder, limb(UPPER_ARM, [0.05, 0.046, 0.04, 0.035]), skin);
      add(shoulder, sleeve(0.01, -0.12, 0.056, 0.053), shirt);
      const hem = add(shoulder, new THREE.TorusGeometry(0.052, 0.005, 6, 18), this.trimMaterial);
      hem.position.y = -0.12;
      hem.rotation.x = Math.PI / 2;
      elbow.position.y = -UPPER_ARM;
      add(elbow, limb(FOREARM, [0.039, 0.04, 0.032, 0.026]), skin);
      if (side === 1) add(elbow, sleeve(-0.17, -0.23, 0.031, 0.029), this.trimMaterial);
      hand.position.y = -FOREARM - 0.02;
      add(hand, new THREE.SphereGeometry(0.04, 14, 10), skin, [0.75, 1.05, 0.55]).position.y = -0.025;
      const thumb = add(hand, limb(0.035, [0.013, 0.012, 0.01]), skin);
      thumb.position.set(-0.022 * side, -0.005, 0.016);
      thumb.rotation.set(0.5, 0, 0.5 * side);
      elbow.add(hand);
      shoulder.add(elbow);
      this.chest.add(shoulder);
    }
    this.hand.add(createEquipment(look.equipment));

    this.object.add(this.hips);

    // Soft contact shadow grounds the feet even where the shadow map is coarse.
    const contact = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 32),
      new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, opacity: 0.55 }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.006;
    contact.scale.set(1, 0.8, 1);
    this.object.add(contact);

    this.joints = [
      this.hips, this.spine, this.chest, this.head,
      this.shoulderR, this.elbowR, this.hand, this.shoulderL, this.elbowL, this.handL,
      this.hipR, this.kneeR, this.ankleR, this.hipL, this.kneeL, this.ankleL,
    ];
    this.smoothed = this.joints.map(() => new THREE.Vector3());

    this.ringMaterial = new THREE.MeshBasicMaterial({ color: look.ring, transparent: true, opacity: 0.32, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.53, 64), this.ringMaterial);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.01;
    this.object.add(this.ring);
  }

  /** Physics pose → scene. Parent must be the stage's mirrored `world`. */
  apply(pose: AthletePose, dt: number, time: number): void {
    this.object.position.set(pose.x, 0, pose.z);
    this.object.rotation.y = pose.facing === 1 ? 0 : Math.PI;
    const racketSport = this.equipment === 'racket' || this.equipment === 'tennis' || this.equipment === 'paddle';
    const run = Math.min(1, pose.speed / 4);
    this.phase += dt * (6.5 + pose.speed * 2.1);
    const stride = Math.sin(this.phase) * 0.72 * run;
    const bounce = Math.abs(Math.cos(this.phase)) * 0.045 * run;
    const crouch = Math.max(pose.crouch, 0.2) - run * 0.12;
    const still = 1 - run;
    // Light on the toes between shots: a small rhythmic bounce, as in a real split-step stance.
    const hop = racketSport ? Math.max(0, Math.sin(time * 4.6)) * 0.012 * crouch * still : 0;

    // Lean and turn toward the ball while striking (smoothed so it never snaps).
    let leanTarget = 0;
    let turnTarget = 0;
    if (pose.ball && pose.swing) {
      const dx = (pose.ball.x - pose.x) * pose.facing;
      leanTarget = Math.max(-1, Math.min(1, dx / 1.4));
      turnTarget = leanTarget * 0.35;
    }
    const k = 1 - Math.exp(-12 * dt);
    this.lean += (leanTarget - this.lean) * k;
    this.turn += (turnTarget - this.turn) * k;

    this.hips.position.set(0, HIP_Y - crouch * 0.17 + bounce + hop, 0);
    this.hips.rotation.set(0, this.turn * 0.4, 0);
    const spread = (racketSport ? 0.2 : 0.08) * crouch * still;
    this.hipR.rotation.set(-stride - crouch * 0.7, 0, spread + this.lean * 0.12);
    this.hipL.rotation.set(stride - crouch * 0.7, 0, -spread + this.lean * 0.12);
    this.kneeR.rotation.set(Math.max(0, stride) * 1.15 + crouch * 1.3, 0, 0);
    this.kneeL.rotation.set(Math.max(0, -stride) * 1.15 + crouch * 1.3, 0, 0);
    this.plantFeet(run);

    const lateralLean = -pose.lateral * pose.facing * 0.1 * run;
    this.spine.rotation.set(0.1 + crouch * 0.3 + run * 0.12, this.turn * 0.4, lateralLean - this.lean * 0.18);
    this.chest.rotation.set(0.04 + crouch * 0.06, this.turn * 0.15, -this.lean * 0.06);
    this.head.rotation.set(-0.12 - crouch * 0.2 - run * 0.1, -this.turn * 0.5, this.lean * 0.12);

    // Arms: blend a ready guard (racket up in front) with a natural running arm pump.
    if (racketSport) {
      this.shoulderR.rotation.set(-0.55 * still - stride * 0.35 * run - 0.2 * run, 0, 0.42 * still + 0.12);
      this.elbowR.rotation.set(-1.45 * still - 1.1 * run, 0, 0);
      this.hand.rotation.set(-0.25 * still, 0, 0.55 * still);
      this.shoulderL.rotation.set(-0.5 * still + stride * 0.55 * run - 0.1, 0, -0.32 * still - 0.12);
      this.elbowL.rotation.set(-1.25 * still - 1.15 * run, 0, 0);
    } else {
      this.shoulderR.rotation.set(-0.35 - stride * 0.6, 0, 0.14);
      this.elbowR.rotation.set(-0.7 - run * 0.6, 0, 0);
      this.hand.rotation.set(0, 0, 0);
      this.shoulderL.rotation.set(-0.2 + stride * 0.6, 0, -0.14);
      this.elbowL.rotation.set(-0.5 - run * 0.7, 0, 0);
    }
    this.handL.rotation.set(0, 0, 0);

    if (pose.swing) this.poseSwing(pose.swing, Math.max(0, Math.min(1, pose.swingT)));
    if (pose.celebrate > 0) {
      const c = Math.min(1, pose.celebrate);
      const pump = Math.abs(Math.sin(time * 7));
      this.shoulderR.rotation.set(-Math.PI * 0.92 * c, 0, 0.2 * c);
      this.elbowR.rotation.set(-0.5 * c - pump * 0.3 * c, 0, 0);
      this.shoulderL.rotation.set(-0.8 * c, 0, -0.5 * c);
      this.elbowL.rotation.set(-1.9 * c, 0, 0);
      this.spine.rotation.x -= 0.15 * c;
      this.head.rotation.x -= 0.25 * c;
      this.hips.position.y += pump * 0.07 * c;
    }
    if (pose.dejected > 0) {
      const d = Math.min(1, pose.dejected);
      this.spine.rotation.x += 0.28 * d;
      this.chest.rotation.x += 0.12 * d;
      this.head.rotation.x += 0.45 * d;
      this.shoulderR.rotation.x *= 1 - d * 0.75;
      this.shoulderL.rotation.x *= 1 - d * 0.75;
      this.elbowR.rotation.x *= 1 - d * 0.6;
      this.elbowL.rotation.x *= 1 - d * 0.6;
    }
    if (this.ponytail) this.ponytail.rotation.set(0.45 + bounce * 4 + run * 0.35, 0, Math.sin(this.phase) * 0.25 * run);
    this.smooth(dt);
  }

  /**
   * Critically damp every joint toward its target (≈35 ms). Strokes stay crisp, but discrete
   * changes — a swing ending, an engine snapping the stroke to contact — blend instead of popping.
   */
  private smooth(dt: number): void {
    const k = this.primed ? 1 - Math.exp(-28 * Math.max(0, dt)) : 1;
    this.primed = true;
    this.joints.forEach((joint, i) => {
      const prev = this.smoothed[i]!;
      const r = joint.rotation;
      prev.set(prev.x + (r.x - prev.x) * k, prev.y + (r.y - prev.y) * k, prev.z + (r.z - prev.z) * k);
      r.set(prev.x, prev.y, prev.z);
    });
    this.hipsY += (this.hips.position.y - this.hipsY) * k;
    this.hips.position.y = this.hipsY;
  }

  /** Recolour the player identity (e.g. when sides swap at the innings break). */
  setRing(color: number): void {
    this.ringMaterial.color.setHex(color);
    this.trimMaterial.color.setHex(color);
  }

  /** Keep soles flat on the floor whatever the hips and knees do (toe-off only while running). */
  private plantFeet(run: number): void {
    for (const [hip, knee, ankle] of [
      [this.hipR, this.kneeR, this.ankleR],
      [this.hipL, this.kneeL, this.ankleL],
    ] as const) {
      const pitch = hip.rotation.x + knee.rotation.x;
      ankle.rotation.set(-pitch * (1 - run * 0.55), 0, -hip.rotation.z);
    }
  }

  private poseSwing(kind: SwingKind, t: number): void {
    // Backswing → fast acceleration into contact at CONTACT_T → relaxed follow-through.
    const e = t < CONTACT_T ? 0.6 * (t / CONTACT_T) ** 1.7 : 0.6 + 0.4 * (1 - (1 - (t - CONTACT_T) / (1 - CONTACT_T)) ** 2);
    const lerp = (a: number, b: number) => a + (b - a) * e;
    // Extension peaks at contact: the arm straightens to meet the ball, then softens.
    const extend = Math.exp(-(((t - CONTACT_T) / 0.2) ** 2));
    // Three-key stroke (load → contact → finish) for overheads, where contact is mid-arc.
    const key = (load: number, hit: number, finish: number) =>
      t < CONTACT_T ? load + (hit - load) * (t / CONTACT_T) ** 1.6 : hit + (finish - hit) * (1 - (1 - (t - CONTACT_T) / (1 - CONTACT_T)) ** 2);
    switch (kind) {
      case 'forehand':
        this.hips.rotation.y += lerp(0.45, -0.5);
        this.spine.rotation.y += lerp(0.7, -0.85);
        this.shoulderR.rotation.set(-1.35, lerp(1.25, -1.15), 0.2);
        this.elbowR.rotation.set(-1.1 + extend * 0.8, 0, 0);
        this.hand.rotation.set(-0.4, 0, lerp(1.1, -0.4));
        this.shoulderL.rotation.set(-1.0, lerp(-0.5, 0.6), -0.3);
        this.elbowL.rotation.set(-1.2, 0, 0);
        this.lunge(extend, 1);
        break;
      case 'backhand':
        this.hips.rotation.y += lerp(-0.5, 0.35);
        this.spine.rotation.y += lerp(-0.85, 0.7);
        this.shoulderR.rotation.set(-1.4, lerp(-1.3, 0.55), -0.25);
        this.elbowR.rotation.set(-1.3 + extend * 0.9, 0, 0);
        this.hand.rotation.set(-0.3, 0, lerp(-0.9, 0.5));
        this.shoulderL.rotation.set(-0.7, lerp(0.5, -0.3), -0.2);
        this.elbowL.rotation.set(-1.3, 0, 0);
        this.lunge(extend, -1);
        break;
      case 'smash':
      case 'serve': {
        const jump = kind === 'smash' ? Math.sin(Math.min(1, t * 1.25) * Math.PI) * 0.12 : 0;
        this.hips.position.y += jump;
        this.hipR.rotation.x += jump * 2.5;
        this.hipL.rotation.x -= jump * 1.5;
        this.spine.rotation.x += key(-0.32, -0.05, 0.45);
        this.spine.rotation.y += key(0.55, 0.0, -0.45);
        this.chest.rotation.x += key(-0.2, 0, 0.2);
        this.shoulderR.rotation.set(key(-2.3, -2.85, -0.5), 0, key(0.85, 0.15, 0.05));
        this.elbowR.rotation.set(key(-2.1, -0.15, -0.35), 0, 0);
        this.hand.rotation.set(key(-1.0, 0.25, 0.6), 0, 0);
        this.shoulderL.rotation.set(key(-2.7, -1.6, -0.4), 0, key(-0.3, -0.4, -0.5));
        this.elbowL.rotation.set(key(-0.3, -1.0, -1.5), 0, 0);
        break;
      }
      case 'flick':
        // Underarm lift / low serve: racket swings up from below the waist.
        this.spine.rotation.x += lerp(0.15, -0.05);
        this.shoulderR.rotation.set(lerp(0.4, -1.5), 0, 0.3);
        this.elbowR.rotation.set(lerp(-0.5, -0.9) + extend * 0.3, 0, 0);
        this.hand.rotation.set(lerp(0.6, -0.6), 0, 0.3);
        this.shoulderL.rotation.set(-0.9, 0, -0.35);
        this.elbowL.rotation.set(-1.0, 0, 0);
        this.lunge(extend * 0.7, 0);
        break;
      case 'defend':
        this.shoulderR.rotation.set(lerp(-0.4, -1.4), 0, -0.3);
        this.elbowR.rotation.set(lerp(-1.2, -0.6), 0, 0);
        break;
      case 'bowl':
        this.spine.rotation.x += lerp(-0.3, 0.6);
        this.shoulderR.rotation.set(lerp(1.2, -4.6), 0, -0.1);
        this.elbowR.rotation.set(0, 0, 0);
        this.shoulderL.rotation.set(lerp(-3.0, 0.4), 0, 0.3);
        break;
      case 'drive':
      case 'loft':
        // Two-handed vertical bat swing, finishing high for a loft.
        this.spine.rotation.y += lerp(0.5, -0.4);
        this.shoulderR.rotation.set(lerp(-2.2, kind === 'loft' ? -2.6 : -0.9), lerp(0.6, -0.4), -0.2);
        this.shoulderL.rotation.set(lerp(-2.0, kind === 'loft' ? -2.4 : -0.8), lerp(0.6, -0.4), 0.2);
        this.elbowR.rotation.set(-0.3, 0, 0);
        this.elbowL.rotation.set(-0.3, 0, 0);
        break;
      case 'pull':
        this.spine.rotation.y += lerp(0.9, -1.0);
        this.shoulderR.rotation.set(-1.5, lerp(1.3, -1.4), 0);
        this.shoulderL.rotation.set(-1.4, lerp(1.1, -1.2), 0);
        break;
    }
    this.plantFeet(0);
  }

  /** Step into the shot: the racket-side leg drives forward and the stance drops at contact. */
  private lunge(amount: number, side: 1 | -1 | 0): void {
    const lead = side === -1 ? this.hipL : this.hipR;
    const leadKnee = side === -1 ? this.kneeL : this.kneeR;
    const back = side === -1 ? this.hipR : this.hipL;
    lead.rotation.x -= amount * 0.55;
    leadKnee.rotation.x += amount * 0.35;
    back.rotation.x += amount * 0.3;
    this.hips.position.y -= amount * 0.05;
    this.spine.rotation.x += amount * 0.12;
  }
}

/* ---------------------------------------------------------------- geometry */

/** Lathe from [radius, y] pairs listed bottom → top. */
function lathe(points: Array<[number, number]>, segments = 20): THREE.LatheGeometry {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

/** Smooth radius along evenly spaced control radii (top → bottom), t in 0..1. */
function sampleRadius(radii: number[], t: number): number {
  const scaled = t * (radii.length - 1);
  const i = Math.min(radii.length - 2, Math.floor(scaled));
  const f = scaled - i;
  const s = f * f * (3 - 2 * f);
  return radii[i]! + (radii[i + 1]! - radii[i]!) * s;
}

/** Limb hanging from its joint (y = 0) down to −length, with rounded ends and a muscle profile. */
function limb(length: number, radii: number[]): THREE.LatheGeometry {
  const top = radii[0]!;
  const bottom = radii[radii.length - 1]!;
  const points: Array<[number, number]> = [];
  for (let i = 0; i <= 4; i += 1) {
    const a = (i / 4) * (Math.PI / 2);
    points.push([bottom * Math.sin(a), -length - bottom * Math.cos(a)]);
  }
  for (let i = 11; i >= 1; i -= 1) {
    const t = i / 12;
    points.push([sampleRadius(radii, t), -t * length]);
  }
  for (let i = 0; i <= 4; i += 1) {
    const a = (i / 4) * (Math.PI / 2);
    points.push([top * Math.cos(a), top * Math.sin(a)]);
  }
  return lathe(points, 18);
}

/** Open fabric tube (sleeve, shorts leg, sock) between two heights. */
function sleeve(yTop: number, yBottom: number, rTop: number, rBottom: number): THREE.LatheGeometry {
  return lathe([
    [rBottom * 0.8, yBottom + 0.002],
    [rBottom, yBottom],
    [rBottom, yBottom + 0.01],
    [rTop, yTop - 0.004],
    [rTop * 0.82, yTop + 0.01],
  ], 20);
}

function createShoe(upper: THREE.Material, sole: THREE.Material, trim: THREE.Material): THREE.Group {
  const shoe = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.17, 6, 14), upper);
  body.rotation.x = Math.PI / 2;
  body.scale.set(1, 1, 0.9);
  body.position.set(0, -0.045, 0.05);
  const heel = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 10), upper);
  heel.position.set(0, -0.03, -0.03);
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.026, 0.285), sole);
  base.position.set(0, -0.085, 0.05);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.102, 0.014, 0.13), trim);
  stripe.position.set(0, -0.05, 0.05);
  for (const mesh of [body, heel, base, stripe]) mesh.castShadow = true;
  shoe.add(body, heel, base, stripe);
  return shoe;
}

let shadowTexture: THREE.Texture | null = null;
function contactShadowTexture(): THREE.Texture {
  if (shadowTexture) return shadowTexture;
  shadowTexture = canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.75)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  return shadowTexture;
}

let stringTexture: THREE.Texture | null = null;
function racketStrings(): THREE.Texture {
  if (stringTexture) return stringTexture;
  stringTexture = canvasTexture(128, 160, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(245,245,240,0.9)';
    ctx.lineWidth = 1.4;
    for (let x = 4; x < w; x += 8) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 4; y < h; y += 8) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  });
  return stringTexture;
}

/** Equipment hangs along the hand's −Y axis (the line of the forearm). */
function createEquipment(kind: Equipment): THREE.Group {
  const group = new THREE.Group();
  const grip = standard(0x1d1f26, 0.6);
  if (kind === 'none') return group;
  if (kind === 'bat') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.28, 10), grip);
    handle.position.y = -0.1;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.56, 0.045), standard(0xe7cf9c, 0.55));
    blade.position.y = -0.5;
    blade.castShadow = true;
    group.add(handle, blade);
    return group;
  }
  if (kind === 'ball') {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 12), standard(0xb3202a, 0.4));
    ball.position.y = -0.05;
    group.add(ball);
    return group;
  }
  if (kind === 'paddle') {
    // Table-tennis bat: shakehand grip, red forehand rubber, black backhand rubber.
    const bat = new THREE.Group();
    bat.rotation.x = -0.35;
    const wood = standard(0xc8a46e, 0.5);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.1, 12), wood);
    handle.position.y = -0.02;
    const red = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.004, 32), standard(0xa8182a, 0.6));
    red.rotation.x = Math.PI / 2;
    red.position.set(0, -0.14, 0.004);
    const black = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.004, 32), standard(0x0d0f12, 0.6));
    black.rotation.x = Math.PI / 2;
    black.position.set(0, -0.14, -0.004);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(0.076, 0.003, 6, 32), wood);
    edge.position.set(0, -0.14, 0);
    for (const mesh of [handle, red, black]) mesh.castShadow = true;
    bat.add(handle, red, black, edge);
    group.add(bat);
    return group;
  }
  const tennis = kind === 'tennis';
  const racket = new THREE.Group();
  // Wrist cock: the racket sits at an angle to the forearm, as a real grip holds it.
  racket.rotation.x = -0.5;
  racket.position.y = -0.03;
  group.add(racket);
  const frameMaterial = new THREE.MeshPhysicalMaterial({ color: tennis ? 0x1f2633 : 0x23262e, roughness: 0.25, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.2 });
  const accent = standard(tennis ? 0xd8f24a : 0xe8473c, 0.35);
  const wrap = standard(0xf2f0ea, 0.85);

  const handleLength = tennis ? 0.18 : 0.2;
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(tennis ? 0.016 : 0.013, tennis ? 0.017 : 0.014, handleLength, 10), wrap);
  handle.position.y = -handleLength / 2 + 0.05;
  const butt = new THREE.Mesh(new THREE.CylinderGeometry(tennis ? 0.019 : 0.016, tennis ? 0.019 : 0.016, 0.012, 10), accent);
  butt.position.y = 0.055;
  racket.add(handle, butt);

  const shaftTop = -handleLength + 0.05;
  const shaftLength = tennis ? 0.1 : 0.25;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(tennis ? 0.011 : 0.0035, tennis ? 0.013 : 0.0045, shaftLength, 8), frameMaterial);
  shaft.position.y = shaftTop - shaftLength / 2;
  racket.add(shaft);

  const headW = tennis ? 0.13 : 0.1;
  const headH = tennis ? 0.165 : 0.125;
  const headCenter = shaftTop - shaftLength - headH + (tennis ? 0.02 : 0.004);
  const ring = new THREE.EllipseCurve(0, 0, headW, headH, 0, Math.PI * 2, false, 0);
  const path = new THREE.CatmullRomCurve3(ring.getPoints(48).map((p) => new THREE.Vector3(p.x, p.y, 0)), true);
  const frame = new THREE.Mesh(new THREE.TubeGeometry(path, 64, tennis ? 0.011 : 0.0055, 8, true), frameMaterial);
  frame.position.y = headCenter;
  frame.castShadow = true;
  const strings = new THREE.Mesh(
    new THREE.CircleGeometry(1, 40),
    new THREE.MeshStandardMaterial({ map: racketStrings(), transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, roughness: 0.6 }),
  );
  strings.scale.set(headW * 0.97, headH * 0.97, 1);
  strings.position.y = headCenter;
  racket.add(frame, strings);
  if (tennis) {
    // Open throat: two arms from the shaft into the head.
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.1, 8), frameMaterial);
      arm.position.set(side * 0.03, shaftTop - shaftLength - 0.02, 0);
      arm.rotation.z = side * 0.5;
      racket.add(arm);
    }
  } else {
    const tJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.006, 0.03, 8), accent);
    tJoint.position.y = shaftTop - shaftLength - 0.005;
    racket.add(tJoint);
  }
  return group;
}
