import { Color, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, ShaderChunk, Vector3, Vector4 } from 'three';
import { type Air, HAZE_HEIGHT, RAYS } from './air';

/** What the sky and the ground are painted with. */
export const createPalette = () => ({
  uHorizon: { value: new Color() }, uGlow: { value: new Color() }, uZenith: { value: new Color() }, uSun: { value: new Vector3() }, uTint: { value: new Color() },
  /** How much the lamps count: 0 by day, 1 in the evening. */
  uNight: { value: 0 },
  /** What a m of haze takes away of each colour, and by how much it thins for each m up. */
  uHaze: { value: new Vector4(0, 0, 0, 1 / (HAZE_HEIGHT * 1000)) },
  uSky: { value: skyTable() },
});
export type Palette = ReturnType<typeof createPalette>;

/** Steps from straight into the sun to straight away from it. */
const ANGLES = 96;
function skyTable(): DataTexture {
  const map = new DataTexture(new Uint16Array(RAYS * ANGLES * 4).fill(DataUtils.toHalfFloat(1)), RAYS, ANGLES, RGBAFormat, HalfFloatType);
  map.minFilter = map.magFilter = LinearFilter;
  return map;
}

/** How much mist sends light straight on. */
const G = 0.72;
/** The colour of the sky along a ray of the table, at this cosine from the sun. Soft up to white, like film. */
function skyColor(table: Float32Array, ray: number, c: number): Color {
  const [air, mist] = [0.0597 * (1 + c * c), (0.0796 * (1 - G * G)) / (1 + G * G - 2 * G * c) ** 1.5];
  const [r, g, b] = [0, 1, 2].map((k) => 1 - Math.exp(-(table[ray * 4 + k]! * air + table[(RAYS + ray) * 4 + k]! * mist + table[(2 * RAYS + ray) * 4 + k]!))) as [number, number, number];
  return new Color(r, g, b);
}
/** The colour of the horizon at this cosine from the sun. */
export const horizonAt = ({ table }: Air, c: number): Color => skyColor(table, 0, c);

/** Put the air of a time of day into a palette. */
export function takeAir(palette: Palette, { table, haze }: Air): void {
  const map = palette.uSky.value;
  const data = map.image.data as Uint16Array;
  for (let row = 0; row < ANGLES; row++) for (let ray = 0; ray < RAYS; ray++) {
    skyColor(table, ray, 1 - 2 * (row / (ANGLES - 1)) ** 2).toArray().forEach((v, k) => { data[(row * RAYS + ray) * 4 + k] = DataUtils.toHalfFloat(v); });
  }
  map.needsUpdate = true;
  palette.uHaze.value.set(...haze, palette.uHaze.value.w);
}

const PLACE = (n: number): string => `* ${(n - 1).toFixed(1)} + 0.5) / ${n.toFixed(1)}`;
/** Shared by the sky and the haze over the ground, so that they meet without a seam. `throughAir` is how a colour looks from so far away. */
export const HORIZON_GLSL = /* glsl */ `
      uniform vec3 uSun;
      uniform vec4 uHaze;
      uniform sampler2D uSky;
      // The sky in any direction; below the horizon as on it. \`c\` is the cosine of the angle from the sun.
      vec3 skyAt(float up, float c) { return textureLod(uSky, vec2((sqrt(clamp(up, 0.0, 1.0)) ${PLACE(RAYS)}, (sqrt(max(0.5 - 0.5 * c, 0.0)) ${PLACE(ANGLES)}), 0.0).rgb; }
      vec3 horizon(vec3 to) { return skyAt(0.0, dot(normalize(to), uSun)); }
      // How much of each colour comes through the air from there.
      vec3 clearness(vec3 to) {
        float rise = to.y * uHaze.w;
        float low = abs(rise) < 0.02 ? 1.0 - 0.5 * rise : (1.0 - exp(-rise)) / rise;
        float far = length(to);
        // Where the sea ends it always meets the sky.
        return exp(-uHaze.rgb * (far * low * exp(-max(cameraPosition.y, 0.0) * uHaze.w))) * (1.0 - smoothstep(50000.0, 170000.0, far));
      }
      vec3 throughAir(vec3 color, vec3 to) { return mix(horizon(to), color, clearness(to)); }`;

/*
 * The same haze on everything that Three.js draws itself: jets, buildings, trees. `fogDensity` is how thick it is at the eye's height. Its colours are
 * already coded as on a screen here, so they go back to light first.
 */
const BACK = 'mix(C / 12.92, pow((max(C, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, C))';
ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\nuniform vec3 fogColor;\nvarying float vFogDepth;\nuniform float fogDensity;\n#endif';
ShaderChunk.fog_fragment = /* glsl */ `
      #ifdef USE_FOG
      {
        vec3 clear = exp(-vFogDepth * fogDensity * vec3(1.1, 1.9, 3.9) * 1e-5);
        vec3 lit = max(mix(${BACK.replaceAll('C', 'fogColor')}, ${BACK.replaceAll('C', 'gl_FragColor.rgb')}, clear), 0.0);
        gl_FragColor.rgb = mix(lit * 12.92, 1.055 * pow(lit, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lit));
      }
      #endif`;

/** The light of the sky on matt surfaces is the scene's own lamp for it: the picture of the sky is only for what shines. */
ShaderChunk.lights_fragment_maps = ShaderChunk.lights_fragment_maps.replace('irradiance += getIBLIrradiance( geometryNormal );', '');

/** Random numbers and soft noise from a place on the ground. */
export const NOISE_GLSL = /* glsl */ `
      float hash(vec2 c) {
        vec3 p = fract(vec3(c.xyx) * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float noise(vec2 p) {
        vec2 c = floor(p);
        vec2 f = fract(p);
        f *= f * (3.0 - 2.0 * f);
        return mix(mix(hash(c), hash(c + vec2(1, 0)), f.x), mix(hash(c + vec2(0, 1)), hash(c + 1.0), f.x), f.y);
      }`;
