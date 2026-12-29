import type { FlightState } from './flight';
import { addScaled, copyVec, length, rotate, type Vec3, vec3 } from './math';

/** Unguided rockets, the same for every jet. They fly straight on from where the nose points when they leave. */
export const ROCKET = {
  /** Carried on a flight. One press sends a salvo, `gap` seconds apart and fanned out by `spread` radians; then `wait` seconds until the next. */
  count: 32,
  salvo: 4,
  gap: 0.09,
  spread: 0.012,
  wait: 1.2,
  /** Leaves this much faster than the jet, m/s, and the motor adds this much, m/s², for so long, s. */
  launch: 80,
  push: 900,
  burn: 1.2,
  life: 3.2,
  drop: 9.81,
  /** It bursts by itself near a jet: sure to bring it down this near, and doing some harm out to `blast`, m. */
  sure: 18,
  blast: 45,
} as const;

/** The sight that tells when to let one go. It never steers the rocket. */
export const SIGHT = {
  /** It works between these distances, m. */
  nearest: 120,
  farthest: 3000,
  /** It takes up a jet this near the nose, and holds on to it until this far, as cosines. */
  take: Math.cos(0.2),
  keep: Math.cos(0.3),
  /** Seconds to lock on, and to lose it. */
  lock: 1,
  lose: 0.4,
} as const;

export interface Rocket {
  live: boolean;
  age: number;
  position: Vec3;
  velocity: Vec3;
  way: Vec3;
  /** How near it was to the other jet a step ago, m. */
  gap: number;
}

export const createRocket = (): Rocket => ({ live: false, age: 0, position: vec3(), velocity: vec3(), way: vec3(), gap: Infinity });

/** How far ahead of the jet that fired it a rocket is after `t` seconds, m. */
export function rocketReach(t: number): number {
  const burnt = Math.min(t, ROCKET.burn);
  return ROCKET.launch * t + 0.5 * ROCKET.push * burnt ** 2 + ROCKET.push * ROCKET.burn * (t - burnt);
}

/** Where to point the nose so that a rocket let go now meets a jet that keeps turning by `pull`, m/s², or null when it would burn out first. */
export function rocketAim(shooter: Pick<FlightState, 'position' | 'velocity'>, target: Pick<FlightState, 'position' | 'velocity'>, pull: Vec3 = vec3()): { point: Vec3; time: number } | null {
  const away = vec3();
  // The turn is part of a circle, so the pull swings round with the jet.
  const rate = length(pull) / Math.max(1, length(target.velocity));
  let [low, high] = [0, ROCKET.life as number];
  const gapAt = (t: number): number => {
    const ahead = rate > 0.001 ? Math.sin(rate * t) / rate : t;
    const aside = rate > 0.001 ? (1 - Math.cos(rate * t)) / rate ** 2 : 0.5 * t * t;
    for (const axis of ['x', 'y', 'z'] as const) away[axis] = target.position[axis] - shooter.position[axis] + target.velocity[axis] * ahead - shooter.velocity[axis] * t + pull[axis] * aside;
    away.y += 0.5 * ROCKET.drop * t * t;
    return length(away) - rocketReach(t);
  };
  if (gapAt(high) > 0) return null;
  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2;
    if (gapAt(middle) > 0) low = middle;
    else high = middle;
  }
  gapAt(high);
  return { point: addScaled(copyVec(vec3(), shooter.position), away, 1), time: high };
}

/** Tracks the jet near the nose, locks on to it, and says when a rocket would hit. */
export class RocketSight {
  /** 0 with nothing in it, 1 locked on. */
  hold = 0;
  /** Locked on, and the nose is where a straight shot hits: time to let one go. */
  release = false;
  /** How the jet in the sight is turning, smoothed, m/s². */
  readonly pull = vec3();
  private readonly last = vec3();
  private fresh = true;

  get locked(): boolean {
    return this.hold >= 1;
  }

  clear(): void {
    this.fresh = true;
    this.hold = 0;
    this.release = false;
  }

  update(shooter: FlightState, target: FlightState, dt: number): void {
    this.release = false;
    const { velocity } = target;
    const jump = length(addScaled(copyVec(vec3(), velocity), this.last, -1)) / dt;
    for (const axis of ['x', 'y', 'z'] as const) {
      // A new jet, or one that has just been put somewhere else, starts afresh.
      const now = this.fresh || jump > 200 ? 0 : (velocity[axis] - this.last[axis]) / dt;
      this.pull[axis] = this.fresh || jump > 200 ? 0 : this.pull[axis] + (now - this.pull[axis]) * Math.min(1, dt / 0.15);
    }
    copyVec(this.last, velocity);
    this.fresh = false;
    const nose = rotate(vec3(), shooter.orientation, vec3(0, 0, -1));
    const off = (point: Vec3): { along: number; far: number } => {
      const away = addScaled(copyVec(vec3(), point), shooter.position, -1);
      return { along: nose.x * away.x + nose.y * away.y + nose.z * away.z, far: length(away) };
    };
    const { along, far } = off(target.position);
    // The nose has to lead a jet that crosses, so either that point or the jet itself keeps it in sight.
    const aim = far > SIGHT.farthest ? null : rocketAim(shooter, target, this.pull);
    const there = aim && off(aim.point);
    const facing = Math.max(along / far, there ? there.along / there.far : -1);
    const seen = !shooter.crashed && !target.crashed && !shooter.onGround && far > SIGHT.nearest && far < SIGHT.farthest && facing > (this.hold > 0 ? SIGHT.keep : SIGHT.take);
    this.hold = seen ? Math.min(1, this.hold + dt / SIGHT.lock) : Math.max(0, this.hold - dt / SIGHT.lose);
    if (!seen || !this.locked || !there) return;
    this.release = there.along > 0 && Math.sqrt(Math.max(0, there.far ** 2 - there.along ** 2)) < ROCKET.sure * 0.8;
  }
}
