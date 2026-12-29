import type { Spawn } from './flight';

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
  /** Scenery only: nothing collides with it yet. */
  buildings: readonly { x: number; z: number; width: number; depth: number; height: number; kind: 'hangar' | 'tower' }[];
  starts: { runway: Spawn; air: Spawn };
}

export const inside = (a: Area, x: number, z: number): boolean => x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ;

export const isPaved = (field: Airfield | null, x: number, z: number): boolean =>
  field !== null && (inside(field.runway, x, z) || field.paved.some((a) => inside(a, x, z)));

/** Height of the ground under a wheel, m. Grass is bumpy. */
export const groundHeight = (paved: boolean, x: number, z: number): number =>
  paved ? 0 : 0.015 * (Math.sin(x * 0.9 + z * 0.35) + Math.sin(z * 0.8 - x * 0.2));
