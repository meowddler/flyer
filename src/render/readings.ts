import type { Warning } from '../sim/combat';
import type { FlightState } from '../sim/flight';
import { rotate, vec3, type Vec3 } from '../sim/math';

/** Something a screen can show: the runway and other jets. */
export interface Contact {
  kind: 'runway' | 'enemy' | 'friend' | 'missile';
  position: Vec3;
  /** Direction it points, rad clockwise from north. */
  heading: number;
  /** For a runway, m. */
  length?: number;
}

export interface Track {
  kind: Contact['kind'];
  /** From the nose, rad, positive right. */
  bearing: number;
  /** Over the ground, nautical miles. */
  range: number;
  /** Direction it points, from ours, rad. */
  heading: number;
  /** Nautical miles. */
  length: number;
  /** Within the radar's reach. It sees all the way round, above and below too. */
  onRadar: boolean;
}

/** What the instruments show, in the units a pilot reads. */
export interface Reading {
  time: number;
  knots: number;
  mach: number;
  /** Above the ground with the wheels taken off, ft. */
  feet: number;
  feetPerMinute: number;
  /** 0 to 360. */
  heading: number;
  /** Where the jet is on the land, m. */
  east: number;
  south: number;
  /** Degrees. Roll is positive to the right. */
  pitch: number;
  roll: number;
  alpha: number;
  g: number;
  maxG: number;
  stalled: boolean;
  /** 0 to 1, as the pilot set it and as the engine gives it. */
  throttle: number;
  power: number;
  afterburner: number;
  gear: number;
  flaps: number;
  speedBrake: number;
  tracks: Track[];
  /** What the enemy's missiles are doing. */
  warning: Warning;
  /** What is left to shoot, while there is a fight. */
  stores: Stores | null;
  /** The picture the pilot has chosen for the big screen in the middle, where a jet has the choice. */
  picture: 'map' | 'radar';
}
export interface Stores { rounds: number; missiles: number; flares: number }

const DEG = 180 / Math.PI;
const METRES_PER_MILE = 1852;
/** The radar's reach, nautical miles. */
export const RADAR_REACH = 40;

export function readInstruments(
  flight: FlightState,
  { throttle, maxG, parkedHeight, contacts, warning = null, stores = null, picture = 'map' }: {
    throttle: number; maxG: number; parkedHeight: number; contacts: readonly Contact[]; warning?: Warning; stores?: Stores | null; picture?: Reading['picture'];
  },
): Reading {
  const { position, orientation } = flight;
  const forward = rotate(vec3(), orientation, vec3(0, 0, -1));
  const right = rotate(vec3(), orientation, vec3(1, 0, 0));
  const up = rotate(vec3(), orientation, vec3(0, 1, 0));
  const heading = Math.atan2(forward.x, -forward.z);
  return {
    time: flight.time,
    knots: flight.airspeed * 1.943844,
    mach: flight.mach,
    feet: Math.max(0, position.y - parkedHeight) * 3.28084,
    feetPerMinute: flight.velocity.y * 196.85,
    heading: (heading * DEG + 360) % 360,
    pitch: Math.asin(Math.max(-1, Math.min(1, forward.y))) * DEG,
    roll: Math.atan2(-right.y, up.y) * DEG,
    alpha: flight.alpha * DEG,
    g: flight.g,
    maxG,
    stalled: flight.stalled,
    throttle,
    power: flight.power,
    afterburner: flight.afterburner,
    gear: flight.gear,
    flaps: flight.flaps,
    speedBrake: flight.speedBrake,
    warning,
    stores,
    picture,
    east: position.x,
    south: position.z,
    tracks: contacts.map((contact) => {
      const away = vec3(contact.position.x - position.x, contact.position.y - position.y, contact.position.z - position.z);
      const range = Math.hypot(away.x, away.z) / METRES_PER_MILE;
      return {
        kind: contact.kind,
        bearing: turnBetween(heading, Math.atan2(away.x, -away.z)),
        range,
        heading: turnBetween(heading, contact.heading),
        length: (contact.length ?? 0) / METRES_PER_MILE,
        onRadar: range < RADAR_REACH,
      };
    }),
  };
}

/** From one direction to another the short way round, rad, positive clockwise. */
export function turnBetween(from: number, to: number): number {
  const turn = (to - from) % (2 * Math.PI);
  return turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn;
}

/** The smallest of the usual scales that has the nearest track in it, nautical miles. */
export function scaleFor(tracks: readonly Track[]): number {
  const nearest = Math.min(...tracks.map((t) => t.range));
  return [2, 5, 10, 20].find((scale) => nearest < scale * 0.95) ?? RADAR_REACH;
}
