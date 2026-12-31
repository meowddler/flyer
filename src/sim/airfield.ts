import type { Spawn } from './flight';
import { isInCanyon } from './canyons';
import { HIGHEST, type Terrain } from './terrain';
import { type Vec3, vec3 } from './math';

/** An axis-aligned area of ground, m. North is -Z. */
export interface Area {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** A corner of something on the ground, m: east, south. */
export type Spot = readonly [x: number, z: number];

/** A paved strip along a line that may bend. */
export interface Taxiway {
  name?: string;
  points: readonly Spot[];
  width: number;
}

/** Something solid: flying into it is a crash. */
export interface Building {
  x: number;
  z: number;
  /** Along the front. */
  width: number;
  /** From front to back. */
  depth: number;
  height: number;
  /** Where the front looks, degrees clockwise from north. */
  facing: number;
  /** A block is any plain building with a flat roof; a watch is a small tower on the boundary; a mast carries floodlights;
   * an arch is two pillars with a curved board over a gate; a shed is a plain warehouse; a tank holds fuel, and armour is the kind that drives;
   * a bank is a long heap of earth; a bunker lies under one; a launcher fires missiles at aircraft; a cavern is a shelter cut into a mountain, of which only the front shows;
   * a plough is a lorry that clears snow. */
  kind: 'hangar' | 'tower' | 'shelter' | 'wall' | 'block' | 'arch' | 'watch' | 'mast' | 'tank' | 'radar' | 'truck'
    | 'shed' | 'container' | 'helicopter' | 'armour' | 'bunker' | 'bank' | 'pipe' | 'launcher' | 'cavern' | 'plough';
  /** Which target it belongs to, for missions. Nothing can be destroyed yet. */
  site?: 'helicopters' | 'supplies' | 'vehicles' | 'ammunition' | 'fuel' | 'command' | 'power' | 'missiles';
  /** How far it stands above the rest of the base, m, on a shelf in a slope. */
  up?: number;
  /** A hangar with its doors open: a jet can taxi in. */
  open?: boolean;
  /** Written over the front. */
  name?: string;
}

/** A squadron's own corner of the base, at one end of a runway. */
export interface Squadron {
  name: string;
  /** The ids of the jets that live here. */
  jets: readonly string[];
  /** Which of the buildings is its hangar, if it has one here. */
  hangar?: { x: number; z: number };
  runway: Spawn;
  /** Before one of its shelters, nose out. */
  shelter: Spawn;
}

/** Another airbase on the same map. Its own file has its runway north-south round 0, 0; here is where that is, m, and how far it is turned to the right, degrees. */
export interface Outpost {
  field: Airfield;
  x: number;
  z: number;
  height: number;
  turn: number;
}

/** An airbase on flat ground. The simulation, the scenery and later missions all read the same file. */
export interface Airfield {
  name: string;
  /** How far north on it is turned to the right of true north, degrees. */
  turn?: number;
  /** All run north-south. The first is the main one. */
  runways: readonly [Area, ...Area[]];
  /** Where one ends in the side of another, or of a runway, the corners are paved too. */
  taxiways: readonly Taxiway[];
  /** Parking and run-up areas: convex, of any shape. */
  aprons: readonly (readonly Spot[])[];
  /** For cars. */
  roads: readonly Taxiway[];
  /** Where helicopters stand. Only painted. */
  pads: readonly { x: number; z: number }[];
  /** The line of the outer wall, and of the supply side: everything an air force lives on. */
  boundary: readonly Spot[];
  supply: readonly Spot[];
  /** Where jets park. `facing` in degrees, the way the nose points. */
  stands: readonly { x: number; z: number; facing: number; number: number }[];
  squadrons: readonly Squadron[];
  buildings: readonly Building[];
  /** The country round it. Without one the ground is flat and endless. */
  land?: Terrain;
  starts: { runway: Spawn; air: Spawn };
  /** In the snow: it lies on every roof, in banks along the pavement, and no trees grow. */
  snowy?: boolean;
  /** Other bases on the same land. */
  others?: readonly Outpost[];
}

/** No outpost reaches further from its middle, m. */
const OUTPOST_REACH = 2600;
const isNear = (o: Outpost, x: number, z: number): boolean => Math.abs(x - o.x) < OUTPOST_REACH && Math.abs(z - o.z) < OUTPOST_REACH;
/** From the map to an outpost's own axes, and back. */
export function toOutpost({ x: ox, z: oz, turn }: Outpost, x: number, z: number): Spot {
  const a = (turn * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [(x - ox) * c + (z - oz) * s, (z - oz) * c - (x - ox) * s];
}
export function fromOutpost({ x: ox, z: oz, turn }: Outpost, x: number, z: number): Spot {
  const a = (turn * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [ox + x * c - z * s, oz + z * c + x * s];
}

/** How much wider the hole in the mountain is than the way in, so that no rock shows through the walls of a cavern, m. */
export const HOLE_EDGE = 0.8;
/** Whether a spot is over the floor of a cavern, where the mountain is hollow. */
function isHollow(field: Airfield, x: number, z: number): Outpost | null {
  for (const o of field.others ?? []) {
    if (!isNear(o, x, z)) continue;
    const [u, v] = toOutpost(o, x, z);
    if (buildingsAt(o.field.buildings, u, v).some((b) => {
      if (b.kind !== 'cavern') return false;
      const a = (b.facing * Math.PI) / 180;
      const [dx, dz] = [u - b.x, v - b.z];
      return Math.abs(dx * Math.cos(a) + dz * Math.sin(a)) < (b.width * DOORWAY.width) / 2 + HOLE_EDGE && Math.abs(dz * Math.cos(a) - dx * Math.sin(a)) < b.depth / 2;
    })) return o;
  }
  return null;
}

/** Height of whatever a jet would hit at a spot, land or water, m. */
export const surfaceAt = (field: Airfield | null, x: number, z: number): number =>
  field?.land ? ((field.others && isHollow(field, x, z)?.height) ?? field.land.surface(x, z)) : 0;

/** Whether a spot is under the ground or the water. */
export const isBuried = (field: Airfield | null, x: number, y: number, z: number): boolean => y < HIGHEST && y < surfaceAt(field, x, z);

/** Steps along a line of sight, m: a ridge is wider. */
const SIGHT_STEP = 120;
/** Whether nothing but air lies between two spots. */
export function isClear(field: Airfield | null, a: Vec3, b: Vec3): boolean {
  if (!field?.land) return true;
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / SIGHT_STEP);
  for (let k = 1; k < n; k++) {
    const t = k / n;
    if (isBuried(field, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)) return false;
  }
  return true;
}

/** A jet can climb about this steeply without losing much speed: metres up for each metre along. */
const CLIMB = 0.28;
/** Seconds ahead a pilot looks at the land, and to each side of the path, rad. */
const LOOK: readonly (readonly [seconds: number, side: number])[] = [[0, 0], [1, 0], [2, 0], [3.2, 0], [4.6, 0], [6.2, 0], [8, 0], [10, 0], [1.5, 0.35], [1.5, -0.35], [3, 0.5], [3, -0.5], [5, 0.4], [5, -0.4]];
/** The height a pilot counts from, m: the land below, or as much of the land ahead as the jet cannot simply climb over on the way. */
export function landAhead(field: Airfield | null, position: Vec3, velocity: Vec3): number {
  if (!field?.land) return 0;
  let top = -Infinity;
  for (const [seconds, side] of LOOK) {
    const [c, s] = [Math.cos(side) * seconds, Math.sin(side) * seconds];
    const [x, z] = [velocity.x * c - velocity.z * s, velocity.z * c + velocity.x * s];
    top = Math.max(top, surfaceAt(field, position.x + x, position.z + z) - CLIMB * Math.hypot(x, z));
  }
  return top;
}

/** Turned to the right, seen from above, rad. */
export const turned = (v: Vec3, by: number): Vec3 => vec3(v.x * Math.cos(by) - v.z * Math.sin(by), v.y, v.z * Math.cos(by) + v.x * Math.sin(by));

/** How early to warn of land ahead, s. Between the walls of a canyon there is always some ahead, and only the last moment counts. */
const [WARN, WARN_IN_CANYON] = [4, 1.2];
/** Seconds until a jet flies into the land on its present path, when that is soon enough to warn, or Infinity. */
export function timeToImpact(field: Airfield | null, { position, velocity }: { position: Vec3; velocity: Vec3 }, turn = 0): number {
  const { x, y, z } = position;
  return timeToLand(field, position, velocity, isInCanyon(x, y, z) ? WARN_IN_CANYON : WARN, turn);
}

/** Seconds until a jet meets the land, up to `most`, or Infinity, if it flies straight on or keeps turning at `turn` rad/s to the right. */
export function timeToLand(field: Airfield | null, position: Vec3, velocity: Vec3, most: number, turn = 0): number {
  if (!field?.land || position.y + Math.min(0, velocity.y * most) > HIGHEST) return Infinity;
  let [x, z] = [position.x, position.z];
  for (let t = 0.2; t <= most + 1e-6; t += 0.2) {
    const way = turn * (t - 0.1);
    x += (velocity.x * Math.cos(way) - velocity.z * Math.sin(way)) * 0.2;
    z += (velocity.z * Math.cos(way) + velocity.x * Math.sin(way)) * 0.2;
    if (isBuried(field, x, position.y + velocity.y * t, z)) return t;
  }
  return Infinity;
}

/** Fights begin anywhere in this circle round the middle of the runway, m, and between these heights. */
export const ARENA = { radius: 10_000, low: 1000, high: 3500 } as const;

/** At least this far above the land around, m. */
const CLEAR_START = 700;
const AROUND = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];
const highestNear = (field: Airfield | null, x: number, z: number): number =>
  field?.land ? Math.max(...AROUND.flatMap((i) => AROUND.map((j) => surfaceAt(field, x + i * 400, z + j * 400)))) : 0;

/** Anywhere in the circle, pointing anywhere, well above the land. `chance` gives numbers from 0 up to 1. */
export function placeInArena(middle: { x: number; z: number }, chance: () => number, field: Airfield | null = null): { position: Vec3; heading: number } {
  return aboveLand(spotInArena(middle, chance), field);
}

/** The same without a look at the land, which takes long: for trying many places. */
export function spotInArena(middle: { x: number; z: number }, chance: () => number): { position: Vec3; heading: number } {
  const [way, out] = [chance() * 2 * Math.PI, Math.sqrt(chance()) * ARENA.radius];
  const height = ARENA.low + chance() * (ARENA.high - ARENA.low);
  const [x, z] = [middle.x + Math.sin(way) * out, middle.z - Math.cos(way) * out];
  return { position: vec3(x, height, z), heading: chance() * 2 * Math.PI };
}

/** The same place, lifted well above the land if it is not. */
export function aboveLand({ position: { x, y, z }, heading }: { position: Vec3; heading: number }, field: Airfield | null): { position: Vec3; heading: number } {
  return { position: vec3(x, Math.max(y, highestNear(field, x, z) + CLEAR_START), z), heading };
}

export const middleOf = ({ minX, maxX, minZ, maxZ }: Area): { x: number; z: number } => ({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 });

export const inside = (a: Area, x: number, z: number): boolean => x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ;

/** The paved edge outside a runway's white lines, m. */
export const SHOULDER = 3;
/** The opening of an open hangar: shares of its width and height. The back wall is this thick, m. */
export const DOORWAY = { width: 0.84, height: 0.66, back: 2 } as const;

/** What is painted at the south and the north end of a runway: the way it leads, in tens of degrees, and which of two side by side it is. */
export function runwayNames(field: Airfield, index: number): { south: string; north: string } {
  const xs = field.runways.map((r) => middleOf(r).x);
  if (xs.length < 2) {
    const way = Math.round((field.turn ?? 0) / 10);
    return { south: String(way || 36).padStart(2, '0'), north: String(way + 18).padStart(2, '0') };
  }
  const west = xs[index] === Math.min(...xs);
  return { south: west ? '36L' : '36R', north: west ? '18R' : '18L' };
}

/** Whether a point is in an area with any outline. */
export function inOutline(outline: readonly Spot[], x: number, z: number): boolean {
  let odd = false;
  // Asked half a million times while loading, so without anything that makes garbage.
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[j]!;
    const b = outline[i]!;
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
  }
  return odd;
}

/** The four corners of a building's floor. */
export function floorOf({ x, z, width, depth, facing }: Pick<Building, 'x' | 'z' | 'width' | 'depth' | 'facing'>): Spot[] {
  const angle = (facing * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([a, b]): Spot => {
    const [u, v] = [(a * width) / 2, (b * depth) / 2];
    return [x + u * c - v * s, z + u * s + v * c];
  });
}

const corners = ({ minX, maxX, minZ, maxZ }: Area): Spot[] => [[minX, maxZ], [maxX, maxZ], [maxX, minZ], [minX, minZ]];

/** How far the paved corner of a junction reaches along both sides, m, for each metre of the narrower strip's half width. */
const CORNER = 1.7;

/** The two paved corners where a strip from `end` (its other end is `from`) runs into the side of a strip from `a` to `b`. */
function junction(end: Spot, from: Spot, half: number, a: Spot, b: Spot, otherHalf: number): Spot[][] {
  const [length, reach] = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(from[0] - end[0], from[1] - end[1])];
  const u: Spot = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const v: Spot = [(from[0] - end[0]) / reach, (from[1] - end[1]) / reach];
  const along = (end[0] - a[0]) * u[0] + (end[1] - a[1]) * u[1];
  const off = Math.abs((end[0] - a[0]) * u[1] - (end[1] - a[1]) * u[0]);
  // The side of the other strip that this one comes from.
  const side = -v[0] * u[1] + v[1] * u[0] > 0 ? 1 : -1;
  const n: Spot = [-u[1] * side, u[0] * side];
  const steep = v[0] * n[0] + v[1] * n[1];
  if (off > 1 || along < 0 || along > length || steep < 0.2) return [];
  const cut = CORNER * half;
  return [-1, 1].flatMap((s) => {
    const m: Spot = [-v[1] * s, v[0] * s];
    const t = (otherHalf - half * (m[0] * n[0] + m[1] * n[1])) / steep;
    const corner: Spot = [end[0] + v[0] * t + m[0] * half, end[1] + v[1] * t + m[1] * half];
    const way = Math.sign(m[0] * u[0] + m[1] * u[1]);
    const tip: Spot = [corner[0] + u[0] * way * cut, corner[1] + u[1] * way * cut];
    const at = (tip[0] - a[0]) * u[0] + (tip[1] - a[1]) * u[1];
    return at < 0 || at > length ? [] : [[corner, tip, [corner[0] + v[0] * cut, corner[1] + v[1] * cut] as Spot]];
  });
}

/** Where a jet's flight from the ground begins: with its own squadron, or on the main runway if it has none. */
export function startOf(field: Airfield, jet: string, place: 'runway' | 'shelter'): Spawn {
  return field.squadrons.find((s) => s.jets.includes(jet))?.[place] ?? field.starts.runway;
}

/** The same, on the map, for a base that lies elsewhere on it (`at`), or for the first one. */
export function startAtBase(field: Airfield, at: Outpost | null, jet: string, place: 'runway' | 'shelter'): Spawn {
  if (!at) return startOf(field, jet, place);
  const start = startOf(at.field, jet, place);
  const [x, z] = fromOutpost(at, start.position.x, start.position.z);
  return { ...start, position: vec3(x, start.position.y + at.height, z), heading: start.heading + (at.turn * Math.PI) / 180 };
}

/** The taxiways and aprons, as convex shapes that overlap. The scenery paints exactly these. */
export const pavementOf = (field: Airfield): (readonly Spot[])[] => [
  ...field.aprons, ...field.buildings.filter((b) => b.open).map((b) => floorOf({ ...b, depth: b.depth + 14 })), ...stripShapes(field.taxiways, field.runways),
];
export const roadsOf = (field: Airfield): Spot[][] => stripShapes(field.roads, []);

/** From the middle line of a strip to its right edge where two pieces meet: at the end of the last one, and at the start of the next. */
function edgeOf(before: Spot | undefined, p: Spot, after: Spot | undefined, half: number): { last: Spot; next: Spot; sharp: boolean } {
  const side = (a: Spot, b: Spot): Spot => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [((b[1] - a[1]) / length) * half, (-(b[0] - a[0]) / length) * half];
  };
  const [last, next] = [side(before ?? p, before ? p : after!), side(after ? p : before!, after ?? p)];
  const along = (last[0] * next[0] + last[1] * next[1]) / (half * half);
  if (along < 0.9) return { last, next, sharp: true };
  const both: Spot = [(last[0] + next[0]) / (1 + along), (last[1] + next[1]) / (1 + along)];
  return { last: both, next: both, sharp: false };
}

function stripShapes(strips: readonly Taxiway[], runways: readonly Area[]): Spot[][] {
  const shapes: Spot[][] = [];
  const lines = [
    ...runways.map((r) => ({ points: [[middleOf(r).x, r.minZ], [middleOf(r).x, r.maxZ]] as Spot[], half: (r.maxX - r.minX) / 2 })),
    ...strips.map(({ points, width }) => ({ points, half: width / 2 })),
  ];
  strips.forEach(({ points, width }, index) => {
    const half = width / 2;
    const edges = points.map((p, i) => edgeOf(points[i - 1], p, points[i + 1], half));
    points.slice(1).forEach((b, i) => {
      const a = points[i]!;
      const [from, to] = [edges[i]!, edges[i + 1]!];
      shapes.push([[a[0] + from.next[0], a[1] + from.next[1]], [b[0] + to.last[0], b[1] + to.last[1]], [b[0] - to.last[0], b[1] - to.last[1]], [a[0] - from.next[0], a[1] - from.next[1]]]);
      // Round where it bends sharply; in a curve one piece meets the next.
      if (from.sharp) shapes.push(Array.from({ length: 16 }, (_, k): Spot => [a[0] + half * Math.cos((k * Math.PI) / 8), a[1] + half * Math.sin((k * Math.PI) / 8)]));
    });
    for (const [end, from] of [[points[0]!, points[1]!], [points.at(-1)!, points.at(-2)!]] as const) {
      lines.forEach((other, j) => {
        if (j === runways.length + index) return;
        other.points.slice(1).forEach((b, i) => shapes.push(...junction(end, from, half, other.points[i]!, b, other.half)));
      });
    }
  });
  return shapes;
}

/** Things by the squares of ground they touch, so that only those close by are looked at. */
class Squares<T> {
  private static readonly SIZE = 100;
  private readonly lists = new Map<number, T[]>();

  constructor(things: readonly T[], boxOf: (thing: T) => Area) {
    for (const thing of things) {
      const { minX, maxX, minZ, maxZ } = boxOf(thing);
      for (let i = Math.floor(minX / Squares.SIZE); i <= Math.floor(maxX / Squares.SIZE); i++) {
        for (let j = Math.floor(minZ / Squares.SIZE); j <= Math.floor(maxZ / Squares.SIZE); j++) {
          const key = Squares.key(i, j);
          const list = this.lists.get(key);
          if (list) list.push(thing);
          else this.lists.set(key, [thing]);
        }
      }
    }
  }

  private static key(i: number, j: number): number {
    return (i + 5000) * 10_000 + j + 5000;
  }

  at(x: number, z: number): readonly T[] {
    return this.lists.get(Squares.key(Math.floor(x / Squares.SIZE), Math.floor(z / Squares.SIZE))) ?? [];
  }
}

const boxOf = (shape: readonly Spot[]): Area => {
  const [xs, zs] = [shape.map((p) => p[0]), shape.map((p) => p[1])];
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
};

/** A shape with the box round it, which rules most of them out at once. */
interface Paved extends Area { shape: readonly Spot[] }
const pavedBy = new WeakMap<Airfield, Squares<Paved>>();
const builtBy = new WeakMap<readonly Building[], Squares<Building>>();

function pavedAt(field: Airfield, x: number, z: number): readonly Paved[] {
  let squares = pavedBy.get(field);
  if (!squares) {
    const runways = field.runways.map((r) => corners({ ...r, minX: r.minX - SHOULDER, maxX: r.maxX + SHOULDER }));
    squares = new Squares([...runways, ...pavementOf(field), ...roadsOf(field)].map((shape) => ({ shape, ...boxOf(shape) })), (p) => p);
    pavedBy.set(field, squares);
  }
  return squares.at(x, z);
}

function buildingsAt(all: readonly Building[], x: number, z: number): readonly Building[] {
  let squares = builtBy.get(all);
  if (!squares) {
    squares = new Squares(all, (b) => boxOf(floorOf(b)));
    builtBy.set(all, squares);
  }
  return squares.at(x, z);
}

/** Whether a point is in a convex shape, whichever way round its corners go. */
function within(shape: readonly Spot[], x: number, z: number): boolean {
  let [left, right] = [false, false];
  for (let i = 0; i < shape.length; i++) {
    const [a, b] = [shape[i]!, shape[(i + 1) % shape.length]!];
    const turn = (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (turn > 1e-6) left = true;
    else if (turn < -1e-6) right = true;
  }
  return !(left && right);
}

export const isPaved = (field: Airfield | null, x: number, z: number): boolean =>
  field !== null && (pavedAt(field, x, z).some((p) => inside(p, x, z) && within(p.shape, x, z))
    || (field.others?.some((o) => isNear(o, x, z) && isPaved(o.field, ...toOutpost(o, x, z))) ?? false));

/** The control room on a tower stands out above its walls by this much, m. `airbase.ts` draws it so. */
const TOWER_TOP = 5.6;
/** From the top of an arch down to the underside of its board, m. */
export const ARCH_BOARD = 3.4;
/** Nothing on an airbase is taller, m, but for what stands on shelves in the slopes. */
const TALLEST = 60;
const SHELVES = 800;

/** Whether a point is inside a building. A shelter is an arch from side to side. */
export const inBuilding = (field: Airfield | null, x: number, y: number, z: number): boolean =>
  field !== null && ((y < TALLEST && hits(field.buildings, x, z, y))
    || (field.others?.some((o) => y < SHELVES && isNear(o, x, z) && hits(o.field.buildings, ...toOutpost(o, x, z), y - o.height)) ?? false));

const hits = (buildings: readonly Building[], x: number, z: number, height: number): boolean =>
  buildingsAt(buildings, x, z).some((b) => {
    const y = height - (b.up ?? 0);
    if (y < -1) return false;
    const [dx, dz] = [x - b.x, z - b.z];
    if (Math.abs(dx) + Math.abs(dz) > b.width + b.depth) return false;
    const angle = (b.facing * Math.PI) / 180;
    const across = Math.abs(dx * Math.cos(angle) + dz * Math.sin(angle)) / b.width;
    const along = Math.abs(dz * Math.cos(angle) - dx * Math.sin(angle)) / b.depth;
    const reach = b.kind === 'tower' && y < b.height ? 0.3 : 0.5;
    if (across >= reach || along >= reach) return false;
    // Into the open doors, as far as the back wall.
    if (b.open && across < DOORWAY.width / 2 && y < b.height * DOORWAY.height && dz * Math.cos(angle) - dx * Math.sin(angle) < b.depth / 2 - DOORWAY.back) return false;
    if (b.kind === 'arch' && across < 0.44 && y < b.height - ARCH_BOARD) return false;
    if (b.kind === 'shelter' || b.kind === 'bunker') return y < b.height * Math.sqrt(1 - 4 * across * across);
    return y < b.height + (b.kind === 'tower' ? TOWER_TOP : 0);
  });

/** Height of the ground under a wheel, m. Grass is bumpy. */
export const groundHeight = (paved: boolean, x: number, z: number): number =>
  paved ? 0 : 0.015 * (Math.sin(x * 0.9 + z * 0.35) + Math.sin(z * 0.8 - x * 0.2));
