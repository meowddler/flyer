import type { AircraftSpec, ThrustTable } from './aircraft';
import { airDensity, GRAVITY, SEA_LEVEL_DENSITY, speedOfSound } from './atmosphere';
import {
  addScaled, clamp, copyVec, cross, type Curve, DEG, dot, integrateBodyRates, length, lerp, normalize,
  type Quat, quat, rotate, rotateInverse, sampleCurve, setFromHeadingPitchRoll, type Vec3, vec3,
} from './math';

/** What a pilot, human or AI, can do. Sticks are -1..1, throttle is 0..1. */
export interface FlightInputs {
  /** Positive pulls the nose up. */
  pitch: number;
  /** Positive rolls right. */
  roll: number;
  /** Positive yaws right. */
  yaw: number;
  throttle: number;
  /** True asks for the speed brake open. */
  speedBrake: boolean;
}

export interface FlightState {
  position: Vec3;
  velocity: Vec3;
  /** Body to world. */
  orientation: Quat;
  /** Body-frame angular velocity, rad/s. */
  rates: Vec3;
  /** Engine output following the throttle, 0..1. */
  power: number;
  /** Speed brake opening, 0 shut to 1 fully open. */
  speedBrake: number;
  time: number;
  crashed: boolean;

  // Derived each step, for instruments, cameras and effects.
  airspeed: number;
  mach: number;
  /** Angle of attack, rad. */
  alpha: number;
  /** Sideslip, rad. Positive when the air comes from the right. */
  beta: number;
  /** Load factor along the body up axis. */
  g: number;
  stalled: boolean;
  /** 0 below the afterburner threshold, up to 1 at full afterburner. */
  afterburner: number;
}

export interface Spawn {
  position: Vec3;
  /** Radians clockwise from north (-Z). */
  heading: number;
  airspeed: number;
  throttle: number;
}

/** How hard the limiter pulls the angle of attack back to its bound, 1/s. */
const LIMITER_GAIN = 4;
/** Below this much available G the limiter lets go, down to nothing at 1 g. */
const LIMITER_MIN_G = 1.3;
/** Full stick asks for more rate than needed, so the limiter sets the turn. */
const PULL_MARGIN = 1.3;
/** Below this the direction of flight is meaningless, m/s. */
const MIN_AIRSPEED = 1;

export function createFlightState(spec: AircraftSpec, spawn: Spawn): FlightState {
  const pressure = 0.5 * airDensity(spawn.position.y) * spawn.airspeed ** 2;
  const levelLift = (spec.mass * GRAVITY) / Math.max(1, pressure * spec.wingArea);
  const alpha = Math.min(alphaForLift(spec.aero.liftCurve, levelLift, spec.stallAngle), spec.limits.relaxedAlpha) * DEG;
  const state: FlightState = {
    position: copyVec(vec3(), spawn.position),
    velocity: vec3(Math.sin(spawn.heading) * spawn.airspeed, 0, -Math.cos(spawn.heading) * spawn.airspeed),
    orientation: setFromHeadingPitchRoll(quat(), spawn.heading, alpha, 0),
    rates: vec3(),
    power: spawn.throttle,
    speedBrake: 0,
    time: 0,
    crashed: false,
    airspeed: spawn.airspeed,
    mach: spawn.airspeed / speedOfSound(spawn.position.y),
    alpha,
    beta: 0,
    g: 1,
    stalled: false,
    afterburner: 0,
  };
  return state;
}

/**
 * Smallest angle of attack (degrees) giving `lift`, searching from zero towards
 * `limit`. Returns `limit` when the wing cannot make that much lift.
 */
export function alphaForLift(curve: Curve, lift: number, limit: number): number {
  const direction = Math.sign(limit);
  let a0 = 0;
  let c0 = sampleCurve(curve, 0);
  if ((c0 - lift) * direction >= 0) return 0;
  const steps = Math.ceil(Math.abs(limit));
  for (let i = 1; i <= steps; i++) {
    const a1 = (limit * i) / steps;
    const c1 = sampleCurve(curve, a1);
    if ((c1 - lift) * direction >= 0) return lerp(a0, a1, (lift - c0) / (c1 - c0));
    a0 = a1;
    c0 = c1;
  }
  return limit;
}

/**
 * Angle of attack (degrees) where the flight computer stops a full pull: the
 * wing's G meets the G allowed at that angle. `liftPerWeight` is dynamic
 * pressure times wing area over weight.
 */
export function limiterAlpha(spec: AircraftSpec, liftPerWeight: number): number {
  const { gLimitCurve, maxG } = spec.limits;
  const margin = (a: number): number =>
    sampleCurve(spec.aero.liftCurve, a) * liftPerWeight - Math.min(maxG, sampleCurve(gLimitCurve, a));
  let last = margin(0);
  for (let a = 1; a <= spec.stallAngle; a++) {
    const now = margin(a);
    if (now >= 0) return last >= 0 ? a - 1 : a - now / (now - last);
    last = now;
  }
  return spec.stallAngle;
}

/** Net thrust in N. `power` runs from idle at 0, through military at the threshold, to full afterburner at 1. */
export function engineThrust(spec: AircraftSpec, power: number, altitude: number, mach: number): number {
  const e = spec.engine;
  const top = e.altitudes[e.altitudes.length - 1]!;
  const row = bracket(e.altitudes, altitude);
  const column = bracket(e.machs, mach);
  const read = (table: ThrustTable): number => {
    const low = table[row.index]!;
    const high = table[row.index + 1]!;
    return lerp(
      lerp(low[column.index]!, low[column.index + 1]!, column.fraction),
      lerp(high[column.index]!, high[column.index + 1]!, column.fraction),
      row.fraction,
    );
  };
  const t = e.afterburnerThreshold;
  const thrust =
    power <= t
      ? lerp(read(e.idle), read(e.military), power / t)
      : lerp(read(e.military), read(e.maximum), (power - t) / (1 - t));
  // Above the table an engine fades with the air it breathes.
  const thinAir = altitude > top ? airDensity(altitude) / airDensity(top) : 1;
  return thrust * e.thrustScale * thinAir;
}

/** Where `x` falls between two neighbours of a rising list, held at the ends. */
function bracket(axis: readonly number[], x: number): { index: number; fraction: number } {
  let index = 0;
  while (index < axis.length - 2 && x > axis[index + 1]!) index++;
  const a = axis[index]!;
  return { index, fraction: clamp((x - a) / (axis[index + 1]! - a), 0, 1) };
}

/** Drag coefficient without sideslip. `brake` is the speed brake opening, 0..1. */
export function dragCoefficient(spec: AircraftSpec, alphaDeg: number, cl: number, mach: number, brake = 0): number {
  const { aero } = spec;
  return (
    sampleCurve(aero.dragCurve, alphaDeg) + sampleCurve(aero.inducedDragCurve, mach) * cl * cl +
    sampleCurve(aero.waveDragCurve, mach) + aero.speedBrakeDrag * brake
  );
}

// Scratch vectors, so a step allocates nothing.
const bodyVelocity = vec3();
const flow = vec3();
const right = vec3();
const up = vec3();
const forward = vec3();
const liftAxis = vec3();
const force = vec3();
const acceleration = vec3();

/**
 * Advance one aircraft by `dt`.
 *
 * Forces come from aerodynamics. Rotation goes through a simple fly-by-wire:
 * the stick asks for rates, limited by G, angle of attack and airspeed.
 */
export function stepFlight(state: FlightState, input: FlightInputs, spec: AircraftSpec, dt: number): void {
  if (state.crashed) return;
  const { aero, limits, handling } = spec;
  const { position, velocity, orientation, rates } = state;

  const stickPitch = clamp(input.pitch, -1, 1);
  const stickRoll = clamp(input.roll, -1, 1);
  const stickYaw = clamp(input.yaw, -1, 1);
  state.power += (clamp(input.throttle, 0, 1) - state.power) * (1 - Math.exp(-dt / spec.engine.spoolTime));

  const brakeTravel = dt / spec.speedBrakeTime;
  state.speedBrake = clamp(state.speedBrake + (input.speedBrake ? brakeTravel : -brakeTravel), 0, 1);

  // Airflow
  rotate(right, orientation, vec3Into(right, 1, 0, 0));
  rotate(up, orientation, vec3Into(up, 0, 1, 0));
  rotate(forward, orientation, vec3Into(forward, 0, 0, -1));
  const speed = length(velocity);
  if (speed > MIN_AIRSPEED) normalize(copyVec(flow, velocity));
  else copyVec(flow, forward);
  rotateInverse(bodyVelocity, orientation, flow);
  const alpha = Math.atan2(-bodyVelocity.y, -bodyVelocity.z);
  const beta = Math.asin(clamp(bodyVelocity.x, -1, 1));
  const alphaDeg = alpha / DEG;
  const mach = speed / speedOfSound(position.y);
  const pressureArea = 0.5 * airDensity(position.y) * speed * speed * spec.wingArea;

  // Forces
  const cl = sampleCurve(aero.liftCurve, alphaDeg);
  const cd =
    dragCoefficient(spec, alphaDeg, cl, mach, state.speedBrake) + aero.sideForceSlope * Math.sin(beta) ** 2;
  normalize(cross(liftAxis, right, flow));
  vec3Into(force, 0, 0, 0);
  addScaled(force, liftAxis, cl * pressureArea);
  addScaled(force, flow, -cd * pressureArea);
  addScaled(force, right, -aero.sideForceSlope * Math.sin(beta) * pressureArea);
  addScaled(force, forward, engineThrust(spec, state.power, position.y, mach));
  vec3Into(acceleration, 0, -GRAVITY, 0);
  addScaled(acceleration, force, 1 / spec.mass);

  // Control authority fades with airspeed, in thin air and in the stall.
  const density = airDensity(position.y);
  const speedRatio = (speed * Math.sqrt(density / SEA_LEVEL_DENSITY)) / handling.fullAuthoritySpeed;
  const authority = clamp(speedRatio * speedRatio, 0.06, 1);
  const stallDepth = clamp((Math.abs(alphaDeg) - spec.stallAngle) / 6, 0, 1);
  const safeSpeed = Math.max(speed, 20);

  // Pitch: the stick commands a turn rate, bounded by what G and alpha allow.
  const weight = spec.mass * GRAVITY;
  const minLift = (limits.minG * weight) / Math.max(1, pressureArea);
  const pullLimit = lerp(limits.relaxedAlpha, limits.maxAlpha, Math.max(0, stickPitch));
  // The limiter stops a pull short of the stall, until the jet is too slow to hold much over 1 g.
  const peakG = (sampleCurve(aero.liftCurve, spec.stallAngle) * pressureArea) / weight;
  const tooSlow = clamp((LIMITER_MIN_G - peakG) / (LIMITER_MIN_G - 1), 0, 1);
  const maxAlpha = Math.min(lerp(limiterAlpha(spec, pressureArea / weight), limits.maxAlpha, tooSlow), pullLimit);
  const minAlpha = alphaForLift(aero.liftCurve, minLift, limits.minAlpha);
  const pathRate = dot(acceleration, liftAxis) / safeSpeed;
  // Scaled from peak lift: past the stall lift drops, and the stick would lose its reach.
  const targetAlpha = stickPitch >= 0 ? Math.min(maxAlpha, spec.stallAngle) : minAlpha;
  const turnRate = Math.abs(sampleCurve(aero.liftCurve, targetAlpha) * pressureArea) / spec.mass / safeSpeed;
  const pitchLimit = handling.maxPitchRate * DEG;
  const pitchCommand = clamp(
    stickPitch * Math.max(turnRate * PULL_MARGIN, 10 * DEG * authority),
    pathRate + LIMITER_GAIN * (minAlpha * DEG - alpha),
    pathRate + LIMITER_GAIN * (maxAlpha * DEG - alpha),
  );

  // Roll: slower when slow or at high alpha. A stalled wing rocks.
  const rollAuthority = clamp(speedRatio, 0.15, 1) * (1 - 0.5 * clamp(Math.abs(alphaDeg) / spec.stallAngle, 0, 1));
  const wingRock = Math.sin(state.time * 2.3) * 35 * DEG * stallDepth * Math.min(1, speedRatio);
  const rollCommand = -stickRoll * handling.maxRollRate * DEG * rollAuthority * (1 - 0.6 * stallDepth) + wingRock;

  // Yaw: coordinate the turn, holding the sideslip the rudder asks for.
  const targetBeta = -stickYaw * limits.maxSideslip * DEG * (1 - 0.7 * stallDepth);
  const yawLimit = handling.maxYawRate * DEG + Math.abs(rates.z * Math.sin(alpha));
  const alongBody = Math.min(bodyVelocity.z, -0.2);
  const yawCommand = clamp(
    (dot(acceleration, right) / safeSpeed + rates.z * bodyVelocity.y - 3 * (targetBeta - beta)) / alongBody,
    -yawLimit,
    yawLimit,
  );

  const follow = (response: number): number => 1 - Math.exp(-response * authority * dt);
  rates.x += (clamp(pitchCommand, -pitchLimit, pitchLimit) - rates.x) * follow(handling.pitchResponse);
  rates.y += (yawCommand - rates.y) * follow(handling.yawResponse);
  rates.z += (rollCommand - rates.z) * follow(handling.rollResponse);

  // Integrate, velocity first so energy stays stable.
  addScaled(velocity, acceleration, dt);
  addScaled(position, velocity, dt);
  integrateBodyRates(orientation, rates, dt);
  state.time += dt;

  state.airspeed = length(velocity);
  state.mach = mach;
  state.alpha = alpha;
  state.beta = beta;
  state.g = dot(force, up) / weight;
  // Hysteresis stops the warning flickering at the boundary.
  state.stalled = Math.abs(alphaDeg) > spec.stallAngle - (state.stalled ? 2 : 0);
  const threshold = spec.engine.afterburnerThreshold;
  state.afterburner = clamp((state.power - threshold) / (1 - threshold), 0, 1);

  if (position.y <= spec.groundClearance) {
    position.y = spec.groundClearance;
    vec3Into(velocity, 0, 0, 0);
    vec3Into(rates, 0, 0, 0);
    state.airspeed = 0;
    state.crashed = true;
  }
}

function vec3Into(out: Vec3, x: number, y: number, z: number): Vec3 {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}
