import type { Point } from './aircraft';
import { airDensity, GRAVITY, SEA_LEVEL_DENSITY } from './atmosphere';
import type { Flare } from './flares';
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
  /** Head-on, with the hot engines hidden, a jet looks as far away as one seen from behind at `lockRange` when it is only this far, m. */
  lockRangeFront: number;
  /** Once locked, it holds on this far off the nose, degrees. */
  lockKeep: number;
  /** Seconds the seeker still remembers a jet it has lost sight of. */
  lockMemory: number;
  /** The seeker cannot follow a jet that sweeps past faster than this, degrees a second. */
  lockSweep: number;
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
  /** While the motor burns, its jet turns the missile this hard even when slow, g. */
  launchG: number;
  /** The share of `turnDrag` it feels while the motor burns, up to 1. */
  burnTurnDrag: number;
  turnDrag: number;
  /** Ends after so long, s, or below this speed, m/s. */
  life: number;
  minSpeed: number;
  /** It goes off this near the target, m. */
  blast: number;
  /** What the enemy's takes off the player's 100 points. The player's own always brings the enemy down. */
  playerDamage: number;
}

const FIELDS = [
  'count', 'lockNear', 'lockAngle', 'lockTime', 'lockRange', 'lockAngleFar', 'lockTimeFar', 'lockRangeFront', 'lockKeep', 'lockMemory', 'lockSweep', 'gain', 'maxOffNose', 'peakSpeed', 'burn', 'push', 'ease', 'drag', 'maxG', 'launchG', 'burnTurnDrag', 'turnDrag', 'life', 'minSpeed', 'blast', 'playerDamage',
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
  /** Fooled for good: it goes for this flare while that burns, then straight on, and does no harm. */
  fooled: boolean;
  decoy: Flare | null;
  /** Bursts of flares it has seen through. */
  seen: number;
  age: number;
  position: Vec3;
  velocity: Vec3;
  /** Which way it is turning, 1 for its hardest. For the fins. */
  steer: Vec3;
}

export const createMissile = (): Missile => ({ live: false, homing: false, fooled: false, decoy: null, seen: 0, age: 0, position: vec3(), velocity: vec3(), steer: vec3() });

/** One side's homing missiles: those in the air, how many still hang under its wings, and what they are locked on to. */
export interface Rack {
  readonly missiles: Missile[];
  readonly lock: MissileLock;
  left: number;
  /** Seconds since one was asked for without a lock, or with none left. */
  sinceRefused: number;
  /** The key is still down from the last one: each press sends one. */
  held: boolean;
}

export const createRack = (count: number): Rack =>
  ({ missiles: Array.from({ length: count }, createMissile), lock: new MissileLock(), left: count, sinceRefused: Infinity, held: false });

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

/** Advance one fixed step, after the target or the flare that took its place. Returns false once it is spent. */
export function stepMissile(missile: Missile, target: Moving, spec: MissileSpec, dt: number): boolean {
  const { position, velocity } = missile;
  const speed = length(velocity);
  const nose = normalize(copyVec(vec3(), velocity));
  const away = normalize(addScaled(copyVec(vec3(), target.position), position, -1));
  if (dot(nose, away) < Math.cos(spec.maxOffNose * DEG)) {
    missile.homing = false;
    missile.decoy = null;
  }
  const chasing = missile.homing || missile.decoy !== null;
  const pull = chasing ? homingPull(missile, target, spec.gain) : vec3();
  // Hold up its own weight, so that without a target it flies straight on.
  pull.y += GRAVITY;
  addScaled(pull, nose, -dot(pull, nose));
  // The slower it flies, the less it can turn.
  const pace = speed / spec.peakSpeed;
  const most = GRAVITY * Math.max(spec.maxG * Math.min(1, pace * pace), missile.age < spec.burn ? spec.launchG : 0);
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
  // While it burns, the motor does most of the turning, not the fins.
  const bleed = spec.turnDrag * (burning ? spec.burnTurnDrag : 1) * Math.min(1, used / (spec.maxG * GRAVITY * Math.max(pace, 0.1))) ** 2;
  copyVec(velocity, addScaled(vec3(), turned, Math.max(1, speed + (push - drag - bleed) * dt)));
  velocity.y -= GRAVITY * dt;
  addScaled(position, velocity, dt);
  missile.age += dt;
  if (missile.age >= spec.life) return false;
  if (missile.age < spec.burn) return true;
  // Out of push and no longer gaining on the target, it will never get there.
  const closing = dot(away, velocity) - dot(away, target.velocity);
  return speed > spec.minSpeed && !(chasing && closing <= 0);
}

/** What a lock takes at a distance: how near the nose, degrees, and how long, s. Harder the farther away. */
export function lockAt(spec: MissileSpec, distance: number): { angle: number; time: number } {
  const t = clamp((distance - spec.lockNear) / (spec.lockRange - spec.lockNear), 0, 1);
  return { angle: spec.lockAngle + (spec.lockAngleFar - spec.lockAngle) * t, time: spec.lockTime + (spec.lockTimeFar - spec.lockTime) * t };
}

/** Locks on to the jet near the nose, from any side, and lets go when it has been out of sight for a moment. */
export class MissileLock {
  /** 0 with nothing there, 1 locked on. */
  hold = 0;
  /** Seconds since the jet was last in sight. */
  private blind = 0;

  get locked(): boolean {
    return this.hold >= 1 && this.blind === 0;
  }

  /** How far along it is, 1 only when a missile can go now. */
  get progress(): number {
    return this.locked ? 1 : Math.min(this.hold, 0.99);
  }

  update(shooter: FlightState, target: FlightState, spec: MissileSpec, dt: number): void {
    const away = addScaled(copyVec(vec3(), target.position), shooter.position, -1);
    const far = length(away);
    // How far away it looks: from the front, the engines hide behind the jet.
    const tail = dot(rotate(vec3(), target.orientation, vec3(0, 0, -1)), away) / Math.max(1, far);
    const reach = spec.lockRangeFront + ((spec.lockRange - spec.lockRangeFront) * (1 + tail)) / 2;
    const { angle, time } = lockAt(spec, (far * spec.lockRange) / reach);
    // Once locked, it holds on more easily than it took hold.
    const ahead = dot(rotate(vec3(), shooter.orientation, vec3(0, 0, -1)), away) > far * Math.cos((this.hold >= 1 ? spec.lockKeep : angle) * DEG);
    if (shooter.crashed || shooter.onGround || target.crashed) {
      this.hold = 0;
      return;
    }
    const passing = addScaled(copyVec(vec3(), target.velocity), shooter.velocity, -1);
    addScaled(passing, away, -dot(passing, away) / Math.max(1, far * far));
    const seen = ahead && far < reach && length(passing) < far * spec.lockSweep * DEG;
    this.blind = seen ? 0 : this.blind + dt;
    // Out of sight for a moment changes nothing; longer, and it is lost.
    if (!seen && this.blind > spec.lockMemory) this.hold = 0;
    // The hair makes up for rounding, so that it takes the time it says.
    if (seen) this.hold = Math.min(1, this.hold + dt / time + 1e-9);
  }
}
