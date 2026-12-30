import type { Point } from './aircraft';
import { airDensity, GRAVITY, SEA_LEVEL_DENSITY } from './atmosphere';
import type { FlightState } from './flight';
import { addScaled, clamp, copyVec, cross, DEG, dot, length, normalize, rotate, type Vec3, vec3 } from './math';

/** A homing missile for the game. Its numbers are made up for play and live in `src/data/weapons/missile.json`. */
export interface MissileSpec {
  /** Carried on a flight. */
  count: number;
  /** Up to `lockNear`, m, the target is big: it may be this far off the nose, degrees, and takes so many seconds. Out at `lockRange` it is small, and the `Far` ones hold. */
  lockNear: number;
  lockAngle: number;
  lockTime: number;
  lockRange: number;
  lockAngleFar: number;
  lockTimeFar: number;
  /** Only from behind, where the hot engines show: this near to straight behind the target, degrees. */
  tailAngle: number;
  /** It turns this many times as fast as the line to the target does. */
  gain: number;
  /** It loses a target farther than this off its own nose, degrees. */
  maxOffNose: number;
  /** The motor burns for so long, s, with this much push, m/s², easing off over the last `ease` m/s to the peak speed, m/s. */
  peakSpeed: number;
  burn: number;
  push: number;
  ease: number;
  /** Slowed by this much at peak speed at sea level, m/s². */
  drag: number;
  /** Tightest turn at peak speed, g, and how much such a turn slows it on top, m/s². */
  maxG: number;
  turnDrag: number;
  /** Ends after so long, s, or below this speed, m/s. */
  life: number;
  minSpeed: number;
  /** It goes off this near the target, m. */
  blast: number;
}

const FIELDS = [
  'count', 'lockNear', 'lockAngle', 'lockTime', 'lockRange', 'lockAngleFar', 'lockTimeFar', 'tailAngle', 'gain', 'maxOffNose', 'peakSpeed', 'burn', 'push', 'ease', 'drag', 'maxG', 'turnDrag', 'life', 'minSpeed', 'blast',
] as const satisfies readonly (keyof MissileSpec)[];

/** Check a missile file, naming every bad field. */
export function parseMissile(data: unknown): MissileSpec {
  const from = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  const bad = FIELDS.filter((key) => typeof from[key] !== 'number' || !Number.isFinite(from[key]) || from[key] <= 0);
  if (!Number.isInteger(from['count']) && !bad.includes('count')) bad.push('count');
  if (bad.length) throw new Error(`Invalid missile: ${bad.join(', ')} must be above zero, and count whole`);
  return Object.fromEntries(FIELDS.map((key) => [key, from[key]])) as unknown as MissileSpec;
}

export interface Missile {
  live: boolean;
  /** Still after its target. */
  homing: boolean;
  age: number;
  position: Vec3;
  velocity: Vec3;
  /** Which way it is turning, 1 for its hardest. For the fins. */
  steer: Vec3;
}

export const createMissile = (): Missile => ({ live: false, homing: false, age: 0, position: vec3(), velocity: vec3(), steer: vec3() });

/** Where the nth missile to leave hangs: from the left and the right wing in turn. */
export function stationOf(pylons: readonly Point[], n: number): Point {
  const [x, y, z] = pylons[Math.floor(n / 2) % pylons.length]!;
  return [n % 2 === 0 ? -x : x, y, z];
}

type Moving = Pick<FlightState, 'position' | 'velocity'>;

/** Proportional navigation: the sideways pull, m/s², that turns it `gain` times as fast as the line to the target turns. */
export function homingPull({ position, velocity }: Moving, target: Moving, gain: number): Vec3 {
  const away = addScaled(copyVec(vec3(), target.position), position, -1);
  const passing = addScaled(copyVec(vec3(), target.velocity), velocity, -1);
  const turning = cross(vec3(), away, passing);
  const pull = cross(vec3(), turning, velocity);
  return addScaled(vec3(), pull, gain / Math.max(1, dot(away, away)));
}

/** Advance one fixed step. Returns false once it is spent. */
export function stepMissile(missile: Missile, target: Moving, spec: MissileSpec, dt: number): boolean {
  const { position, velocity } = missile;
  const speed = length(velocity);
  const nose = normalize(copyVec(vec3(), velocity));
  const away = normalize(addScaled(copyVec(vec3(), target.position), position, -1));
  if (dot(nose, away) < Math.cos(spec.maxOffNose * DEG)) missile.homing = false;
  const pull = missile.homing ? homingPull(missile, target, spec.gain) : vec3();
  // Hold up its own weight, so that without a target it flies straight on.
  pull.y += GRAVITY;
  addScaled(pull, nose, -dot(pull, nose));
  // The slower it flies, the less it can turn.
  const pace = speed / spec.peakSpeed;
  const most = spec.maxG * GRAVITY * Math.min(1, pace * pace);
  const wanted = length(pull);
  const used = Math.min(wanted, most);
  addScaled(velocity, pull, (dt * used) / Math.max(wanted, 1e-6));
  addScaled(copyVec(missile.steer, vec3()), pull, used / Math.max(wanted, 1e-6) / (spec.maxG * GRAVITY));
  // Turning alone changes the way, not the speed.
  const turned = normalize(copyVec(vec3(), velocity));
  const burning = missile.age < spec.burn;
  // The motor eases off over the last stretch to its peak speed, however fast the jet was.
  const push = burning ? spec.push * clamp((spec.peakSpeed - speed) / spec.ease, 0, 1) : 0;
  const drag = spec.drag * pace * pace * (airDensity(position.y) / SEA_LEVEL_DENSITY);
  const bleed = spec.turnDrag * (used / (spec.maxG * GRAVITY * Math.max(pace, 0.1))) ** 2;
  copyVec(velocity, addScaled(vec3(), turned, Math.max(1, speed + (push - drag - bleed) * dt)));
  velocity.y -= GRAVITY * dt;
  addScaled(position, velocity, dt);
  missile.age += dt;
  if (missile.age >= spec.life) return false;
  if (missile.age < spec.burn) return true;
  // Out of push and no longer gaining on the target, it will never get there.
  const closing = dot(away, velocity) - dot(away, target.velocity);
  return speed > spec.minSpeed && !(missile.homing && closing <= 0);
}

/** What a lock takes at a distance: how near the nose, degrees, and how long, s. Harder the farther away. */
export function lockAt(spec: MissileSpec, distance: number): { angle: number; time: number } {
  const t = clamp((distance - spec.lockNear) / (spec.lockRange - spec.lockNear), 0, 1);
  return { angle: spec.lockAngle + (spec.lockAngleFar - spec.lockAngle) * t, time: spec.lockTime + (spec.lockTimeFar - spec.lockTime) * t };
}

/** Locks on to the jet near the nose, and lets go at once when it leaves that area. */
export class MissileLock {
  /** 0 with nothing there, 1 locked on. */
  hold = 0;

  get locked(): boolean {
    return this.hold >= 1;
  }

  update(shooter: FlightState, target: FlightState, spec: MissileSpec, dt: number): void {
    const away = addScaled(copyVec(vec3(), target.position), shooter.position, -1);
    const far = length(away);
    const { angle, time } = lockAt(spec, far);
    // Once locked, it holds on more easily than it took hold.
    const ahead = dot(rotate(vec3(), shooter.orientation, vec3(0, 0, -1)), away) > far * Math.cos((this.locked ? spec.lockAngle : angle) * DEG);
    const behind = dot(rotate(vec3(), target.orientation, vec3(0, 0, -1)), away) > far * Math.cos(spec.tailAngle * DEG);
    const seen = ahead && behind && far < spec.lockRange && !shooter.crashed && !shooter.onGround && !target.crashed;
    // The hair makes up for rounding, so that it takes the time it says.
    this.hold = seen ? Math.min(1, this.hold + dt / time + 1e-9) : 0;
  }
}
