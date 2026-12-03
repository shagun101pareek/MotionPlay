import * as THREE from 'three';
import type { PlayMode } from '@motionplay/shared';
import { Athlete } from '../engine/three/athlete';
import { BallVisual, LandingMarker, Sparks } from '../engine/three/effects';
import { Stage, cheerCrowd, createAdBoards, createFloodlight, createSky, createStand, paintLine, standard } from '../engine/three/stage';
import { grassTexture, pitchTexture, roughnessNoise } from '../engine/three/textures';
import { FIELD, type CricketAthlete, type CricketFrame } from './CricketMatch';
import { CRICKET } from './CricketPhysics';

/** Home-colour accents scattered through an otherwise realistic, muted crowd. */
const FANS = [0x1b4f9c, 0x3ec6ff, 0xf4c542, 0xf4f1ea];
const P1 = 0x3ec6ff;
const P2 = 0xff8a3d;

/** Floodlit cricket stadium with a broadcast camera that follows every shot. */
export class CricketView {
  private readonly stage: Stage;
  private readonly batter: Athlete;
  private readonly bowler: Athlete;
  private readonly keeper: Athlete;
  private readonly fielders: Athlete[] = [];
  private readonly ball = new BallVisual('cricket', 0xffd2a0);
  private readonly sparks = new Sparks();
  private readonly marker = new LandingMarker(0xffffff);
  private readonly stumps: THREE.Mesh[] = [];
  private readonly bails: THREE.Mesh[] = [];
  private battingSide: 'player' | 'opponent' = 'player';
  private lastStep = '';

  constructor(parent: HTMLElement, private readonly mode: PlayMode) {
    this.stage = new Stage(parent, {
      label: 'Floodlit cricket stadium',
      background: 0x0b1626,
      fov: 52,
      exposure: 1.0,
      post: { bloom: 0.45, threshold: 1.8, vignette: 0.34, grain: 0.03, contrast: 1.06, saturation: 1.02 },
    });
    this.buildStadium();
    const batterLook = { shirt: 0xf4f4f0, shorts: 0xf4f4f0, skin: 0xc68a62, hair: 0x1a120c, ring: P1, equipment: 'bat' as const };
    const fieldLook = { shirt: 0x1b4f9c, shorts: 0x1b4f9c, skin: 0xa8734f, hair: 0x14100d, ring: P2, equipment: 'none' as const };
    this.batter = new Athlete(batterLook);
    this.bowler = new Athlete({ ...fieldLook, equipment: 'ball' });
    this.keeper = new Athlete({ ...fieldLook, shirt: 0x14386f });
    this.stage.world.add(this.batter.object, this.bowler.object, this.keeper.object);
    for (let i = 0; i < 9; i += 1) {
      const fielder = new Athlete(fieldLook);
      this.fielders.push(fielder);
      this.stage.world.add(fielder.object);
    }
    this.stage.world.add(this.ball.object, this.sparks.object, this.marker.object);
  }

  resize(width: number, height: number): void {
    this.stage.resize(width, height);
  }

  render(frame: CricketFrame, dt: number, time: number): void {
    if (frame.batting !== this.battingSide) this.swapKits(frame.batting);
    this.pose(this.batter, frame.batter, 1, dt, time, 0.55);
    this.pose(this.bowler, frame.bowler, -1, dt, time, 0.2);
    this.pose(this.keeper, frame.keeper, 1, dt, time, 0.9);
    frame.fielders.forEach((f, i) => {
      const athlete = this.fielders[i];
      if (athlete) this.pose(athlete, f, f.z > FIELD.batterZ + 2 ? -1 : 1, dt, time, frame.step === 'delivery' ? 0.6 : 0.3);
    });

    if (frame.step !== this.lastStep && (frame.step === 'result' || frame.step === 'matchover')) cheerCrowd(0.7);
    this.lastStep = frame.step;
    this.ball.setVisible(frame.ballVisible);
    if (frame.step === 'runup') this.ball.clearTrail();
    this.ball.update(frame.ball, 0, frame.step === 'hit', frame.heat);
    for (const impact of frame.impacts) this.sparks.burst(impact.x, impact.y, impact.z, impact.color, Math.round(12 + impact.power * 30), 2 + impact.power * 3);
    frame.impacts.length = 0;
    if (frame.kick > 0) {
      this.stage.kick(frame.kick);
      frame.kick = 0;
    }
    this.sparks.update(dt);
    this.marker.update(frame.marker, 0, dt, time);
    this.poseStumps(frame.stumpsHit);

    if (frame.followBall) {
      const b = frame.ball;
      const back = Math.max(10, Math.hypot(b.x, b.z - FIELD.batterZ) * 0.45);
      const dir = Math.atan2(b.x, b.z - FIELD.batterZ);
      this.stage.follow(
        { x: b.x - Math.sin(dir) * back, y: 7 + back * 0.25, z: b.z - Math.cos(dir) * back },
        { x: b.x, y: Math.max(0.5, b.y * 0.6), z: b.z },
        dt,
        3.2,
      );
    } else {
      // Batter's-end broadcast camera, raised a touch in versus so the bowler's aim marker reads.
      const versus = this.mode === 'versus';
      // Raised and over the batter's shoulder, so the keeper never blocks the delivery.
      this.stage.follow(
        { x: 1.3 + frame.batter.x * 0.3, y: versus ? 4.2 : 3.6, z: -5.2 },
        { x: 0.2, y: 0.9, z: 13 },
        dt,
        4,
      );
    }
    this.stage.render();
  }

  dispose(): void {
    this.stage.dispose();
  }

  private pose(athlete: Athlete, a: CricketAthlete, facing: 1 | -1, dt: number, time: number, crouch: number): void {
    athlete.apply(
      { x: a.x, z: a.z, facing, speed: a.speed, lateral: a.lateral, swing: a.swing, swingT: a.swingT, celebrate: a.celebrate, dejected: a.dejected, crouch },
      dt,
      time,
    );
  }

  /** In versus the sides swap ends at the innings break: rings follow the player who is batting. */
  private swapKits(batting: 'player' | 'opponent'): void {
    this.battingSide = batting;
    const batRing = batting === 'player' ? P1 : P2;
    const fieldRing = batting === 'player' ? P2 : P1;
    this.batter.setRing(batRing);
    this.bowler.setRing(fieldRing);
  }

  private poseStumps(hit: number): void {
    const t = Math.min(1, hit * 3);
    this.stumps.forEach((stump, i) => {
      if (i > 2) return; // only the batter's end can be bowled
      const dir = i - 1;
      stump.rotation.x = -t * 0.9;
      stump.rotation.z = dir * t * 0.5;
    });
    this.bails.forEach((bail, i) => {
      if (i > 1) return;
      bail.position.y = CRICKET.stumpHeight + 0.02 + t * (0.8 - t * 0.6);
      bail.position.z = CRICKET.stumpZ - t * 1.2;
      bail.rotation.y = t * 4 * (i ? 1 : -1);
    });
  }

  private buildStadium(): void {
    const world = this.stage.world;
    const scene = this.stage.scene;
    const center = FIELD.center;
    scene.fog = new THREE.Fog(0x0b1626, 90, 200);

    // Outfield with mown rings.
    const grassMap = grassTexture([52, 128, 56], { wear: 0.6, seed: 5 });
    const tiles = ((FIELD.boundary + 8) * 2) / 8;
    grassMap.repeat.set(tiles, tiles);
    const outfield = new THREE.Mesh(
      new THREE.CircleGeometry(FIELD.boundary + 8, 96),
      new THREE.MeshStandardMaterial({ map: grassMap, roughness: 1 }),
    );
    outfield.rotation.x = -Math.PI / 2;
    outfield.position.set(center.x, 0, center.z);
    outfield.receiveShadow = true;
    world.add(outfield);

    // Boundary rope.
    const rope = new THREE.Mesh(new THREE.TorusGeometry(FIELD.boundary, 0.09, 8, 160), standard(0xf4f4f0, 0.4));
    rope.rotation.x = Math.PI / 2;
    rope.position.set(center.x, 0.08, center.z);
    world.add(rope);

    // The pitch: a worn, rolled strip with creases.
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(3.05, CRICKET.length + 2.6), new THREE.MeshStandardMaterial({ map: pitchTexture(), roughness: 0.92 }));
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.set(0, 0.004, CRICKET.length / 2);
    pitch.receiveShadow = true;
    world.add(pitch);
    const white = standard(0xffffff, 0.5);
    for (const end of [0, 1]) {
      const stumpLine = end === 0 ? CRICKET.stumpZ : CRICKET.length - CRICKET.stumpZ;
      const popping = end === 0 ? stumpLine + 1.22 : stumpLine - 1.22;
      paintLine(world, -1.32, stumpLine, 1.32, stumpLine, 0.05, 0.008, white);
      paintLine(world, -1.83, popping, 1.83, popping, 0.05, 0.008, white);
      for (const x of [-1.32, 1.32]) paintLine(world, x, stumpLine - 0.5, x, popping, 0.05, 0.008, white);
    }

    // Stumps and bails at both ends.
    const wood = standard(0xf2e6c9, 0.45);
    for (const end of [0, 1]) {
      const z = end === 0 ? CRICKET.stumpZ : CRICKET.length - CRICKET.stumpZ;
      for (const x of [-0.11, 0, 0.11]) {
        const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, CRICKET.stumpHeight, 10), wood);
        stump.geometry.translate(0, CRICKET.stumpHeight / 2, 0);
        stump.position.set(x, 0, z);
        stump.castShadow = true;
        world.add(stump);
        this.stumps.push(stump);
      }
      for (const x of [-0.055, 0.055]) {
        const bail = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 6), wood);
        bail.rotation.z = Math.PI / 2;
        bail.position.set(x, CRICKET.stumpHeight + 0.02, z);
        world.add(bail);
        this.bails.push(bail);
      }
    }

    // Stands ring the ground, with ad boards inside the rope.
    const segments = 10;
    for (let i = 0; i < segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      const r = FIELD.boundary + 12;
      const stand = createStand({ length: 30, rows: 12, seatColor: 0x1c2b4a, crowdColors: FANS, rowRise: 0.6, density: 0.8 });
      stand.position.set(center.x + Math.sin(a) * r, 0, center.z + Math.cos(a) * r);
      stand.rotation.y = a;
      world.add(stand);
      const boards = createAdBoards(28, 1.0, '#3ec6ff');
      boards.position.set(center.x + Math.sin(a) * (FIELD.boundary + 4), 0, center.z + Math.cos(a) * (FIELD.boundary + 4));
      boards.rotation.y = a + Math.PI;
      world.add(boards);
    }
    for (const a of [0.6, 2.3, 3.9, 5.5]) {
      const light = createFloodlight(38);
      light.position.set(center.x + Math.sin(a) * (FIELD.boundary + 22), 0, center.z + Math.cos(a) * (FIELD.boundary + 22));
      light.rotation.y = a + Math.PI;
      world.add(light);
    }

    scene.add(new THREE.HemisphereLight(0xbcd4ff, 0x20341c, 0.75));
    const key = new THREE.DirectionalLight(0xfff3dd, 2.4);
    key.position.set(-18, 34, -10);
    key.target.position.set(0, 0, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const ext = 22;
    Object.assign(key.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 120 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    scene.add(key, key.target);
    const fill = new THREE.DirectionalLight(0xc8dcff, 0.7);
    fill.position.set(24, 20, 40);
    scene.add(fill);
    scene.add(createSky(0x050b18, 0x1d3557, 0x0b1626));
  }
}
