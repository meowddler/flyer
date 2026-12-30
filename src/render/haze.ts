import { Color, Vector3 } from 'three';

export const FOG_DENSITY = 3.4e-5;

/** What the sky and the ground are painted with. */
export const createPalette = () => ({
  uHorizon: { value: new Color() }, uGlow: { value: new Color() }, uZenith: { value: new Color() }, uSun: { value: new Vector3() }, uTint: { value: new Color() },
  /** How much the lamps count: 0 by day, 1 in the evening. */
  uNight: { value: 0 },
});
export type Palette = ReturnType<typeof createPalette>;

/** Shared by the sky and the haze over the ground, so that they meet without a seam. */
export const HORIZON_GLSL = /* glsl */ `
      uniform vec3 uHorizon;
      uniform vec3 uGlow;
      uniform vec3 uSun;
      vec3 horizon(vec3 to) {
        float facing = max(dot(normalize(to.xz + 1e-5), normalize(uSun.xz)), 0.0);
        return mix(uHorizon, uGlow, facing * facing);
      }`;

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
