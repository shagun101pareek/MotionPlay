import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * Broadcast-camera finish shared by every venue:
 *  - MSAA HDR render target (keeps edges clean even through post-processing),
 *  - subtle bloom on genuinely bright things (floodlights, LED boards, impact sparks),
 *  - lens vignette + fine film grain + a touch of contrast, after tone mapping.
 *
 * It watches its own frame time and steps down (bloom off, then lower resolution) on weak GPUs,
 * so the look never costs gameplay smoothness.
 */
export interface PostOptions {
  bloom?: number;
  threshold?: number;
  vignette?: number;
  grain?: number;
  contrast?: number;
  saturation?: number;
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    vignette: { value: 0.32 },
    grain: { value: 0.035 },
    contrast: { value: 1.05 },
    saturation: { value: 1.04 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time, vignette, grain, contrast, saturation;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time * 7.13) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      col = (col - 0.5) * contrast + 0.5;
      vec2 d = vUv - 0.5;
      float v = smoothstep(0.85, 0.2, length(d * vec2(1.15, 1.0)));
      col *= mix(1.0 - vignette, 1.0, v);
      col += (hash(vUv * 1024.0) - 0.5) * grain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }
  `,
};

export class PostFX {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private width = 1;
  private height = 1;
  private basePixelRatio = 1;
  private scale = 1;
  private slowFrames = 0;
  private sampled = 0;
  private time = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    options: PostOptions = {},
  ) {
    const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), options.bloom ?? 0.35, 0.55, options.threshold ?? 2.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    const u = this.grade.uniforms as typeof GradeShader.uniforms;
    u.vignette.value = options.vignette ?? 0.32;
    u.grain.value = options.grain ?? 0.03;
    u.contrast.value = options.contrast ?? 1.05;
    u.saturation.value = options.saturation ?? 1.04;
    this.composer.addPass(this.grade);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.width = width;
    this.height = height;
    this.basePixelRatio = pixelRatio;
    this.apply();
  }

  render(dt: number): void {
    this.time += dt;
    (this.grade.uniforms as typeof GradeShader.uniforms).time.value = this.time % 100;
    this.adapt(dt);
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
    this.bloom.dispose();
  }

  private apply(): void {
    const ratio = this.basePixelRatio * this.scale;
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(this.width, this.height);
    this.bloom.resolution.set(this.width * ratio * 0.5, this.height * ratio * 0.5);
  }

  /** Quality governor: sustained >24 ms frames disable bloom, then drop resolution. */
  private adapt(dt: number): void {
    if (dt <= 0 || dt > 0.25) return;
    this.sampled += 1;
    if (dt > 0.024) this.slowFrames += 1;
    if (this.sampled < 120) return;
    const slow = this.slowFrames / this.sampled > 0.5;
    this.sampled = 0;
    this.slowFrames = 0;
    if (!slow) return;
    if (this.bloom.enabled) {
      this.bloom.enabled = false;
    } else if (this.scale > 0.6) {
      this.scale = Math.max(0.6, this.scale - 0.2);
      this.apply();
    }
  }
}
