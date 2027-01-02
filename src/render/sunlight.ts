import {
  Data3DTexture, DataTexture, DataUtils, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, type Material, RedFormat, RepeatWrapping, RGFormat, ShaderChunk, UnsignedByteType, Vector2, Vector3,
} from 'three';
import { BILLOWS, HILL_CORNER, HILL_SPAN, HILLS, WEATHER, WISPS } from './sky-maps';
import type { SkyMaps } from './sky-worker';

/*
 * Where the sun does not reach, because a mountain or a cloud is in the way. Everything that is lit asks the same two pictures: the shade of the land,
 * worked out once for each time of day, and the clouds seen from above, which drift with the wind.
 */

/** Clouds lie between these heights, m. Flat below, heaped up above. */
export const CLOUD_BASE = 2300;
export const CLOUD_TOP = 3900;
/** After how many m the clouds repeat. */
export const WEATHER_SPAN = 30_000;
/** They drift this fast, m/s. */
const WIND = { x: 9, z: 4 };
/** Seconds in which shade and clouds come in once they have been worked out. */
const COMING = 2;
/** What is left of the sun under the thickest cloud. */
const DARKEST = 0.18;

const texture = <T extends DataTexture | Data3DTexture>(map: T): T => {
  map.minFilter = map.magFilter = LinearFilter;
  return map;
};
const cube = (): Data3DTexture => {
  const map = texture(new Data3DTexture(new Uint8Array(1), 1, 1, 1));
  Object.assign(map, { format: RedFormat, type: UnsignedByteType, wrapS: RepeatWrapping, wrapT: RepeatWrapping, wrapR: RepeatWrapping, unpackAlignment: 1 });
  return map;
};
const flat = (): DataTexture => {
  const map = texture(new DataTexture(new Uint8Array(2), 1, 1, RGFormat, UnsignedByteType));
  Object.assign(map, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, unpackAlignment: 1 });
  return map;
};

/** Shared by everything that the sun lights. */
export const sunUniforms = {
  uSunWay: { value: new Vector3(0, 1, 0) },
  uHills: { value: null as DataTexture | null }, uHillsOn: { value: 0 },
  uWeather: { value: flat() }, uCloudsOn: { value: 0 }, uWind: { value: new Vector2() },
};
export const cloudShapes = { uBillows: { value: cube() }, uWisps: { value: cube() } };

/** How far a cloud's shade is from the cloud, for each m of height. A sun near the horizon would throw it into another country. */
const SLANT = /* glsl */ 'uSunWay.xz / max(uSunWay.y, 0.3)';
/** `sunAt`: how much of the sun reaches a place on the map, past mountains and clouds, 0 to 1. */
export const SUN_GLSL = /* glsl */ `
      uniform vec3 uSunWay;
      uniform sampler2D uHills;
      uniform float uHillsOn;
      uniform sampler2D uWeather;
      uniform float uCloudsOn;
      uniform vec2 uWind;
      float sunAt(vec3 at) {
        float lit = 1.0;
        if (uHillsOn > 0.0) {
          vec2 p = (at.xz - vec2(${HILL_CORNER.x.toFixed(1)}, ${HILL_CORNER.z.toFixed(1)})) / ${HILL_SPAN.toFixed(1)};
          if (all(lessThan(abs(p - 0.5), vec2(0.499)))) {
            vec2 shade = textureLod(uHills, p, 0.0).rg;
            lit = 1.0 - uHillsOn * (1.0 - smoothstep(shade.r - shade.g, shade.r + shade.g, at.y + 4.0));
          }
        }
        if (uCloudsOn > 0.0 && at.y < ${CLOUD_TOP.toFixed(1)}) {
          vec2 over = at.xz + ${SLANT} * max(${(CLOUD_BASE + 300).toFixed(1)} - at.y, 0.0) + uWind;
          float much = textureLod(uWeather, over / ${WEATHER_SPAN.toFixed(1)}, 0.0).r;
          // Further off than clouds are drawn they throw no shade either.
          lit *= 1.0 - uCloudsOn * (1.0 - smoothstep(24000.0, 40000.0, distance(at, cameraPosition))) * ${(1 - DARKEST).toFixed(2)} * smoothstep(0.06, 0.5, much) * (1.0 - smoothstep(${CLOUD_BASE.toFixed(1)}, ${CLOUD_TOP.toFixed(1)}, at.y));
        }
        return lit;
      }
`;
/** What is left in the shade is the light of the sky, and that is bluer. */
export const SHADED_GLSL = /* glsl */ 'vec3 shaded(float lit) { return mix(vec3(0.4, 0.45, 0.55), vec3(1.0), lit); }';

const LIT = 'getDirectionalLightInfo( directionalLight, directLight );';
const plain = new WeakMap<Material, Material['onBeforeCompile']>();
/** What the material did to its shader before `takeSun`. */
export const ownCompile = (material: Material): Material['onBeforeCompile'] => plain.get(material) ?? material.onBeforeCompile;
/** Let one of the lit materials of Three.js stand in the shade of mountains and clouds. For a jet, `takeShade` does it along with its own shade. */
export function takeSun(material: Material): void {
  if (plain.has(material)) return;
  const own = material.onBeforeCompile;
  plain.set(material, own);
  material.onBeforeCompile = (shader, renderer) => {
    own.call(material, shader, renderer);
    Object.assign(shader.uniforms, sunUniforms);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `${SUN_GLSL}\nvoid main() {`).replace('#include <lights_fragment_begin>', `
        float sunHere = sunAt(cameraPosition - vViewPosition * mat3(viewMatrix));
        ${ShaderChunk.lights_fragment_begin.replace(LIT, `${LIT}\n\t\tdirectLight.color *= sunHere;`)}`);
  };
  const key = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey() : own.toString();
  material.customProgramCacheKey = () => `${key} sun`;
}

/** Keeps all this up to date. */
export class Sunlight {
  private readonly hills = new Map<string, DataTexture>();
  private sky: Uint8Array | null = null;
  private time = '';
  private at = 0;
  private drift = { from: performance.now() / 1000 };
  /** How far clouds have come in, and whether they are wanted. */
  private here = 0;
  clouds = true;

  /** `ground` takes the heights of the land and where water gathers on it, worked out along with the shade. */
  constructor(suns: Record<string, Vector3>, ground: (heights: Uint16Array<ArrayBuffer>, water: Uint8Array<ArrayBuffer>) => void) {
    const tell = ({ data }: MessageEvent<SkyMaps>): void => {
      if ('weather' in data) {
        this.sky = data.weather;
        const fill = (map: DataTexture | Data3DTexture, image: object, mips = false): void => {
          map.dispose();
          Object.assign(map, { image, generateMipmaps: mips, minFilter: mips ? LinearMipmapLinearFilter : LinearFilter, needsUpdate: true });
        };
        fill(sunUniforms.uWeather.value, { data: data.weather, width: WEATHER, height: WEATHER });
        fill(cloudShapes.uBillows.value, { data: data.billows, width: BILLOWS, height: BILLOWS, depth: BILLOWS }, true);
        fill(cloudShapes.uWisps.value, { data: data.wisps, width: WISPS, height: WISPS, depth: WISPS }, true);
        return;
      }
      if ('water' in data) return ground(data.heights, data.water);
      const map = texture(new DataTexture(data.shade, HILLS, HILLS, RGFormat, HalfFloatType));
      map.needsUpdate = true;
      this.hills.set(data.name, map);
      if (data.name === this.time) this.setTime(this.time, sunUniforms.uSunWay.value);
    };
    // One for the clouds and one for the mountains, and both are gone when they are done.
    const ways = Object.fromEntries(Object.entries(suns).map(([name, { x, y, z }]) => [name, { x, y, z }]));
    for (const [job, parts] of [[null, 1], [ways, Object.keys(ways).length + 1]] as const) {
      const worker = new Worker(new URL('./sky-worker.ts', import.meta.url), { type: 'module' });
      let left: number = parts;
      worker.onmessage = (event: MessageEvent<SkyMaps>) => {
        tell(event);
        if (--left === 0) worker.terminate();
      };
      worker.postMessage(job);
    }
  }

  setTime(time: string, sun: Vector3): void {
    this.time = time;
    sunUniforms.uSunWay.value.copy(sun);
    const hills = this.hills.get(time);
    if (!hills) sunUniforms.uHillsOn.value = 0;
    sunUniforms.uHills.value = hills ?? null;
  }

  /** `now` in s. */
  update(now: number): void {
    const step = Math.min(0.1, Math.max(0, now - this.at)) / COMING;
    this.at = now;
    const { uHillsOn, uCloudsOn, uHills, uWind } = sunUniforms;
    if (uHills.value) uHillsOn.value = Math.min(1, uHillsOn.value + step);
    this.here = this.sky && this.clouds ? Math.min(1, this.here + step) : 0;
    uCloudsOn.value = this.here;
    const since = now - this.drift.from;
    // Kept small, or the numbers get coarse; it goes round without a jump.
    uWind.value.set((-since * WIND.x) % WEATHER_SPAN, (-since * WIND.z) % WEATHER_SPAN);
  }

  /** The same as `sunAt` in the shader, for what is lit as a whole. */
  reaches({ x, y, z }: { x: number; y: number; z: number }): number {
    const { uHillsOn, uCloudsOn, uWind, uSunWay: { value: sun } } = sunUniforms;
    const smooth = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    let lit = 1;
    const hills = this.hills.get(this.time)?.image.data as Uint16Array | undefined;
    const [i, j] = [Math.floor(((x - HILL_CORNER.x) / HILL_SPAN) * HILLS), Math.floor(((z - HILL_CORNER.z) / HILL_SPAN) * HILLS)];
    if (hills && i >= 0 && j >= 0 && i < HILLS && j < HILLS) {
      const at = (j * HILLS + i) * 2;
      const [top, soft] = [DataUtils.fromHalfFloat(hills[at]!), DataUtils.fromHalfFloat(hills[at + 1]!)];
      lit -= uHillsOn.value * (1 - smooth(top - soft, top + soft, y + 4));
    }
    if (this.sky && y < CLOUD_TOP) {
      const slant = Math.max(CLOUD_BASE + 300 - y, 0) / Math.max(sun.y, 0.3);
      const place = (v: number): number => ((Math.floor((v / WEATHER_SPAN) * WEATHER) % WEATHER) + WEATHER) % WEATHER;
      const much = this.sky[(place(z + sun.z * slant + uWind.value.y) * WEATHER + place(x + sun.x * slant + uWind.value.x)) * 2]! / 255;
      lit *= 1 - uCloudsOn.value * (1 - DARKEST) * smooth(0.06, 0.5, much) * (1 - smooth(CLOUD_BASE, CLOUD_TOP, y));
    }
    return lit;
  }

  /** From the seat the whole inside is lit by `reaches`, so nothing there must ask again. */
  private held = [0, 0];
  hold(on: boolean): void {
    const { uHillsOn, uCloudsOn } = sunUniforms;
    if (on) {
      this.held = [uHillsOn.value, uCloudsOn.value];
      uHillsOn.value = uCloudsOn.value = 0;
    } else [uHillsOn.value, uCloudsOn.value] = this.held as [number, number];
  }
}
