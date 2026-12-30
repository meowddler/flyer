import type { AircraftSpec } from '../src/sim/aircraft';
import { airDensity, GRAVITY, speedOfSound } from '../src/sim/atmosphere';
import { dragCoefficient, engineThrust, limiterAlpha, turnPull, turnRelief } from '../src/sim/flight';
import { DEG, sampleCurve } from '../src/sim/math';

/**
 * Textbook point-performance figures from the same thrust, lift and drag the
 * simulation flies on, the way flight-manual charts are drawn.
 */
export const KNOTS = 1.943844;
export const FEET = 3.28084;

export interface Point {
  mach: number;
  g: number;
  /** Turn rate, degrees per second. */
  rate: number;
  knots: number;
}

/** Forward force left over, N, holding `g` at this speed. NaN when the wing cannot. */
export function excessThrust(spec: AircraftSpec, altitude: number, speed: number, g: number, power: number, brake = 0): number {
  const mach = speed / speedOfSound(altitude);
  const qS = 0.5 * airDensity(altitude) * speed ** 2 * spec.wingArea;
  const thrust = engineThrust(spec, power, altitude, mach);
  for (let alpha = 0; alpha <= spec.stallAngle; alpha += 0.02) {
    const cl = sampleCurve(spec.aero.liftCurve, alpha);
    if (cl * qS + thrust * Math.sin(alpha * DEG) >= g * spec.mass * GRAVITY) {
      return thrust * Math.cos(alpha * DEG) - (dragCoefficient(spec, alpha, cl, mach, brake) - turnRelief(spec, alpha, cl, mach, qS / (spec.mass * GRAVITY))) * qS;
    }
  }
  return NaN;
}

const speeds = (altitude: number): number[] => Array.from({ length: 460 }, (_, i) => (0.15 + i * 0.005) * speedOfSound(altitude));

export function topMach(spec: AircraftSpec, altitude: number, power = 1): number {
  const flyable = speeds(altitude).filter((v) => excessThrust(spec, altitude, v, 1, power) >= 0);
  return Math.max(0, ...flyable) / speedOfSound(altitude);
}

/** Best steady climb, m/s. */
export function climbRate(spec: AircraftSpec, altitude: number, power = 1): number {
  const rates = speeds(altitude).map((v) => (excessThrust(spec, altitude, v, 1, power) * v) / (spec.mass * GRAVITY));
  return Math.max(...rates.filter(Number.isFinite), -Infinity);
}

/** Height where the best climb falls to 100 ft/min, m. */
export function ceiling(spec: AircraftSpec, power = 1): number {
  let h = 5000;
  while (h < 40000 && climbRate(spec, h, power) > 100 / FEET / 60) h += 100;
  return h;
}

function point(spec: AircraftSpec, altitude: number, speed: number, g: number): Point {
  const pull = turnPull(spec, g * GRAVITY) / GRAVITY;
  return {
    mach: speed / speedOfSound(altitude),
    g,
    rate: (Math.sqrt(Math.max(0, pull * pull - 1)) * GRAVITY) / speed / DEG,
    knots: speed * KNOTS,
  };
}

/** Best turn that holds speed and height, optionally at one Mach number. */
export function sustainedTurn(spec: AircraftSpec, altitude: number, mach?: number, power = 1): Point {
  let best = point(spec, altitude, 100, 1);
  for (const v of mach === undefined ? speeds(altitude) : [mach * speedOfSound(altitude)]) {
    for (let g = 1; g <= spec.limits.maxG + 1e-6; g += 0.05) {
      if (!(excessThrust(spec, altitude, v, g, power) >= 0)) break;
      const p = point(spec, altitude, v, g);
      if (p.rate > best.rate || mach !== undefined) best = p;
    }
  }
  return best;
}

/** Tightest momentary turn. Its speed is the corner speed. */
export function instantaneousTurn(spec: AircraftSpec, altitude: number, mach?: number): Point {
  const points = (mach === undefined ? speeds(altitude) : [mach * speedOfSound(altitude)]).map((v) => {
    const liftPerWeight = (0.5 * airDensity(altitude) * v * v * spec.wingArea) / (spec.mass * GRAVITY);
    const g = sampleCurve(spec.aero.liftCurve, limiterAlpha(spec, liftPerWeight)) * liftPerWeight;
    return point(spec, altitude, v, Math.min(spec.limits.maxG, g));
  });
  return points.reduce((a, b) => (b.rate > a.rate ? b : a));
}

/** Seconds of level acceleration between two Mach numbers. */
export function accelerationTime(spec: AircraftSpec, altitude: number, from: number, to: number, power = 1): number {
  const a = speedOfSound(altitude);
  let time = 0;
  for (let m = from; m < to; m += 0.002) {
    const force = excessThrust(spec, altitude, m * a, 1, power);
    if (!(force > 0)) return Infinity;
    time += (0.002 * a * spec.mass) / force;
  }
  return time;
}
