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
  /** m */
  wingSpan: number;
  /** Resistance to turning about each body axis, kg m^2. Only the wheels use it. */
  inertia: { pitch: number; yaw: number; roll: number };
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
    /** Extra drag coefficient with the speed brake fully open, by angle of attack in degrees. */
    speedBrakeDrag: Curve;
  };
  /** Seconds for the speed brake to travel fully open or shut. */
  speedBrakeTime: number;
  gear: {
    /** Seconds to raise or lower. The wheels carry weight only when fully down. */
    travelTime: number;
    /** Extra drag coefficient when down. */
    drag: number;
    /** Nose wheel, then left and right main wheels. The nose wheel steers, the main wheels brake. */
    wheels: readonly WheelSpec[];
    /** Nose-wheel angle at a standstill, degrees. */
    maxSteer: number;
    /** The flight computer holds the nose below this with weight on the wheels, to protect the tail, degrees. */
    maxGroundAlpha: number;
    /** Touching down faster than this breaks the gear, m/s. */
    maxSinkRate: number;
    /** Faster than this the gear will not go down, and comes up if it is out, m/s indicated. */
    maxSpeed: number;
    paved: SurfaceGrip;
    grass: SurfaceGrip;
  };
  /** Flaps follow the gear. They fold away with speed: fully out below `fullBelow`, in above `upAbove`, m/s. */
  flaps: { travelTime: number; lift: number; drag: number; fullBelow: number; upAbove: number };
  /**
   * Taking off with the stick centred, the flight computer raises the nose to `pitch` degrees, asking for up to `rate`
   * degrees per second (the weight on the nose wheel holds it to about half that), from `speed` in m/s, and the jet flies itself off. Needs flaps and at least this throttle.
   */
  autoRotate: { speed: number; pitch: number; rate: number; minThrottle: number };
  /** Solid parts of the airframe. Any of them touching the ground is a crash. */
  hardPoints: readonly { name: string; position: Point }[];
  /**
   * Inner corners of the head-up display's glass, from the pilot's eye, m: from the lower left, round by the right. Null without one.
   * The simulation never uses it.
   */
  hudGlass: readonly Point[] | null;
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
    /** How much of the real extra drag of a turn the jet feels, 0 to 1. Less keeps more speed in a fight. Level flight is not touched. */
    turnDrag: number;
    /** The path bends this many times as fast as the wing's G beyond level flight would bend it, wheels up. 1 is real. The G on show stays the wing's. */
    turnBoost: number;
  };
  /** Where the gun's rounds leave the jet. */
  gunPort: Point;
  /** Where the flares leave, m. */
  flarePort: Point;
  /** The top of the right wing from the body to the tip: [right, up, front edge, back edge], m. The left is the same. Cloud forms on it. */
  wing: readonly (readonly [number, number, number, number])[];
  /** Where the middle of each homing missile hangs under the right wing, the first to leave first. The left wing is the same. */
  pylons: readonly Point[];
  /** Weapon ids. Unused: every jet has the same simple gun, see `combat.ts`. */
  weapons: readonly string[];
}

/** [right, up, back] from the aircraft origin, m. */
export type Point = readonly [number, number, number];

export interface WheelSpec {
  /** Bottom of the tyre with the strut fully extended. */
  position: Point;
  /** N/m */
  stiffness: number;
  /** N s/m */
  damping: number;
  /** Strut travel, m. */
  travel: number;
}

/** Friction as a fraction of the weight on a wheel. */
export interface SurfaceGrip {
  rollingDrag: number;
  brakeGrip: number;
  /** Most the tyre can hold in any direction. */
  grip: number;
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
  const inertia = section('inertia');
  const gear = section('gear');
  const flaps = section('flaps');
  const autoRotate = section('autoRotate');
  const point = (v: unknown, path: string): Point => {
    if (isNumbers(v) && v.length === 3) return v as unknown as Point;
    problems.push(`${path} must be [right, up, back]`);
    return [0, 0, 0];
  };
  const list = (v: unknown, path: string): Json[] => {
    if (Array.isArray(v) && v.length > 0 && v.every(isObject)) return v;
    problems.push(`${path} must be a list of objects`);
    return [];
  };
  const surface = (key: 'paved' | 'grass'): SurfaceGrip => {
    const v = gear[key];
    const from: Json = isObject(v) ? v : {};
    return {
      rollingDrag: num(from, `gear.${key}.rollingDrag`, 0, 1),
      brakeGrip: num(from, `gear.${key}.brakeGrip`, 0, 2),
      grip: num(from, `gear.${key}.grip`, 0.05, 2),
    };
  };
  const wheels = list(gear['wheels'], 'gear.wheels').map((w, i): WheelSpec => ({
    position: point(w['position'], `gear.wheels.${i}.position`),
    stiffness: num(w, `gear.wheels.${i}.stiffness`, 1000, 1e8),
    damping: num(w, `gear.wheels.${i}.damping`, 0, 1e7),
    travel: num(w, `gear.wheels.${i}.travel`, 0.02, 2),
  }));
  if (wheels.length !== 3 || !(wheels[0]!.position[2] < 0 && wheels[1]!.position[2] > 0 && wheels[2]!.position[2] > 0)) {
    problems.push('gear.wheels must be a nose wheel ahead of the origin, then two main wheels behind it');
  }
  const hung = root['pylons'];
  const pylons = (Array.isArray(hung) ? hung : []).map((p, i) => point(p, `pylons.${i}`));
  if (pylons.length === 0 || pylons.some(([x]) => x <= 0)) problems.push('pylons must be points under the right wing');
  const shape = root['wing'];
  const wing = (Array.isArray(shape) && shape.every((w) => isNumbers(w) && w.length === 4) ? shape : []) as [number, number, number, number][];
  if (wing.length < 2 || wing.length > 6 || wing.some(([x, , front, back], i) => x <= (wing[i - 1]?.[0] ?? 0) || front >= back)) problems.push('wing must be a list of [right, up, front, back] from the body to the tip');
  const glass = root['hudGlass'];
  const corners = Array.isArray(glass) ? glass.map((p, i) => point(p, `hudGlass.${i}`)) : null;
  if (glass !== undefined && !(corners && corners.length >= 4 && corners.every((p) => p[2] < 0))) {
    problems.push('hudGlass must be a list of at least 4 corners ahead of the eye');
  }
  const weapons = root['weapons'];
  if (!Array.isArray(weapons) || !weapons.every((w) => typeof w === 'string')) problems.push('weapons must be a list of ids');

  const spec: AircraftSpec = {
    id: text('id'),
    name: text('name'),
    model: text('model'),
    mass: num(root, 'mass', 500, 100000),
    wingArea: num(root, 'wingArea', 5, 300),
    wingSpan: num(root, 'wingSpan', 2, 100),
    inertia: {
      pitch: num(inertia, 'inertia.pitch', 100, 1e8),
      yaw: num(inertia, 'inertia.yaw', 100, 1e8),
      roll: num(inertia, 'inertia.roll', 100, 1e8),
    },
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
      speedBrakeDrag: curve(aero, 'aero.speedBrakeDrag', false),
    },
    speedBrakeTime: num(root, 'speedBrakeTime', 0.05, 20),
    gear: {
      travelTime: num(gear, 'gear.travelTime', 0.05, 60),
      drag: num(gear, 'gear.drag', 0, 1),
      wheels,
      maxSteer: num(gear, 'gear.maxSteer', 1, 80),
      maxGroundAlpha: num(gear, 'gear.maxGroundAlpha', 1, 45),
      maxSinkRate: num(gear, 'gear.maxSinkRate', 0.5, 30),
      maxSpeed: num(gear, 'gear.maxSpeed', 50, 300),
      paved: surface('paved'),
      grass: surface('grass'),
    },
    flaps: {
      travelTime: num(flaps, 'flaps.travelTime', 0.05, 60),
      lift: num(flaps, 'flaps.lift', 0, 3),
      drag: num(flaps, 'flaps.drag', 0, 1),
      fullBelow: num(flaps, 'flaps.fullBelow', 1, 1000),
      upAbove: num(flaps, 'flaps.upAbove', 1, 1000),
    },
    autoRotate: {
      speed: num(autoRotate, 'autoRotate.speed', 5, 500),
      pitch: num(autoRotate, 'autoRotate.pitch', 0, 30),
      rate: num(autoRotate, 'autoRotate.rate', 0.1, 60),
      minThrottle: num(autoRotate, 'autoRotate.minThrottle', 0, 1),
    },
    hudGlass: corners,
    hardPoints: list(root['hardPoints'], 'hardPoints').map((p, i) => {
      if (typeof p['name'] !== 'string') problems.push(`hardPoints.${i}.name must be a string`);
      return { name: String(p['name']), position: point(p['position'], `hardPoints.${i}.position`) };
    }),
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
      turnDrag: num(handling, 'handling.turnDrag', 0, 1),
      turnBoost: num(handling, 'handling.turnBoost', 1, 3),
    },
    gunPort: point(root['gunPort'], 'gunPort'),
    flarePort: point(root['flarePort'], 'flarePort'),
    wing,
    pylons,
    weapons: weapons as string[],
  };
  if (spec.limits.relaxedAlpha >= spec.stallAngle) problems.push('limits.relaxedAlpha must be below stallAngle');

  if (spec.flaps.fullBelow >= spec.flaps.upAbove) problems.push('flaps.fullBelow must be below upAbove');

  if (problems.length > 0) {
    const id = typeof root['id'] === 'string' ? root['id'] : 'unknown';
    throw new Error(`Invalid aircraft "${id}":\n- ${problems.join('\n- ')}`);
  }
  return spec;
}
