import type { FlightState } from '../sim/flight';
import type { Warning } from '../sim/combat';
import type { Missile } from '../sim/missile';
import { clamp, length, normalize, type Quat, rotateInverse, type Vec3, vec3 } from '../sim/math';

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

/** Speed of sound, m/s, near enough at any height for the ear. */
const SOUND = 340;

/** How far to one side a sound straight from there goes. */
const SIDE = 0.65;

/** Where sounds are heard: the camera. */
export interface Ear {
  position: Vec3;
  facing: Quat;
}

/** How a missile reaches the ear. */
export interface Heard {
  /** 0 to 1. */
  loud: number;
  /** Air swallows the high notes on the way: what is left ends here, Hz. */
  tone: number;
  /** From the left, -1, to the right, 1. Never all the way, or the other ear hears nothing. */
  side: number;
}

/** How something that flies reaches the ear. At `reach`, m, half of it is left. */
function heardFrom({ position: p, velocity: v }: { position: Vec3; velocity: Vec3 }, { reach, fall }: { reach: number; fall: number }, ear: Ear, riding: boolean): Heard {
  const away = vec3(p.x - ear.position.x, p.y - ear.position.y, p.z - ear.position.z);
  const gap = Math.max(0.1, length(away));
  const way = normalize(rotateInverse(vec3(), ear.facing, away));
  return {
    loud: (1 / (1 + (gap / reach) ** fall)) * (riding ? 1 : outrun({ position: p, velocity: v, mach: length(v) / SOUND }, ear.position)),
    // Close by nothing is lost. What is behind the head is a little dull.
    tone: (900 + 19000 / (1 + (gap / 320) ** 2)) * (1 - 0.45 * Math.max(0, way.z)),
    side: way.x * SIDE,
  };
}

/** `riding` is the player's own missile heard from the jet or a camera that flies with it: they ride along with its noise, so it does not outrun them. Far louder than a jet, so it carries farther. */
export const missileAt = (missile: Pick<Missile, 'position' | 'velocity'>, ear: Ear, riding: boolean): Heard => heardFrom(missile, { reach: 260, fall: 1.35 }, ear, riding);

/** How the pitch of what flies by changes, 1 as it is: `opening` is how fast it gets farther away, m/s. Gentler than life, where a missile would sink by an octave. */
export const flybyPitch = (opening: number): number => clamp(SOUND / Math.max(1, SOUND + 0.5 * opening), 0.76, 1.2);

/** A gun, from its muzzle. `riding` is the pilot's own, from the seat. */
export const gunAt = (gun: { position: Vec3; velocity: Vec3 }, ear: Ear, riding: boolean): Heard => heardFrom(gun, { reach: 130, fall: 1.3 }, ear, riding);

/** How loud the turning barrels are next to the rounds, and how high: `speed` is theirs, 0 still to 1. Under the rounds they step back. */
export const barrelsAt = (speed: number, firing: boolean): { loud: number; pitch: number } => ({ loud: speed ** 1.4 * (firing ? 1.3 : 2.1), pitch: Math.max(0.06, speed) });

/** How deaf the blast of a missile leaves the pilot so many seconds after it, 0 to 1: at once, and gone within two. */
export const deafness = (since: number): number => (since < 0 ? 0 : Math.exp(-((since / 0.75) ** 2)));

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
