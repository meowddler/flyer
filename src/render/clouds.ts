import {
  Color, GLSL3, HalfFloatType, LinearFilter, Matrix4, Mesh, NoBlending, OrthographicCamera, type PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3,
  Vector4, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { HORIZON_GLSL, type Palette } from './haze';
import { CLOUD_BASE, CLOUD_TOP, cloudShapes, sunUniforms, WEATHER_SPAN } from './sunlight';

/*
 * Fair-weather clouds with a real inside. For each ray of a small picture the light is added up along the way through them: what the sun sends in, what
 * the sky sends in, and how much of both the cloud itself keeps back. The rays start a little further on in each picture, and the last pictures are
 * carried along under the new ones, so that a few steps look like many. Then the small picture is laid over the big one, at the distance of the cloud:
 * the graphics card itself hides it behind jets and peaks, with their smooth edges.
 */

/** `small` is how much smaller the picture of the clouds is, `steps` the most on one ray, `shade` how many more go towards the sun. */
const QUALITY = { medium: { small: 3, steps: 96, shade: 3 }, high: { small: 2, steps: 128, shade: 5 } } as const;
export type CloudLevel = keyof typeof QUALITY;
/** Further clouds than this are lost in the haze, m. */
const FARTHEST = 48_000;
/** A camera that jumps further than this in one picture sees another place, m. */
const JUMP = 400;
/** How fast the old pictures are forgotten, each s. */
const FORGET = 9;

const SCREEN = 'out vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0.5, 1.0); }';
const sheet = (fragmentShader: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial =>
  new ShaderMaterial({ vertexShader: SCREEN, fragmentShader, uniforms, glslVersion: GLSL3, depthTest: false, depthWrite: false, blending: NoBlending });

const march = (palette: Palette, { steps, shade }: { steps: number; shade: number }, view: Record<string, { value: unknown }>): ShaderMaterial => sheet(/* glsl */ `
      precision highp sampler3D;
      layout(location = 0) out vec4 outColor;
      layout(location = 1) out vec4 outFar;
      in vec2 vAt;
      uniform sampler3D uBillows;
      uniform sampler3D uWisps;
      uniform sampler2D uWeather;
      uniform vec2 uWind;
      uniform float uFrame;
      uniform vec4 uLens;
      uniform mat4 uTurn;
      uniform vec3 uEyeAt;
      uniform vec3 uCloudSun;
      uniform vec3 uCloudSky;
      uniform vec3 uCloudFloor;
      ${HORIZON_GLSL}
      const float BASE = ${CLOUD_BASE.toFixed(1)};
      const float DEEP = ${(CLOUD_TOP - CLOUD_BASE).toFixed(1)};

      vec2 weatherAt(vec3 p) { return textureLod(uWeather, (p.xz + uWind) / ${WEATHER_SPAN.toFixed(1)}, 0.0).rg; }
      // How thick the cloud is here, 0 to 1. \`fine\` adds the small lumps at its edge.
      float thick(vec3 p, vec2 sky, float level, float near, bool fine) {
        // The more cloud, the higher it is heaped up.
        float h = (p.y - BASE) / (DEEP * mix(0.22, 1.0, sky.r * (0.45 + 0.55 * sky.g)));
        if (h <= 0.0 || h >= 1.0) return 0.0;
        vec3 q = vec3(p.x + uWind.x, p.y, p.z + uWind.y);
        float shape = textureLod(uBillows, q / 2500.0, level).r;
        // Flat underneath, round on top.
        float room = smoothstep(0.04, 0.5, sky.r) * smoothstep(0.0, 0.09, h) * (1.0 - h * h);
        // Filled from below, so that it is one heap and not loose lumps.
        float d = mix(shape, 1.0 - h, 0.42) - (1.0 - room * 0.98);
        if (d <= 0.0) return 0.0;
        // Three sizes of lumps eat into it, each finer one nearer to its skin: wisps hang down below, heads stand out above.
        float skin = 1.0 - smoothstep(0.15, 0.7, d);
        float lump = textureLod(uWisps, q / 1250.0 + 0.31, level).r;
        if (fine) lump = lump * 0.6 + textureLod(uWisps, q / 312.5, level).r * 0.4;
        d -= mix(1.0 - lump, lump, smoothstep(0.0, 0.3, h)) * 0.62 * skin;
        if (d <= 0.0) return 0.0;
        if (fine && near < 1.0) d -= (1.0 - near) * 0.16 * skin * (1.0 - textureLod(uWisps, q / 78.125, 0.0).r);
        return clamp(d * 3.0, 0.0, 1.0);
      }
      const float TAKES = 0.035;
      float lobe(float g, float c) { float k = 1.0 + g * g - 2.0 * g * c; return 0.0796 * (1.0 - g * g) / (k * sqrt(k)); }

      void main() {
        outColor = vec4(0.0);
        outFar = vec4(${FARTHEST.toFixed(1)}, 0.0, 0.0, 1.0);
        vec2 ndc = vAt * 2.0 - 1.0;
        vec3 way = normalize(mat3(uTurn) * vec3(ndc * uLens.xy + uLens.zw, -1.0));
        float near = 0.0;
        float far = ${FARTHEST.toFixed(1)};
        float y = uEyeAt.y;
        if (abs(way.y) < 1e-4) { if (y < BASE || y > BASE + DEEP) return; }
        else {
          float a = (BASE - y) / way.y;
          float b = (BASE + DEEP - y) / way.y;
          near = max(0.0, min(a, b));
          far = min(far, max(a, b));
        }
        if (far <= near) return;
        float c = dot(way, uSun);
        // Light goes on mostly the way it came; what has been turned more often comes from everywhere.
        vec3 lobes = vec3(mix(lobe(0.78, c), lobe(-0.25, c), 0.35), mix(lobe(0.4, c), 0.0796, 0.4), 0.0796);
        // Steps grow with the distance, and start somewhere else for each ray and picture.
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + mod(uFrame, 1024.0) * 0.618034);
        float from = near;
        float wide = max(48.0, near * 0.014);
        float seen = 1.0;
        vec3 sum = vec3(0.0);
        float away = 0.0;
        float weight = 0.0;
        for (int i = 0; i < ${steps}; i++) {
          if (from > far || seen < 0.015) break;
          float t = from + wide * grain;
          from += wide;
          vec3 p = uEyeAt + way * t;
          vec2 sky = weatherAt(p);
          float step = wide;
          // Clear sky goes by in longer steps, or a ray that runs level between the clouds would never get to the far ones.
          wide = sky.r <= 0.0 ? max(150.0, from * 0.035) : max(48.0, from * 0.014);
          if (sky.r <= 0.0) continue;
          float level = clamp(log2(t / 9000.0), 0.0, 3.0);
          float d = thick(p, sky, level, smoothstep(600.0, 3500.0, t), t < 24000.0);
          if (d > 0.0) {
            float deep = 0.0;
            float gone = 0.0;
            float leap = 45.0;
            for (int k = 0; k < ${shade}; k++) {
              // Not at the same few places for all, or each would show as an edge.
              vec3 s = p + uSun * (gone + leap * fract(grain * 7.0 + float(i) * 0.618 + float(k) * 0.381));
              deep += thick(s, weatherAt(s), level + 0.5, 1.0, false) * leap;
              gone += leap;
              leap *= 2.1;
            }
            deep *= TAKES;
            float h = clamp((p.y - BASE) / DEEP, 0.0, 1.0);
            vec3 sun = uCloudSun * (lobes.x * exp(-deep) + lobes.y * 0.6 * exp(-deep * 0.3) + lobes.z * 0.4 * exp(-deep * 0.08));
            // Thin edges have less in them to send light back.
            sun *= 1.0 - 0.45 * exp(-d * 5.0);
            vec3 light = sun + mix(uCloudFloor, uCloudSky, smoothstep(0.0, 0.75, h)) * (0.6 + 0.4 * exp(-d * 2.5));
            float keeps = exp(-d * TAKES * step);
            float here = seen * (1.0 - keeps);
            sum += light * here;
            away += t * here;
            weight += here;
            seen *= keeps;
          }
        }
        if (weight < 0.004) return;
        away /= weight;
        float a = weight;
        // Far clouds sink into the haze, and the last ones come out of it softly.
        vec3 to = way * away;
        vec3 clear = clearness(to);
        vec3 color = sum * clear + horizon(to) * (1.0 - clear) * a;
        float fades = 1.0 - smoothstep(${(FARTHEST * 0.6).toFixed(1)}, ${FARTHEST.toFixed(1)}, away);
        outColor = vec4(color, a) * fades;
        outFar.r = away;
      }`, { ...palette, ...sunUniforms, ...cloudShapes, ...view });

const settle = (view: Record<string, { value: unknown }>): ShaderMaterial => sheet(/* glsl */ `
      layout(location = 0) out vec4 outColor;
      layout(location = 1) out vec4 outFar;
      in vec2 vAt;
      uniform sampler2D uNew;
      uniform sampler2D uNewFar;
      uniform sampler2D uOld;
      uniform vec2 uSize;
      uniform vec4 uLens;
      uniform mat4 uTurn;
      uniform mat4 uBefore;
      uniform float uShare;
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy);
        ivec2 most = ivec2(uSize) - 1;
        vec4 now = texelFetch(uNew, at, 0);
        vec4 mean = vec4(0.0);
        vec4 square = vec4(0.0);
        float far = texelFetch(uNewFar, at, 0).r;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          ivec2 q = clamp(at + ivec2(i, j), ivec2(0), most);
          vec4 v = texelFetch(uNew, q, 0);
          mean += v;
          square += v * v;
          far = min(far, texelFetch(uNewFar, q, 0).r);
        }
        mean /= 9.0;
        vec4 spread = sqrt(max(square / 9.0 - mean * mean, 0.0)) * 1.6 + 0.02;
        outFar = vec4(far, 0.0, 0.0, 1.0);
        // Where this bit of cloud was in the last picture.
        vec3 way = normalize(mat3(uTurn) * vec3((vAt * 2.0 - 1.0) * uLens.xy + uLens.zw, -1.0));
        vec4 was = uBefore * vec4(way * far, 1.0);
        vec2 there = was.xy / was.w * 0.5 + 0.5;
        float share = was.w <= 0.0 || any(greaterThan(abs(there - 0.5), vec2(0.5))) ? 1.0 : uShare;
        // Nothing to go by yet: softer, not grainier.
        if (share >= 1.0) { outColor = mean; return; }
        vec4 old = clamp(textureLod(uOld, there, 0.0), mean - spread, mean + spread);
        outColor = mix(old, now, share);
      }`, view);

/** Laid over the picture at the distance of the clouds. The second one only tells the depth, so that smoke behind a cloud stays behind it. */
const laid = (view: Record<string, { value: unknown }>, depthOnly: boolean): ShaderMaterial => new ShaderMaterial({
  glslVersion: GLSL3, transparent: true, depthWrite: depthOnly, colorWrite: !depthOnly, uniforms: view,
  vertexShader: 'out vec2 vAt; flat out vec2 vDeep; void main() { vAt = uv; vDeep = vec2(projectionMatrix[2][2], projectionMatrix[3][2]); gl_Position = vec4(position.xy, 0.5, 1.0); }',
  fragmentShader: /* glsl */ `
      layout(location = 0) out vec4 outColor;
      #define gl_FragColor outColor
      in vec2 vAt;
      flat in vec2 vDeep;
      uniform sampler2D uClouds;
      uniform sampler2D uCloudsFar;
      uniform vec4 uLens;
      void main() {
        vec4 cloud = texture(uClouds, vAt);
        if (cloud.a < ${depthOnly ? '0.6' : '0.003'}) { discard; return; }
        // Never nearer than the jet before the camera: deep in a cloud the player must still see their own.
        float far = max(texture(uCloudsFar, vAt).r, 60.0) / length(vec3((vAt * 2.0 - 1.0) * uLens.xy + uLens.zw, 1.0));
        float deep = (vDeep.x * -far + vDeep.y) / far;
        #ifndef USE_REVERSED_DEPTH_BUFFER
          deep = deep * 0.5 + 0.5;
        #endif
        gl_FragDepth = clamp(deep, 0.0, 1.0);
        gl_FragColor = vec4(cloud.rgb / cloud.a, min(cloud.a, 1.0));
        #include <colorspace_fragment>
      }`,
});

export class Clouds {
  /** Goes into the scene. */
  readonly root: Mesh;
  private readonly depth: Mesh;
  private readonly stage = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly screen: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly view = {
    uFrame: { value: 0 }, uLens: { value: new Vector4() }, uTurn: { value: new Matrix4() }, uEyeAt: { value: new Vector3() }, uBefore: { value: new Matrix4() }, uShare: { value: 1 },
    uNew: { value: null as unknown }, uNewFar: { value: null as unknown }, uOld: { value: null as unknown }, uClouds: { value: null as unknown }, uCloudsFar: { value: null as unknown },
    uSize: { value: new Vector2() },
    uCloudSun: { value: new Color() }, uCloudSky: { value: new Color() }, uCloudFloor: { value: new Color() },
  };
  private readonly ways: Record<CloudLevel, ShaderMaterial>;
  private readonly settle = settle(this.view);
  private targets: WebGLRenderTarget[] = [];
  private level: CloudLevel | null = null;
  private readonly lastEye = new Vector3();
  private readonly lastView = new Matrix4();
  private last = 0;
  private fresh = true;

  constructor(palette: Palette) {
    const { view } = this;
    this.ways = { medium: march(palette, QUALITY.medium, view), high: march(palette, QUALITY.high, view) };
    this.screen = new Mesh(new PlaneGeometry(2, 2), this.settle);
    this.screen.frustumCulled = false;
    this.stage.add(this.screen);
    const over = (depthOnly: boolean, order: number): Mesh => {
      const mesh = new Mesh(this.screen.geometry, laid(view, depthOnly));
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      return mesh;
    };
    // First of all that is see-through.
    this.root = over(false, -20);
    this.depth = over(true, -19);
    this.root.add(this.depth);
    this.root.visible = false;
  }

  /** Null for none. */
  set quality(level: CloudLevel | null) {
    if (level === this.level) return;
    this.level = level;
    this.targets.forEach((t) => t.dispose());
    this.targets = [];
  }

  /** What lights them: the sun up there, the sky above, and what comes back from the land below. */
  setLight(sun: Color, sky: Color, floor: Color): void {
    this.view.uCloudSun.value.copy(sun);
    this.view.uCloudSky.value.copy(sky);
    this.view.uCloudFloor.value.copy(floor);
    this.fresh = true;
  }

  /** Draw them for a picture from this camera. To be called just before the scene is drawn. */
  draw(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    const { level, view } = this;
    this.root.visible = level !== null && sunUniforms.uCloudsOn.value > 0;
    if (!this.root.visible || !level) { this.fresh = true; return; }
    const { small } = QUALITY[level];
    const { width, height } = renderer.domElement;
    const [w, h] = [Math.max(1, Math.ceil(width / small)), Math.max(1, Math.ceil(height / small))];
    if (this.targets[0]?.width !== w || this.targets[0].height !== h) {
      this.targets.forEach((t) => t.dispose());
      this.targets = [0, 1, 2].map(() => new WebGLRenderTarget(w, h, { count: 2, type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
      view.uSize.value.set(w, h);
      this.fresh = true;
    }
    camera.updateMatrixWorld();
    const p = camera.projectionMatrixInverse.elements;
    view.uLens.value.set(p[0]!, p[5]!, p[12]!, p[13]!);
    view.uTurn.value.copy(camera.matrixWorld);
    const eye = view.uEyeAt.value.setFromMatrixPosition(camera.matrixWorld);
    const now = performance.now() / 1000;
    const jumped = this.fresh || now - this.last > 0.3 || eye.distanceTo(this.lastEye) > JUMP;
    view.uShare.value = jumped ? 1 : Math.max(0.03, 1 - Math.exp(-(now - this.last) * FORGET));
    this.last = now;
    this.fresh = false;
    // From a place seen from this eye to the last picture.
    view.uBefore.value.copy(this.lastView).multiply(new Matrix4().makeTranslation(eye.x - this.lastEye.x, eye.y - this.lastEye.y, eye.z - this.lastEye.z));
    this.lastEye.copy(eye);
    this.lastView.copy(camera.matrixWorldInverse).setPosition(0, 0, 0).premultiply(camera.projectionMatrix);
    view.uFrame.value++;
    const [raw, a, b] = this.targets as [WebGLRenderTarget, WebGLRenderTarget, WebGLRenderTarget];
    const [to, from] = view.uFrame.value % 2 ? [a, b] : [b, a];
    [view.uNew.value, view.uNewFar.value] = raw.textures;
    view.uOld.value = from.textures[0];
    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    this.screen.material = this.ways[level];
    renderer.setRenderTarget(raw);
    renderer.render(this.stage, this.camera);
    this.screen.material = this.settle;
    renderer.setRenderTarget(to);
    renderer.render(this.stage, this.camera);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(before);
    [view.uClouds.value, view.uCloudsFar.value] = to.textures;
  }
}
