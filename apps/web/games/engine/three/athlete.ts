import * as THREE from 'three';
import { standard } from './stage';

export type Equipment = 'racket' | 'tennis' | 'bat' | 'ball' | 'none';
export type SwingKind = 'forehand' | 'backhand' | 'smash' | 'flick' | 'serve' | 'bowl' | 'drive' | 'pull' | 'defend' | 'loft';

export interface AthleteLook {
  shirt: number;
  shorts: number;
  skin: number;
  hair: number;
  shoes?: number;
  /** Ring under the feet identifying the player (P1 / P2 colour). */
  ring: number;
  equipment: Equipment;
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
  /** 0 → 1 through the stroke. */
  swingT: number;
  celebrate: number;
  dejected: number;
  /** Extra crouch 0..1 (ready stance, batting stance). */
  crouch: number;
}

interface Joint {
  group: THREE.Group;
}

/**
 * Stylised low-poly athlete with a proper joint hierarchy.
 * Built from primitives so it ships with zero asset downloads, but lit with PBR materials
 * and real shadows so it reads as a 3D player, not a sprite.
 */
export class Athlete {
  readonly object = new THREE.Group();
  private readonly hips = new THREE.Group();
  private readonly spine = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly shoulderR = new THREE.Group();
  private readonly elbowR = new THREE.Group();
  private readonly shoulderL = new THREE.Group();
  private readonly elbowL = new THREE.Group();
  private readonly hipR = new THREE.Group();
  private readonly kneeR = new THREE.Group();
  private readonly hipL = new THREE.Group();
  private readonly kneeL = new THREE.Group();
  readonly hand = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private readonly badgeMaterial: THREE.MeshBasicMaterial;
  private readonly ringMaterial: THREE.MeshBasicMaterial;
  private phase = 0;

  constructor(look: AthleteLook) {
    const skin = standard(look.skin, 0.55);
    const shirt = new THREE.MeshPhysicalMaterial({ color: look.shirt, roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color(0xffffff) });
    const shorts = standard(look.shorts, 0.7);
    const shoe = standard(look.shoes ?? 0xf5f5f2, 0.4);
    const hair = standard(look.hair, 0.8);

    const limb = (radius: number, length: number, material: THREE.Material): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 4, 10), material);
      mesh.position.y = -length / 2 - radius * 0.4;
      mesh.castShadow = true;
      return mesh;
    };

    // Legs
    for (const [hip, knee, side] of [
      [this.hipR, this.kneeR, 1],
      [this.hipL, this.kneeL, -1],
    ] as const) {
      hip.position.set(0.1 * side, 0, 0);
      const thigh = limb(0.075, 0.34, shorts);
      hip.add(thigh);
      knee.position.y = -0.44;
      const shin = limb(0.06, 0.34, skin);
      knee.add(shin);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.24), shoe);
      foot.position.set(0, -0.46, 0.05);
      foot.castShadow = true;
      knee.add(foot);
      hip.add(knee);
      this.hips.add(hip);
    }

    // Torso
    this.hips.position.y = 0.94;
    const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.08, 4, 10), shorts);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.castShadow = true;
    this.hips.add(pelvis);
    this.spine.position.y = 0.08;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 6, 12), shirt);
    torso.position.y = 0.26;
    torso.scale.set(1.15, 1, 0.75);
    torso.castShadow = true;
    this.spine.add(torso);
    this.badgeMaterial = new THREE.MeshBasicMaterial({ color: look.ring, transparent: true, opacity: 0.9 });
    const number = new THREE.Mesh(new THREE.CircleGeometry(0.07, 16), this.badgeMaterial);
    number.position.set(0, 0.3, -0.135);
    number.rotation.y = Math.PI;
    this.spine.add(number);

    // Head
    this.head.position.y = 0.6;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 16), skin);
    skull.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), hair);
    cap.position.y = 0.01;
    cap.rotation.x = -0.25;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 10), skin);
    neck.position.y = -0.1;
    this.head.add(skull, cap, neck);
    this.spine.add(this.head);

    // Arms
    for (const [shoulder, elbow, side] of [
      // Physics +X is the player's right (the stage mirrors the world for display).
      [this.shoulderR, this.elbowR, 1],
      [this.shoulderL, this.elbowL, -1],
    ] as const) {
      shoulder.position.set(0.22 * side, 0.46, 0);
      shoulder.add(limb(0.05, 0.24, shirt));
      elbow.position.y = -0.32;
      elbow.add(limb(0.042, 0.22, skin));
      shoulder.add(elbow);
      this.spine.add(shoulder);
    }
    this.hand.position.y = -0.3;
    this.elbowR.add(this.hand);
    this.hand.add(createEquipment(look.equipment));

    this.hips.add(this.spine);
    this.object.add(this.hips);

    this.ringMaterial = new THREE.MeshBasicMaterial({ color: look.ring, transparent: true, opacity: 0.75, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 40), this.ringMaterial);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.012;
    this.object.add(this.ring);
  }

  /** Physics pose → scene. Parent must be the stage's mirrored `world`. */
  apply(pose: AthletePose, dt: number, time: number): void {
    this.object.position.set(pose.x, 0, pose.z);
    this.object.rotation.y = pose.facing === 1 ? 0 : Math.PI;
    const run = Math.min(1, pose.speed / 4);
    this.phase += dt * (6 + pose.speed * 2.2);
    const stride = Math.sin(this.phase) * 0.75 * run;
    const bounce = Math.abs(Math.cos(this.phase)) * 0.05 * run;
    const crouch = Math.max(pose.crouch, 0.25) - run * 0.1;

    this.hips.position.y = 0.94 - crouch * 0.14 + bounce;
    this.hipR.rotation.set(-stride - crouch * 0.5, 0, 0);
    this.hipL.rotation.set(stride - crouch * 0.5, 0, 0);
    this.kneeR.rotation.x = Math.max(0, stride) * 1.1 + crouch * 0.9;
    this.kneeL.rotation.x = Math.max(0, -stride) * 1.1 + crouch * 0.9;
    this.spine.rotation.set(0.12 + crouch * 0.25 + run * 0.12, 0, -pose.lateral * 0.12 * run);
    this.head.rotation.set(-0.15 - crouch * 0.2, 0, 0);

    // Free arm swings with the stride, racket arm holds a ready position.
    this.shoulderL.rotation.set(-stride * 0.6 - 0.2, 0, 0.25);
    this.elbowL.rotation.set(-0.6, 0, 0);
    this.shoulderR.rotation.set(-0.5, 0, -0.35);
    this.elbowR.rotation.set(-0.9, 0, 0);
    this.hand.rotation.set(0, 0, 0);

    if (pose.swing) this.poseSwing(pose.swing, pose.swingT);
    if (pose.celebrate > 0) {
      const c = pose.celebrate;
      this.shoulderR.rotation.set(-Math.PI * 0.95 * c, 0, -0.3 * c);
      this.shoulderL.rotation.set(-Math.PI * 0.9 * c, 0, 0.3 * c);
      this.elbowR.rotation.x = -0.3 * c;
      this.elbowL.rotation.x = -0.3 * c;
      this.hips.position.y += Math.abs(Math.sin(time * 9)) * 0.12 * c;
    }
    if (pose.dejected > 0) {
      const d = pose.dejected;
      this.spine.rotation.x += 0.35 * d;
      this.head.rotation.x += 0.5 * d;
      this.shoulderR.rotation.x *= 1 - d * 0.7;
    }
    this.ringMaterial.opacity = 0.45 + Math.sin(time * 3) * 0.15;
  }

  /** Recolour the player ring and shirt badge (e.g. when sides swap at the innings break). */
  setRing(color: number): void {
    this.ringMaterial.color.setHex(color);
    this.badgeMaterial.color.setHex(color);
  }

  private poseSwing(kind: SwingKind, t: number): void {
    // Ease: fast acceleration into contact (t≈0.45), then follow-through.
    const e = t < 0.45 ? (t / 0.45) ** 1.6 * 0.6 : 0.6 + ((t - 0.45) / 0.55) * 0.4;
    const twist = (a: number, b: number) => a + (b - a) * e;
    switch (kind) {
      case 'forehand':
        this.spine.rotation.y = twist(0.7, -0.8);
        this.shoulderR.rotation.set(-1.2, twist(1.4, -1.3), -0.4);
        this.elbowR.rotation.set(-0.5, 0, 0);
        this.hand.rotation.set(0, 0, twist(-0.4, 0.4));
        break;
      case 'backhand':
        this.spine.rotation.y = twist(-0.9, 0.6);
        this.shoulderR.rotation.set(-1.3, twist(-1.2, 1.2), 0.3);
        this.elbowR.rotation.set(-0.35, 0, 0);
        this.hand.rotation.set(0, 0, twist(0.6, -0.4));
        break;
      case 'smash':
      case 'serve':
        this.spine.rotation.x = twist(-0.25, 0.45);
        this.shoulderR.rotation.set(twist(-3.0, -0.4), 0, -0.25);
        this.elbowR.rotation.set(twist(-1.4, -0.1), 0, 0);
        this.shoulderL.rotation.set(twist(-2.6, -0.6), 0, 0.3);
        break;
      case 'flick':
      case 'defend':
        this.shoulderR.rotation.set(twist(-0.4, -1.4), 0, -0.3);
        this.elbowR.rotation.set(twist(-1.2, -0.6), 0, 0);
        break;
      case 'bowl':
        this.spine.rotation.x = twist(-0.3, 0.6);
        this.shoulderR.rotation.set(twist(1.2, -4.6), 0, -0.1);
        this.elbowR.rotation.set(0, 0, 0);
        this.shoulderL.rotation.set(twist(-3.0, 0.4), 0, 0.3);
        break;
      case 'drive':
      case 'loft':
        // Two-handed vertical bat swing, finishing high for a loft.
        this.spine.rotation.y = twist(0.5, -0.4);
        this.shoulderR.rotation.set(twist(-2.2, kind === 'loft' ? -2.6 : -0.9), twist(0.6, -0.4), -0.2);
        this.shoulderL.rotation.set(twist(-2.0, kind === 'loft' ? -2.4 : -0.8), twist(0.6, -0.4), 0.2);
        this.elbowR.rotation.set(-0.3, 0, 0);
        this.elbowL.rotation.set(-0.3, 0, 0);
        break;
      case 'pull':
        this.spine.rotation.y = twist(0.9, -1.0);
        this.shoulderR.rotation.set(-1.5, twist(1.3, -1.4), 0);
        this.shoulderL.rotation.set(-1.4, twist(1.1, -1.2), 0);
        break;
    }
  }
}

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
  const tennis = kind === 'tennis';
  const shaftLength = tennis ? 0.3 : 0.36;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, shaftLength, 8), grip);
  shaft.position.y = -shaftLength / 2 - 0.02;
  group.add(shaft);
  const frameColor = tennis ? 0x222a38 : 0xd8dde6;
  const frame = new THREE.Mesh(
    new THREE.TorusGeometry(tennis ? 0.13 : 0.11, tennis ? 0.014 : 0.008, 8, 28),
    new THREE.MeshStandardMaterial({ color: frameColor, roughness: 0.3, metalness: 0.5 }),
  );
  frame.scale.set(0.8, 1.05, 1);
  frame.position.y = -shaftLength - (tennis ? 0.13 : 0.11);
  frame.castShadow = true;
  const strings = new THREE.Mesh(
    new THREE.CircleGeometry(tennis ? 0.125 : 0.105, 24),
    new THREE.MeshStandardMaterial({ color: 0xf4f1ea, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
  );
  strings.scale.copy(frame.scale);
  strings.position.copy(frame.position);
  group.add(frame, strings);
  return group;
}
