import type { FlightState } from '../sim/flight';
import type { JetPose } from './models';

/*
 * What stands between the stick and the surfaces of a fly-by-wire jet, for show only: the flight itself never sees any of it.
 * The stick asks for a turn, and the computer gives as much surface as the air needs for it: a lot when slow, little when fast. The jacks take a moment,
 * and the front edges of the wings follow the angle of attack by themselves.
 */

/** Where the surfaces stand. Without it, a jet shows its pose's sticks and flaps directly. */
export interface Moving {
  /** What is asked of the tail, the wings' back edges and the rudders, -1 to 1. */
  pitch: number;
  roll: number;
  yaw: number;
  /** Front edges down for a turn, 0 to 1. The flaps for landing come on top. */
  lead: number;
  /** Swivel of the engine nozzles, for jets that have it, -1 to 1. */
  vector: { pitch: number; roll: number; yaw: number };
  /** 0 shut to 1 open. */
  canopy: number;
}

export const movingOf = (pose: JetPose): Moving => pose.moving ?? {
  pitch: pose.pitch, roll: pose.roll, yaw: pose.yaw, lead: 0, vector: { pitch: 0, roll: 0, yaw: 0 }, canopy: 0,
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
/** 0 to 1 with a soft start and a soft end. */
export const ease = (t: number): number => { const k = clamp01(t); return k * k * (3 - 2 * k); };

/** How much of the gear's travel, near "up", belongs to the doors. */
export const DOOR_SHARE = 0.3;
/** The order of a real gear: up go the legs, and only then the doors shut. The other way round when it comes down. */
export function gearStages(gear: number): { up: number; shut: number } {
  return { up: ease((1 - gear) / (1 - DOOR_SHARE)), shut: 1 - ease(gear / DOOR_SHARE) };
}
/** A door that only lets the leg through and shuts behind it both ways: how far it is open. */
export const passing = (gear: number): number => Math.min(ease((1 - gear) / 0.12), ease(gear / DOOR_SHARE));

/** Up to this airspeed near the ground the surfaces go all the way, m/s; the least that is left when fast. */
const FULL_BELOW = 150;
const LEAST = { pitch: 0.35, roll: 0.35, yaw: 0.25 };
/** The front edges start down at this angle of attack and are all the way down at that, degrees. Near the speed of sound they stay in. */
const LEAD = { from: 3, to: 18, in: 0.9, gone: 1.05 };
/** Full strokes a second: about what jacks do that go 60 degrees a second. The front edges are slower. */
const JACK = 4;
const LEAD_JACK = 1.2;
/** Swivelling nozzles help while the air is too thin or too slow for the tail, up to this airspeed, m/s. */
const VECTOR = { full: 110, none: 230 };
/** Seconds to open the canopy, how long the jet must have stood, and how the wheels run down in the air. */
const CANOPY_TIME = 6;
/** It must be shut before the jet rolls any distance: the pilot has given power and nothing may hold the engine back. */
const CANOPY_SHUT = 2;
const STOOD = 2;
const SPIN_DOWN = 0.8;

/** Towards `to`, no faster than `rate`, and slowing down at the end. */
function follow(now: number, to: number, rate: number, dt: number): number {
  const way = to - now;
  if (Math.abs(way) < 1e-4) return to;
  const step = Math.min(rate, Math.abs(way) * 14) * dt;
  return Math.abs(way) <= step ? to : now + Math.sign(way) * step;
}

type Air = Pick<FlightState, 'airspeed' | 'mach' | 'alpha' | 'onGround' | 'position' | 'gear'>;

/** The jacks of one jet. */
export class Jacks {
  readonly moving: Moving = { pitch: 0, roll: 0, yaw: 0, lead: 0, vector: { pitch: 0, roll: 0, yaw: 0 }, canopy: 0 };
  /** How far the wheels have turned, m. */
  rolled = 0;
  private spin = 0;
  private stood = 0;

  /** For a new flight. A jet in its shelter waits with its canopy open. */
  reset(canopy = false): void {
    const { moving } = this;
    moving.pitch = moving.roll = moving.yaw = moving.lead = 0;
    moving.vector.pitch = moving.vector.roll = moving.vector.yaw = 0;
    moving.canopy = canopy ? 1 : 0;
    this.spin = 0;
    this.stood = canopy ? STOOD : -Infinity;
  }

  step(stick: { pitch: number; roll: number; yaw: number; throttle: number }, air: Air, dt: number): Moving {
    const { moving } = this;
    if (dt <= 0) return moving;
    // Thin air pushes less: as fast as it feels near the ground.
    const felt = air.airspeed * Math.exp(-air.position.y / 18_000);
    const need = FULL_BELOW / Math.max(FULL_BELOW, felt);
    const share = (least: number, power: number): number => Math.max(least, need ** power);
    moving.pitch = follow(moving.pitch, stick.pitch * share(LEAST.pitch, 1.4), JACK, dt);
    moving.roll = follow(moving.roll, stick.roll * share(LEAST.roll, 1), JACK, dt);
    moving.yaw = follow(moving.yaw, stick.yaw * share(LEAST.yaw, 1.6), JACK, dt);

    const degrees = (air.alpha * 180) / Math.PI;
    const turn = air.onGround ? 0 : clamp01((degrees - LEAD.from) / (LEAD.to - LEAD.from));
    moving.lead = follow(moving.lead, turn * (1 - clamp01((air.mach - LEAD.in) / (LEAD.gone - LEAD.in))), LEAD_JACK, dt);

    const help = air.onGround ? 0 : 1 - clamp01((felt - VECTOR.full) / (VECTOR.none - VECTOR.full));
    for (const way of ['pitch', 'roll', 'yaw'] as const) moving.vector[way] = follow(moving.vector[way], stick[way] * help, JACK / 2, dt);

    // The canopy opens once a flight is over and the jet stands with the engine idling, and shuts as soon as there is power or movement.
    const still = air.onGround && air.airspeed < 0.5 && stick.throttle < 0.05;
    if (still) this.stood += dt;
    else this.stood = air.airspeed > 5 ? 0 : Math.min(this.stood, 0);
    const open = still && this.stood > STOOD ? 1 : 0;
    moving.canopy = Math.min(1, Math.max(0, moving.canopy + (open ? dt / CANOPY_TIME : -dt / CANOPY_SHUT)));

    // In the air the wheels run on for a moment.
    this.spin = air.onGround ? air.airspeed : this.spin * Math.exp(-dt * SPIN_DOWN);
    this.rolled += this.spin * dt;
    return moving;
  }
}
