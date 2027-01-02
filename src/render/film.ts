import {
  AdditiveBlending, type Camera, HalfFloatType, LinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, Scene, ShaderChunk, ShaderMaterial, SRGBColorSpace, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';

import type { Graphics } from '../input/settings';

/** How often the glow is halved in size: the more, the wider it spreads. */
const HALVES = 5;

const SCREEN = 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0.5, 1.0); }';
const LIGHT_GLSL = 'vec3 light(vec3 c) { return mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }';

const sheet = (fragmentShader: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial =>
  new ShaderMaterial({ vertexShader: SCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending });

/**
 * At the smoothed edge of a shape its colour can come out a hair below nothing, and the root of that is no number: a black dot, and a row of them
 * along the edge. The screen's own picture never showed it, this one does. So every shader of Three.js takes no less than nothing.
 */
ShaderChunk.colorspace_pars_fragment = ShaderChunk.colorspace_pars_fragment.replace('pow( value.rgb,', 'pow( max( value.rgb, 0.0 ),');

/** On a graphics chip without memory of its own the game starts with Low. */
export function isWeak(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return /intel|uhd|iris|mali|adreno|swiftshader|basic render/i.test(info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '');
}

/**
 * The film in the camera. Everything is drawn into a picture that also holds what is brighter than white; from that comes the one on the screen:
 * very bright things glow, and highlights roll off softly where they were cut off before. What is not bright stays as it was painted.
 *
 * The colours in it are coded as on a screen, only without the limit at white. So everything that is see-through mixes as it always has: the
 * cloud round the jets, the paint on the runway, the haze.
 */
export class Film {
  private target!: WebGLRenderTarget;
  private readonly glow: WebGLRenderTarget[] = [];
  private readonly camera = new OrthographicCamera();
  private readonly stage = new Scene();
  private readonly screen: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly bright = sheet(/* glsl */ `
      uniform sampler2D uFrom;
      uniform vec2 uPixel;
      varying vec2 vAt;
      ${LIGHT_GLSL}
      // Only what is brighter than white, and the brightest no more than it can take without flickering.
      vec3 over(vec2 by) {
        vec3 c = light(texture2D(uFrom, vAt + by * uPixel).rgb);
        float top = max(c.r, max(c.g, c.b));
        // One pixel without a number would spread over half the picture as a black square.
        return top > 1.05 && top < 1e4 ? c * (min(top, 9.0) - 1.05) / top : vec3(0.0);
      }
      void main() { gl_FragColor = vec4((over(vec2(-0.5)) + over(vec2(0.5, -0.5)) + over(vec2(-0.5, 0.5)) + over(vec2(0.5))) * 0.25, 1.0); }`,
  { uFrom: { value: null }, uPixel: { value: new Vector2() } });
  private readonly smaller = sheet(/* glsl */ `
      uniform sampler2D uFrom;
      uniform vec2 uPixel;
      varying vec2 vAt;
      vec3 from(float x, float y) { return texture2D(uFrom, vAt + vec2(x, y) * uPixel).rgb; }
      void main() { gl_FragColor = vec4(from(0.0, 0.0) * 0.5 + (from(-1.0, -1.0) + from(1.0, -1.0) + from(-1.0, 1.0) + from(1.0, 1.0)) * 0.125, 1.0); }`,
  { uFrom: { value: null }, uPixel: { value: new Vector2() } });
  /** From the smallest up: each adds the wider, softer glow of the one below it. */
  private readonly wider = sheet(/* glsl */ `
      uniform sampler2D uFrom;
      uniform vec2 uPixel;
      varying vec2 vAt;
      vec3 from(float x, float y) { return texture2D(uFrom, vAt + vec2(x, y) * uPixel).rgb; }
      void main() {
        vec3 wide = from(0.0, 0.0) * 0.25 + (from(-1.0, 0.0) + from(1.0, 0.0) + from(0.0, -1.0) + from(0.0, 1.0)) * 0.125
          + (from(-1.0, -1.0) + from(1.0, -1.0) + from(-1.0, 1.0) + from(1.0, 1.0)) * 0.0625;
        gl_FragColor = vec4(wide, 1.0);
      }`, { uFrom: { value: null }, uPixel: { value: new Vector2() } });
  private readonly develop = sheet(/* glsl */ `
      uniform sampler2D uPicture;
      uniform sampler2D uGlow;
      uniform sampler2D uRays;
      uniform float uRaysOn;
      varying vec2 vAt;
      ${LIGHT_GLSL}
      const float KNEE = 0.56;
      void main() {
        vec3 c = light(texture2D(uPicture, vAt).rgb) + texture2D(uGlow, vAt).rgb * 0.16;
        if (uRaysOn > 0.0) c += texture2D(uRays, vAt).rgb * uRaysOn;
        // Up to the knee nothing changes. Above it the brightest colour nears white without reaching it, and a very bright one loses its colour, as on film.
        float top = max(c.r, max(c.g, c.b));
        if (top > KNEE) {
          float held = KNEE + (1.0 - KNEE) * (1.0 - exp(-(top - KNEE) / (1.0 - KNEE) * 1.25));
          c = mix(c * held / top, vec3(held), 1.0 - 1.0 / (0.16 * (top - held) + 1.0));
        }
        c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        // A little more depth in the dark parts, and grain finer than a step of colour, so that the sky shows no bands.
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.12);
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        gl_FragColor = vec4(c + (grain - 0.5) / 255.0, 1.0);
      }`, { uPicture: { value: null }, uGlow: { value: null }, uRays: { value: null }, uRaysOn: { value: 0 } });
  /** Light drawn out away from the sun, with gaps where a peak, a cloud or the jet is in its way. */
  private readonly beams = sheet(/* glsl */ `
      uniform sampler2D uFrom;
      uniform vec2 uPixel;
      uniform vec2 uSunAt;
      uniform float uReach;
      uniform vec3 uSky;
      varying vec2 vAt;
      void main() {
        vec2 step = (uSunAt - vAt) * uReach / 12.0;
        vec2 at = vAt;
        vec3 sum = vec3(0.0);
        for (int i = 0; i < 12; i++) { sum += min(textureLod(uFrom, at, 0.0).rgb, 3.0) * smoothstep(-0.01, 0.01, dot(uSky, vec3(at, 1.0))); at += step; }
        gl_FragColor = vec4(sum / 12.0, 1.0);
      }`, { uFrom: { value: null }, uPixel: { value: new Vector2() }, uSunAt: { value: new Vector2() }, uReach: { value: 1 }, uSky: { value: new Vector3() } });
  private rays: WebGLRenderTarget[] = [];
  /** Where the sun is in the picture, 0 to 1 each way, or null when it is not in front. */
  sun: { x: number; y: number } | null = null;
  /** How far above the horizon a place in the picture looks: these times its x and y, 0 to 1, and 1. Rays come from the sky only, not from its light on the sea. */
  readonly sky = new Vector3(0, 0, 1);
  /** Where the horizon is for this camera. */
  horizon({ matrixWorld: { elements: m }, projectionMatrix: { elements: p } }: Camera): void {
    const [x, y] = [m[1]! / p[0]!, m[5]! / p[5]!];
    this.sky.set(2 * x, 2 * y, -x - y - m[9]!);
  }

  constructor(private readonly renderer: WebGLRenderer, private level: Graphics) {
    this.screen = new Mesh(new PlaneGeometry(2, 2), this.develop);
    this.screen.frustumCulled = false;
    this.stage.add(this.screen);
    Object.assign(this.wider, { transparent: true, blending: AdditiveBlending });
    this.build(16, 16);
  }

  get graphics(): Graphics {
    return this.level;
  }

  set graphics(next: Graphics) {
    if (next === this.level) return;
    this.level = next;
    this.build(this.target.width, this.target.height);
  }

  resize(): void {
    const { width, height } = this.renderer.domElement;
    if (width !== this.target.width || height !== this.target.height) this.build(Math.max(1, width), Math.max(1, height));
  }

  private build(width: number, height: number): void {
    for (const old of [this.target, ...this.rays, ...this.glow]) old?.dispose();
    this.rays = [];
    const high = this.level !== 'low';
    this.target = new WebGLRenderTarget(width, height, { samples: 4, type: high ? HalfFloatType : UnsignedByteType, colorSpace: SRGBColorSpace, resolveDepthBuffer: false });
    // Without this the card would turn the colours of Low back into light by itself.
    if (!high) this.target.texture.internalFormat = 'RGBA8';
    // Three.js keeps colours coded as on a screen only for a target that says it is a screen.
    (this.target as WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    this.glow.length = 0;
    if (high) for (let i = 1; i <= HALVES; i++) {
      this.glow.push(new WebGLRenderTarget(Math.max(1, width >> i), Math.max(1, height >> i), { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
    }
    if (high) this.rays = [0, 1].map(() => new WebGLRenderTarget(Math.max(1, width >> 2), Math.max(1, height >> 2), { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
    // It stays the renderer's target all the time: every shader that is made ahead is then made for it.
    this.renderer.setRenderTarget(this.target);
  }

  /** Draw something that another pass will be drawn over. Three.js would throw the unfinished picture away after the first. */
  keep(draw: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    gl.invalidateFramebuffer = () => undefined;
    draw();
    // What is left is the browser's own.
    delete (gl as Partial<WebGL2RenderingContext>).invalidateFramebuffer;
  }

  private pass(material: ShaderMaterial, to: WebGLRenderTarget | null, from?: WebGLRenderTarget): void {
    const { uniforms } = material;
    if (from) {
      uniforms['uFrom']!.value = from.texture;
      (uniforms['uPixel']!.value as Vector2).set(1 / from.width, 1 / from.height);
    }
    this.screen.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.stage, this.camera);
  }

  /** From what was drawn to the screen. */
  show(): void {
    const { target, glow, renderer } = this;
    // Low is the picture as it was drawn, copied without any sums: on a weak card even the simplest shader over the whole picture can be felt.
    if (!glow.length) return this.copy();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    this.pass(this.bright, glow[0]!, target);
    for (let i = 1; i < glow.length; i++) this.pass(this.smaller, glow[i]!, glow[i - 1]!);
    for (let i = glow.length - 1; i > 0; i--) this.pass(this.wider, glow[i - 1]!, glow[i]!);
    // Out of the picture they fade away with the distance of the sun from it.
    const off = this.sun ? Math.max(Math.abs(this.sun.x - 0.5), Math.abs(this.sun.y - 0.5)) : 9;
    const rays = Math.max(0, Math.min(1, (0.75 - off) / 0.25));
    this.develop.uniforms['uRaysOn']!.value = rays * 0.26;
    if (rays > 0) {
      (this.beams.uniforms['uSunAt']!.value as Vector2).copy(this.sun as Vector2);
      const sky = this.beams.uniforms['uSky']!.value as Vector3;
      sky.copy(this.sky);
      // Twelve long steps, and then twelve short ones between them: as smooth as 144.
      const [long, whole] = this.rays as [WebGLRenderTarget, WebGLRenderTarget];
      this.beams.uniforms['uReach']!.value = 0.9;
      this.pass(this.beams, long, glow[1]!);
      // The second time the light has been sorted out already.
      sky.set(0, 0, 1);
      this.beams.uniforms['uReach']!.value = 0.9 / 12;
      this.pass(this.beams, whole, long);
      this.develop.uniforms['uRays']!.value = whole.texture;
    }
    this.develop.uniforms['uGlow']!.value = glow[0]!.texture;
    this.develop.uniforms['uPicture']!.value = target.texture;
    this.pass(this.develop, null);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(target);
  }

  private copy(): void {
    const { renderer, target: { width, height } } = this;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const { __webglFramebuffer: from } = renderer.properties.get(this.target) as { __webglFramebuffer: WebGLFramebuffer };
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    renderer.setRenderTarget(this.target);
  }
}
