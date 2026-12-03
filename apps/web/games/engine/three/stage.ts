import * as THREE from 'three';
import { PostFX, type PostOptions } from './post';

/**
 * Shared crowd animation uniforms. Every stand's shader reads these, so one update per frame
 * animates thousands of spectators; `cheerCrowd()` makes the whole venue jump on a big moment.
 */
export const crowdUniforms = { uTime: { value: 0 }, uExcite: { value: 0 } };
let crowdExcite = 0;
export function cheerCrowd(amount = 1): void {
  crowdExcite = Math.min(1.2, crowdExcite + amount);
}
export function tickCrowd(dt: number): void {
  crowdUniforms.uTime.value = (crowdUniforms.uTime.value + dt) % 1000;
  crowdExcite = Math.max(0, crowdExcite - dt * 0.45);
  crowdUniforms.uExcite.value = Math.min(1, crowdExcite);
}

/**
 * Shared Three.js stage for every MotionPlay venue.
 *
 * Coordinate convention (all games): physics +X is the near player's right, +Z runs from the
 * near player toward the far player, +Y is up. A camera behind the near player looks down +Z,
 * and in Three.js that makes screen-right equal to world −X. To keep physics coordinates
 * untouched, all venue content lives in `world`, which is mirrored on X. Without this the
 * racket appears on the opposite side of the screen from where the physics says it is.
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly world = new THREE.Group();
  readonly camera: THREE.PerspectiveCamera;
  readonly reduceMotion: boolean;
  private disposed = false;
  private environment: THREE.Texture | null = null;
  private shake = 0;
  private readonly camPos = new THREE.Vector3();
  private readonly camLook = new THREE.Vector3();
  private readonly camPosSmooth = new THREE.Vector3();
  private readonly camLookSmooth = new THREE.Vector3();
  private primed = false;
  private readonly post: PostFX;
  private lastRender = 0;

  constructor(
    parent: HTMLElement,
    options: { fov?: number; label: string; background: number; exposure?: number; post?: PostOptions },
  ) {
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = options.exposure ?? 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(options.background);
    this.renderer.domElement.className = 'block h-full w-full';
    this.renderer.domElement.setAttribute('role', 'img');
    this.renderer.domElement.setAttribute('aria-label', options.label);
    parent.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(options.fov ?? 50, 1, 0.05, 400);
    this.scene.background = new THREE.Color(options.background);
    this.world.scale.x = -1;
    this.scene.add(this.world);
    this.scene.add(this.camera);
    this.post = new PostFX(this.renderer, this.scene, this.camera, options.post);
    this.resize(parent.clientWidth, parent.clientHeight);
    void this.loadEnvironment();
  }

  /** Physics → scene coordinates (accounts for the mirrored world). */
  toScene(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-x, y, z);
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

  /** Smoothly follow a camera target given in physics coordinates. */
  follow(position: { x: number; y: number; z: number }, look: { x: number; y: number; z: number }, dt: number, stiffness = 4.5): void {
    this.toScene(position.x, position.y, position.z, this.camPos);
    this.toScene(look.x, look.y, look.z, this.camLook);
    if (!this.primed) {
      this.camPosSmooth.copy(this.camPos);
      this.camLookSmooth.copy(this.camLook);
      this.primed = true;
    }
    const blend = 1 - Math.exp(-stiffness * Math.max(0, dt));
    this.camPosSmooth.lerp(this.camPos, blend);
    this.camLookSmooth.lerp(this.camLook, blend);
    this.camera.position.copy(this.camPosSmooth);
    if (this.shake > 0 && !this.reduceMotion) {
      const s = this.shake * 0.06;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }
    this.shake = Math.max(0, this.shake - dt * 3.5);
    this.camera.lookAt(this.camLookSmooth);
  }

  kick(amount: number): void {
    this.shake = Math.min(1, this.shake + amount);
  }

  render(): void {
    if (this.disposed) return;
    const now = performance.now();
    const dt = this.lastRender ? Math.min(0.1, (now - this.lastRender) / 1000) : 1 / 60;
    this.lastRender = now;
    tickCrowd(dt);
    this.post.render(dt);
  }

  dispose(): void {
    this.disposed = true;
    this.post.dispose();
    disposeTree(this.scene);
    this.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private async loadEnvironment(): Promise<void> {
    try {
      const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
      if (this.disposed) return;
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const target = pmrem.fromScene(new RoomEnvironment(), 0.04);
      pmrem.dispose();
      if (this.disposed) {
        target.texture.dispose();
        return;
      }
      this.environment = target.texture;
      this.scene.environment = target.texture;
      this.scene.environmentIntensity = 0.55;
    } catch {
      this.environment = null;
    }
  }
}

export function disposeTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((child) => {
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
}

export function standard(color: number, roughness = 0.6, metalness = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

/** Vertical gradient sky dome. */
export function createSky(top: number, horizon: number, bottom = horizon, radius = 180): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(top) },
      horizon: { value: new THREE.Color(horizon) },
      bottom: { value: new THREE.Color(bottom) },
    },
    vertexShader: `varying vec3 vPos; void main(){ vPos = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; varying vec3 vPos;
      void main(){ float h = vPos.y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.55)) : mix(horizon, bottom, pow(-h, 0.5)); gl_FragColor = vec4(c, 1.0); }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), material);
  sky.frustumCulled = false;
  return sky;
}

/** Text/graphic texture drawn on a canvas — used for ad boards, court logos and score panels. */
export function canvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Flat painted line on a surface (court markings). Coordinates in physics space; parent is `world`. */
export function paintLine(
  parent: THREE.Object3D,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  width: number,
  y: number,
  material: THREE.Material,
): void {
  const length = Math.hypot(x2 - x1, z2 - z1);
  const line = new THREE.Mesh(new THREE.PlaneGeometry(width, length), material);
  line.rotation.x = -Math.PI / 2;
  line.rotation.z = -Math.atan2(x2 - x1, z2 - z1);
  line.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
  line.receiveShadow = true;
  parent.add(line);
}

/** Muted, realistic spectator clothing — saturated toy colours were the biggest "fake" tell. */
export const CROWD_CLOTHES = [
  0x2b3442, 0x1c1f26, 0xd9d6cf, 0x56657c, 0x7c2e35, 0x3f5d47, 0xb59c72, 0x46536b, 0xb9bec6, 0x242a35, 0x8a8f99, 0x5b4636,
];
const SKIN_TONES = [0xf1c7a5, 0xe0ac86, 0xc98e66, 0xa86f4b, 0x7f4f33, 0x5a3825];
const HAIR_TONES = [0x16100c, 0x2a1b12, 0x3d2a1b, 0x6b4a2c, 0x8f8a84, 0x1d1d1f];

/** Adds the gentle idle sway + cheer bounce to an instanced crowd material. */
function animateCrowd(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = crowdUniforms.uTime;
    shader.uniforms.uExcite = crowdUniforms.uExcite;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uExcite;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float seed = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3 + instanceMatrix[3].y * 0.9;
          float idle = sin(uTime * (1.1 + fract(seed) * 0.9) + seed * 6.2831) * 0.012;
          float jump = uExcite * max(0.0, sin(uTime * (8.0 + fract(seed * 3.1) * 3.0) + seed * 4.0)) * 0.16 * step(0.25, fract(seed * 7.7));
          transformed.y += idle + jump;
          transformed.x += sin(uTime * 0.7 + seed) * 0.01;
        #endif`,
      );
  };
}

/**
 * Tiered stands full of spectators (instanced, so thousands cost a few draw calls).
 * People have torso, shoulders, head and hair, in muted clothing with varied skin tones,
 * sit slightly in shadow like a real arena, sway, and jump when `cheerCrowd()` fires.
 */
export function createStand(options: {
  length: number;
  rows: number;
  rowDepth?: number;
  rowRise?: number;
  seatColor: number;
  /** Optional home-colour accents mixed into the crowd (scarves/shirts). */
  crowdColors?: number[];
  density?: number;
}): THREE.Group {
  const group = new THREE.Group();
  const rowDepth = options.rowDepth ?? 0.9;
  const rowRise = options.rowRise ?? 0.45;
  const concrete = standard(0x2c3038, 0.92);
  const seat = standard(options.seatColor, 0.65);
  const rail = standard(0x9aa3ad, 0.35, 0.7);
  for (let r = 0; r < options.rows; r += 1) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(options.length, rowRise * (r + 1), rowDepth), concrete);
    step.position.set(0, (rowRise * (r + 1)) / 2, r * rowDepth);
    step.receiveShadow = true;
    group.add(step);
    const seats = new THREE.Mesh(new THREE.BoxGeometry(options.length, 0.1, rowDepth * 0.42), seat);
    seats.position.set(0, rowRise * (r + 1) + 0.05, r * rowDepth - rowDepth * 0.12);
    group.add(seats);
    const back = new THREE.Mesh(new THREE.BoxGeometry(options.length, 0.38, 0.05), seat);
    back.position.set(0, rowRise * (r + 1) + 0.25, r * rowDepth + rowDepth * 0.12);
    group.add(back);
  }
  const front = new THREE.Mesh(new THREE.BoxGeometry(options.length, 0.05, 0.05), rail);
  front.position.set(0, rowRise + 1.0, -rowDepth * 0.45);
  group.add(front);

  const spacing = 0.58;
  const perRow = Math.floor(options.length / spacing);
  const total = perRow * options.rows;
  const density = options.density ?? 0.88;

  const torsoGeo = new THREE.CapsuleGeometry(0.17, 0.3, 4, 10);
  torsoGeo.scale(1.25, 1, 0.75);
  const shoulderGeo = new THREE.CapsuleGeometry(0.075, 0.3, 3, 8);
  shoulderGeo.rotateZ(Math.PI / 2);
  const headGeo = new THREE.SphereGeometry(0.105, 12, 10);
  headGeo.scale(0.92, 1.08, 1);
  const hairGeo = new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);

  const clothesMat = new THREE.MeshStandardMaterial({ roughness: 0.92, color: 0xffffff });
  const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.65, color: 0xffffff });
  const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.85, color: 0xffffff });
  for (const m of [clothesMat, skinMat, hairMat]) animateCrowd(m);

  const torso = new THREE.InstancedMesh(torsoGeo, clothesMat, total);
  const shoulders = new THREE.InstancedMesh(shoulderGeo, clothesMat, total);
  const head = new THREE.InstancedMesh(headGeo, skinMat, total);
  const hair = new THREE.InstancedMesh(hairGeo, hairMat, total);

  const accents = options.crowdColors ?? [];
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const color = new THREE.Color();
  const yAxis = new THREE.Vector3(0, 1, 0);
  let index = 0;
  for (let r = 0; r < options.rows; r += 1) {
    for (let i = 0; i < perRow; i += 1) {
      const seed = r * 131 + i * 17;
      const seated = pseudo(seed) < density;
      const x = -options.length / 2 + spacing / 2 + i * spacing + (pseudo(i * 7 + r) - 0.5) * 0.14;
      const baseY = rowRise * (r + 1) + 0.38;
      const z = r * rowDepth - rowDepth * 0.08;
      const size = 0.9 + pseudo(seed + 5) * 0.22;
      const lean = (pseudo(seed + 9) - 0.5) * 0.35;
      quat.setFromAxisAngle(yAxis, lean);
      scale.setScalar(seated ? size : 0.0001);
      const y = seated ? baseY : -50;
      pos.set(x, y, z);
      torso.setMatrixAt(index, matrix.compose(pos, quat, scale));
      pos.set(x, y + 0.2 * size, z);
      shoulders.setMatrixAt(index, matrix.compose(pos, quat, scale));
      pos.set(x, y + 0.42 * size, z);
      head.setMatrixAt(index, matrix.compose(pos, quat, scale));
      const bald = pseudo(seed + 13) < 0.08;
      pos.set(x, y + 0.445 * size, z + 0.012);
      hair.setMatrixAt(index, matrix.compose(pos, quat, bald ? scale.clone().setScalar(0.0001) : scale));

      const useAccent = accents.length > 0 && pseudo(seed + 3) < 0.18;
      const hex = useAccent
        ? accents[Math.floor(pseudo(seed + 4) * accents.length)]!
        : CROWD_CLOTHES[Math.floor(pseudo(seed + 1) * CROWD_CLOTHES.length)]!;
      // Back rows sit further from the lights.
      const shade = 0.62 - (r / Math.max(1, options.rows)) * 0.18 + pseudo(seed + 6) * 0.12;
      color.setHex(hex).multiplyScalar(shade);
      torso.setColorAt(index, color);
      shoulders.setColorAt(index, color);
      color.setHex(SKIN_TONES[Math.floor(pseudo(seed + 7) * SKIN_TONES.length)]!).multiplyScalar(shade + 0.1);
      head.setColorAt(index, color);
      color.setHex(HAIR_TONES[Math.floor(pseudo(seed + 8) * HAIR_TONES.length)]!);
      hair.setColorAt(index, color);
      index += 1;
    }
  }
  for (const mesh of [torso, shoulders, head, hair]) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}

/**
 * Indoor arena roof: dark ceiling, steel trusses and rows of LED light banks, so indoor venues
 * have a real building over them instead of a black void.
 */
export function createRoof(options: { width: number; length: number; height: number; centerZ: number }): THREE.Group {
  const group = new THREE.Group();
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(options.width, options.length),
    new THREE.MeshStandardMaterial({ color: 0x14171e, roughness: 0.95 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, options.height + 1.2, options.centerZ);
  group.add(ceiling);
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a404b, roughness: 0.5, metalness: 0.6 });
  const trusses = Math.round(options.length / 4);
  const chordGeo = new THREE.BoxGeometry(options.width, 0.12, 0.12);
  const webGeo = new THREE.BoxGeometry(0.06, 1.0, 0.06);
  for (let i = 0; i <= trusses; i += 1) {
    const z = options.centerZ - options.length / 2 + (i * options.length) / trusses;
    for (const y of [options.height, options.height + 1]) {
      const chord = new THREE.Mesh(chordGeo, steel);
      chord.position.set(0, y, z);
      group.add(chord);
    }
    const webs = Math.round(options.width / 1.2);
    for (let w = 0; w <= webs; w += 1) {
      const web = new THREE.Mesh(webGeo, steel);
      web.position.set(-options.width / 2 + (w * options.width) / webs, options.height + 0.5, z);
      web.rotation.z = w % 2 ? 0.6 : -0.6;
      group.add(web);
    }
  }
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf2f5ff, emissiveIntensity: 3.2 });
  const housing = standard(0x22262e, 0.6, 0.4);
  for (let i = 0; i < trusses; i += 1) {
    const z = options.centerZ - options.length / 2 + ((i + 0.5) * options.length) / trusses;
    for (const x of [-options.width * 0.18, 0, options.width * 0.18]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 0.7), housing);
      box.position.set(x, options.height - 0.1, z);
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.55), lampMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(x, options.height - 0.2, z);
      group.add(box, lamp);
    }
  }
  return group;
}

/** Floodlight pylon with an emissive lamp bank. */
export function createFloodlight(height: number, color = 0xfff4dd): THREE.Group {
  const group = new THREE.Group();
  const metal = standard(0x9aa3ad, 0.4, 0.7);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, height, 10), metal);
  pole.position.y = height / 2;
  pole.castShadow = true;
  group.add(pole);
  const bank = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 1.8, 0.3),
    new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.6, metalness: 0.4 }),
  );
  bank.position.set(0, height + 0.6, 0);
  group.add(bank);
  const lampMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.4 });
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 5; c += 1) {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.22, 12), lampMat);
      lamp.position.set(-1.2 + c * 0.6, height + 0.05 + r * 0.55, 0.16);
      group.add(lamp);
    }
  }
  return group;
}

/** Row of LED advertising boards with our own branding. */
export function createAdBoards(length: number, height: number, accent: string): THREE.Mesh {
  const texture = canvasTexture(2048, 128, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, w, 0);
    gradient.addColorStop(0, '#0b1020');
    gradient.addColorStop(0.5, '#121a33');
    gradient.addColorStop(1, '#0b1020');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    ctx.font = 'bold 72px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const words = ['MOTIONPLAY', 'PHONE = CONTROLLER', 'MOTIONPLAY', 'SWING TO PLAY'];
    let x = 40;
    for (let i = 0; i < 8; i += 1) {
      const word = words[i % words.length]!;
      ctx.fillStyle = i % 2 === 0 ? accent : '#f4f1ea';
      ctx.fillText(word, x, h / 2);
      x += ctx.measureText(word).width + 90;
    }
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.set(Math.max(1, length / 24), 1);
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    emissive: 0xffffff,
    emissiveMap: texture,
    emissiveIntensity: 0.55,
    roughness: 0.4,
  });
  const board = new THREE.Mesh(new THREE.BoxGeometry(length, height, 0.12), material);
  board.position.y = height / 2;
  // Every venue lives in the mirrored world; un-mirror so the branding reads correctly.
  board.scale.x = -1;
  return board;
}

function pseudo(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}
