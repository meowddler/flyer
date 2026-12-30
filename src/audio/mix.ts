import type { FlightState } from '../sim/flight';
import { clamp } from '../sim/math';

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

/** The player's rounds striking the enemy: metal tearing close by, and still just there far away, so that no hit is missed. */
export const strikeLoudness = (distance: number): number => clamp(loudnessAt(distance) * 2.2, 0.4, 1);

/** Seconds a far sound comes late. Kept short, so that a hit still belongs to its shot. */
export const lateness = (distance: number): number => Math.min(0.9, distance / 340);

/** Seconds from one beep to the next while the sight locks on, `hold` going from 0 to 1. */
export const beepGap = (hold: number): number => 0.3 - 0.21 * clamp(hold, 0, 1);

export type Alarm = 'pull up' | 'gear' | 'stall' | 'behind' | null;

/** One alarm at a time, the most urgent first. */
export const alarmOf = (danger: { ground: 'PULL UP' | 'GEAR UP' | null; stalled: boolean; chased: boolean }): Alarm =>
  danger.ground === 'PULL UP' ? 'pull up' : danger.stalled ? 'stall' : danger.ground ? 'gear' : danger.chased ? 'behind' : null;
