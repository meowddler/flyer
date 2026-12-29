/** International Standard Atmosphere, troposphere and lower stratosphere. */
export const SEA_LEVEL_DENSITY = 1.225;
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

export function speedOfSound(altitude: number): number {
  const t = Math.max(T_STRAT, T0 - LAPSE * Math.max(0, altitude));
  return Math.sqrt(1.4 * 287.05 * t);
}
