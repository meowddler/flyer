import type { Vector3 } from 'three';

/*
 * The colour of the sky from what makes it: sunlight scattered by the air itself (Rayleigh: blue far more than red), by mist (Mie: all colours alike,
 * and mostly straight on, hence the glare round the sun), and held back by ozone high up. The air gets thinner with height. Worked out once for each
 * time of day, for rays from the horizon up to straight above. How it changes round the sun is left to the shader, which needs only an angle for it.
 */

/** What a km of air at sea level scatters of red, green and blue light. */
const RAYLEIGH = [5.8e-3, 13.5e-3, 33.1e-3] as const;
/** What a km of the ozone layer swallows. */
const OZONE = [1e-3, 3.4e-3, 0.14e-3] as const;
/** Mist lets this much more light through than it scatters. */
const MIST_LOSS = 1.11;
const EARTH = 6360;
const TOP = 80;
/** Height the sky is seen from, km. */
const EYE = 0.5;
/** Rays from the horizon up. The sine of the angle is the square of the place in the table: most of them are low, where the sky changes fastest. */
export const RAYS = 64;
/** After how many km the haze over the land has thinned to about a third. */
export const HAZE_HEIGHT = 3.5;

type Three = [number, number, number];
/** How much air, mist and ozone there is at a height, km, against the thickest. */
const thickness = (h: number): Three => [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)];
/** The height after so many km on a ray that leaves height `h` with this sine of its angle. */
const heightAt = (h: number, up: number, way: number): number => Math.sqrt((EARTH + h) ** 2 + way * way + 2 * (EARTH + h) * up * way) - EARTH;
const wayOut = (h: number, up: number): number => {
  const r = EARTH + h;
  return -r * up + Math.sqrt(r * r * up * up + (EARTH + TOP) ** 2 - r * r);
};
const left = (mist: number, [air, haze, ozone]: Three): Three =>
  [0, 1, 2].map((i) => Math.exp(-(RAYLEIGH[i]! * air + mist * MIST_LOSS * haze + OZONE[i]! * ozone))) as Three;

/** How much of the sun's red, green and blue reaches a height, km. */
export function sunThrough(h: number, up: number, mist: number): Three {
  const sum: Three = [0, 0, 0];
  const out = wayOut(h, up);
  const steps = 40;
  for (let i = 0; i < steps; i++) {
    const [a, b] = [(i / steps) ** 2 * out, ((i + 1) / steps) ** 2 * out];
    thickness(heightAt(h, up, (a + b) / 2)).forEach((t, k) => { sum[k]! += t * (b - a); });
  }
  return left(mist, sum);
}

export interface Air {
  /** RAYS numbers in fours for each of three rows: light from the air, from mist, and light scattered more than once. */
  table: Float32Array;
  /** What a m of air at sea level takes away of each colour. */
  haze: Three;
}

/** `mist` is what it scatters in a km at sea level, `power` how bright the sun is. */
export function airOf(sun: Pick<Vector3, 'y'>, mist: number, power: number): Air {
  const table = new Float32Array(RAYS * 3 * 4).fill(1);
  const levels = 48;
  const lit = Array.from({ length: levels + 1 }, (_, i) => sunThrough((i / levels) ** 2 * TOP, sun.y, mist));
  const litAt = (h: number, k: number): number => {
    const at = Math.sqrt(Math.min(1, Math.max(0, h / TOP))) * levels;
    const i = Math.min(levels - 1, Math.floor(at));
    return lit[i]![k]! + (lit[i + 1]![k]! - lit[i]![k]!) * (at - i);
  };
  for (let ray = 0; ray < RAYS; ray++) {
    const up = (ray / (RAYS - 1)) ** 2;
    const out = wayOut(EYE, up);
    const passed: Three = [0, 0, 0];
    const sums = [[0, 0, 0], [0, 0, 0], [0, 0, 0]] as [Three, Three, Three];
    const steps = 48;
    for (let i = 0; i < steps; i++) {
      const [a, b] = [(i / steps) ** 2 * out, ((i + 1) / steps) ** 2 * out];
      const h = heightAt(EYE, up, (a + b) / 2);
      const here = thickness(h);
      here.forEach((t, k) => { passed[k]! += (t * (b - a)) / 2; });
      const seen = left(mist, passed);
      here.forEach((t, k) => { passed[k]! += (t * (b - a)) / 2; });
      for (let k = 0; k < 3; k++) {
        const [air, haze] = [RAYLEIGH[k]! * here[0], mist * here[1]];
        sums[0][k]! += seen[k]! * litAt(h, k) * air * (b - a);
        sums[1][k]! += seen[k]! * litAt(h, k) * haze * (b - a);
        // Light that has been scattered before comes from all sides, and has taken other, clearer ways.
        sums[2][k]! += seen[k]! * litAt(h, k) ** 0.65 * 0.05 * (air + haze) * (b - a);
      }
    }
    sums.forEach((sum, row) => sum.forEach((v, k) => { table[(row * RAYS + ray) * 4 + k] = v * power; }));
  }
  return { table, haze: RAYLEIGH.map((r) => (r + mist * MIST_LOSS) / 1000) as Three };
}
