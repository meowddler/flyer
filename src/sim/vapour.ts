import type { AircraftSpec } from './aircraft';
import { airDensity, airPressure, GRAVITY, speedOfSound } from './atmosphere';
import { clamp } from './math';

/**
 * When the air round a jet turns to cloud. Lift is low pressure above the wing; the air there expands, cools as it does so (no heat comes in),
 * and below its dew point its water becomes visible. Real relations, with three numbers fitted by eye to films of real jets: `HASTE`, `PEAK` and `CORE`.
 */
/** Air rushes past in a hundredth of a second, so droplets form only when it is this much colder than its dew point, K. */
const HASTE = 12;
/** The upper side makes this part of the lift. Where it sucks most, it is this many times the average for each metre the front edge runs back per metre of width: a steep edge rolls the air into whirls over the wing. */
const UPPER = 0.7;
const PEAK = 1.75;
/** Radius of the core of a wingtip's whirl, as part of the span. */
const CORE = 0.02;
/** Saturated air holds this much water before the cloud is dense, hPa. */
const DENSE = 4;

export interface Vapour {
  /** How far the air cools above the wing, where it is sucked most, and in the middle of the wingtips' whirls, K. */
  wing: number;
  tip: number;
  /** How far it has to cool before anything is seen, K. */
  need: number;
  /** How dense a cloud its water makes, 0 to 1: thin and dry high up. */
  water: number;
}

/** How moist the air is, 0 to 1: a damp layer near the ground, dry high up. The same everywhere and always. */
export const humidity = (altitude: number): number => 0.75 - 0.55 * clamp((altitude - 1000) / 8000, 0, 1);

/** Kelvin above absolute zero, from the speed of sound. */
const temperature = (altitude: number): number => speedOfSound(altitude) ** 2 / (1.4 * 287.05);

/** Pressure of water vapour over water at this temperature, hPa, and the temperature at which it is reached (Magnus). */
const saturation = (celsius: number): number => 6.112 * Math.exp((17.62 * celsius) / (243.12 + celsius));
const dewPoint = (hectopascals: number): number => {
  const l = Math.log(hectopascals / 6.112);
  return (243.12 * l) / (17.62 - l);
};

/** How far air cools when its pressure falls by this much, K. */
const cooling = (kelvin: number, fall: number, pressure: number): number => kelvin * (1 - (1 - clamp(fall / pressure, 0, 0.75)) ** (0.4 / 1.4));

export function vapourOf({ mass, wingArea, wingSpan, wing }: Pick<AircraftSpec, 'mass' | 'wingArea' | 'wingSpan' | 'wing'>, flight: { g: number; airspeed: number; position: { y: number } }): Vapour {
  const { y } = flight.position;
  const [kelvin, pressure, density] = [temperature(y), airPressure(y), airDensity(y)];
  const [root, end] = [wing[0]!, wing[wing.length - 1]!];
  const sweep = (end[2] - root[2]) / (end[0] - root[0]);
  const lift = Math.max(0, flight.g) * mass * GRAVITY;
  const water = humidity(y) * saturation(kelvin - 273.15);
  // The whirl that carries the lift, and how fast it turns at the edge of its core.
  const whirl = lift / (density * Math.max(60, flight.airspeed) * wingSpan * (Math.PI / 4));
  const spin = (0.638 * whirl) / (2 * Math.PI * CORE * wingSpan);
  return {
    wing: cooling(kelvin, (lift / wingArea) * UPPER * PEAK * sweep, pressure),
    tip: cooling(kelvin, 0.87 * density * spin ** 2, pressure),
    need: kelvin - 273.15 - dewPoint(water) + HASTE,
    water: 1 - Math.exp(-water / DENSE),
  };
}
