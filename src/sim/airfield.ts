import type { Spawn } from './flight';
import { type Vec3, vec3 } from './math';

/** An axis-aligned area of ground, m. North is -Z. */
export interface Area {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** An airbase on flat ground. The simulation, the scenery and later missions all read the same file. */
export interface Airfield {
  name: string;
  /** Runs north-south. */
  runway: Area;
  /** Taxiways and aprons. */
  paved: readonly Area[];
  /** Solid: flying into one is a crash. */
  buildings: readonly { x: number; z: number; width: number; depth: number; height: number; kind: 'hangar' | 'tower' }[];
  starts: { runway: Spawn; air: Spawn };
}

/** Fights begin anywhere in this circle round the middle of the runway, m, and between these heights. */
export const ARENA = { radius: 10_000, low: 1000, high: 3500 } as const;

/** Anywhere in the circle, pointing anywhere. `chance` gives numbers from 0 up to 1. */
export function placeInArena(middle: { x: number; z: number }, chance: () => number): { position: Vec3; heading: number } {
  const [way, out] = [chance() * 2 * Math.PI, Math.sqrt(chance()) * ARENA.radius];
  const height = ARENA.low + chance() * (ARENA.high - ARENA.low);
  return { position: vec3(middle.x + Math.sin(way) * out, height, middle.z - Math.cos(way) * out), heading: chance() * 2 * Math.PI };
}

export const middleOf = ({ minX, maxX, minZ, maxZ }: Area): { x: number; z: number } => ({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 });

export const inside = (a: Area, x: number, z: number): boolean => x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ;

export const isPaved = (field: Airfield | null, x: number, z: number): boolean =>
  field !== null && (inside(field.runway, x, z) || field.paved.some((a) => inside(a, x, z)));

/** The control room on a tower stands out above its walls by this much, m. `airbase.ts` draws it so. */
const TOWER_TOP = 5.6;

/** Whether a point is inside a building. */
export const inBuilding = (field: Airfield | null, x: number, y: number, z: number): boolean =>
  field !== null && field.buildings.some((b) => {
    const [across, along] = b.kind === 'tower' && y < b.height ? [b.width * 0.3, b.depth * 0.3] : [b.width / 2, b.depth / 2];
    return y < b.height + (b.kind === 'tower' ? TOWER_TOP : 0) && Math.abs(x - b.x) < across && Math.abs(z - b.z) < along;
  });

/** Height of the ground under a wheel, m. Grass is bumpy. */
export const groundHeight = (paved: boolean, x: number, z: number): number =>
  paved ? 0 : 0.015 * (Math.sin(x * 0.9 + z * 0.35) + Math.sin(z * 0.8 - x * 0.2));
