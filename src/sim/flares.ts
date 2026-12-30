import { type Airfield, isBuried } from './airfield';
import type { FlightState } from './flight';
import type { Point } from './aircraft';
import { airDensity, GRAVITY, SEA_LEVEL_DENSITY } from './atmosphere';
import { addScaled, clamp, copyVec, cross, DEG, length, rotate, type Vec3, vec3 } from './math';

/** Flares for the game. Their numbers are made up for play and live in `src/data/weapons/flare.json`. */
export interface FlareSpec {
  /** Bursts on a flight, flares in each, seconds from one flare to the next, and from one burst to the next. */
  bursts: number;
  perBurst: number;
  gap: number;
  wait: number;
  /** Each burns for so long, s. */
  life: number;
  /** How fast it is pushed out of the belly, m/s, and how far to the sides in turn and backwards, degrees. */
  eject: number;
  spread: number;
  back: number;
  /** How hard the air slows it at `DRAG_SPEED` at sea level, m/s². It goes with the square of the speed. */
  drag: number;
  /** A burst can fool a missile this near and this far off, m. */
  nearest: number;
  farthest: number;
  /** How likely a burst is to fool it when the jet flies straight, and how much more so in a turn of `turningG`. */
  steady: number;
  turning: number;
  turningG: number;
  /** Each burst a missile has seen through leaves the next one this share of its chance. */
  wiser: number;
}

const FIELDS = [
  'bursts', 'perBurst', 'gap', 'wait', 'life', 'eject', 'spread', 'back', 'drag', 'nearest', 'farthest', 'steady', 'turning', 'turningG', 'wiser',
] as const satisfies readonly (keyof FlareSpec)[];

/** Check a flare file, naming every bad field. */
export function parseFlare(data: unknown): FlareSpec {
  const from = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  const bad: string[] = FIELDS.filter((key) => typeof from[key] !== 'number' || !Number.isFinite(from[key]) || from[key] <= 0);
  for (const key of ['bursts', 'perBurst']) if (!Number.isInteger(from[key]) && !bad.includes(key)) bad.push(key);
  if (bad.length) throw new Error(`Invalid flare: ${bad.join(', ')} must be above zero, and bursts whole`);
  return Object.fromEntries(FIELDS.map((key) => [key, from[key]])) as unknown as FlareSpec;
}

/** The speed that `drag` is given for, m/s. */
const DRAG_SPEED = 250;

export interface Flare {
  live: boolean;
  age: number;
  position: Vec3;
  velocity: Vec3;
}

/** One side's flares. */
export class Flares {
  readonly flares: Flare[];
  left: number;
  /** Seconds since the last burst began, and since one was asked for with none left. */
  sinceBurst = Infinity;
  sinceRefused = Infinity;
  /** The key is still down from the last one: each press drops one burst. */
  private held = false;
  /** Flares of this burst still to leave, and seconds until the next. */
  private coming = 0;
  private wait = 0;

  constructor(private readonly spec: FlareSpec) {
    // Enough for every burst that can burn at once.
    const most = spec.perBurst * (Math.ceil(spec.life / spec.wait) + 1);
    this.flares = Array.from({ length: most }, () => ({ live: false, age: 0, position: vec3(), velocity: vec3() }));
    this.left = spec.bursts;
  }

  refill(): void {
    this.left = this.spec.bursts;
  }

  clear(): void {
    this.refill();
    this.coming = 0;
    this.sinceBurst = this.sinceRefused = Infinity;
    for (const flare of this.flares) flare.live = false;
  }

  /** Advance one fixed step. Returns the first flare of a burst that begins now. */
  step(jet: FlightState, port: Point, asked: boolean, dt: number, field: Airfield | null = null): Flare | null {
    const { spec } = this;
    for (const flare of this.flares) {
      if (!flare.live) continue;
      flare.age += dt;
      const { velocity, position } = flare;
      const slowing = (spec.drag * length(velocity) * (airDensity(position.y) / SEA_LEVEL_DENSITY)) / DRAG_SPEED ** 2;
      addScaled(velocity, velocity, -Math.min(1, slowing * dt));
      velocity.y -= GRAVITY * dt;
      addScaled(position, velocity, dt);
      if (flare.age >= spec.life || isBuried(field, position.x, position.y, position.z)) flare.live = false;
    }
    this.sinceBurst += dt;
    this.sinceRefused += dt;
    const pressed = asked && !this.held;
    this.held = asked;
    if (jet.crashed || jet.onGround) {
      this.coming = 0;
      return null;
    }
    let first: Flare | null = null;
    if (pressed && this.left <= 0) this.sinceRefused = 0;
    else if (pressed && this.sinceBurst >= spec.wait) {
      this.left--;
      this.sinceBurst = 0;
      this.coming = spec.perBurst;
      this.wait = 0;
    }
    this.wait -= dt;
    if (this.coming > 0 && this.wait <= 0) {
      const flare = this.drop(jet, port);
      if (this.coming === spec.perBurst) first = flare;
      this.coming--;
      this.wait += spec.gap;
    }
    return first;
  }

  /** Out of the belly as the jet is tilted now, a little back, and to the left and right in turn. What the jet does from one flare to the next gives the line its shape. */
  private drop(jet: FlightState, port: Point): Flare | null {
    const { eject, spread, back } = this.spec;
    const flare = this.flares.find((f) => !f.live);
    if (!flare) return null;
    const side = (this.coming % 2 === 0 ? -1 : 1) * spread * DEG;
    const at = vec3(...port);
    addScaled(copyVec(flare.position, jet.position), rotate(vec3(), jet.orientation, at), 1);
    // The place it leaves from swings with the turning jet.
    const push = cross(vec3(), jet.rates, at);
    addScaled(push, vec3(Math.sin(side), -Math.cos(side) * Math.cos(back * DEG), Math.cos(side) * Math.sin(back * DEG)), eject);
    addScaled(copyVec(flare.velocity, jet.velocity), rotate(vec3(), jet.orientation, push), 1);
    flare.live = true;
    flare.age = 0;
    return flare;
  }
}

/** How likely a burst is to fool a missile this far off, after it has seen through `seen` others: best together with a hard turn. */
export function foolChance(spec: FlareSpec, distance: number, g: number, seen: number): number {
  if (distance < spec.nearest || distance > spec.farthest) return 0;
  return (spec.steady + spec.turning * clamp((Math.abs(g) - 1) / (spec.turningG - 1), 0, 1)) * spec.wiser ** seen;
}
