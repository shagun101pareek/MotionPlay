import * as THREE from 'three';
import type { PlayMode } from '@motionplay/shared';
import type { RallyFrame, RallySpec } from '../rally';
import { Athlete } from './athlete';
import { BallVisual, LandingMarker, Sparks } from './effects';
import {
  Stage,
  canvasTexture,
  createAdBoards,
  createFloodlight,
  createSky,
  cheerCrowd,
  createRoof,
  createStand,
  paintLine,
  standard,
} from './stage';
import { courtMatTexture, grassTexture, roughnessNoise, woodFloorTexture } from './textures';

/** Home-colour accents scattered through otherwise realistic, muted crowds. */
const BADMINTON_FANS = [0x8d7bff, 0x3a7bd5, 0xf4f1ea];
const TENNIS_FANS = [0x2e7d4f, 0xf4f1ea, 0x5b3f8c];

export interface RallyTheme {
  playerShirt: number;
  opponentShirt: number;
  ringPlayer: number;
  ringOpponent: number;
}

/** Broadcast-style 3D view for badminton and tennis. */
export class RallyView {
  private readonly stage: Stage;
  private readonly near: Athlete;
  private readonly far: Athlete;
  private readonly ball: BallVisual;
  private readonly sparks = new Sparks();
  private readonly marker: LandingMarker;
  private lastPhase = '';

  constructor(
    parent: HTMLElement,
    private readonly spec: RallySpec,
    private readonly mode: PlayMode,
    theme: RallyTheme,
  ) {
    const tennis = spec.id === 'tennis';
    this.stage = new Stage(parent, {
      label: tennis ? 'Lawn tennis centre court' : 'Indoor badminton arena',
      background: tennis ? 0x7fb4e6 : 0x0a0f1e,
      // Solo tennis uses a longer lens so the far player and their shots read at a glance.
      fov: tennis ? (mode === 'versus' ? 46 : 40) : 50,
      exposure: tennis ? 1.0 : 1.05,
      post: tennis
        ? { bloom: 0.15, threshold: 2.4, vignette: 0.26, grain: 0.022, contrast: 1.06, saturation: 1.02 }
        : { bloom: 0.28, threshold: 2.0, vignette: 0.36, grain: 0.03, contrast: 1.07, saturation: 1.0 },
    });
    if (tennis) this.buildTennis();
    else this.buildBadminton();

    const equipment = tennis ? 'tennis' : 'racket';
    this.near = new Athlete({ shirt: theme.playerShirt, shorts: 0x1d2333, skin: 0xd9a37f, hair: 0x2a1c12, ring: theme.ringPlayer, equipment, shoes: 0xf4f4f2 });
    this.far = new Athlete({
      shirt: theme.opponentShirt,
      shorts: 0x23262f,
      skin: 0xa8734f,
      hair: 0x14100d,
      ring: theme.ringOpponent,
      equipment,
      shoes: 0xf4f4f2,
      hairStyle: 'ponytail',
    });
    this.stage.world.add(this.near.object, this.far.object);

    this.ball = new BallVisual(tennis ? 'tennis' : 'shuttle', tennis ? 0xe9ff6a : 0xcfd8ff);
    this.marker = new LandingMarker(theme.ringPlayer);
    this.stage.world.add(this.ball.object, this.sparks.object, this.marker.object);
  }

  resize(width: number, height: number): void {
    this.stage.resize(width, height);
  }

  render(frame: RallyFrame, dt: number, time: number): void {
    const { near, far } = { near: frame.players.player, far: frame.players.opponent };
    this.near.apply({ ...near, facing: 1, crouch: frame.live ? 0.6 : 0.32, ball: frame.ball }, dt, time);
    this.far.apply({ ...far, facing: -1, crouch: frame.live ? 0.6 : 0.32, ball: frame.ball }, dt, time);

    if (frame.phase !== this.lastPhase && frame.phase === 'serve') this.ball.clearTrail();
    if (frame.phase !== this.lastPhase && (frame.phase === 'point' || frame.phase === 'matchover')) {
      cheerCrowd(frame.phase === 'matchover' ? 1.2 : 0.8);
    }
    this.lastPhase = frame.phase;
    this.ball.update(frame.ball, 0, frame.live, frame.heat);
    for (const impact of frame.impacts) {
      // A small, quick puff at the racket face — enough to feel the contact without fireworks.
      this.sparks.burst(impact.x, impact.y, impact.z, impact.color, Math.round(6 + impact.power * 12), 1.2 + impact.power * 2.2);
    }
    frame.impacts.length = 0;
    if (frame.kick > 0) {
      this.stage.kick(frame.kick);
      frame.kick = 0;
    }
    this.sparks.update(dt);
    this.marker.update(frame.landing, 0, dt, time);

    // Broadcast camera behind Player 1. Versus pulls back and up so both players read clearly.
    const tennis = this.spec.id === 'tennis';
    const versus = this.mode === 'versus';
    // Solo tennis: a longer lens from further back, aimed just short of the net, keeps the whole
    // near player in frame while making the far half (opponent and incoming ball) noticeably larger.
    const soloTennis = tennis && !versus;
    const back = tennis ? (versus ? 9.5 : 8.0) : versus ? 6.2 : 5.0;
    const height = tennis ? (versus ? 8.4 : 5.4) : versus ? 6.2 : 4.4;
    const followX = near.x * 0.45 + frame.ball.x * 0.15;
    const baseZ = Math.min(near.z, this.spec.depthBand.home + 1.5);
    const lookZ = soloTennis ? this.spec.court.netZ - 1.4 : this.spec.court.netZ + (tennis ? 3.5 : 1.8);
    const lookY = soloTennis ? 0 : tennis ? 0.6 : 1.4;
    this.stage.follow(
      { x: followX, y: height, z: baseZ - back },
      { x: frame.ball.x * 0.25 + near.x * 0.2, y: lookY, z: lookZ },
      dt,
    );
    this.stage.render();
  }

  dispose(): void {
    this.stage.dispose();
  }

  /* ------------------------------------------------------------- venues */

  private buildBadminton(): void {
    const { court } = this.spec;
    const world = this.stage.world;
    const scene = this.stage.scene;
    scene.fog = new THREE.Fog(0x0a0f1e, 26, 60);

    // Sprung wooden floor around a green court mat.
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 46),
      new THREE.MeshStandardMaterial({
        map: woodFloorTexture(7),
        roughness: 0.55,
        roughnessMap: roughnessNoise(10),
        metalness: 0.0,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.002, court.length / 2);
    floor.receiveShadow = true;
    world.add(floor);

    const mat = new THREE.Mesh(
      new THREE.PlaneGeometry(court.halfWidth * 2 + 2.6, court.length + 3),
      new THREE.MeshStandardMaterial({ map: courtMatTexture([28, 104, 76], 5), roughness: 0.82, roughnessMap: roughnessNoise(12, 61) }),
    );
    mat.rotation.x = -Math.PI / 2;
    mat.position.set(0, 0.001, court.length / 2);
    mat.receiveShadow = true;
    world.add(mat);

    const white = new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.5 });
    const y = 0.004;
    const doubles = 3.05;
    for (const x of [-doubles, -court.halfWidth, court.halfWidth, doubles]) paintLine(world, x, 0, x, court.length, 0.04, y, white);
    for (const z of [0, court.length, 0.76, court.length - 0.76, court.netZ - 1.98, court.netZ + 1.98]) {
      paintLine(world, -doubles, z, doubles, z, 0.04, y, white);
    }
    paintLine(world, 0, 0, 0, court.netZ - 1.98, 0.04, y, white);
    paintLine(world, 0, court.netZ + 1.98, 0, court.length, 0.04, y, white);

    this.buildNet(doubles + 0.1, court.netTop, court.netZ, 0.03, 0xf4f4f4, 0x111111);

    // Stands down both sides, ad boards, roof light rigs.
    for (const side of [-1, 1]) {
      const stand = createStand({ length: 30, rows: 9, seatColor: 0x2a2f6b, crowdColors: BADMINTON_FANS });
      stand.position.set(side * 9.5, 0, court.length / 2);
      stand.rotation.y = side * (Math.PI / 2);
      world.add(stand);
      const boards = createAdBoards(26, 0.8, '#8d7bff');
      boards.position.set(side * 6.2, 0, court.length / 2);
      boards.rotation.y = Math.PI / 2;
      world.add(boards);
    }
    const endStand = createStand({ length: 22, rows: 10, seatColor: 0x2a2f6b, crowdColors: BADMINTON_FANS });
    endStand.position.set(0, 0, court.length + 7);
    endStand.rotation.y = 0;
    world.add(endStand);
    const endBoards = createAdBoards(14, 0.8, '#8d7bff');
    endBoards.position.set(0, 0, court.length + 3.4);
    world.add(endBoards);

    world.add(createRoof({ width: 26, length: 34, height: 11, centerZ: court.length / 2 }));

    scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x2a1e10, 0.45));
    const key = new THREE.DirectionalLight(0xfff8f0, 1.8);
    key.position.set(4, 14, 3);
    key.target.position.set(0, 0, court.length / 2);
    this.configureShadow(key, 12, court.length / 2);
    scene.add(key, key.target);
    for (const z of [2, court.length - 2]) {
      const spot = new THREE.SpotLight(0xfff2dd, 26, 30, 0.6, 0.8, 1.4);
      spot.position.set(0, 10, z);
      spot.target.position.set(0, 0, z);
      scene.add(spot, spot.target);
    }
    scene.add(createSky(0x05070f, 0x121a33, 0x05070f));
  }

  private buildTennis(): void {
    const { court } = this.spec;
    const world = this.stage.world;
    const scene = this.stage.scene;
    scene.fog = new THREE.Fog(0xa9cdee, 70, 160);

    // Mown grass stripes running across the court, with blade noise and baseline wear.
    const grassMap = grassTexture([70, 140, 62], { wear: 1.2 });
    grassMap.repeat.set(1, 60 / 3.2 / 2);
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 60),
      new THREE.MeshStandardMaterial({ map: grassMap, roughness: 1 }),
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, 0, court.length / 2);
    grass.receiveShadow = true;
    world.add(grass);

    // Worn baseline patches for realism.
    const worn = new THREE.MeshStandardMaterial({ color: 0x9a8656, roughness: 1, transparent: true, opacity: 0.45, depthWrite: false });
    for (const z of [-0.6, court.length + 0.6]) {
      const patch = new THREE.Mesh(new THREE.CircleGeometry(1.8, 24), worn);
      patch.rotation.x = -Math.PI / 2;
      patch.scale.set(1.6, 0.7, 1);
      patch.position.set(0, 0.002, z);
      world.add(patch);
    }

    const white = new THREE.MeshStandardMaterial({ color: 0xfafaf5, roughness: 0.6 });
    const y = 0.005;
    const doubles = 5.485;
    for (const x of [-doubles, -court.halfWidth, court.halfWidth, doubles]) paintLine(world, x, 0, x, court.length, 0.05, y, white);
    for (const z of [0, court.length]) paintLine(world, -doubles, z, doubles, z, 0.1, y, white);
    for (const z of [court.netZ - court.serviceLine, court.netZ + court.serviceLine]) {
      paintLine(world, -court.halfWidth, z, court.halfWidth, z, 0.05, y, white);
    }
    paintLine(world, 0, court.netZ - court.serviceLine, 0, court.netZ + court.serviceLine, 0.05, y, white);
    paintLine(world, 0, 0, 0, 0.15, 0.05, y, white);
    paintLine(world, 0, court.length - 0.15, 0, court.length, 0.05, y, white);

    this.buildNet(doubles + 0.9, court.netTop, court.netZ, 0.05, 0x1b1b1b, 0xffffff);

    // Dark green surrounds, stands, and an umpire chair.
    const wallMat = standard(0x1e4a2c, 0.85);
    for (const z of [-11, court.length + 7.5]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(30, 2.2, 0.3), wallMat);
      wall.position.set(0, 1.1, z);
      world.add(wall);
    }
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.2, 42), wallMat);
      wall.position.set(side * 10.5, 0.6, court.length / 2);
      world.add(wall);
      const stand = createStand({ length: 40, rows: 14, seatColor: 0x1d5a34, crowdColors: TENNIS_FANS, rowRise: 0.55 });
      stand.position.set(side * 12, 0, court.length / 2 + 2);
      stand.rotation.y = side * (Math.PI / 2);
      world.add(stand);
    }
    for (const z of [-13, court.length + 9]) {
      const stand = createStand({ length: 32, rows: 14, seatColor: 0x1d5a34, crowdColors: TENNIS_FANS, rowRise: 0.55 });
      stand.position.set(0, 2.2, z);
      stand.rotation.y = z < 0 ? Math.PI : 0;
      world.add(stand);
    }
    const boards = createAdBoards(22, 1.0, '#c6f54e');
    boards.position.set(0, 0, court.length + 7.3);
    world.add(boards);

    const chair = new THREE.Group();
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.4, 0.9), standard(0x214d33, 0.6));
    legs.position.y = 1.2;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 1.1), standard(0x2a5d3e, 0.6));
    seat.position.y = 2.8;
    chair.add(legs, seat);
    chair.position.set(doubles + 1.6, 0, court.netZ);
    world.add(chair);

    for (const [x, z] of [
      [-16, -6],
      [16, -6],
      [-16, court.length + 6],
      [16, court.length + 6],
    ] as const) {
      const light = createFloodlight(22);
      light.position.set(x, 0, z);
      light.lookAt(0, 0, court.length / 2);
      world.add(light);
    }

    scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x2c4a1e, 0.8));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    sun.position.set(-14, 22, -6);
    sun.target.position.set(0, 0, court.length / 2);
    this.configureShadow(sun, 20, court.length / 2);
    scene.add(sun, sun.target);
    scene.add(createSky(0x3d7cc9, 0xcfe3f5, 0x8fb37a));
  }

  private buildNet(halfSpan: number, height: number, z: number, tape: number, netColor: number, tapeColor: number): void {
    const world = this.stage.world;
    const mesh = canvasTexture(256, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(20,20,20,0.85)';
      ctx.lineWidth = 2;
      for (let x = 0; x <= w; x += 8) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y += 8) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    });
    mesh.wrapS = THREE.RepeatWrapping;
    mesh.repeat.set(halfSpan * 2, 1);
    const depth = this.spec.id === 'tennis' ? height : 0.76;
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(halfSpan * 2, depth),
      new THREE.MeshStandardMaterial({ color: netColor, map: mesh, transparent: true, alphaTest: 0.1, side: THREE.DoubleSide }),
    );
    net.position.set(0, height - depth / 2, z);
    net.castShadow = true;
    world.add(net);
    const band = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2, tape, 0.02), standard(tapeColor, 0.5));
    band.position.set(0, height - tape / 2, z);
    world.add(band);
    const postMaterial = standard(0x2b2f36, 0.4, 0.6);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, height + 0.05, 10), postMaterial);
      post.position.set(side * halfSpan, (height + 0.05) / 2, z);
      post.castShadow = true;
      world.add(post);
    }
  }

  private configureShadow(light: THREE.DirectionalLight, extent: number, centerZ: number): void {
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.camera.left = -extent;
    light.shadow.camera.right = extent;
    light.shadow.camera.top = extent + centerZ * 0.2;
    light.shadow.camera.bottom = -extent - centerZ * 0.2;
    light.shadow.camera.near = 1;
    light.shadow.camera.far = 80;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.02;
  }
}
