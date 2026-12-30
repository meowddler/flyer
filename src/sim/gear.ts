import type { AircraftSpec } from './aircraft';
import { type Airfield, groundHeight, isPaved, inBuilding, surfaceAt } from './airfield';
import { SEA } from './terrain';
import { GRAVITY, indicatedAirspeed } from './atmosphere';
import type { FlightInputs, FlightState } from './flight';
import { addScaled, clamp, cross, DEG, dot, length, normalize, rotate, rotateInverse, type Vec3, vec3 } from './math';

/** One wheel's contact with the ground. */
export interface WheelState {
  /** Strut compression, m. Zero in the air. */
  compression: number;
  /** Tyre stretch along and across the wheel, m. Lets a stopped wheel hold still. */
  along: number;
  across: number;
}

export const createWheel = (): WheelState => ({ compression: 0, along: 0, across: 0 });

/** Gear that is already out may go this much past its limit, so that it does not come and go at the limit, m/s. */
const GEAR_MARGIN = 2.5;

/** Whether the air is too fast for the gear to be out. */
export function tooFastForGear({ gear, onGround, airspeed, position }: Pick<FlightState, 'gear' | 'onGround' | 'airspeed' | 'position'>, spec: AircraftSpec): boolean {
  const limit = spec.gear.maxSpeed + (gear > 0 ? GEAR_MARGIN : 0);
  // Indicated airspeed is never above true airspeed here, so most of the time the first check is enough.
  return !onGround && airspeed > limit && indicatedAirspeed(airspeed, position.y) > limit;
}

/** Tyre stretch at which it slides, m. */
const SLIDE = 0.05;
/** Distance a wheel rolls to forget its sideways stretch, m. */
const RELAXATION = 0.5;
/** Damps the tyre when nearly stopped, s. */
const TYRE_DAMPING = 0.08;
/** Steering is held to this sideways acceleration, so speed cannot tip the jet over. */
const STEER_ACCELERATION = 0.2 * GRAVITY;
/**
 * Tyre forces tip the jet as if its weight sat this much lower. Kinder than the
 * real narrow gear, which falls over when braked and steered hard together.
 */
const TIP_LEVERAGE = 0.45;
/** Struts stiffen by this much when fully compressed. */
const BOTTOMED = 8;
/** With the throttle shut and the jet nearly stopped, the brakes hold it. */
const HOLD_SPEED = 2;
const HOLD_THROTTLE = 0.02;

const arm = vec3();
const spin = vec3();
const pointVelocity = vec3();
const rolling = vec3();
const sideways = vec3();
const push = vec3();
const moment = vec3();
const UP: Vec3 = vec3(0, 1, 0);

/** Height of the aircraft origin when parked on level ground, m. */
export function parkedHeight(spec: AircraftSpec): number {
  const [nose, main] = [spec.gear.wheels[0]!, spec.gear.wheels[1]!];
  const weight = spec.mass * GRAVITY;
  const noseLoad = (weight * main.position[2]) / (main.position[2] - nose.position[2]);
  return -main.position[1] - (weight - noseLoad) / 2 / main.stiffness;
}

/** True while B, or a closed throttle at a standstill, is holding the wheels. */
export const wheelsBraked = (state: FlightState, input: FlightInputs): boolean =>
  state.onGround && (input.speedBrake || (input.throttle < HOLD_THROTTLE && length(state.velocity) < HOLD_SPEED));

/** Nose-wheel angle for a pedal position, rad, positive right. Fades out with speed. */
export function steerAngle(spec: AircraftSpec, yaw: number, speed: number): number {
  const wheelbase = spec.gear.wheels[1]!.position[2] - spec.gear.wheels[0]!.position[2];
  return clamp(yaw, -1, 1) * Math.min(spec.gear.maxSteer * DEG, (STEER_ACCELERATION * wheelbase) / Math.max(1, speed * speed));
}

/**
 * Add what the ground does through the wheels to `force` (world, N) and
 * `torque` (body, N m). Updates each wheel and returns how many main wheels
 * carry weight.
 */
export function wheelForces(
  state: FlightState, input: FlightInputs, spec: AircraftSpec, field: Airfield | null, dt: number, force: Vec3, torque: Vec3,
): number {
  const { gear } = spec;
  const braking = wheelsBraked(state, input);
  const steer = steerAngle(spec, input.yaw, length(state.velocity));
  rotate(spin, state.orientation, state.rates);
  let mains = 0;
  gear.wheels.forEach((wheel, i) => {
    const contact = state.wheels[i]!;
    [arm.x, arm.y, arm.z] = wheel.position;
    rotate(arm, state.orientation, arm);
    const x = state.position.x + arm.x;
    const z = state.position.z + arm.z;
    const height = state.position.y + arm.y - surfaceAt(field, x, z);
    // High up it makes no difference what is below.
    const paved = height < 1 && isPaved(field, x, z);
    const depth = groundHeight(paved, x, z) - height;
    if (depth <= 0 || state.gear < 1) {
      contact.compression = contact.along = contact.across = 0;
      return;
    }
    contact.compression = Math.min(depth, wheel.travel);
    addScaled(cross(pointVelocity, spin, arm), state.velocity, 1);
    const spring = wheel.stiffness * (depth + (BOTTOMED - 1) * Math.max(0, depth - wheel.travel));
    const load = Math.max(0, spring - wheel.damping * pointVelocity.y);

    const angle = i === 0 ? steer : 0;
    rolling.x = Math.sin(angle);
    rolling.y = 0;
    rolling.z = -Math.cos(angle);
    rotate(rolling, state.orientation, rolling);
    rolling.y = 0;
    normalize(rolling);
    cross(sideways, rolling, UP);
    const forwardSpeed = dot(pointVelocity, rolling);
    const sideSpeed = dot(pointVelocity, sideways);

    const surface = paved ? gear.paved : gear.grass;
    const drag = surface.rollingDrag + (braking && i > 0 ? surface.brakeGrip : 0);
    contact.along = clamp(contact.along + forwardSpeed * dt, -SLIDE, SLIDE);
    const along = -drag * clamp((contact.along + forwardSpeed * TYRE_DAMPING) / SLIDE, -1, 1);
    contact.across = (contact.across + sideSpeed * dt) / (1 + (Math.abs(forwardSpeed) * dt) / RELAXATION);
    contact.across = clamp(contact.across, -SLIDE, SLIDE);
    const damping = TYRE_DAMPING / (1 + Math.abs(forwardSpeed) / 2);
    const grip = Math.sqrt(Math.max(0, surface.grip ** 2 - along ** 2));
    const across = clamp((-surface.grip * (contact.across + sideSpeed * damping)) / SLIDE, -grip, grip);

    push.x = push.z = 0;
    push.y = load;
    addScaled(push, rolling, along * load);
    addScaled(push, sideways, across * load);
    addScaled(force, push, 1);
    arm.y *= TIP_LEVERAGE;
    addScaled(torque, rotateInverse(moment, state.orientation, cross(moment, arm, push)), 1);
    if (i > 0 && load > 0) mains++;
  });
  return mains;
}

/** Down on the sea, or with its wheels in it. */
export const isDitched = ({ position: { x, y, z } }: Pick<FlightState, 'position'>, field: Airfield | null): boolean => y < SEA + 3 && !!field?.land?.isWater(x, z);

/** The first solid part of the airframe touching the ground, if any. Water holds nothing up, not even wheels. */
export function groundStrike(state: FlightState, spec: AircraftSpec, field: Airfield | null = null): string | null {
  // Skip the maths when high up. No part reaches further than this from the origin.
  const { x, y, z } = state.position;
  if (y - surfaceAt(field, x, z) > 30) return null;
  if (isDitched(state, field)) return 'HIT THE WATER';
  for (const { name, position } of spec.hardPoints) {
    [arm.x, arm.y, arm.z] = position;
    rotate(arm, state.orientation, arm);
    if (y + arm.y <= surfaceAt(field, x + arm.x, z + arm.z)) return name;
  }
  return null;
}

/** The highest any building reaches, with room for the jet's own size, m. */
const CLEAR_HEIGHT = 60;

/** Whether any solid part of the airframe, or its middle, is inside a building. */
export function buildingStrike(state: FlightState, spec: AircraftSpec, field: Airfield | null): string | null {
  const { position: p, orientation } = state;
  // On a shelf in a mountain a building stands high above the airbase, but not above the ground.
  if (!field || (p.y > CLEAR_HEIGHT && p.y - surfaceAt(field, p.x, p.z) > CLEAR_HEIGHT)) return null;
  const struck = inBuilding(field, p.x, p.y, p.z) || spec.hardPoints.some(({ position }) => {
    [arm.x, arm.y, arm.z] = position;
    rotate(arm, orientation, arm);
    return inBuilding(field, p.x + arm.x, p.y + arm.y, p.z + arm.z);
  });
  return struck ? 'HIT A BUILDING' : null;
}
