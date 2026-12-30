import { GRID, SEA } from '../sim/terrain';

/** Squares along one side of a patch of land. */
export const SQUARES = 64;
/** Side of the smallest patch, m. Each level above is twice as wide, with the same number of squares. */
export const FINEST = SQUARES * GRID;

export interface Patch {
  /** For each corner: its place in the patch, and its height, m. */
  position: Float32Array;
  /** Its height in the next coarser patch, so that one can melt into the other. */
  coarse: Float32Array;
  /** How steeply the land rises to the east and south, here and in the coarser patch. */
  slope: Float32Array;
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
  const [position, coarse, slope] = [new Float32Array(count * 3), new Float32Array(count), new Float32Array(count * 4)];
  let [lowest, highest] = [Infinity, -Infinity];
  const steep = (i: number, j: number): [number, number] => [(h(i + 2, j) - h(i - 2, j)) / (4 * step), (h(i, j + 2) - h(i, j - 2)) / (4 * step)];
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const at = j * side + i;
    const height = h(i, j);
    lowest = Math.min(lowest, height);
    highest = Math.max(highest, height);
    position.set([i * step, height, j * step], at * 3);
    // The coarser patch has only every second corner; the others lie on its lines, or on the cut across its squares.
    const [a, b] = [i % 2, j % 2];
    coarse[at] = a || b ? (h(i - a, j - b) + h(i + a, j + b)) / 2 : height;
    const [p, q] = [steep(i - a, j - b), steep(i + a, j + b)];
    slope.set([(h(i + 1, j) - h(i - 1, j)) / (2 * step), (h(i, j + 1) - h(i, j - 1)) / (2 * step), (p[0] + q[0]) / 2, (p[1] + q[1]) / 2], at * 4);
  }
  return { position, coarse, slope, lowest, highest };
}

/** The triangles of any patch, cut the same way as the solid land in `Terrain`. */
export function patchIndex(): Uint16Array {
  const index = new Uint16Array(SQUARES * SQUARES * 6);
  let n = 0;
  for (let j = 0; j < SQUARES; j++) for (let i = 0; i < SQUARES; i++) {
    const a = j * (SQUARES + 1) + i;
    const [b, c, d] = [a + 1, a + SQUARES + 1, a + SQUARES + 2];
    index.set([a, d, b, a, c, d], n);
    n += 6;
  }
  return index;
}

/** All of it lies under the sea, where nobody sees it. */
export const isSunk = ({ highest }: Pick<Patch, 'highest'>): boolean => highest < SEA;
