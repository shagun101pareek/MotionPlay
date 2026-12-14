import * as THREE from 'three';
import { TABLE } from '../TableTennisPhysics';
import type { TableFrame } from '../TableTennisMatch';
import { PostFX } from '../../engine/three/post';
import { cheerCrowd, tickCrowd } from '../../engine/three/stage';
import { createArena } from './arena';
import { createOpponent } from './opponent';
import { createArmSegment, createPlayerRacket } from './racket';

const EYE_Y = 1.52;
const EYE_Z = -2.0;

/** Bat face centre in the arm rig's space (see createPlayerRacket). */
const FACE = new THREE.Vector3(0.009, 0.138, -0.024);
/** How far the arm can carry the bat in camera space: it reaches, it doesn't teleport. */
const REACH_MIN = new THREE.Vector3(-0.52, -0.5, -0.84);
const REACH_MAX = new THREE.Vector3(0.62, 0.06, -0.4);
/** Stroke timeline after contact (seconds). The first segment overlaps the match's hit-stop. */
const ARRIVE = 0.06;
const FOLLOW = 0.2;
const RECOVER = 0.26;
/** Shoulder (camera space, just below and behind the eye) and arm segment lengths. */
const SHOULDER = new THREE.Vector3(0.24, -0.46, 0.06);
const FOREARM = 0.29;
const WRIST = new THREE.Vector3(0.012, -0.03, 0.03);
/** Natural bat distance in front of the eye; deeper contacts are reached by leaning in. */
const NATURAL_REACH = 0.8;
const MAX_LUNGE = 0.6;
const UP = new THREE.Vector3(0, 1, 0);

type StrokeKind = 'forehand' | 'backhand' | 'smash' | 'flick';

interface BatPose {
  pos: THREE.Vector3;
  rot: THREE.Euler;
}

/** Per stroke: rotation at a stroke parameter s (−1 loaded … 0 neutral … 1 finished), and follow-through travel. */
const STROKES: Record<StrokeKind, { rot: (s: number, tilt: number) => [number, number, number]; load: number; hit: number; follow: [number, number, number] }> = {
  forehand: { rot: (s, tilt) => [-0.5 - tilt * 0.18, -0.22 + s * 1.25, -0.42 + s * 1.35], load: -0.45, hit: 0.35, follow: [-0.34, 0.2, -0.12] },
  flick: { rot: (s, tilt) => [-0.5 - tilt * 0.18 - s * 0.25, -0.22 + s * 0.8, -0.42 + s * 0.7], load: -0.3, hit: 0.3, follow: [-0.14, 0.14, -0.1] },
  backhand: { rot: (s, tilt) => [-0.55 - tilt * 0.2, 0.42 - s * 1.35, 0.7 - s * 1.65], load: -0.3, hit: 0.4, follow: [0.32, 0.16, -0.1] },
  smash: { rot: (s) => [-0.85 - s * 0.4, -0.1 + s * 0.6, -0.3 + s * 0.9], load: -0.5, hit: 0.45, follow: [-0.14, -0.2, -0.16] },
};

export class TableTennisView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  /**
   * Physics lives in a mirrored group. The camera looks down +Z, so screen-right is world −X; without
   * the mirror, the racket was drawn on the opposite side of the real hit pocket.
   */
  private readonly world = new THREE.Group();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly eyeSmooth = new THREE.Vector3(0, EYE_Y, EYE_Z);
  private readonly lookSmooth = new THREE.Vector3(0, 0.9, 0.3);
  private readonly ball: THREE.Mesh;
  private readonly ballMaterial: THREE.MeshStandardMaterial;
  private readonly spark: THREE.PointLight;
  private readonly trail: THREE.Mesh[] = [];
  private readonly flash: THREE.Sprite;
  private readonly flashMaterial: THREE.SpriteMaterial;
  private readonly scratch = new THREE.Vector3();
  private readonly scratch2 = new THREE.Vector3();
  private readonly scratch3 = new THREE.Vector3();
  private readonly base: BatPose = { pos: new THREE.Vector3(), rot: new THREE.Euler() };
  private readonly hit: BatPose = { pos: new THREE.Vector3(), rot: new THREE.Euler() };
  private readonly track = new THREE.Vector3(0.12, -0.32, -0.6);
  private trackWeight = 0;
  private readonly racket: THREE.Group;
  private readonly forearm: THREE.Group;
  private readonly upperArm: THREE.Group;
  private lunge = 0;
  private readonly opponent: ReturnType<typeof createOpponent>;
  private readonly reduceMotion: boolean;
  private disposed = false;
  private environment: THREE.Texture | null = null;
  private readonly post: PostFX;
  private lastPhase = '';

  constructor(parent: HTMLElement) {
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x07061a);
    this.renderer.domElement.className = 'block h-full w-full';
    this.renderer.domElement.setAttribute('aria-label', 'First-person table tennis');
    parent.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.05, 60);
    this.camera.position.copy(this.eyeSmooth);
    this.scene.background = new THREE.Color(0x07061a);
    this.scene.fog = new THREE.Fog(0x07061a, 14, 34);
    this.world.scale.x = -1;
    this.scene.add(this.world);
    this.world.add(createArena());

    this.ballMaterial = new THREE.MeshStandardMaterial({
      color: 0xfbfaf6,
      roughness: 0.32,
      metalness: 0.03,
      emissive: 0xb9a6ff,
      emissiveIntensity: 0,
    });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(TABLE.ballRadius, 28, 20), this.ballMaterial);
    this.ball.castShadow = true;
    // Slightly enlarged for readability at TV distance, without dominating the near view.
    this.ball.scale.setScalar(1.4);
    const seam = new THREE.Mesh(
      new THREE.TorusGeometry(0.012, 0.0016, 6, 18),
      new THREE.MeshStandardMaterial({ color: 0xe6e3dc, roughness: 0.5 }),
    );
    seam.rotation.y = 0.7;
    this.ball.add(seam);
    this.spark = new THREE.PointLight(0xfff4df, 0, 0.6, 2);
    this.ball.add(this.spark);
    this.world.add(this.ball);

    const trailGeo = new THREE.SphereGeometry(TABLE.ballRadius * 0.7, 8, 8);
    for (let i = 0; i < 12; i += 1) {
      const material = new THREE.MeshBasicMaterial({ color: 0xc9b8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const mesh = new THREE.Mesh(trailGeo, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.trail.push(mesh);
      this.world.add(mesh);
    }

    // Contact flash: a brief soft bloom where bat meets ball. Only on the player's own contacts.
    this.flashMaterial = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff3e0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    this.flash = new THREE.Sprite(this.flashMaterial);
    this.flash.visible = false;
    this.world.add(this.flash);

    this.opponent = createOpponent();
    this.world.add(this.opponent.object);

    this.racket = createPlayerRacket();
    this.forearm = createArmSegment('forearm');
    this.upperArm = createArmSegment('upper');
    this.camera.add(this.racket, this.forearm, this.upperArm);
    this.scene.add(this.camera);
    const face = new THREE.PointLight(0xfff8ef, 0.12, 1.2, 2);
    face.position.set(0.08, -0.02, -0.2);
    this.camera.add(face);

    this.post = new PostFX(this.renderer, this.scene, this.camera, {
      bloom: 0.42,
      threshold: 2.2,
      vignette: 0.38,
      grain: 0.028,
      contrast: 1.06,
      saturation: 1.0,
    });
    this.resize(parent.clientWidth, parent.clientHeight);
    void this.loadEnvironment();
  }

  resize(width: number, height: number): void {
    if (width < 2 || height < 2) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const ratio = Math.min(window.devicePixelRatio || 1, 1.75);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.post.setSize(width, height, ratio);
  }

  render(frame: TableFrame, dt: number, time: number): void {
    if (this.disposed) return;
    const ball = frame.ball;
    const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
    const heat = Math.min(1, speed / 9);
    const bob = this.reduceMotion ? 0 : Math.sin(time * 1.5) * 0.004 * (0.35 + heat);
    const pulled = frame.phase === 'point' || frame.phase === 'matchover' ? -0.05 : 0;
    // Camera tracks aim laterally so the invisible hit line matches what the player sees.
    const versus = frame.mode === 'versus';
    // Scene x = −physics x (mirrored world). Versus lifts the camera so both ends read clearly.
    this.eye.set(-frame.playerX * 0.42, EYE_Y + (versus ? 0.55 : 0) + bob + (frame.phase === 'serve' ? -0.02 : 0), EYE_Z + pulled - (versus ? 0.5 : 0));
    const track = ball.z < 0.15 ? 0.26 : 0.07;
    this.look.set(
      -(ball.x * track + frame.opponentX * 0.05),
      0.82 + Math.max(0, ball.y - TABLE.surfaceY) * (ball.z < 0 ? 0.14 : 0.03) - frame.impact * (this.reduceMotion ? 0 : 0.03),
      0.18,
    );
    const blend = 1 - Math.exp(-5 * Math.max(0, dt));
    this.eyeSmooth.lerp(this.eye, blend);
    this.lookSmooth.lerp(this.look, blend);
    this.camera.position.copy(this.eyeSmooth);
    // Lean in: when the ball is deeper than an arm's length, the body goes to it — fast into the
    // shot, easing back after the follow-through — so the bat can meet the ball without a stretchy arm.
    const reachTarget =
      frame.contactAge < ARRIVE + FOLLOW ? frame.contact.z : frame.incoming && frame.armedAge >= 0 ? Math.min(frame.ball.z, -0.8) : null;
    const wantLunge = reachTarget === null ? 0 : THREE.MathUtils.clamp(reachTarget - (this.eyeSmooth.z + NATURAL_REACH), 0, MAX_LUNGE);
    const lungeRate = wantLunge > this.lunge ? 16 : 5;
    this.lunge += (wantLunge - this.lunge) * (1 - Math.exp(-lungeRate * Math.max(0, dt)));
    this.camera.position.z += this.lunge;
    this.camera.position.y -= this.lunge * 0.22;
    this.camera.lookAt(this.lookSmooth);
    if (!this.reduceMotion) {
      this.camera.rotateZ(-frame.playerX * 0.028);
      this.camera.rotateX(frame.impact * 0.01);
    }
    this.camera.updateMatrixWorld();

    this.poseRacket(frame, dt);
    this.poseForearm();
    this.ball.position.set(ball.x, ball.y, ball.z);
    this.ball.rotateX(ball.vz * dt * 2.4);
    this.ball.rotateZ(-ball.vx * dt * 2.4);
    this.ballMaterial.emissiveIntensity = frame.impact * 0.7;
    this.spark.intensity = frame.impact * 0.9;
    this.opponent.apply(
      {
        x: frame.opponentX,
        anim: frame.opponentAnim,
        swing: frame.opponentSwing,
        hand: frame.opponentHand,
        ballX: ball.x,
        ballY: ball.y,
        ballZ: ball.z,
      },
      time,
    );
    this.poseTrail(frame);
    const flashT = frame.contactAge / 0.16;
    this.flash.visible = flashT < 1;
    if (this.flash.visible) {
      this.flash.position.set(frame.contact.x, frame.contact.y, frame.contact.z);
      this.flash.scale.setScalar(0.05 + flashT * 0.15);
      this.flashMaterial.opacity = (1 - flashT) ** 2 * 0.6;
    }
    if (frame.phase !== this.lastPhase && (frame.phase === 'point' || frame.phase === 'matchover')) {
      cheerCrowd(frame.phase === 'matchover' ? 1.2 : 0.6);
    }
    this.lastPhase = frame.phase;
    tickCrowd(dt);
    this.post.render(dt);
  }

  dispose(): void {
    this.disposed = true;
    this.post.dispose();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    this.scene.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      const list = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const material of list) {
        materials.add(material);
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) textures.add(value);
        }
      }
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    textures.forEach((texture) => texture.dispose());
    this.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private poseRacket(frame: TableFrame, dt: number): void {
    const tilt = frame.playerY;
    const angle = frame.playerAngle * 0.5;
    const rest = this.scratch.set(0.12 + frame.playerX * 0.38, -0.32 + tilt * 0.06, -0.6);

    // 1. Ready position, drifting toward the incoming ball once it's on its way to you.
    const ballLocal = this.toCamera(frame.ball.x, frame.ball.y, frame.ball.z, this.scratch2);
    const near = THREE.MathUtils.smoothstep(-frame.ball.z, -0.4, 0.9);
    const wantTrack = frame.incoming ? 0.35 + near * 0.4 : 0;
    this.trackWeight += (wantTrack - this.trackWeight) * (1 - Math.exp(-8 * dt));
    const side: StrokeKind = frame.incoming && ballLocal.x < rest.x - 0.08 ? 'backhand' : 'forehand';
    const readyRot = STROKES[side].rot(0, tilt);
    this.base.rot.set(readyRot[0], readyRot[1], readyRot[2] + angle);
    if (frame.incoming) {
      ballLocal.clamp(REACH_MIN, REACH_MAX).sub(this.faceOffset(this.base.rot, this.scratch3));
      this.track.lerp(ballLocal, 1 - Math.exp(-10 * dt));
    } else {
      this.track.lerp(rest, 1 - Math.exp(-6 * dt));
    }
    this.base.pos.copy(rest).lerp(this.track, this.trackWeight);

    // 2. Armed swing waiting for the ball: the bat draws back, ready to fire.
    const armedKind = (frame.strokeKind ?? side) as StrokeKind;
    if (frame.armedAge >= 0) {
      const load = Math.min(1, frame.armedAge / 0.08);
      const loaded = STROKES[armedKind].rot(STROKES[armedKind].load * load, tilt);
      this.base.rot.set(loaded[0], loaded[1], loaded[2] + angle);
      this.base.pos.z += 0.07 * load;
      this.base.pos.x += (armedKind === 'backhand' ? -0.06 : 0.07) * load;
      this.base.pos.y += (armedKind === 'smash' ? 0.12 : 0.02) * load;
    }

    // 3. Contact: the bat arrives on the ball (during the hit-stop), then follows through.
    const c = frame.contactAge;
    const kind = (frame.strokeKind ?? 'forehand') as StrokeKind;
    const stroke = STROKES[kind];
    if (c < ARRIVE + FOLLOW + RECOVER) {
      const hitRot = stroke.rot(stroke.hit, tilt);
      this.hit.rot.set(hitRot[0], hitRot[1], hitRot[2] + angle);
      this.toCamera(frame.contact.x, frame.contact.y, frame.contact.z, this.hit.pos).clamp(REACH_MIN, REACH_MAX);
      this.hit.pos.sub(this.faceOffset(this.hit.rot, this.scratch3));
      let pos: THREE.Vector3;
      let s: number;
      let weight = 1;
      if (c < ARRIVE) {
        const e = 1 - (1 - c / ARRIVE) ** 3;
        pos = this.scratch2.copy(this.base.pos).lerp(this.hit.pos, e);
        s = stroke.load + (stroke.hit - stroke.load) * e;
      } else {
        const u = Math.min(1, (c - ARRIVE) / FOLLOW);
        const e = 1 - (1 - u) ** 2;
        pos = this.scratch2.set(stroke.follow[0], stroke.follow[1], stroke.follow[2]).multiplyScalar(e).add(this.hit.pos);
        s = stroke.hit + (1 - stroke.hit) * e;
        if (c > ARRIVE + FOLLOW) weight = 1 - THREE.MathUtils.smootherstep(c, ARRIVE + FOLLOW, ARRIVE + FOLLOW + RECOVER);
      }
      const r = stroke.rot(s, tilt);
      this.racket.position.copy(this.base.pos).lerp(pos, weight);
      this.racket.rotation.set(
        THREE.MathUtils.lerp(this.base.rot.x, r[0], weight),
        THREE.MathUtils.lerp(this.base.rot.y, r[1], weight),
        THREE.MathUtils.lerp(this.base.rot.z, r[2] + angle, weight),
      );
      return;
    }

    // 4. Air shot (the swing never met the ball): a full stroke in place, clearly a miss.
    const whiff = strokeAmount(frame.strokeAge);
    this.racket.position.copy(this.base.pos);
    if (whiff > 0) {
      const w = STROKES[kind].rot(-0.2 + whiff * 1.2, tilt);
      this.racket.position.z -= whiff * 0.1;
      this.racket.position.x += STROKES[kind].follow[0] * whiff * 0.6;
      this.racket.rotation.set(w[0], w[1], w[2] + angle);
    } else {
      this.racket.rotation.copy(this.base.rot);
    }
  }

  /** Two-segment arm: a fixed-length forearm from the wrist back toward the shoulder, elbow dropped. */
  private poseForearm(): void {
    const wrist = this.scratch3.copy(WRIST).applyEuler(this.racket.rotation).add(this.racket.position);
    const elbow = this.scratch2.copy(SHOULDER).sub(wrist).normalize().multiplyScalar(FOREARM).add(wrist);
    elbow.y -= 0.05;
    this.placeSegment(this.forearm, elbow, wrist);
    this.placeSegment(this.upperArm, SHOULDER, elbow);
  }

  private placeSegment(segment: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
    const span = this.scratch.copy(to).sub(from);
    const length = Math.max(0.05, span.length());
    segment.position.copy(from);
    segment.quaternion.setFromUnitVectors(UP, span.normalize());
    segment.scale.set(1, length, 1);
  }

  /** Physics point → camera-local coordinates (the arm rig is parented to the camera). */
  private toCamera(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(-x, y, z); // mirrored world
    return this.camera.worldToLocal(out);
  }

  /** Bat face offset from the rig origin for a given rig rotation. */
  private faceOffset(rot: THREE.Euler, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(FACE).applyEuler(rot);
  }

  private poseTrail(frame: TableFrame): void {
    const fast = Math.hypot(frame.ball.vx, frame.ball.vy, frame.ball.vz) > 3.2 && frame.phase === 'playing';
    for (let i = 0; i < this.trail.length; i += 1) {
      const point = frame.trail[frame.trail.length - 1 - i];
      const mesh = this.trail[i];
      if (!fast || !point) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(point.x, point.y, point.z);
      mesh.scale.setScalar(1 - i / (this.trail.length + 2));
      (mesh.material as THREE.MeshBasicMaterial).opacity = (1 - i / this.trail.length) * 0.45;
    }
  }

  private async loadEnvironment(): Promise<void> {
    try {
      const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
      if (this.disposed) return;
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const target = pmrem.fromScene(new RoomEnvironment(), 0.04);
      if (this.disposed) {
        target.texture.dispose();
        pmrem.dispose();
        return;
      }
      this.environment = target.texture;
      this.scene.environment = target.texture;
      this.scene.environmentIntensity = 0.45;
      pmrem.dispose();
    } catch {
      this.environment = null;
    }
  }
}

let glow: THREE.Texture | null = null;
function glowTexture(): THREE.Texture {
  if (glow) return glow;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,240,220,0.55)');
    g.addColorStop(1, 'rgba(255,240,220,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  glow = new THREE.CanvasTexture(canvas);
  glow.colorSpace = THREE.SRGBColorSpace;
  return glow;
}

function strokeAmount(age: number): number {
  if (age < 0 || age > 0.42) return 0;
  if (age < 0.13) return age / 0.13;
  return 1 - (age - 0.13) / 0.29;
}
