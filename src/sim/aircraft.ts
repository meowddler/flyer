import type { Curve } from './math';

/**
 * Everything that makes one aircraft fly differently from another.
 * Files use degrees and SI units; adding a plane means adding a file.
 */
export interface AircraftSpec {
  id: string;
  name: string;
  /** Key of the visual model. The simulation never interprets it. */
  model: string;
  /** kg */
  mass: number;
  /** m^2 */
  wingArea: number;
  /** Height of the aircraft origin above the ground at contact, m. */
  groundClearance: number;
  engine: {
    /** Net thrust tables in N: one row per altitude (m), one column per Mach number. */
    machs: readonly number[];
    altitudes: readonly number[];
    /** Throttle closed. Negative where the intake drags more than the engine pushes. */
    idle: ThrustTable;
    /** Full power without afterburner. */
    military: ThrustTable;
    /** Full afterburner. */
    maximum: ThrustTable;
    /** Multiplies all three tables, to fit a stronger or weaker engine. */
    thrustScale: number;
    /** Throttle position above which the afterburner lights, 0..1. */
    afterburnerThreshold: number;
    /** Time constant of the engine following the throttle, s. */
    spoolTime: number;
  };
  aero: {
    /** Lift coefficient by angle of attack in degrees, -180..180. */
    liftCurve: Curve;
    /** Subsonic drag coefficient without induced drag, by angle of attack in degrees. */
    dragCurve: Curve;
    /** Induced drag factor k in CD = k * CL^2, by Mach number. */
    inducedDragCurve: Curve;
    /** Extra drag coefficient by Mach number. */
    waveDragCurve: Curve;
    /** Side-force coefficient per radian of sideslip. */
    sideForceSlope: number;
    /** Extra drag coefficient with the speed brake fully open. */
    speedBrakeDrag: number;
  };
  /** Seconds for the speed brake to travel fully open or shut. */
  speedBrakeTime: number;
  /** Angle of attack of peak lift, degrees. */
  stallAngle: number;
  limits: {
    maxG: number;
    minG: number;
    /** G the flight computer allows by angle of attack in degrees. Falls as the stall gets near. */
    gLimitCurve: Curve;
    /** Reachable with the stick fully back when too slow for the limiter to help, degrees. Beyond stallAngle. */
    maxAlpha: number;
    /** Held with the stick centred, degrees. Below stallAngle, so letting go recovers. */
    relaxedAlpha: number;
    minAlpha: number;
    maxSideslip: number;
  };
  handling: {
    /** Rates in degrees per second. */
    maxPitchRate: number;
    maxRollRate: number;
    maxYawRate: number;
    /** How quickly rates follow the stick, 1/s. */
    pitchResponse: number;
    rollResponse: number;
    yawResponse: number;
    /** Equivalent (sea-level) airspeed above which controls have full authority, m/s. */
    fullAuthoritySpeed: number;
  };
  /** Weapon ids. Unused until the combat layer. */
  weapons: readonly string[];
}

export type ThrustTable = readonly (readonly number[])[];

type Json = Record<string, unknown>;

/** Check raw JSON and return it typed. Throws one error listing every problem. */
export function parseAircraft(raw: unknown): AircraftSpec {
  const problems: string[] = [];
  const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
  const root: Json = isObject(raw) ? raw : {};
  const section = (key: string): Json => {
    const v = root[key];
    if (isObject(v)) return v;
    problems.push(`${key} must be an object`);
    return {};
  };
  const num = (from: Json, path: string, lo: number, hi: number): number => {
    const v = from[path.split('.').pop()!];
    if (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi) return v;
    problems.push(`${path} must be a number from ${lo} to ${hi}`);
    return NaN;
  };
  const text = (key: string): string => {
    const v = root[key];
    if (typeof v === 'string' && v !== '') return v;
    problems.push(`${key} must be a non-empty string`);
    return '';
  };
  const curve = (from: Json, path: string, from180: boolean): Curve => {
    const v = from[path.split('.').pop()!];
    const ok =
      Array.isArray(v) &&
      v.length >= 2 &&
      v.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n))) &&
      v.every((p, i) => i === 0 || p[0] > v[i - 1][0]);
    if (!ok) {
      problems.push(`${path} must be [x, y] points with increasing x`);
      return [[0, 0]];
    }
    if (from180 && (v[0][0] !== -180 || v[v.length - 1][0] !== 180)) problems.push(`${path} must span -180 to 180`);
    return v as unknown as Curve;
  };

  const engine = section('engine');
  const isNumbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n));
  const axis = (key: 'machs' | 'altitudes'): readonly number[] => {
    const v = engine[key];
    if (isNumbers(v) && v.length >= 2 && v.every((n, i) => i === 0 || n > v[i - 1]!)) return v;
    problems.push(`engine.${key} must be a list of increasing numbers`);
    return [0, 1];
  };
  const machs = axis('machs');
  const altitudes = axis('altitudes');
  const table = (key: 'idle' | 'military' | 'maximum'): ThrustTable => {
    const v = engine[key];
    if (Array.isArray(v) && v.length === altitudes.length && v.every((row) => isNumbers(row) && row.length === machs.length)) return v;
    problems.push(`engine.${key} must have one row per altitude and one number per Mach`);
    return [];
  };
  const aero = section('aero');
  const limits = section('limits');
  const handling = section('handling');
  const weapons = root['weapons'];
  if (!Array.isArray(weapons) || !weapons.every((w) => typeof w === 'string')) problems.push('weapons must be a list of ids');

  const spec: AircraftSpec = {
    id: text('id'),
    name: text('name'),
    model: text('model'),
    mass: num(root, 'mass', 500, 100000),
    wingArea: num(root, 'wingArea', 5, 300),
    groundClearance: num(root, 'groundClearance', 0, 10),
    engine: {
      machs,
      altitudes,
      idle: table('idle'),
      military: table('military'),
      maximum: table('maximum'),
      thrustScale: num(engine, 'engine.thrustScale', 0.01, 100),
      afterburnerThreshold: num(engine, 'engine.afterburnerThreshold', 0.1, 0.99),
      spoolTime: num(engine, 'engine.spoolTime', 0.05, 20),
    },
    aero: {
      liftCurve: curve(aero, 'aero.liftCurve', true),
      dragCurve: curve(aero, 'aero.dragCurve', true),
      inducedDragCurve: curve(aero, 'aero.inducedDragCurve', false),
      waveDragCurve: curve(aero, 'aero.waveDragCurve', false),
      sideForceSlope: num(aero, 'aero.sideForceSlope', 0, 10),
      speedBrakeDrag: num(aero, 'aero.speedBrakeDrag', 0, 1),
    },
    speedBrakeTime: num(root, 'speedBrakeTime', 0.05, 20),
    stallAngle: num(root, 'stallAngle', 5, 60),
    limits: {
      maxG: num(limits, 'limits.maxG', 1, 20),
      minG: num(limits, 'limits.minG', -20, 0),
      gLimitCurve: curve(limits, 'limits.gLimitCurve', false),
      maxAlpha: num(limits, 'limits.maxAlpha', 5, 80),
      relaxedAlpha: num(limits, 'limits.relaxedAlpha', 2, 60),
      minAlpha: num(limits, 'limits.minAlpha', -60, -1),
      maxSideslip: num(limits, 'limits.maxSideslip', 0, 30),
    },
    handling: {
      maxPitchRate: num(handling, 'handling.maxPitchRate', 1, 200),
      maxRollRate: num(handling, 'handling.maxRollRate', 1, 720),
      maxYawRate: num(handling, 'handling.maxYawRate', 1, 200),
      pitchResponse: num(handling, 'handling.pitchResponse', 0.1, 50),
      rollResponse: num(handling, 'handling.rollResponse', 0.1, 50),
      yawResponse: num(handling, 'handling.yawResponse', 0.1, 50),
      fullAuthoritySpeed: num(handling, 'handling.fullAuthoritySpeed', 10, 1000),
    },
    weapons: weapons as string[],
  };
  if (spec.limits.relaxedAlpha >= spec.stallAngle) problems.push('limits.relaxedAlpha must be below stallAngle');

  if (problems.length > 0) {
    const id = typeof root['id'] === 'string' ? root['id'] : 'unknown';
    throw new Error(`Invalid aircraft "${id}":\n- ${problems.join('\n- ')}`);
  }
  return spec;
}
