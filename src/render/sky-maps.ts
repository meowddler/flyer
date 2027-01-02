import { MAP, SEA } from '../sim/terrain';

/* What the shade of mountains and the clouds are made from: plain numbers, worked out away from the game in `sky-worker.ts`. */

/** Places along each side of the map at which the shade of the mountains is known: one every 62.5 m. */
export const HILLS = 1024;
export const HILL_SPAN = MAP.reach * 2;
export const HILL_CORNER = { x: MAP.x - MAP.reach, z: MAP.z - MAP.reach } as const;
const STEP = HILL_SPAN / HILLS;
/** The sun's disc is so wide, rad. */
const SUN_WIDTH = 0.0093;

/** Heights of the land at the middle of each place, row by row from the north-west. */
export function hillHeights(shape: (x: number, z: number) => number): Float32Array {
  const out = new Float32Array(HILLS * HILLS);
  for (let j = 0; j < HILLS; j++) for (let i = 0; i < HILLS; i++) out[j * HILLS + i] = Math.max(SEA, shape(HILL_CORNER.x + (i + 0.5) * STEP, HILL_CORNER.z + (j + 0.5) * STEP));
  return out;
}

/**
 * Up to which height each place lies in the shade of the land, and half the height over which that edge is soft, m, in pairs. The shade is carried
 * on from place to place, away from the sun, sinking as the sun stands; the further from the hill that throws it, the softer its edge.
 */
export function hillShade(heights: Float32Array, sun: { x: number; y: number; z: number }): Float32Array {
  const out = new Float32Array(HILLS * HILLS * 2);
  const alongX = Math.abs(sun.x) > Math.abs(sun.z);
  const [main, side] = alongX ? [sun.x, sun.z] : [sun.z, sun.x];
  const way = Math.sign(main);
  const shift = side / Math.abs(main);
  const long = STEP * Math.hypot(1, shift);
  const sinks = (long * sun.y) / Math.hypot(sun.x, sun.z);
  const at = (a: number, b: number): number => (alongX ? b * HILLS + a : a * HILLS + b);
  let before = { top: new Float32Array(HILLS).fill(-1e4), far: new Float32Array(HILLS) };
  let now = { top: new Float32Array(HILLS), far: new Float32Array(HILLS) };
  // From the side of the sun on.
  for (let n = 0, a = way > 0 ? HILLS - 1 : 0; n < HILLS; n++, a -= way) {
    for (let b = 0; b < HILLS; b++) {
      const from = Math.min(HILLS - 1, Math.max(0, b + shift));
      const k = Math.min(HILLS - 2, Math.floor(from));
      const f = from - k;
      const top = before.top[k]! * (1 - f) + before.top[k + 1]! * f - sinks;
      const far = before.far[k]! * (1 - f) + before.far[k + 1]! * f + long;
      const here = at(a, b);
      out[here * 2] = top;
      out[here * 2 + 1] = 9 + (far * SUN_WIDTH) / 2;
      const land = heights[here]!;
      [now.top[b], now.far[b]] = land > top ? [land, 0] : [top, far];
    }
    [before, now] = [now, before];
  }
  return out;
}

/**
 * Where water gathers on the land, 0 to 255: each spot hands what has come down to it to the lowest one next to it, from the top of the highest mountain to the sea.
 * A spot's own rain is next to nothing; a stream that drains some square km is the most.
 */
export function water(heights: Float32Array): Uint8Array<ArrayBuffer> {
  const n = HILLS;
  const flow = new Float32Array(n * n).fill(1);
  const order = Uint32Array.from(heights, (_, i) => i).sort((a, b) => heights[b]! - heights[a]!);
  const round = [-1, 1, -n, n, -n - 1, -n + 1, n - 1, n + 1];
  for (const at of order) {
    const [i, j] = [at % n, Math.floor(at / n)];
    if (i === 0 || j === 0 || i === n - 1 || j === n - 1 || heights[at]! <= SEA) continue;
    let [to, most] = [-1, 0];
    round.forEach((off, k) => {
      const fall = (heights[at]! - heights[at + off]!) * (k < 4 ? 1 : Math.SQRT1_2);
      if (fall > most) [to, most] = [at + off, fall];
    });
    if (to >= 0) flow[to]! += flow[at]!;
  }
  const out = new Uint8Array(n * n);
  // Softened, or a stream would be a row of squares.
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const at = j * n + i;
    const much = (k: number): number => Math.log2(flow[k]!);
    const mean = (4 * much(at) + 2 * (much(at - 1) + much(at + 1) + much(at - n) + much(at + n)) + much(at - n - 1) + much(at - n + 1) + much(at + n - 1) + much(at + n + 1)) / 16;
    out[at] = Math.min(255, Math.max(0, (mean - 0.8) / 12) * 255);
  }
  return out;
}

/** Numbers as the graphics card takes them, two bytes each. Here, because two million of them would hold up the picture. */
export function halves(values: Float32Array): Uint16Array<ArrayBuffer> {
  const bits = new Uint32Array(values.buffer, values.byteOffset, values.length);
  return Uint16Array.from(bits, (b) => {
    const size = (b >>> 13) & 0x3ffff;
    // Too small to matter is nothing; too large is the largest.
    return ((b >>> 16) & 0x8000) | Math.min(0x7bff, Math.max(0, size - 0x1c000));
  });
}

/** A random number from three whole ones and a seed, 0 to 1. */
function chance(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x5bd1e995) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const wrap = (n: number, period: number): number => ((n % period) + period) % period;

/** Round lumps: 1 in the middle of a cell, 0 far from any. Repeats after `period` cells. `flat` leaves out the third way. */
function lumps(period: number, seed: number, flat = false): (x: number, y: number, z: number) => number {
  const deep = flat ? 1 : period;
  const middles = new Float32Array(period * period * deep * 3);
  for (let r = 0, n = 0; r < deep; r++) for (let q = 0; q < period; q++) for (let p = 0; p < period; p++) for (let way = 0; way < 3; way++) middles[n++] = chance(p, q, r, seed + way);
  return (x, y, z) => {
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    let least = 9;
    for (let c = flat ? 0 : -1; c <= (flat ? 0 : 1); c++) {
      const r = flat ? 0 : (k + c + period) % period;
      for (let b = -1; b <= 1; b++) {
        const q = (r * period + ((j + b + period) % period)) * period;
        for (let a = -1; a <= 1; a++) {
          const at = (q + ((i + a + period) % period)) * 3;
          const dx = i + a + middles[at]! - x;
          const dy = j + b + middles[at + 1]! - y;
          const dz = flat ? 0 : k + c + middles[at + 2]! - z;
          least = Math.min(least, dx * dx + dy * dy + dz * dz);
        }
      }
    }
    return Math.max(0, 1 - Math.sqrt(least));
  };
}

/** Even soft noise, repeating after `period`. */
function soft(x: number, y: number, z: number, period: number, seed: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = (f: number): number => f * f * (3 - 2 * f);
  const [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
  let sum = 0;
  for (let c = 0; c < 2; c++) for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
    sum += (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w) * chance(wrap(i + a, period), wrap(j + b, period), wrap(k + c, period), seed);
  }
  return sum;
}

/** Spread numbers evenly from 0 to 1 and keep their order: a limit then leaves exactly that share of them. */
export function evened(values: Float32Array): Float32Array {
  let [low, high] = [Infinity, -Infinity];
  for (const v of values) { low = Math.min(low, v); high = Math.max(high, v); }
  const bins = 4096;
  const below = new Float64Array(bins + 1);
  const place = (v: number): number => Math.min(bins - 1e-6, ((v - low) / (high - low || 1)) * bins);
  for (const v of values) below[Math.floor(place(v)) + 1]!++;
  for (let i = 1; i <= bins; i++) below[i]! += below[i - 1]!;
  return values.map((v) => {
    const at = place(v);
    const i = Math.floor(at);
    return (below[i]! + (below[i + 1]! - below[i]!) * (at - i)) / values.length;
  });
}

export const BILLOWS = 128;
export const WISPS = 64;
function cubeOf(n: number, shape: (x: number, y: number, z: number) => number): Uint8Array<ArrayBuffer> {
  const raw = new Float32Array(n ** 3);
  for (let k = 0, at = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) raw[at++] = shape((i + 0.5) / n, (j + 0.5) / n, (k + 0.5) / n);
  return Uint8Array.from(evened(raw), (v) => v * 255);
}
/** The shape of clouds, big lumps with smaller ones on them, as a cube of bytes that repeats. */
export function billows(): Uint8Array<ArrayBuffer> {
  const [big, middling, small] = [lumps(4, 1), lumps(9, 5), lumps(19, 13)];
  return cubeOf(BILLOWS, (x, y, z) => big(x * 4, y * 4, z * 4) * 0.5 + middling(x * 9, y * 9, z * 9) * 0.34 + small(x * 19, y * 19, z * 19) * 0.2 + soft(x * 5, y * 5, z * 5, 5, 9) * 0.25);
}
/** The finer lumps that eat into their edges. */
export function wisps(): Uint8Array<ArrayBuffer> {
  const [big, small] = [lumps(4, 21), lumps(9, 25)];
  return cubeOf(WISPS, (x, y, z) => big(x * 4, y * 4, z * 4) * 0.58 + small(x * 9, y * 9, z * 9) * 0.42);
}

export const WEATHER = 512;
/** How much of the sky has a cloud over it. */
export const COVER = 0.25;
/** Seen from above, in pairs of bytes: how much cloud there is, 0 where there is none, and how high it reaches. Repeats. */
export function weather(): Uint8Array<ArrayBuffer> {
  const n = WEATHER;
  const raw = new Float32Array(n * n);
  const [heaps, heads] = [lumps(15, 31, true), lumps(34, 35, true)];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [x, y] = [(i + 0.5) / n, (j + 0.5) / n];
    // Single heaps of very different size, gathered in fields with clear sky between them.
    raw[j * n + i] = heaps(x * 15, y * 15, 0) * 0.55 + heads(x * 34, y * 34, 0) * 0.18 + soft(x * 5, y * 5, 0, 5, 39) * 0.75 + soft(x * 11, y * 11, 0, 11, 43) * 0.25;
  }
  const even = evened(raw);
  const out = new Uint8Array(n * n * 2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const at = j * n + i;
    const much = Math.max(0, (even[at]! - (1 - COVER)) / COVER);
    out[at * 2] = 255 * much;
    out[at * 2 + 1] = 255 * soft(((i + 0.5) / n) * 13, ((j + 0.5) / n) * 13, 0, 13, 47);
  }
  return out;
}
