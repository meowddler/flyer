import { carve, DEPTH } from './canyons';
import { clamp } from './math';

/** How high the sea stands, m. The airbase is at 0, a little above it. */
export const SEA = -12;
/** Nothing on the map is higher, m. */
export const HIGHEST = 4200;
/** The land is flat triangles between spots this far apart, m: what is drawn close by and what is solid are the same ones. */
export const GRID = 16;
/** The map: its middle, and how far the land can reach from there, m. The airbase lies to the west of the middle. */
export const MAP = { x: 8000, z: -6000, reach: 32_000 } as const;

// ---- Noise. Only sums, products and whole numbers, so that every computer gets the same land.

const GRADIENTS: readonly (readonly [number, number])[] = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071],
];
function corner(i: number, j: number, seed: number, x: number, z: number): number {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  const g = GRADIENTS[h & 7]!;
  return g[0] * x + g[1] * z;
}
/** Smooth hills and hollows about one unit apart, from about -1 to 1. */
function noise(x: number, z: number, seed: number): number {
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [x - i, z - j];
  const [a, b] = [u * u * u * (u * (u * 6 - 15) + 10), v * v * v * (v * (v * 6 - 15) + 10)];
  const near = corner(i, j, seed, u, v) * (1 - a) + corner(i + 1, j, seed, u - 1, v) * a;
  const far = corner(i, j + 1, seed, u, v - 1) * (1 - a) + corner(i + 1, j + 1, seed, u - 1, v - 1) * a;
  return (near * (1 - b) + far * b) * 1.5;
}
/** Hills with smaller hills on them. */
function hills(x: number, z: number, seed: number, layers: number): number {
  let [sum, size] = [0, 1];
  for (let k = 0; k < layers; k++) {
    sum += noise(x / size, z / size, seed + k) * size;
    size *= 0.47;
  }
  return sum;
}
/** Sharp ridges with smaller ones running off them, 0 to about 1. */
function ridges(x: number, z: number, seed: number, layers: number): number {
  let [sum, size, height, last] = [0, 1, 0.55, 1];
  for (let k = 0; k < layers; k++) {
    const n = noise(x / size, z / size, seed + k);
    // Rounded at the very top, more on the small ones: an edge finer than the grid would look like a row of teeth.
    const round = Math.max(0.05, 0.013 / size);
    const r = 1 + round - Math.sqrt(n * n + round * round);
    const sharp = r * r * r;
    sum += sharp * height * last;
    // Ridges grow on ridges, and the valleys stay smooth.
    last = clamp(sharp * 1.6, 0, 1);
    size *= 0.48;
    height *= 0.5;
  }
  return sum;
}
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0 up to `from`, 1 past `to`, and smooth between. */
function smooth(from: number, to: number, x: number): number {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}
/** How much a place belongs to an oval region, 1 in its middle and 0 outside. */
function region(x: number, z: number, cx: number, cz: number, rx: number, rz: number, edge = 0.4): number {
  const out = Math.sqrt(((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2);
  // Its border is ragged. Far outside there is no need to work that out.
  return out > 1.8 ? 0 : 1 - smooth(1 - edge, 1, out + 0.3 * noise(x / 8, z / 8, 91) + 0.12 * noise(x / 2.5, z / 2.5, 92));
}

// ---- The map, in km from the airbase: +x east, +z south.

/** Room for the airbase and its approaches, where the ground is dead level. */
const BASE = { west: -1.2, east: 3.9, north: -5, south: 1.6 } as const;
/** Between here jets come in to land, km. */
const APPROACH = { west: -0.3, east: 1.4 } as const;
/** Kept level for a second airbase one day: its middle, half its size, and its height, m. */
export const SECOND_BASE = { x: 20_500, z: 8500, reach: 1900, height: 30 } as const;
/** The dry countries of the canyons: middle and half their size, km. They are drawn in sandstone. */
export const DRY = [{ x: -2.5, z: -18, rx: 13, rz: 10 }, { x: 16, z: 17, rx: 16, rz: 6.5 }] as const;
/** The water between the two lands: the middle of the strait, km, from the north round to the west. The runways' south ends look over it. */
const STRAIT: readonly (readonly [number, number])[] = [[13, -44], [11.2, -30], [12.6, -18], [12.8, -8], [10.2, 2], [4.5, 9.2], [-4, 11.6], [-13, 14.8], [-24, 22], [-32, 30]];
const STRAIT_WIDTH = 4;

/** How far a spot is from the middle of the strait, km. */
function toStrait(x: number, z: number): number {
  let least = Infinity;
  for (let i = 1; i < STRAIT.length; i++) {
    const [[ax, az], [bx, bz]] = [STRAIT[i - 1]!, STRAIT[i]!];
    const [dx, dz] = [bx - ax, bz - az];
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    least = Math.min(least, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
  }
  return Math.sqrt(least);
}

/** Peaks with valleys winding between them, m. */
function mountains(x: number, z: number, seed: number, top: number): number {
  const valley = smooth(0.02, 0.36, Math.abs(noise(x / 8.5, z / 8.5, seed) + 0.1 * noise(x / 2, z / 2, seed + 1)));
  return ridges(x / 6, z / 6, seed + 3, 6) * top * mix(0.16, 1, valley) + 40;
}

/** The height of the land at a spot, m, straight from the noise. `Terrain` keeps what it has worked out: ask that. */
export function shapeOf(xm: number, zm: number): number {
  const [x, z] = [xm / 1000, zm / 1000];
  const [bx, bz] = [Math.max(BASE.west - x, x - BASE.east, 0), Math.max(BASE.north - z, z - BASE.south, 0)];
  // Longer north and south, where jets come in to land.
  const away = Math.sqrt(bx * bx + (bz * 0.55) ** 2);
  if (away === 0) return 0;

  // Nothing on a real map runs in straight lines.
  const wx = x + 1.3 * hills(x / 7, z / 7, 11, 2);
  const wz = z + 1.3 * hills(x / 7 + 40, z / 7, 21, 2);

  // How far inland, km; less than 0 is out at sea. Sea all round, and a strait with islands in it.
  const edge = (1 - Math.sqrt(((wx - 8) / 29) ** 2 + ((wz + 6) / 28.5) ** 2)) * 28 + 3.4 * hills(x / 10, z / 10, 35, 3) - 0.4;
  const strait = Math.max(toStrait(wx, wz) - STRAIT_WIDTH / 2 - 0.7 * noise(x / 6, z / 6, 32), (noise(x / 2.6, z / 2.6, 33) - 0.62) * 3);
  let inland = Math.min(edge, strait) + 0.5 * hills(x / 2.2, z / 2.2, 34, 3);
  inland = Math.max(inland, 1.6 - away);
  // The same slope on both sides of the water's edge, or the coast would follow the squares of the grid.
  if (inland < 0) return Math.max(-160, SEA + inland * 60);

  const calm = smooth(0, 4.2, away);
  // Hills everywhere but at the base: no empty plains.
  let height = calm * (30 + 40 * (0.6 + hills(x / 2.4, z / 2.4, 41, 3)));
  height += calm * smooth(0.8, 4, away) * (0.8 + 0.5 * noise(x / 9, z / 9, 48)) * 430 * Math.max(0, hills(x / 3.3, z / 3.3, 45, 6) + 0.38);
  for (const { x: cx, z: cz, rx, rz, seed, top } of PEAKS) {
    const here = region(wx, wz, cx, cz, rx, rz, 0.6) * smooth(0.6, 3.8, away);
    if (here > 0) height = mix(height, mountains(wx, wz, seed, top), here);
  }
  // Table land round the canyons, and the canyons cut into it.
  const rim = DEPTH * (1.06 + 0.3 * hills(x / 2.1, z / 2.1, 51, 4));
  let table = 0;
  for (const { x: cx, z: cz, rx, rz } of DRY) table = Math.max(table, region(wx, wz, cx, cz, rx, rz, 0.45));
  // Never in the way of a landing from the north.
  const lift = smooth(0.7, 3, away);
  if (table > 0) height = mix(height, rim + 0.55 * height, table * lift);
  height = carve(height, xm, zm, rim, lift, hills(x / 0.42, z / 0.42, 57, 3));

  // Nothing stands in the way of a landing: under the approaches the land stays below half of a normal glide path.
  if (bz > 0) {
    const beside = Math.max(smooth(0.4, 3.4, Math.max(APPROACH.west - x, x - APPROACH.east, 0) + 0.8 * noise(x / 3, z / 3, 58)), smooth(8, 13, bz), 1 - smooth(0, 1.2, bz));
    const most = 24 * bz;
    // Pressed down, not cut off, so that hills stay hills.
    if (beside < 1 && height > 0) height = mix((most * height) / (height + 0.5 * most), height, beside);
  }

  const second = Math.sqrt((xm - SECOND_BASE.x) ** 2 + (zm - SECOND_BASE.z) ** 2);
  height = mix(SECOND_BASE.height, height, smooth(SECOND_BASE.reach, SECOND_BASE.reach * 1.8, second));
  // Down to the beach, or a cliff where high ground meets the sea.
  const dry = smooth(0, 0.45, inland);
  return mix(SEA + inland * 60, height, dry);
}

/** Where the mountains stand: middle and half their size, km. The big ones are across the water; the others look down on the airbase from the west. */
const PEAKS = [
  { x: -14, z: 0.5, rx: 11, rz: 11.5, seed: 61, top: 2900 },
  { x: 25, z: -12, rx: 13, rz: 15, seed: 71, top: 4300 },
  { x: 2, z: -30, rx: 9, rz: 5, seed: 65, top: 1700 },
] as const;

/** Squares of the grid kept together. */
const TILE = 64;
/** More than a flight needs at once, a few MB. */
const MOST_TILES = 900;

/** The land. It works out only the spots it is asked about and remembers them; the answers never depend on what was asked before. */
export class Terrain {
  private tiles = new Map<number, Float32Array>();

  constructor(private readonly shape: (x: number, z: number) => number = shapeOf) {}

  /** Of a corner of the grid. */
  private spot(i: number, j: number): number {
    const [a, b] = [Math.floor(i / TILE), Math.floor(j / TILE)];
    const key = (a + 4096) * 8192 + b + 4096;
    let tile = this.tiles.get(key);
    if (!tile) {
      if (this.tiles.size >= MOST_TILES) this.tiles.clear();
      tile = new Float32Array(TILE * TILE).fill(NaN);
      this.tiles.set(key, tile);
    }
    const at = (j - b * TILE) * TILE + i - a * TILE;
    let height = tile[at]!;
    if (height !== height) height = tile[at] = this.shape(i * GRID, j * GRID);
    return height;
  }

  /** Height of the land, or of the sea bed, m. */
  land(x: number, z: number): number {
    const [p, q] = [x / GRID, z / GRID];
    const [i, j] = [Math.floor(p), Math.floor(q)];
    const [u, v] = [p - i, q - j];
    const [a, d] = [this.spot(i, j), this.spot(i + 1, j + 1)];
    // Each square is two triangles, cut from its north-west to its south-east corner.
    return u > v ? a + (this.spot(i + 1, j) - a) * (u - v) + (d - a) * v : a + (this.spot(i, j + 1) - a) * (v - u) + (d - a) * u;
  }

  /** Height of whatever a jet would hit, land or water, m. */
  surface(x: number, z: number): number {
    return Math.max(SEA, this.land(x, z));
  }

  isWater(x: number, z: number): boolean {
    return this.land(x, z) < SEA;
  }
}
