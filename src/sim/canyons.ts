import { CANYON_LINES, type CanyonLine } from './canyon-lines';
import { clamp } from './math';

/** Half the width of the floor, m, and how much the walls rise for each metre out. */
const SHAPES: Record<CanyonLine['kind'], { floor: number; wall: number }> = {
  // About 50 m wide at the bottom and 430 m at the top.
  v: { floor: 24, wall: 1.8 },
  narrow: { floor: 20, wall: 2.15 },
  // A glacier's valley: broad and flat, with steep sides.
  u: { floor: 210, wall: 1.7 },
};
/** How deep they are cut into the table land, m. */
export const DEPTH = 350;
/** How softly a wall ends at the top, m. */
const RIM = 45;
/** The land beside a canyon is at least that high as far out as this, and is itself again further off, m. */
const [LIFTED, LEFT] = [650, 1700];

interface Piece { x: number; z: number; dx: number; dz: number; length: number; floor: number; rise: number; run: number; at: number }
export interface CanyonSpot { run: number; x: number; z: number; /** Metres along it. */ at: number; floor: number; /** The way it leads there, clockwise from north, rad. */ heading: number }

/** Smooth curves through the control points: every 60 m or less a corner. Only sums and products, the same on every computer. */
function trace({ points, floor }: CanyonLine, run: number): Piece[] {
  const ps = [points[0]!, points[0]!, ...points, points.at(-1)!, points.at(-1)!];
  const corners: [number, number][] = [];
  for (let i = 0; i + 3 < ps.length; i++) for (let k = 0; k < 20; k++) {
    const t = k / 20;
    const w = [(1 - t) * (1 - t) * (1 - t), 3 * t * t * t - 6 * t * t + 4, -3 * t * t * t + 3 * t * t + 3 * t + 1, t * t * t];
    corners.push([0, 1].map((c) => w.reduce((sum, v, j) => sum + (v / 6) * ps[i + j]![c]!, 0)) as [number, number]);
  }
  corners.push([...points.at(-1)!]);
  const pieces: Piece[] = [];
  let at = 0;
  corners.slice(1).forEach((b, i) => {
    const a = corners[i]!;
    const length = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
    if (length < 0.01) return;
    pieces.push({ x: a[0], z: a[1], dx: (b[0] - a[0]) / length, dz: (b[1] - a[1]) / length, length, floor: 0, rise: 0, run, at });
    at += length;
  });
  for (const p of pieces) [p.floor, p.rise] = [floor[0] + ((floor[1] - floor[0]) * p.at) / at, (floor[1] - floor[0]) / at];
  return pieces;
}
export const CANYONS = CANYON_LINES.map((line, run) => ({ ...line, pieces: trace(line, run) }));

/** Which pieces are near each square of the map. */
const CELL = 400;
const cells = new Map<number, Piece[]>();
const keyOf = (i: number, j: number): number => (i + 4096) * 8192 + j + 4096;
for (const { pieces } of CANYONS) for (const p of pieces) {
  const [x, z] = [p.x + (p.dx * p.length) / 2, p.z + (p.dz * p.length) / 2];
  const reach = LEFT + p.length / 2;
  for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
    const [ox, oz] = [Math.max(i * CELL - x, x - (i + 1) * CELL, 0), Math.max(j * CELL - z, z - (j + 1) * CELL, 0)];
    if (ox * ox + oz * oz > reach * reach) continue;
    const key = keyOf(i, j);
    const cell = cells.get(key);
    if (cell) cell.push(p);
    else cells.set(key, [p]);
  }
}
const cellAt = (x: number, z: number): readonly Piece[] | undefined => cells.get(keyOf(Math.floor(x / CELL), Math.floor(z / CELL)));

/**
 * Cut the canyons into the land, m. The country beside them is lifted to `rim` first, so that they are deep all along; `lift` from 0 to 1 says how much.
 * `rough` from about -1 to 1 makes the walls uneven.
 */
export function carve(height: number, x: number, z: number, rim: number, lift: number, rough: number): number {
  const near = cellAt(x, z);
  if (!near) return height;
  let [closest, cut] = [LEFT * LEFT, Infinity];
  const best = new Map<number, [number, number]>();
  for (const p of near) {
    const [ox, oz] = [x - p.x, z - p.z];
    const along = clamp(ox * p.dx + oz * p.dz, 0, p.length);
    const [ax, az] = [ox - p.dx * along, oz - p.dz * along];
    const d = ax * ax + az * az;
    const mine = best.get(p.run);
    if (!mine || d < mine[0]) best.set(p.run, [d, p.floor + p.rise * along]);
  }
  for (const [run, [square, floor]] of best) {
    const { floor: half, wall } = SHAPES[CANYONS[run]!.kind];
    // The bottom is clean; the walls have spurs and gullies.
    const d = Math.sqrt(square);
    const out = Math.max(0, d - half);
    const up = out * wall * (1 + 0.22 * rough * clamp(out / 60, 0, 1));
    // Higher than the table land the sides are steeper still.
    cut = Math.min(cut, floor + (up < DEPTH ? up : DEPTH + (up - DEPTH) * 2.5));
    closest = Math.min(closest, square);
  }
  const t = clamp((LEFT - Math.sqrt(closest)) / (LEFT - LIFTED), 0, 1);
  const raised = height + Math.max(0, rim - height) * t * t * (3 - 2 * t) * lift;
  // Rounded where the wall meets the land above: a sharp rim would show the squares of the grid.
  const gap = clamp(0.5 + (raised - cut) / (2 * RIM), 0, 1);
  return raised + (cut - raised) * gap - RIM * gap * (1 - gap);
}

/** Down between the walls of a canyon. */
export function isInCanyon(x: number, y: number, z: number): boolean {
  const spot = y < DEPTH * 1.5 ? nearestCanyon(x, z, 260) : null;
  return spot !== null && y < spot.floor + DEPTH;
}

/** The nearest spot on a canyon's floor within `reach`, or null. */
export function nearestCanyon(x: number, z: number, reach: number): CanyonSpot | null {
  let [closest, found] = [reach * reach, null as CanyonSpot | null];
  for (const p of cellAt(x, z) ?? []) {
    const along = clamp((x - p.x) * p.dx + (z - p.z) * p.dz, 0, p.length);
    const [px, pz] = [p.x + p.dx * along, p.z + p.dz * along];
    const d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < closest) [closest, found] = [d, { run: p.run, x: px, z: pz, at: p.at + along, floor: p.floor + p.rise * along, heading: Math.atan2(p.dx, -p.dz) }];
  }
  return found;
}
