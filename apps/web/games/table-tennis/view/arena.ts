import * as THREE from 'three';
import { canvasTexture, createStand, standard } from '../../engine/three/stage';
import { roughnessNoise } from '../../engine/three/textures';
import { TABLE } from '../TableTennisPhysics';

/** Neon palette for the arena (glows through the bloom pass). */
const NEON = { blue: 0x3aa0ff, violet: 0x9b5cff, pink: 0xff4fd8, amber: 0xffa24a, warm: 0xffe2b8 };
const FANS = [0x9b5cff, 0x3aa0ff, 0xf4f1ea];

function neon(color: number, intensity = 4): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });
}

/**
 * Night-session showcase arena: glossy dark floor, curved neon light arcs overhead, giant wall
 * screens, glowing MotionPlay signage, light pillars, planters and benches, and balcony crowds
 * holding up phone lights. Everything is procedural (no downloads) and reads through the bloom pass.
 */
export function createArena(): THREE.Group {
  const root = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x2a2d38, roughness: 0.35, metalness: 0.7 });
  const blue = new THREE.MeshPhysicalMaterial({
    color: 0x1c4a8c,
    roughness: 0.72,
    metalness: 0,
    clearcoat: 0.1,
    clearcoatRoughness: 0.35,
  });
  const white = new THREE.MeshStandardMaterial({ color: 0xf7fbff, roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.05 });

  // Polished dark floor: low roughness so neon and lamps streak across it.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 34),
    new THREE.MeshStandardMaterial({ color: 0x0b0c1a, roughness: 0.32, metalness: 0.5, roughnessMap: roughnessNoise(10, 95) }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 3);
  floor.receiveShadow = true;
  root.add(floor);
  // Court zone: a slightly lighter matte rectangle under the table, outlined in light.
  const court = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 12),
    new THREE.MeshStandardMaterial({ color: 0x121530, roughness: 0.6, metalness: 0.2 }),
  );
  court.rotation.x = -Math.PI / 2;
  court.position.set(0, 0.002, 0.6);
  court.receiveShadow = true;
  root.add(court);
  for (const x of [-3.5, 3.5]) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.01, 12), neon(NEON.warm, 1.4));
    line.position.set(x, 0.005, 0.6);
    root.add(line);
  }

  root.add(walls());
  root.add(ceilingArcs());
  root.add(screens());
  root.add(signs());
  root.add(props());
  root.add(balconies());
  root.add(table(blue, white, metal));
  root.add(lights());
  return root;
}

function walls(): THREE.Group {
  const group = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x0f1024, roughness: 0.75, metalness: 0.2 });
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x181a36, roughness: 0.5, metalness: 0.4 });
  // Back wall and side walls.
  const back = new THREE.Mesh(new THREE.PlaneGeometry(22, 10), wallMat);
  back.position.set(0, 5, 10.5);
  back.rotation.y = Math.PI;
  group.add(back);
  for (const side of [-1, 1]) {
    // Lower wall only: the balcony crowd sits above it.
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(26, 2.5), wallMat);
    wall.position.set(side * 8, 1.25, 1);
    wall.rotation.y = -side * (Math.PI / 2);
    group.add(wall);
    // Vertical wall panels with seams.
    for (let i = 0; i < 6; i += 1) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.2, 1.9), panelMat);
      panel.position.set(side * 7.93, 1.2, -3 + i * 2.2);
      group.add(panel);
    }
    // Neon strip along the balcony edge and at skirting height.
    const balcony = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 22), neon(NEON.violet, 4.5));
    balcony.position.set(side * 7.2, 2.55, 1);
    group.add(balcony);
    const skirting = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 20), neon(NEON.amber, 2.6));
    skirting.position.set(side * 6.4, 0.32, 1);
    group.add(skirting);
  }
  // Back wall neon frame under the screens.
  const frame = new THREE.Mesh(new THREE.BoxGeometry(14, 0.06, 0.06), neon(NEON.blue, 4));
  frame.position.set(0, 1.25, 10.3);
  group.add(frame);
  return group;
}

/** Curved light arcs sweeping across the ceiling (blue / pink / amber). */
function ceilingArcs(): THREE.Group {
  const group = new THREE.Group();
  const specs: Array<[number, number, number, number]> = [
    // z, radius, centreY, colour
    [3.0, 8.2, -3.4, NEON.blue],
    [6.0, 8.6, -3.6, NEON.pink],
    [9.0, 9.0, -3.8, NEON.blue],
    [4.5, 8.4, -3.9, NEON.amber],
  ];
  for (const [z, r, y, color] of specs) {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(r, 0.045, 8, 96, Math.PI), neon(color, 5));
    arc.position.set(0, y, z);
    group.add(arc);
  }
  // Dark ceiling shell so the arcs have something to sit against.
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(9.4, 9.4, 18, 48, 1, true, -Math.PI / 2, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x090a18, roughness: 0.9, side: THREE.BackSide }),
  );
  shell.rotation.z = Math.PI / 2;
  shell.rotation.y = Math.PI / 2;
  shell.position.set(0, -3.4, 3);
  group.add(shell);
  return group;
}

/** Giant back-wall screens showing glowing player silhouettes. */
function screens(): THREE.Group {
  const group = new THREE.Group();
  for (const [x, flip] of [
    [-3.2, false],
    [3.2, true],
  ] as const) {
    const texture = canvasTexture(1024, 640, (ctx, w, h) => drawSilhouetteScreen(ctx, w, h, flip));
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 3.5),
      new THREE.MeshStandardMaterial({ map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.9, roughness: 0.3 }),
    );
    screen.position.set(x, 3.2, 10.35);
    screen.rotation.y = Math.PI;
    screen.scale.x = -1; // un-mirror (world is mirrored on X)
    group.add(screen);
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(5.8, 3.7, 0.08), standard(0x050508, 0.4, 0.6));
    bezel.position.set(x, 3.2, 10.42);
    group.add(bezel);
  }
  return group;
}

function drawSilhouetteScreen(ctx: CanvasRenderingContext2D, w: number, h: number, flip: boolean): void {
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#1a1150');
  bg.addColorStop(0.5, '#2a1a6e');
  bg.addColorStop(1, '#120c3a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  // Scan lines.
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
  ctx.save();
  if (flip) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.translate(w * 0.5, h * 0.56);
  ctx.strokeStyle = 'rgba(150,120,255,0.85)';
  ctx.fillStyle = 'rgba(150,120,255,0.85)';
  ctx.shadowColor = '#8f6bff';
  ctx.shadowBlur = 40;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Athlete mid-forehand: head, torso, arms, racket, legs.
  ctx.beginPath();
  ctx.arc(-20, -200, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 84;
  ctx.beginPath();
  ctx.moveTo(-15, -140);
  ctx.lineTo(10, -20);
  ctx.stroke();
  ctx.lineWidth = 36;
  ctx.beginPath();
  ctx.moveTo(-10, -125);
  ctx.lineTo(90, -110);
  ctx.lineTo(170, -150);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-25, -120);
  ctx.lineTo(-110, -80);
  ctx.lineTo(-150, -120);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(205, -170, 34, 44, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 46;
  ctx.beginPath();
  ctx.moveTo(10, -20);
  ctx.lineTo(-70, 70);
  ctx.lineTo(-90, 180);
  ctx.moveTo(10, -20);
  ctx.lineTo(90, 80);
  ctx.lineTo(150, 170);
  ctx.stroke();
  ctx.restore();
  // Vignette.
  const v = ctx.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.7);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
}

/** Glowing "MotionPlay" neon signs on the side walls. */
function signs(): THREE.Group {
  const group = new THREE.Group();
  const texture = canvasTexture(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#0b0a20';
    ctx.fillRect(0, 0, w, h);
    ctx.font = 'italic 800 150px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#9b7bff';
    ctx.shadowBlur = 36;
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#b9a6ff');
    g.addColorStop(1, '#8fc3ff');
    ctx.fillStyle = g;
    ctx.fillText('MotionPlay', w / 2, h / 2 + 6);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText('MotionPlay', w / 2, h / 2 + 6);
  });
  for (const side of [-1, 1]) {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 1.1),
      new THREE.MeshStandardMaterial({ map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 1.3, roughness: 0.4 }),
    );
    sign.position.set(side * 7.9, 1.75, 4.2);
    sign.rotation.y = -side * (Math.PI / 2);
    sign.scale.x = -1;
    group.add(sign);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 4.6), neon(NEON.violet, 4));
    glow.position.set(side * 7.85, 1.15, 4.2);
    group.add(glow);
  }
  return group;
}

/** Light pillars, planters and benches along the sides. */
function props(): THREE.Group {
  const group = new THREE.Group();
  const wood = standard(0x6b4a2e, 0.6);
  const dark = standard(0x15161c, 0.5, 0.4);
  const leaf = new THREE.MeshStandardMaterial({ color: 0x2f6b3a, roughness: 0.65, side: THREE.DoubleSide });
  const leafGeo = new THREE.PlaneGeometry(0.16, 0.9);
  leafGeo.translate(0, 0.45, 0);
  for (const side of [-1, 1]) {
    for (const z of [6.2, -0.5]) {
      // Warm light pillar pair.
      for (const dz of [-0.35, 0.35]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 0.08), neon(NEON.warm, 2.2));
        pillar.position.set(side * 6.9, 1.3, z + dz + 1.2);
        group.add(pillar);
      }
      // Planter with a leafy plant.
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.6, 20), dark);
      pot.position.set(side * 6.6, 0.3, z);
      pot.castShadow = true;
      group.add(pot);
      const potRing = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.012, 6, 32), neon(NEON.violet, 3));
      potRing.rotation.x = Math.PI / 2;
      potRing.position.set(side * 6.6, 0.04, z);
      group.add(potRing);
      for (let i = 0; i < 14; i += 1) {
        const blade = new THREE.Mesh(leafGeo, leaf);
        const a = (i / 14) * Math.PI * 2;
        blade.position.set(side * 6.6, 0.58, z);
        blade.rotation.set(0.35 + (i % 3) * 0.18, a, 0);
        blade.scale.setScalar(0.8 + (i % 4) * 0.15);
        group.add(blade);
      }
    }
    // Bench.
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 2.4), wood);
    top.position.set(side * 6.2, 0.46, 2.6);
    group.add(top);
    for (const dz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 0.08), dark);
      leg.position.set(side * 6.2, 0.21, 2.6 + dz);
      group.add(leg);
    }
  }
  return group;
}

/** Upper balconies with spectators holding up phone lights. */
function balconies(): THREE.Group {
  const group = new THREE.Group();
  const lights: THREE.Vector3[] = [];
  for (const side of [-1, 1]) {
    const stand = createStand({ length: 20, rows: 4, seatColor: 0x1b1d3a, crowdColors: FANS, rowRise: 0.42, density: 0.82 });
    stand.position.set(side * 8.6, 2.6, 1);
    stand.rotation.y = side * (Math.PI / 2);
    group.add(stand);
    const balcony = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 22), standard(0x0c0d1c, 0.6, 0.3));
    balcony.position.set(side * 7.9, 2.5, 1);
    group.add(balcony);
    for (let i = 0; i < 34; i += 1) {
      const t = Math.sin(i * 12.9898 + side * 7.1) * 43758.5453;
      const r = t - Math.floor(t);
      lights.push(new THREE.Vector3(side * (8.3 + (i % 4) * 0.8), 3.7 + (i % 4) * 0.42 + r * 0.2, -8 + (i * 0.6 + r * 0.4)));
    }
  }
  const phones = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 6, 4), neon(0xfff4e0, 6), lights.length);
  const m = new THREE.Matrix4();
  lights.forEach((p, i) => phones.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
  phones.instanceMatrix.needsUpdate = true;
  group.add(phones);
  return group;
}

function table(blue: THREE.Material, white: THREE.Material, metal: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(TABLE.width, 0.028, TABLE.length), blue);
  top.position.y = TABLE.surfaceY - 0.014;
  top.castShadow = true;
  top.receiveShadow = true;
  group.add(top);

  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(TABLE.width + 0.04, 0.08, TABLE.length + 0.04),
    new THREE.MeshStandardMaterial({ color: 0x0f1a28, roughness: 0.55, metalness: 0.2 }),
  );
  apron.position.y = TABLE.surfaceY - 0.06;
  apron.castShadow = true;
  group.add(apron);

  const lineY = TABLE.surfaceY + 0.002;
  const side = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.003, TABLE.length - 0.02), white);
  side.position.set(-(TABLE.halfWidth - 0.01), lineY, 0);
  const sideRight = side.clone();
  sideRight.position.x = TABLE.halfWidth - 0.01;
  const end = new THREE.Mesh(new THREE.BoxGeometry(TABLE.width - 0.02, 0.003, 0.018), white);
  end.position.set(0, lineY, -(TABLE.halfLength - 0.01));
  const endFar = end.clone();
  endFar.position.z = TABLE.halfLength - 0.01;
  const center = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.003, TABLE.length - 0.06), white);
  center.position.set(0, lineY, 0);
  group.add(side, sideRight, end, endFar, center);

  const legGeo = new THREE.BoxGeometry(0.05, TABLE.surfaceY - 0.08, 0.05);
  for (const x of [-0.58, 0.58]) {
    for (const z of [-1.12, 1.12]) {
      const leg = new THREE.Mesh(legGeo, metal);
      leg.position.set(x, (TABLE.surfaceY - 0.08) / 2, z);
      leg.castShadow = true;
      group.add(leg);
    }
  }

  const netWidth = TABLE.width + TABLE.netOverhang * 2;
  const net = new THREE.Mesh(new THREE.PlaneGeometry(netWidth, TABLE.netHeight), netMaterial());
  net.position.set(0, TABLE.surfaceY + TABLE.netHeight / 2, 0);
  group.add(net);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(netWidth, 0.01, 0.01), white);
  tape.position.set(0, TABLE.surfaceY + TABLE.netHeight, 0);
  group.add(tape);
  const postGlow = new THREE.MeshStandardMaterial({ color: 0xb98cff, emissive: 0xa46bff, emissiveIntensity: 3.2 });
  for (const x of [-(TABLE.halfWidth + TABLE.netOverhang), TABLE.halfWidth + TABLE.netOverhang]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, TABLE.netHeight + 0.04, 0.05), metal);
    post.position.set(x, TABLE.surfaceY + TABLE.netHeight / 2, 0);
    post.castShadow = true;
    group.add(post);
    // Neon edge strip on each net post, as in competition broadcast sets.
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.008, TABLE.netHeight + 0.02, 0.054), postGlow);
    strip.position.set(x + Math.sign(x) * 0.016, TABLE.surfaceY + TABLE.netHeight / 2, 0);
    group.add(strip);
  }
  // Thin glowing rim under the table edge.
  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(TABLE.width + 0.05, 0.012, TABLE.length + 0.05),
    new THREE.MeshStandardMaterial({ color: 0x6f8dff, emissive: 0x5b7dff, emissiveIntensity: 1.6 }),
  );
  rim.position.y = TABLE.surfaceY - 0.1;
  group.add(rim);
  return group;
}

function netMaterial(): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.MeshStandardMaterial({ color: 0xd5deea, transparent: true, opacity: 0.45, side: THREE.DoubleSide });
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(244, 247, 251, 0.88)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x <= canvas.width; x += 7) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y <= canvas.height; y += 7) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.15,
    side: THREE.DoubleSide,
    roughness: 0.7,
    metalness: 0,
  });
}

function lights(): THREE.Group {
  const group = new THREE.Group();
  group.add(new THREE.AmbientLight(0x6a6ac8, 0.08));
  group.add(new THREE.HemisphereLight(0x8a8cff, 0x1a0f2a, 0.22));
  // Key light over the table (casts the shadows).
  const key = new THREE.DirectionalLight(0xfff6ee, 1.1);
  key.position.set(-1.2, 6, -1.0);
  key.target.position.set(0, 0.76, 0.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { near: 0.5, far: 14, left: -3, right: 3, top: 3, bottom: -3 });
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = 0.02;
  group.add(key, key.target);
  for (const x of [-0.9, 0.9]) {
    const spot = new THREE.SpotLight(0xf3f0ff, 6, 14, 0.5, 0.9, 1.6);
    spot.position.set(x, 6.5, 0.2);
    spot.target.position.set(x * 0.15, 0.76, 0);
    group.add(spot, spot.target);
  }
  // Coloured neon spill on the floor and players.
  const spill: Array<[number, number, number, number, number]> = [
    [-6.5, 1.5, 4, NEON.violet, 3],
    [6.5, 1.5, 4, NEON.violet, 3],
    [-6.5, 1.5, -1, NEON.blue, 2],
    [6.5, 1.5, -1, NEON.blue, 2],
    [0, 2.2, 9.5, NEON.blue, 3],
    [0, 4.5, 6, NEON.pink, 2],
  ];
  for (const [x, y, z, color, intensity] of spill) {
    const light = new THREE.PointLight(color, intensity, 9, 2);
    light.position.set(x, y, z);
    group.add(light);
  }
  // Rim light from behind the opponent.
  const rim = new THREE.DirectionalLight(0xa58bff, 0.45);
  rim.position.set(0, 3, 8);
  rim.target.position.set(0, 1, 1.5);
  group.add(rim, rim.target);
  return group;
}
