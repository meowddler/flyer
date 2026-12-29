/** International Standard Atmosphere, troposphere and lower stratosphere. */
export const SEA_LEVEL_DENSITY = 1.225;
const SEA_LEVEL_PRESSURE = 101325;
export const GRAVITY = 9.80665;

const T0 = 288.15;
const LAPSE = 0.0065;
const TROPOPAUSE = 11000;
const T_STRAT = T0 - LAPSE * TROPOPAUSE;
const DENSITY_EXPONENT = 4.2559;
const TROPOPAUSE_DENSITY = SEA_LEVEL_DENSITY * Math.pow(T_STRAT / T0, DENSITY_EXPONENT);
const STRAT_SCALE_HEIGHT = 6341.6;

export function airDensity(altitude: number): number {
  const h = Math.max(0, altitude);
  if (h <= TROPOPAUSE) return SEA_LEVEL_DENSITY * Math.pow(1 - (LAPSE * h) / T0, DENSITY_EXPONENT);
  return TROPOPAUSE_DENSITY * Math.exp(-(h - TROPOPAUSE) / STRAT_SCALE_HEIGHT);
}

export function airPressure(altitude: number): number {
  const h = Math.max(0, altitude);
  const lower = SEA_LEVEL_PRESSURE * Math.pow(1 - (LAPSE * Math.min(h, TROPOPAUSE)) / T0, DENSITY_EXPONENT + 1);
  return h <= TROPOPAUSE ? lower : lower * Math.exp(-(h - TROPOPAUSE) / STRAT_SCALE_HEIGHT);
}

/**
 * Airspeed as a cockpit shows it: the sea-level speed that would press on the
 * probe just as hard. Below true airspeed at height. A wing stalls at nearly
 * the same indicated speed whatever the altitude.
 */
export function indicatedAirspeed(trueAirspeed: number, altitude: number): number {
  const mach = trueAirspeed / speedOfSound(altitude);
  const impact = ramRatio(mach) * (airPressure(altitude) / SEA_LEVEL_PRESSURE);
  // Invert the pressure rise at sea level. It always grows with speed, so bisect.
  let low = 0;
  let high = 4;
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (ramRatio(middle) < impact) low = middle;
    else high = middle;
  }
  return low * speedOfSound(0);
}

/** Pressure rise at a probe over static pressure, behind a shock when supersonic. */
function ramRatio(mach: number): number {
  const m2 = mach * mach;
  return mach <= 1 ? Math.pow(1 + 0.2 * m2, 3.5) - 1 : (166.9216 * m2 ** 3.5) / Math.pow(7 * m2 - 1, 2.5) - 1;
}

export function speedOfSound(altitude: number): number {
  const t = Math.max(T_STRAT, T0 - LAPSE * Math.max(0, altitude));
  return Math.sqrt(1.4 * 287.05 * t);
}
