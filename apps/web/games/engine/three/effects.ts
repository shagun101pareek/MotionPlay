import * as THREE from 'three';
import { canvasTexture, standard } from './stage';

let dot: THREE.Texture | null = null;
/** Soft round particle sprite (points are square without one). */
function dotTexture(): THREE.Texture {
  if (dot) return dot;
  dot = canvasTexture(64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  return dot;
}

export type BallStyle = 'tennis' | 'cricket' | 'shuttle';

/** Ball (or shuttlecock) with a glowing motion trail and a ground shadow. Parent: stage.world. */
export class BallVisual {
  readonly object = new THREE.Group();
  private readonly body: THREE.Object3D;
  private readonly shadow: THREE.Mesh;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;
  private readonly trail: THREE.Mesh[] = [];
  private readonly history: THREE.Vector3[] = [];
  private readonly glow: THREE.PointLight;
  private readonly style: BallStyle;

  constructor(style: BallStyle, trailColor: number) {
    this.style = style;
    if (style === 'shuttle') {
      const shuttle = new THREE.Group();
      const cork = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), standard(0xf4efe4, 0.5));
      const skirt = new THREE.Mesh(
        new THREE.ConeGeometry(0.045, 0.075, 16, 1, true),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, side: THREE.DoubleSide, transparent: true, opacity: 0.92 }),
      );
      skirt.position.y = 0.05;
      skirt.rotation.x = Math.PI;
      cork.castShadow = true;
      shuttle.add(cork, skirt);
      shuttle.scale.setScalar(1.6);
      this.body = shuttle;
    } else {
      const radius = style === 'tennis' ? 0.034 : 0.036;
      const color = style === 'tennis' ? 0xd8f24a : 0xb3202a;
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 20, 16),
        new THREE.MeshPhysicalMaterial({ color, roughness: style === 'tennis' ? 0.85 : 0.35, sheen: style === 'tennis' ? 1 : 0, clearcoat: style === 'cricket' ? 0.6 : 0 }),
      );
      ball.castShadow = true;
      ball.scale.setScalar(1.7);
      this.body = ball;
    }
    this.glow = new THREE.PointLight(trailColor, 0, 3, 2);
    this.body.add(this.glow);
    this.object.add(this.body);

    this.shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false });
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.07, 16), this.shadowMaterial);
    this.shadow.rotation.x = -Math.PI / 2;
    this.object.add(this.shadow);

    const trailGeometry = new THREE.SphereGeometry(style === 'shuttle' ? 0.03 : 0.04, 8, 6);
    for (let i = 0; i < 14; i += 1) {
      const mesh = new THREE.Mesh(
        trailGeometry,
        new THREE.MeshBasicMaterial({ color: trailColor, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      mesh.frustumCulled = false;
      this.trail.push(mesh);
      this.object.add(mesh);
    }
  }

  update(ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number }, groundY: number, live: boolean, heat: number): void {
    this.body.position.set(ball.x, ball.y, ball.z);
    if (this.style === 'shuttle') {
      // Cork leads the flight.
      const v = new THREE.Vector3(ball.vx, ball.vy, ball.vz);
      if (v.lengthSq() > 0.01) this.body.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), v.normalize());
    } else {
      this.body.rotation.x += ball.vz * 0.02;
      this.body.rotation.z -= ball.vx * 0.02;
    }
    const height = Math.max(0, ball.y - groundY);
    this.shadow.position.set(ball.x, groundY + 0.005, ball.z);
    this.shadow.scale.setScalar(1 + height * 0.35);
    this.shadowMaterial.opacity = 0.38 / (1 + height * 0.6);
    this.glow.intensity = heat * 4;

    this.history.unshift(new THREE.Vector3(ball.x, ball.y, ball.z));
    if (this.history.length > this.trail.length * 2) this.history.pop();
    const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
    const show = live && speed > 4;
    for (let i = 0; i < this.trail.length; i += 1) {
      const mesh = this.trail[i]!;
      const point = this.history[i * 2 + 1];
      if (!show || !point) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.copy(point);
      const fade = 1 - i / this.trail.length;
      mesh.scale.setScalar(0.4 + fade * 0.8);
      (mesh.material as THREE.MeshBasicMaterial).opacity = fade * (0.18 + heat * 0.35);
    }
  }

  clearTrail(): void {
    this.history.length = 0;
  }

  setVisible(visible: boolean): void {
    this.object.visible = visible;
  }
}

interface Particle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
  max: number;
}

/** Additive spark bursts for impacts, bounces and celebrations. */
export class Sparks {
  readonly object: THREE.Points;
  private readonly particles: Particle[] = [];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly capacity = 320;
  private cursor = 0;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    this.positions = new Float32Array(this.capacity * 3);
    this.colors = new Float32Array(this.capacity * 3);
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.object = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ size: 0.07, map: dotTexture(), alphaTest: 0.01, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.object.frustumCulled = false;
    for (let i = 0; i < this.capacity; i += 1) {
      this.particles.push({ position: new THREE.Vector3(0, -100, 0), velocity: new THREE.Vector3(), life: 0, max: 1 });
    }
  }

  burst(x: number, y: number, z: number, color: number, count = 24, speed = 3): void {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i += 1) {
      const index = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      const p = this.particles[index]!;
      p.position.set(x, y, z);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.4 + Math.random() * 0.6);
      p.velocity.set(Math.sin(phi) * Math.cos(theta) * s, Math.abs(Math.cos(phi)) * s, Math.sin(phi) * Math.sin(theta) * s);
      p.max = 0.22 + Math.random() * 0.22;
      p.life = p.max;
      this.colors[index * 3] = c.r;
      this.colors[index * 3 + 1] = c.g;
      this.colors[index * 3 + 2] = c.b;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.capacity; i += 1) {
      const p = this.particles[i]!;
      if (p.life > 0) {
        p.life -= dt;
        p.velocity.y -= 6 * dt;
        p.position.addScaledVector(p.velocity, dt);
        if (p.life <= 0) p.position.set(0, -100, 0);
      }
      this.positions[i * 3] = p.position.x;
      this.positions[i * 3 + 1] = p.position.y;
      this.positions[i * 3 + 2] = p.position.z;
    }
    const geometry = this.object.geometry;
    (geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Pulsing ring that shows where the ball will land — an arcade aid for positioning. */
export class LandingMarker {
  readonly object: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;
  private strength = 0;

  constructor(color: number) {
    this.material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    this.object = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.27, 48), this.material);
    this.object.rotation.x = -Math.PI / 2;
  }

  update(target: { x: number; z: number } | null, groundY: number, dt: number, time: number): void {
    this.strength += ((target ? 1 : 0) - this.strength) * Math.min(1, dt * 8);
    this.object.visible = this.strength > 0.02;
    if (target) this.object.position.set(target.x, groundY + 0.01, target.z);
    this.object.scale.setScalar(1 + Math.sin(time * 5) * 0.05);
    this.material.opacity = this.strength * 0.45;
  }
}
