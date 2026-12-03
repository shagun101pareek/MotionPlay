import * as THREE from 'three';

/**
 * Procedural surface textures (no downloads). Each is painted once on a canvas with seeded noise so
 * venues get believable micro-detail — wood grain, mown grass, worn pitch, rubber flooring — instead
 * of flat colour, which is what made the earlier scenes read as toys.
 */

type RGB = [number, number, number];

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

function finish(canvas: HTMLCanvasElement | null, repeatX: number, repeatY: number, color = true): THREE.Texture {
  const texture = canvas ? new THREE.CanvasTexture(canvas) : new THREE.Texture();
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  texture.needsUpdate = Boolean(canvas);
  return texture;
}

/** Adds per-pixel value noise (fine grain) over whatever is already painted. */
function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number): void {
  const random = rng(seed);
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (random() - 0.5) * amount;
    d[i] = clamp255(d[i]! + n);
    d[i + 1] = clamp255(d[i + 1]! + n);
    d[i + 2] = clamp255(d[i + 2]! + n);
  }
  ctx.putImageData(image, 0, 0);
}

/** Soft low-frequency blotches (wear, moisture, uneven mowing). */
function blotches(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, tint: string, maxR: number, seed: number): void {
  const random = rng(seed);
  for (let i = 0; i < count; i += 1) {
    const x = random() * w;
    const y = random() * h;
    const r = maxR * (0.3 + random() * 0.7);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, tint);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function rgb([r, g, b]: RGB, k = 1): string {
  return `rgb(${clamp255(r * k) | 0},${clamp255(g * k) | 0},${clamp255(b * k) | 0})`;
}

/** Sports-hall maple: staggered planks with grain streaks and a satin finish. */
export function woodFloorTexture(repeat = 6): THREE.Texture {
  const c = makeCanvas(1024, 1024);
  if (c) {
    const { ctx } = c;
    const random = rng(7);
    const rows = 16;
    const ph = 1024 / rows;
    for (let r = 0; r < rows; r += 1) {
      let x = -random() * 400;
      while (x < 1024) {
        const len = 260 + random() * 360;
        const tone: RGB = [196 + random() * 26, 150 + random() * 22, 98 + random() * 18];
        ctx.fillStyle = rgb(tone);
        ctx.fillRect(x, r * ph, len, ph);
        // Grain streaks along the plank.
        for (let s = 0; s < 14; s += 1) {
          ctx.strokeStyle = `rgba(110,70,35,${0.05 + random() * 0.08})`;
          ctx.lineWidth = 0.6 + random() * 1.4;
          const y = r * ph + random() * ph;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.bezierCurveTo(x + len * 0.3, y + (random() - 0.5) * 6, x + len * 0.7, y + (random() - 0.5) * 6, x + len, y);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(40,25,10,0.35)';
        ctx.fillRect(x, r * ph, 1.5, ph);
        x += len;
      }
      ctx.fillStyle = 'rgba(40,25,10,0.28)';
      ctx.fillRect(0, r * ph, 1024, 1.5);
    }
    grain(ctx, 1024, 1024, 10, 9);
  }
  return finish(c?.canvas ?? null, repeat, repeat);
}

/** Synthetic sports-court mat (badminton) — fine speckle and faint scuffing. */
export function courtMatTexture(base: RGB, repeat = 4): THREE.Texture {
  const c = makeCanvas(512, 512);
  if (c) {
    const { ctx } = c;
    ctx.fillStyle = rgb(base);
    ctx.fillRect(0, 0, 512, 512);
    blotches(ctx, 512, 512, 30, 'rgba(255,255,255,0.035)', 120, 3);
    blotches(ctx, 512, 512, 24, 'rgba(0,0,0,0.05)', 90, 4);
    grain(ctx, 512, 512, 14, 5);
  }
  return finish(c?.canvas ?? null, repeat, repeat);
}

/**
 * Mown grass: alternating light/dark bands (the mower stripes you see on TV) with blade-level
 * noise and soft wear. One texture tile = two stripes; repeat across the field.
 */
export function grassTexture(base: RGB, options: { wear?: number; seed?: number } = {}): THREE.Texture {
  const c = makeCanvas(512, 512);
  if (c) {
    const { ctx } = c;
    const random = rng(options.seed ?? 11);
    ctx.fillStyle = rgb(base, 1.08);
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = rgb(base, 0.9);
    ctx.fillRect(0, 256, 512, 256);
    // Blades: short dark/light dashes biased along the mowing direction.
    for (let i = 0; i < 9000; i += 1) {
      const x = random() * 512;
      const y = random() * 512;
      const light = random() > 0.5;
      ctx.strokeStyle = light ? `rgba(220,255,190,${0.05 + random() * 0.06})` : `rgba(10,40,5,${0.06 + random() * 0.08})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (random() - 0.5) * 2, y + 2 + random() * 4);
      ctx.stroke();
    }
    blotches(ctx, 512, 512, 18, `rgba(120,110,60,${0.06 * (options.wear ?? 1)})`, 110, 21);
    blotches(ctx, 512, 512, 16, 'rgba(0,30,0,0.06)', 140, 22);
    grain(ctx, 512, 512, 16, 23);
  }
  return finish(c?.canvas ?? null, 1, 1);
}

/** Cricket pitch: rolled clay-and-grass strip with cracks, scuffs and a worn length. */
export function pitchTexture(): THREE.Texture {
  const c = makeCanvas(256, 1024);
  if (c) {
    const { ctx } = c;
    const random = rng(31);
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, '#b9a776');
    g.addColorStop(0.5, '#d8c79a');
    g.addColorStop(1, '#b9a776');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 1024);
    blotches(ctx, 256, 1024, 40, 'rgba(120,140,70,0.12)', 60, 32);
    // Worn patches at a good length from both ends.
    for (const y of [200, 824]) {
      const wear = ctx.createRadialGradient(128, y, 0, 128, y, 110);
      wear.addColorStop(0, 'rgba(150,120,80,0.35)');
      wear.addColorStop(1, 'rgba(150,120,80,0)');
      ctx.fillStyle = wear;
      ctx.fillRect(0, y - 110, 256, 220);
    }
    // Hairline cracks.
    ctx.strokeStyle = 'rgba(80,60,35,0.35)';
    for (let i = 0; i < 70; i += 1) {
      let x = random() * 256;
      let y = random() * 1024;
      ctx.lineWidth = 0.5 + random() * 0.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 5; s += 1) {
        x += (random() - 0.5) * 16;
        y += (random() - 0.5) * 16;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    grain(ctx, 256, 1024, 18, 33);
  }
  return finish(c?.canvas ?? null, 1, 1);
}

/** Taraflex-style competition flooring (table tennis) — deep colour with a fine speckle. */
export function rubberFloorTexture(base: RGB, repeat = 6): THREE.Texture {
  const c = makeCanvas(512, 512);
  if (c) {
    const { ctx } = c;
    ctx.fillStyle = rgb(base);
    ctx.fillRect(0, 0, 512, 512);
    blotches(ctx, 512, 512, 20, 'rgba(255,255,255,0.025)', 140, 41);
    grain(ctx, 512, 512, 12, 42);
  }
  return finish(c?.canvas ?? null, repeat, repeat);
}

/** Greyscale micro-roughness used as roughnessMap/bumpMap to break up perfect specular sheen. */
export function roughnessNoise(repeat = 8, seed = 51): THREE.Texture {
  const c = makeCanvas(256, 256);
  if (c) {
    const { ctx } = c;
    // Multiplies material.roughness: stays near 1 so it only ever roughens (never adds glossy spots).
    ctx.fillStyle = 'rgb(232,232,232)';
    ctx.fillRect(0, 0, 256, 256);
    blotches(ctx, 256, 256, 26, 'rgba(255,255,255,0.35)', 60, seed);
    grain(ctx, 256, 256, 24, seed + 1);
  }
  return finish(c?.canvas ?? null, repeat, repeat, false);
}
