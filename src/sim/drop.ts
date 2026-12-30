import { type Airfield, surfaceAt, timeToLand } from './airfield';
import { CANYONS, nearestCanyon } from './canyons';
import type { Spawn } from './flight';
import { vec3 } from './math';

/** How high a flight from the map begins above the land, m, and how fast, m/s. */
export const DROP_HEIGHTS = { low: 130, medium: 1500, high: 5000 } as const;
export type DropHeight = keyof typeof DROP_HEIGHTS;
const SPEED: Record<DropHeight, number> = { low: 170, medium: 230, high: 250 };
/** A low start this near a canyon goes into it, m: on the map one is only a few pixels wide. */
export const SNAP = 650;

export interface Drop {
  spawn: Spawn;
  /** The canyon it begins in, as in `CANYONS`, or null. */
  canyon: number | null;
}

/** Where a flight begins that the player has put on the map, pointing the way they want (rad from north), or any good way for null. */
export function dropAt(field: Airfield, x: number, z: number, heading: number | null, height: DropHeight): Drop {
  const spot = height === 'low' ? nearestCanyon(x, z, SNAP) : null;
  if (spot) {
    const { pieces } = CANYONS[spot.run]!;
    const last = pieces.at(-1)!;
    // One that starts near an end flies in, not out.
    let way = spot.heading;
    if (heading !== null ? Math.cos(heading - way) < 0 : spot.at > (last.at + last.length) * 0.75) way += Math.PI;
    const y = Math.max(spot.floor, surfaceAt(field, spot.x, spot.z)) + DROP_HEIGHTS.low;
    return { canyon: spot.run, spawn: { position: vec3(spot.x, y, spot.z), heading: way, airspeed: SPEED.low, throttle: 0.6 } };
  }
  const way = heading ?? 0;
  let y = DROP_HEIGHTS[height] + Math.max(...[-2, -1, 0, 1, 2].flatMap((i) => [-2, -1, 0, 1, 2].map((j) => surfaceAt(field, x + i * 200, z + j * 200))));
  const speed = SPEED[height];
  const velocity = vec3(Math.sin(way) * speed, 0, -Math.cos(way) * speed);
  // Nobody should have to pull up at once.
  while (timeToLand(field, vec3(x, y - 60, z), velocity, 8) < 8) y += 80;
  return { canyon: null, spawn: { position: vec3(x, y, z), heading: way, airspeed: speed, throttle: 0.7 } };
}
