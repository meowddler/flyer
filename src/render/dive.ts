import { Matrix4, Quaternion, Vector3 } from 'three';
import type { AircraftSpec } from '../sim/aircraft';
import { airDensity, GRAVITY, speedOfSound } from '../sim/atmosphere';
import { alphaForLift } from '../sim/flight';
import { DEG } from '../sim/math';
import { ease, type Shot } from './title';

/** How long one dive lasts before the main screen cuts to the next, s. */
export const DIVE_TIME = 11;
/** It gathers speed on the way down, m/s, and points this far below the horizon, rad. */
const SPEED = { from: 245, to: 300 } as const;
const STEEP = 0.38;
/** How fast it turns, rad/s: 6 to 7.5 G at these speeds, enough for real cloud over the wings of every jet. */
const TURN = 0.235;
const STEP = 1 / 120;

/** Where a dive begins. `side` is 1 for a turn to the right and -1 to the left. */
export interface DiveRun { x: number; y: number; z: number; heading: number; side: 1 | -1; look: number }
/** Found by a search for dives with high peaks all round, from any moment of which a flight can go straight on for 8 s. `tests/dive.test.ts` checks them. */
export const DIVES: readonly DiveRun[] = [
  { x: 30906, y: 2774, z: -6498, heading: 3.4447, side: -1, look: 0 },
  { x: 29083, y: 2713, z: -19259, heading: 5.2558, side: 1, look: 1 },
  { x: 30524, y: 2197, z: -6166, heading: 3.6609, side: -1, look: 2 },
  { x: 18009, y: 2153, z: -7890, heading: 3.8684, side: 1, look: 0 },
  { x: 30327, y: 2477, z: -5728, heading: 0.5243, side: -1, look: 1 },
  { x: 32565, y: 1920, z: -7244, heading: 5.4613, side: 1, look: 2 },
];

/** One end of the camera's way: `bearing` is from the nose towards the inside of the turn, where the tops of the wings and their cloud face. */
interface View { bearing: number; height: number; far: number }
export const LOOKS: readonly { from: View; to: View }[] = [
  // The jet comes at the camera and tears past it.
  { from: { bearing: 0.3, height: 5, far: 2 }, to: { bearing: 2.35, height: 4, far: 1.15 } },
  // Close beside it, with the cloud bursting over the wings.
  { from: { bearing: 1.9, height: 7, far: 1.35 }, to: { bearing: 0.95, height: 3, far: 1.2 } },
  // Hanging on behind it, down between the peaks.
  { from: { bearing: 2.75, height: 8, far: 1.2 }, to: { bearing: 1.75, height: 6, far: 1.35 } },
];
const LENS = 46;

const [AHEAD, LIFT, SIDE] = [new Vector3(), new Vector3(), new Vector3()];

/**
 * The jet on the main screen over the mountain base: a hard, fast turn, down between the peaks. Its bank, angle of attack and G follow from the path as in a real
 * turn, so the cloud on its wings is what the flight would show. It levels out while the camera swings in behind it, and the flight goes on from there.
 */
export class Dive {
  readonly position = new Vector3();
  readonly orientation = new Quaternion();
  /** Clockwise from north, rad. */
  heading = 0;
  alpha = 0;
  airspeed: number = SPEED.from;
  g = 1;
  mach = 0.7;
  /** Since this dive began, s. */
  time = 0;
  /** How far it is into the dive and the turn, 0 to 1: falls to 0 as it levels out. */
  effort = 0;
  /** The path's angle to the horizon, rad. */
  private dip = 0;
  private swung = 0;
  private run = DIVES[0]!;
  private readonly matrix = new Matrix4();

  constructor(private spec: AircraftSpec) {}

  /** Begin a dive, or show one moment of it to somebody who wants no motion. */
  begin(spec: AircraftSpec, run: DiveRun, at = 0): void {
    this.spec = spec;
    this.run = run;
    this.position.set(run.x, run.y, run.z);
    this.heading = run.heading;
    this.time = this.dip = this.swung = 0;
    this.step(0, 0);
    this.step(at, 0);
  }

  get done(): boolean {
    return this.time >= DIVE_TIME;
  }

  /** `swing` is the camera's way into the flight, 0 to 1. */
  step(dt: number, swing: number): void {
    const steps = Math.max(1, Math.ceil(dt / STEP));
    // The swing moves on within the frame too, or the path would bend in jerks.
    for (let i = 1; i <= steps; i++) this.move(dt / steps, 1 - ease(this.swung + ((swing - this.swung) * i) / steps));
    this.swung = swing;
  }

  /** Where the camera stands now. */
  get shot(): Shot {
    const { from, to } = LOOKS[this.run.look]!;
    const k = ease(this.time / DIVE_TIME) * 0.6 + Math.min(1, this.time / DIVE_TIME) * 0.4;
    const between = (key: keyof View): number => from[key] + (to[key] - from[key]) * k;
    return { bearing: this.run.side * between('bearing'), drift: 0, height: between('height'), far: between('far'), lens: LENS, tilt: this.run.side * 0.16 * this.effort, shake: 0.0011 * Math.max(0, this.g - 2) };
  }

  /** How steeply it goes down at a moment, rad. Left alone too long it levels out by itself. */
  private slope(t: number): number {
    return -STEEP * ease((t - 0.7) / 4) * (1 - ease((t - DIVE_TIME) / 4.5));
  }

  private move(dt: number, hold: number): void {
    const { position, run, spec } = this;
    const before = this.dip;
    this.time += dt;
    const t = this.time;
    this.effort = hold * ease(t / 1.7) * (1 - ease((t - DIVE_TIME) / 4.5));
    const turn = run.side * TURN * this.effort;
    this.dip = this.slope(t) * hold;
    this.heading += turn * dt;
    this.airspeed = SPEED.from + (SPEED.to - SPEED.from) * ease(t / DIVE_TIME);
    const v = this.airspeed;
    const [sin, cos] = [Math.sin(this.heading), Math.cos(this.heading)];
    AHEAD.set(sin * Math.cos(this.dip), Math.sin(this.dip), -cos * Math.cos(this.dip));
    position.addScaledVector(AHEAD, v * dt);
    // What the wings must carry, in G: across the path, against gravity and towards the middle of the turn.
    const up = Math.cos(this.dip) + (dt > 0 ? (v * (this.dip - before)) / dt / GRAVITY : 0);
    const across = (v * turn * Math.cos(this.dip)) / GRAVITY;
    LIFT.set(-sin * Math.sin(this.dip) * up + cos * across, Math.cos(this.dip) * up, cos * Math.sin(this.dip) * up + sin * across);
    this.g = LIFT.length();
    LIFT.divideScalar(this.g);
    this.mach = v / speedOfSound(position.y);
    const pressure = 0.5 * airDensity(position.y) * v * v;
    this.alpha = Math.min(alphaForLift(spec.aero.liftCurve, (this.g * spec.mass * GRAVITY) / (pressure * spec.wingArea), spec.stallAngle), spec.limits.relaxedAlpha) * DEG;
    // The nose stands above the path by the angle of attack.
    const [s, c] = [Math.sin(this.alpha), Math.cos(this.alpha)];
    SIDE.crossVectors(AHEAD, LIFT);
    const nose = AHEAD.clone().multiplyScalar(c).addScaledVector(LIFT, s);
    LIFT.multiplyScalar(c).addScaledVector(AHEAD, -s);
    this.orientation.setFromRotationMatrix(this.matrix.makeBasis(SIDE, LIFT, nose.negate()));
  }
}
