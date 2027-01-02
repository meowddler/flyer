import { GRID, SEA } from '../sim/terrain';

/** Squares along one side of a patch of land. */
export const SQUARES = 64;
/** Side of the smallest patch, m. Each level above is twice as wide, with the same number of squares. */
export const FINEST = SQUARES * GRID;

/** Slopes are kept as whole numbers: this steep is the largest. */
export const STEEPEST = 16;

export interface Patch {
  /** For each corner its height, m, and its height in the next coarser patch, so that one can melt into the other. Where it lies in the patch is the same for all (`patchCorners`). */
  heights: Float32Array;
  /** How steeply the land rises to the east and south, here and in the coarser patch, in parts of `STEEPEST`. */
  slope: Int16Array;
  lowest: number;
  highest: number;
}

/** Work out a patch from the land's shape. `x` and `z` are its north-west corner and `size` its side, m. */
export function buildPatch(shape: (x: number, z: number) => number, x: number, z: number, size: number): Patch {
  const step = size / SQUARES;
  const side = SQUARES + 1;
  // Two more all round, for the slopes along its edges.
  const wide = side + 4;
  const heights = new Float32Array(wide * wide);
  for (let j = 0; j < wide; j++) for (let i = 0; i < wide; i++) heights[j * wide + i] = shape(x + (i - 2) * step, z + (j - 2) * step);
  const h = (i: number, j: number): number => heights[(j + 2) * wide + i + 2]!;
  const count = side * side;
  const [heightsOut, slope] = [new Float32Array(count * 2), new Int16Array(count * 4)];
  const whole = (s: number): number => Math.round(Math.max(-1, Math.min(1, s / STEEPEST)) * 32_767);
  let [lowest, highest] = [Infinity, -Infinity];
  const steep = (i: number, j: number): [number, number] => [(h(i + 2, j) - h(i - 2, j)) / (4 * step), (h(i, j + 2) - h(i, j - 2)) / (4 * step)];
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const at = j * side + i;
    const height = h(i, j);
    lowest = Math.min(lowest, height);
    highest = Math.max(highest, height);
    // The coarser patch has only every second corner; the others lie on its lines, or on the cut across its squares.
    const [a, b] = [i % 2, j % 2];
    heightsOut.set([height, a || b ? (h(i - a, j - b) + h(i + a, j + b)) / 2 : height], at * 2);
    const [p, q] = [steep(i - a, j - b), steep(i + a, j + b)];
    slope.set([(h(i + 1, j) - h(i - 1, j)) / (2 * step), (h(i, j + 1) - h(i, j - 1)) / (2 * step), (p[0] + q[0]) / 2, (p[1] + q[1]) / 2].map(whole), at * 4);
  }
  return { heights: heightsOut, slope, lowest, highest };
}

/** Where the corners of any patch lie, in squares from its north-west one. */
export function patchCorners(): Uint8Array {
  const corners = new Uint8Array((SQUARES + 1) ** 2 * 2);
  for (let j = 0, n = 0; j <= SQUARES; j++) for (let i = 0; i <= SQUARES; i++) corners.set([i, j], 2 * n++);
  return corners;
}

/** Triangles go down the patch in strips this many squares wide, so that the graphics card still has the corners of the row before and works out each only about once. */
const STRIP = 8;

/** The triangles of any patch, cut the same way as the solid land in `Terrain`. */
export function patchIndex(): Uint16Array {
  const index = new Uint16Array(SQUARES * SQUARES * 6);
  let n = 0;
  for (let strip = 0; strip < SQUARES; strip += STRIP) for (let j = 0; j < SQUARES; j++) for (let i = strip; i < strip + STRIP; i++) {
    const a = j * (SQUARES + 1) + i;
    const [b, c, d] = [a + 1, a + SQUARES + 1, a + SQUARES + 2];
    index.set([a, d, b, a, c, d], n);
    n += 6;
  }
  return index;
}

/** Water is so clear that its bottom is seen down to here, m. */
export const CLEAR = 9;
/** All of it lies so deep under the sea that nobody sees it. */
export const isSunk = ({ highest }: Pick<Patch, 'highest'>): boolean => highest < SEA - CLEAR;
