import { clamp } from '../sim/math';
import { COLD, DRY, MAP, SEA } from '../sim/terrain';

/** Side of the square shown on the map, m, and of its picture, pixels. */
export const MAP_SPAN = 68_000;
export const MAP_SIZE = 1100;

type Shade = readonly [number, number, number];
const mix = (a: Shade, b: Shade, t: number): Shade => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const DEEP: Shade = [22, 50, 74];
const SHALLOW: Shade = [52, 104, 126];
/** By height, m. */
const LAND: readonly (readonly [number, Shade])[] = [[SEA, [196, 182, 140]], [-6, [104, 128, 78]], [150, [112, 132, 80]], [500, [130, 130, 88]], [1100, [128, 120, 100]], [1900, [150, 146, 140]], [2400, [232, 236, 240]]];

/** Rows of the picture from `from` up to `to`: the land from above, north up, lit from the north-west as on a paper map. */
export function paintMap(shape: (x: number, z: number) => number, from: number, to: number): Uint8ClampedArray<ArrayBuffer> {
  const step = MAP_SPAN / MAP_SIZE;
  const wide = MAP_SIZE + 1;
  const heights = new Float32Array(wide * (to - from + 1));
  const [x0, z0] = [MAP.x - MAP_SPAN / 2, MAP.z - MAP_SPAN / 2];
  for (let j = from; j <= to; j++) for (let i = 0; i < wide; i++) heights[(j - from) * wide + i] = shape(x0 + i * step, z0 + j * step);
  const out = new Uint8ClampedArray(MAP_SIZE * (to - from) * 4);
  for (let j = from; j < to; j++) for (let i = 0; i < MAP_SIZE; i++) {
    const at = (j - from) * wide + i;
    const h = heights[at]!;
    let color: Shade;
    if (h < SEA) color = mix(SHALLOW, DEEP, clamp((SEA - h) / 90, 0, 1));
    else {
      const k = LAND.findIndex(([top]) => h < top);
      const [low, high] = [LAND[k - 1] ?? LAND.at(-1)!, LAND[k] ?? LAND.at(-1)!];
      color = k < 0 ? high[1] : mix(low[1], high[1], (h - low[0]) / (high[0] - low[0]));
      const [x, z] = [(x0 + i * step) / 1000, (z0 + j * step) / 1000];
      const dry = Math.min(...DRY.map((d) => Math.hypot((x - d.x) / d.rx, (z - d.z) / d.rz)));
      if (h > 0 && h < 1100) color = mix(color, [172, 128, 88], 0.75 * clamp((1.1 - dry) / 0.35, 0, 1));
      const cold = clamp((COLD.far - Math.hypot(x * 1000 - COLD.x, z * 1000 - COLD.z)) / (COLD.far - COLD.near), 0, 1);
      color = mix(color, [214, 220, 227], cold * 0.8);
      const [gx, gz] = [(heights[at + 1]! - h) / step, (heights[at + wide]! - h) / step];
      const light = clamp((1 + (gx + gz) * 0.75) / Math.sqrt(1 + gx * gx + gz * gz), 0.3, 1.35);
      color = [color[0] * light, color[1] * light, color[2] * light];
    }
    out.set([...color, 255], ((j - from) * MAP_SIZE + i) * 4);
  }
  return out;
}
