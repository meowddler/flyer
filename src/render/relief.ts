import {
  DataTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RedFormat, ShaderMaterial, UnsignedByteType,
  Vector4, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { NOISE_GLSL } from './haze';
import { HILL_CORNER, HILL_SPAN, HILLS } from './sky-maps';

/** Pixels along each side of the picture, each about 16 m of the land. */
const SIDE = 4096;
/** Painted in so many pieces along each side, one for each picture of the game, so that none has to wait. */
const PIECES = 4;
/** Seconds in which it comes in. */
const COMING = 2;
/** The steepest lean that is kept. */
export const CUT = 1.5;

/**
 * What water has done to the land: gullies that run down every slope and join, ribs between them, and the streams they feed. Only for the eye: the land itself keeps its shape.
 * Painted once by the graphics card from the heights that `sky-worker.ts` works out. Red and green: how the surface leans on top of the land's own slope.
 * Blue: from the bottom of a gully, 0, to a rib, 1. Alpha: how much water comes by.
 */
export class Relief {
  readonly uniforms = { uRelief: { value: null as WebGLRenderTarget['texture'] | null }, uReliefOn: { value: 0 } };
  private readonly target = new WebGLRenderTarget(SIDE, SIDE, {
    depthBuffer: false, type: UnsignedByteType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, anisotropy: 4,
  });
  private readonly material = new ShaderMaterial({
    depthTest: false, depthWrite: false, blending: NoBlending,
    uniforms: { uHeights: { value: null as DataTexture | null }, uWater: { value: null as DataTexture | null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.5, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uHeights;
      uniform sampler2D uWater;
      varying vec2 vUv;
      ${NOISE_GLSL}
      float high(vec2 uv) { return textureLod(uHeights, uv, 0.0).r; }
      // Furrows of one size that run along \`down\`: their height, -1 to 1, and its slope in squares. Each square has its own, and they flow into one another.
      vec3 furrows(vec2 p, vec2 down, float seed) {
        vec2 c = floor(p);
        vec2 across = vec2(-down.y, down.x) * 6.2831853;
        vec3 sum = vec3(0.0);
        float all = 0.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 o = c + vec2(i, j);
          vec2 v = p - o - 0.15 - 0.7 * vec2(hash(o + seed), hash(o + seed + 57.0));
          float w = exp(-2.6 * dot(v, v));
          float turn = dot(v, across) + 6.28 * hash(o + seed + 91.0) * 0.25;
          sum += vec3(cos(turn), -sin(turn) * across) * w;
          all += w;
        }
        return sum / all;
      }
      void main() {
        vec2 at = vUv * ${HILL_SPAN.toFixed(1)};
        vec2 one = vec2(1.0 / ${HILLS.toFixed(1)}, 0.0);
        vec2 slope = vec2(high(vUv + one.xy) - high(vUv - one.xy), high(vUv + one.yx) - high(vUv - one.yx)) / ${((2 * HILL_SPAN) / HILLS).toFixed(2)};
        float steep = length(slope);
        // None on level ground, where the bases and the fields are.
        float much = smoothstep(0.07, 0.42, steep);
        vec2 cut = vec2(0.0);
        float deep = 0.0;
        if (much > 0.0) {
          vec2 way = slope;
          float size = 560.0;
          float share = 1.0;
          float whole = 0.0;
          for (int k = 0; k < 4; k++) {
            vec2 down = way / max(length(way), 0.05);
            vec3 f = furrows(at / size, down, float(k) * 131.0);
            // A gully has a sharp bottom and a rib is round, more so the smaller they are.
            deep += f.x * share;
            vec2 lean = f.yz * 0.15 * share;
            cut += lean;
            // The next smaller ones run down into these.
            way += lean * 0.8 * steep / 0.6;
            whole += share;
            size *= 0.47;
            share *= 0.82;
          }
          deep /= whole;
          cut *= much * min(1.0, 0.35 + steep);
          deep *= much;
        }
        gl_FragColor = vec4(cut / ${(2 * CUT).toFixed(1)} + 0.5, deep * 0.5 + 0.5, textureLod(uWater, vUv, 0.0).r);
      }`,
  });
  private readonly sheet = new Mesh(new PlaneGeometry(2, 2), this.material);
  private readonly camera = new OrthographicCamera();
  private piece = PIECES * PIECES;
  private at = 0;

  constructor(private readonly renderer: WebGLRenderer) {
    this.sheet.frustumCulled = false;
    this.uniforms.uRelief.value = this.target.texture;
    // A graphics card that was reset has forgotten it.
    renderer.domElement.addEventListener('webglcontextrestored', () => { if (this.material.uniforms['uHeights']!.value) this.begin(); });
  }

  take(heights: Uint16Array<ArrayBuffer>, water: Uint8Array<ArrayBuffer>): void {
    const map = (data: Uint16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>, type: typeof HalfFloatType | typeof UnsignedByteType): DataTexture => {
      const made = new DataTexture(data, HILLS, HILLS, RedFormat, type);
      Object.assign(made, { minFilter: LinearFilter, magFilter: LinearFilter, needsUpdate: true });
      return made;
    };
    this.material.uniforms['uHeights']!.value = map(heights, HalfFloatType);
    this.material.uniforms['uWater']!.value = map(water, UnsignedByteType);
    this.begin();
  }

  private begin(): void {
    this.piece = 0;
    this.uniforms.uReliefOn.value = 0;
  }

  /** Paint the next piece, or let the finished picture come in. `now` in s. */
  update(now: number): void {
    const step = Math.min(0.1, Math.max(0, now - this.at)) / COMING;
    this.at = now;
    const last = PIECES * PIECES;
    const { uReliefOn } = this.uniforms;
    if (this.piece === last) {
      if (this.material.uniforms['uHeights']!.value) uReliefOn.value = Math.min(1, uReliefOn.value + step);
      return;
    }
    const { renderer, target } = this;
    const size = SIDE / PIECES;
    target.scissorTest = true;
    target.scissor.copy(new Vector4((this.piece % PIECES) * size, Math.floor(this.piece / PIECES) * size, size, size));
    this.piece++;
    // The first time so that there is room for the smaller ones, and when all is painted.
    target.texture.generateMipmaps = this.piece === 1 || this.piece === last;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(this.sheet, this.camera);
    renderer.setRenderTarget(before);
  }
}

/** `look`: a picture at a place, and how the place changes from one pixel to the next. Without `RICH` it is looked at only once, without regard to the slant: a weak card feels every look. */
export const LOOK_GLSL = /* glsl */ `
      #ifdef RICH
        #define look(map, pixels, p, dx, dy) textureGrad(map, p, dx, dy)
      #else
        #define look(map, pixels, p, dx, dy) textureLod(map, p, log2(max(max(length(dx), length(dy)) * pixels, 1.0)))
      #endif`;

/** `reliefAt`: what `Relief` holds for a place on the map. Needs `LOOK_GLSL`. */
export const RELIEF_GLSL = /* glsl */ `
      uniform sampler2D uRelief;
      uniform float uReliefOn;
      vec4 reliefAt(vec2 at, vec2 dx, vec2 dy) {
        vec2 uv = (at - vec2(${HILL_CORNER.x.toFixed(1)}, ${HILL_CORNER.z.toFixed(1)})) / ${HILL_SPAN.toFixed(1)};
        vec4 r = vec4(0.5);
        if (uReliefOn > 0.0 && all(lessThan(abs(uv - 0.5), vec2(0.499)))) r = look(uRelief, ${SIDE.toFixed(1)}, uv, dx / ${HILL_SPAN.toFixed(1)}, dy / ${HILL_SPAN.toFixed(1)});
        return vec4((r.rg - 0.5) * ${(2 * CUT).toFixed(1)}, r.b * 2.0 - 1.0, r.a) * uReliefOn;
      }`;
