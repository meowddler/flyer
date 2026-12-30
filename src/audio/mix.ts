import type { FlightState } from '../sim/flight';
import type { Warning } from '../sim/combat';
import { clamp, type Vec3 } from '../sim/math';

/** How loud and how high everything that sounds without a break is, 0 to 1 unless noted. */
export interface Mix {
  /** The engine, and how fast its recording runs: 1 is as recorded. */
  engine: number;
  enginePitch: number;
  burner: number;
  /** Air over the jet, and its pitch, Hz. */
  wind: number;
  windPitch: number;
  /** Shaking near the stall, and the brake standing in the air. */
  buffet: number;
  /** The whole jet being shaken, and how fast its recording runs. */
  rattle: number;
  rattlePitch: number;
  /** Wheels on the ground, and moving gear. */
  rolling: number;
  gear: number;
}

export function mixOf(f: Pick<FlightState, 'power' | 'afterburner' | 'airspeed' | 'speedBrake' | 'onGround' | 'gear' | 'crashed'>, shaking: number): Mix {
  if (f.crashed) return { engine: 0, enginePitch: 0.8, burner: 0, wind: 0, windPitch: 400, buffet: 0, rattle: 0, rattlePitch: 1, rolling: 0, gear: 0 };
  const speed = clamp(f.airspeed / 340, 0, 1.2);
  return {
    engine: 0.4 + 0.6 * f.power,
    enginePitch: 0.8 + 0.4 * f.power,
    burner: f.afterburner,
    wind: clamp(speed ** 2, 0, 1),
    windPitch: 350 + 1100 * speed,
    buffet: clamp(shaking * 0.8 + f.speedBrake * Math.min(1, speed) * 0.6, 0, 1),
    // Heard as soon as the shaking can be seen.
    rattle: Math.sqrt(clamp(shaking, 0, 1)),
    rattlePitch: 0.92 + 0.16 * clamp(shaking, 0, 1),
    rolling: f.onGround ? clamp(f.airspeed / 80, 0, 1) : 0,
    gear: f.gear > 0 && f.gear < 1 ? 1 : 0,
  };
}

/** How much of a sound is left at a distance, m. */
export const loudnessAt = (distance: number): number => 1 / (1 + (distance / 130) ** 1.3);

/**
 * How much of a jet's own noise gets to an ear, 0 to 1, because the jet moves too. Ahead of a fast one the sound hardly gets away from it: it has come a long way by the time it
 * arrives, and fades. From the speed of sound on, the jet outruns it: nothing is heard but inside the cone that it trails behind (the "zone of silence" lies round that cone).
 */
export function outrun(jet: { position: Vec3; velocity: Vec3; mach: number }, ear: Vec3): number {
  const { position: p, velocity: v, mach } = jet;
  const speed = Math.hypot(v.x, v.y, v.z);
  const [x, y, z] = [ear.x - p.x, ear.y - p.y, ear.z - p.z];
  const gap = Math.hypot(x, y, z);
  if (speed < 1 || gap < 0.1) return 1;
  const ahead = (x * v.x + y * v.y + z * v.z) / speed;
  const slow = 1 - mach ** 2;
  // The sound heard now left the jet when it was elsewhere: (way travelled)^2 = (ahead + mach * way)^2 + aside^2.
  const root = ahead ** 2 + slow * (gap ** 2 - ahead ** 2);
  if (slow <= 0.0001 && (ahead >= 0 || root < 0)) return 0;
  const way = Math.abs(slow) < 0.0001 ? gap ** 2 / (-2 * ahead) : (mach * ahead + Math.sqrt(root)) / slow;
  return Math.min(1, loudnessAt(way) / loudnessAt(gap));
}

/** The player's rounds striking the enemy: metal tearing close by, and still just there far away, so that no hit is missed. */
export const strikeLoudness = (distance: number): number => clamp(loudnessAt(distance) * 2.2, 0.4, 1);

/** Seconds a far sound comes late. Kept short, so that a hit still belongs to its shot. */
export const lateness = (distance: number): number => Math.min(0.9, distance / 340);

/** Seconds from one beep to the next while the sight locks on, `hold` going from 0 to 1. */
export const beepGap = (hold: number): number => 0.3 - 0.21 * clamp(hold, 0, 1);

export type Alarm = 'pull up' | 'gear' | 'stall' | null;

/** One alarm at a time, the most urgent first. */
export const alarmOf = (danger: { ground: 'PULL UP' | 'GEAR UP' | null; stalled: boolean }): Alarm =>
  danger.ground === 'PULL UP' ? 'pull up' : danger.stalled ? 'stall' : danger.ground ? 'gear' : null;

/** The parts of the missile warning: a slow alarm while the enemy is locking on (not when it is only behind: a real warning system would not know), a fast one while locked or with a missile on its way, and two low beeps when that missile is gone. */
export type WarningPart = 'slow' | 'fast' | 'over' | null;
/** How long the part lasts that plays once, s. */
export const WARNING_ONCE = { over: 1 } as const;
/** The fast alarm goes on this long after the lock, and the slow one this long after the enemy last had the player in its sight, s: in a hard turn it finds and loses the player over and over. */
const GONE = 0.5;
const LOST = 2;

/** Which part plays now. An enemy that loses sight for a moment does not make it stutter. */
export class WarningTune {
  part: WarningPart = null;
  private since = 0;
  /** When the danger was last this great. */
  private locking = -Infinity;
  private locked = -Infinity;

  update(warning: Warning, now: number): WarningPart {
    if (warning === 'locking' || warning === 'locked') this.locking = now;
    if (warning === 'locked' || warning === 'missile') this.locked = now;
    const { part } = this;
    const age = now - this.since;
    if (now - this.locked < GONE) this.turnTo('fast', now);
    else if (now - this.locking < LOST) this.turnTo('slow', now);
    else if (part === 'fast') this.turnTo('over', now);
    else if (part === 'slow' || age >= WARNING_ONCE.over) this.turnTo(null, now);
    return this.part;
  }

  clear(): void {
    this.part = null;
    this.locking = this.locked = -Infinity;
  }

  private turnTo(part: WarningPart, now: number): void {
    if (part === this.part) return;
    this.part = part;
    this.since = now;
  }
}
