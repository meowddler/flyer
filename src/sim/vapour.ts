import type { AircraftSpec } from './aircraft';
import { airDensity, airPressure, GRAVITY, speedOfSound } from './atmosphere';
import { clamp } from './math';

/**
 * When, where and how much of the air round a jet turns to cloud. Lift is low pressure above the wing; the air there expands, cools as it does so (no heat comes in),
 * and below its dew point its water becomes visible. Where it does follows NASA's study of photographs in flight, "Patterns in the Sky" (SP-514, 1994):
 * in a turn only above the wing, most at the middle of each half, over the fuselage only when it is hard, and ending at the shock wave before the back edge;
 * near the speed of sound also in level flight, above and below, from a straight front to a sharp wall. Constants are fitted by eye: `HASTE`, `PEAK`, `CORE`, `ROOT`, `BODY`.
 */
/** Air rushes past in a hundredth of a second, so droplets form only when it is this much colder than its dew point, K. */
const HASTE = 12;
/** The upper side makes this part of the lift. Where it sucks most, it is this many times the average for each metre the front edge runs back per metre of width: a steep edge rolls the air into whirls over the wing. */
const UPPER = 0.7;
const PEAK = 1.75;
/** That peak covers only the front of the wing, this part of its depth, so it dies away within a metre or two of the wing. The rest of the upper side's share is spread evenly behind the front edge (`evenTo`). */
export const FRONT = 0.3;
/** The turn and the jet's own thickness speed up the same air, which a shock wave stops: their cooling does not add up. The larger counts, with a soft change from one to the other: the higher this is, the harder. */
export const JOIN = 4;
/** Suction high over a shallow part of the wing is at most this many times the average. */
export const FULLEST = 1.4;
/** Radius of the core of a wingtip's whirl, as part of the span. */
const CORE = 0.02;
/** Air over a wing seldom gets faster than this many times the speed of sound before a shock wave stops it, so it cools no further. */
const FASTEST = 1.45;
/** Level flight: how hard the jet's own thickness sucks, as part of the wind's pressure, and how much of its span that reaches out to the side. Both grow near the speed of sound. */
const BODY = 0.2;
const REACH = 0.15;
/** The whirl from the front of the wing root sucks this many times the pressure of the wind, times the squared sine of the angle of attack. */
const ROOT = 50;
/** It bursts this far behind its start, m, at no angle of attack, and so much sooner for each degree. There the air slows and warms, and its cloud is gone. */
const [WHOLE, SOONER] = [13, 0.3];
/** Droplets take this long to grow, s. */
const GROW = 0.006;
/** Saturated air holds this much water before the cloud is dense, hPa. */
const DENSE = 4;

export interface Vapour {
  /** How far the air cools above the wing, where it is sucked most, and in the middle of the wingtips' whirls, K. */
  wing: number;
  tip: number;
  /** In the whirls from the front of the wing roots, K, and how far behind their start they burst, m. */
  root: number;
  burst: number;
  /** Cooling by the even part of the wing's suction, which reaches farthest up, K; below the wing the same pressure warms the air. */
  lift: number;
  /** Cooling round the whole jet near the speed of sound, K, and how far out it falls to 0.7 of that, m. */
  cone: number;
  wide: number;
  /** Where along the wing the shock wave stands, 0 front to 1 back, and how sharp it is, 0 to 1. */
  shock: number;
  sharp: number;
  /** The wing's depth, m, averaged over its width by how hard each part sucks. */
  depth: number;
  /** Heights count this much less, because fast air carries a push further to the side. */
  squeeze: number;
  /** The air's temperature, K, the pressure of the water in it, hPa, and how far a droplet travels while it grows, m. */
  kelvin: number;
  moist: number;
  grow: number;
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

const ease = (from: number, to: number, x: number): number => {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * How the suction is shared out along the wing, `out` from 0 in the middle to 1 at the tip: least over the fuselage. Higher up, `fill` from 0 to 1, only the lift of each metre of width counts,
 * which follows an ellipse: there a deep part of the wing sucks less and a shallow one more, `even`, and the whole stays the same.
 */
const along = (out: number, fill = 0, even = 0): number => ((0.45 + 0.75 * ease(0, 0.5, out)) * (1 - fill) + Math.min(FULLEST, even) * fill) * Math.sqrt(Math.max(0, 1 - out ** 2));

/** How far back the even suction goes, as part of the wing's depth: all the way while the air flows smoothly, only to the shock wave once that is sharp. */
const evenTo = (shock: number, sharp: number): number => 1 - Math.max(0, 1 - shock) * sharp;

/** The wing's area counted with that share, m2: suction times this is the lift it carries. */
function carrying(wing: AircraftSpec['wing']): number {
  const [tip, steps] = [wing[wing.length - 1]![0], 24];
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const out = (i + 0.5) / steps;
    const n = Math.max(1, wing.findIndex((w) => w[0] >= out * tip));
    const [a, b] = [wing[n - 1]!, wing[n]!];
    const t = Math.max(0, (out * tip - a[0]) / (b[0] - a[0]));
    sum += (a[3] - a[2] + (b[3] - b[2] - a[3] + a[2]) * t) * along(out);
  }
  return (2 * tip * sum) / steps;
}

/**
 * How far the air has cooled at a point of the jet's frame, K; below zero where it is warmer. A wing is a sheet of whirls: above its middle the suction
 * fades with height as the angle the sheet fills in the view from there. `src/render/vapour.ts` holds the same sums for the graphics card.
 */
export function coolingAt(shape: AircraftSpec['wing'], v: Vapour, x: number, y: number, z: number): number {
  const [side, first, tip] = [Math.abs(x), shape[0]!, shape[shape.length - 1]![0]];
  let [, up, front, back] = first;
  for (let i = 1; i < shape.length; i++) {
    const [a, b] = [shape[i - 1]!, shape[i]!];
    if (side <= a[0]) break;
    const t = Math.min(1, (side - a[0]) / (b[0] - a[0]));
    [up, front, back] = [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
  }
  const [h, c, chord] = [y - up, z - front, back - front];
  const high = v.squeeze * Math.abs(h) + 0.05;
  const sheet = (length: number): number => (Math.atan(c / high) + Math.atan((length - c) / high)) / Math.PI;
  const out = Math.min(1, side / tip);
  // Near the speed of sound width shrinks as height does, so how wide the wing looks from up there does not change with speed.
  const spread = along(out, ease(0, 0.5 * tip, Math.abs(h)), v.depth / chord) * (1 - ease(tip - 0.1, tip + 0.4, side)) / Math.hypot(1, h / tip);
  const above = ease(0.02, 0.25, h);
  // Slanting forward when slower, upright at the speed of sound.
  const wall = v.shock * chord - 0.5 * (1 - v.sharp) * Math.max(h, 0);
  const soft = 0.12 + 0.2 * chord * (1 - v.sharp);
  const wing = spread * (v.lift * sheet(evenTo(v.shock, v.sharp) * chord) * (2 * above - 1) + Math.max(0, v.wing - v.lift) * sheet(FRONT * chord) * above) * (1 - ease(wall - soft, wall + soft, c));
  const [start, end] = [first[2] + 0.25 * (first[3] - first[2]), first[2] + v.shock * (first[3] - first[2])];
  const past = (z - start) / (end - start);
  const cone = v.cone * (0.55 + 0.45 * clamp(past, 0, 1)) * ease(-0.1, 0.05, past) * (1 - ease(0.98, 1.02, past)) / Math.hypot(1, Math.hypot(x, y - first[1]) / v.wide);
  return (Math.max(wing, 0) ** JOIN + cone ** JOIN) ** (1 / JOIN) + Math.min(wing, 0);
}

export function vapourOf({ mass, wingArea, wingSpan, wing }: Pick<AircraftSpec, 'mass' | 'wingArea' | 'wingSpan' | 'wing'>, flight: { g: number; airspeed: number; mach: number; alpha: number; position: { y: number } }, damp = humidity(flight.position.y)): Vapour {
  const { y } = flight.position;
  const [kelvin, pressure, density] = [temperature(y), airPressure(y), airDensity(y)];
  const [root, end] = [wing[0]!, wing[wing.length - 1]!];
  const sweep = (end[2] - root[2]) / (end[0] - root[0]);
  const lift = Math.max(0, flight.g) * mass * GRAVITY;
  const water = damp * saturation(kelvin - 273.15);
  // The whirl that carries the lift, and how fast it turns at the edge of its core.
  const whirl = lift / (density * Math.max(60, flight.airspeed) * wingSpan * (Math.PI / 4));
  const spin = (0.638 * whirl) / (2 * Math.PI * CORE * wingSpan);
  const wind = 0.5 * density * flight.airspeed ** 2;
  const nose = clamp(flight.alpha, 0, 0.8);
  const { mach } = flight;
  const most = kelvin * (1 - (1 + 0.2 * mach ** 2) / (1 + 0.2 * Math.max(FASTEST, mach) ** 2));
  const near = 1 - mach ** 2;
  // Past the speed of sound the air is squeezed by the bow wave first, and the cloud soon goes.
  // The change is rounded off, or the cone would snap back at Mach 1.
  const thin = BODY / Math.sqrt(0.15 + Math.hypot(near > 0 ? near : 4 * near, 0.03));
  const sharp = ease(0.7, 0.88, mach);
  const shock = 0.55 + 0.5 * ease(0.7, 1, mach);
  const carried = carrying(wing);
  // All the suction together carries the upper side's share of the lift and no more: what the peak leaves is spread out behind it.
  const peak = (lift / wingArea) * UPPER * PEAK * sweep;
  const even = clamp(((UPPER * lift) / carried - FRONT * peak) / (evenTo(shock, sharp) - FRONT), 0, peak);
  return {
    root: cooling(kelvin, wind * ROOT * Math.sin(nose) ** 2, pressure),
    burst: Math.max(1.5, WHOLE - (SOONER * nose * 180) / Math.PI),
    wing: Math.min(most, cooling(kelvin, peak, pressure)),
    lift: Math.min(most, cooling(kelvin, even, pressure)),
    cone: cooling(kelvin, wind * thin * ease(0.8, 0.9, mach), pressure),
    wide: (REACH * wingSpan) / Math.sqrt(0.15 + Math.hypot(near, 0.03)),
    shock,
    depth: carried / ((Math.PI / 2) * end[0]),
    sharp,
    squeeze: Math.sqrt(Math.max(0.2, near)),
    kelvin,
    moist: water,
    grow: Math.max(60, flight.airspeed) * GROW,
    tip: cooling(kelvin, 0.87 * density * spin ** 2, pressure),
    need: kelvin - 273.15 - dewPoint(water) + HASTE,
    water: 1 - Math.exp(-water / DENSE),
  };
}
