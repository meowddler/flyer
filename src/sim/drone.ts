import { type Airfield, landAhead, turned } from './airfield';
import { GRAVITY } from './atmosphere';
import type { FlightInputs, FlightState } from './flight';
import { clamp, DEG, rotate, vec3 } from './math';

/** Seconds of each part of the practice jet's routine, and the bank it holds meanwhile, rad. */
const ROUTINE: readonly (readonly [seconds: number, bank: number])[] = [[7, 0], [11, 40 * DEG], [6, 0], [9, -55 * DEG], [5, 0], [12, -35 * DEG], [8, 55 * DEG]];
const LAP = ROUTINE.reduce((sum, [seconds]) => sum + seconds, 0);
/** m/s */
const PACE = 170;

/** A practice opponent: it holds its height and speed and turns one way and the other, and never fights back. Flies as a player does. */
export class Drone {
  private pull = 0;
  private trim = 3 * DEG;
  private power = 0.6;

  constructor(private readonly height: number, private readonly field: Airfield | null = null) {}

  next(f: FlightState, dt: number): FlightInputs {
    let part = f.time % LAP;
    const [, wanted] = ROUTINE.find(([seconds]) => (part -= seconds) < 0) ?? ROUTINE[0]!;
    const v = Math.max(f.airspeed, 60);
    const up = rotate(vec3(), f.orientation, vec3(0, 1, 0));
    const bank = Math.atan2(-rotate(vec3(), f.orientation, vec3(1, 0, 0)).y, up.y);
    const nose = Math.asin(clamp(rotate(vec3(), f.orientation, vec3(0, 0, -1)).y, -1, 1));
    const path = Math.asin(clamp(f.velocity.y / v, -1, 1));
    // Over high land it goes higher.
    const wantedHeight = this.field ? Math.max(this.height, Math.max(...[-0.9, 0, 0.9].map((side) => landAhead(this.field, f.position, turned(f.velocity, side)))) + 700) : this.height;
    const climb = clamp((wantedHeight - f.position.y) / (wantedHeight > this.height ? 450 : 900), -0.15, wantedHeight > this.height ? 0.4 : 0.15);
    // Hold the nose where the climb needs it; the path follows. A turn needs it to keep coming round.
    this.trim = clamp(this.trim + ((f.alpha - this.trim) * 0.5 + (climb - path) * 0.2) * dt, -2 * DEG, 14 * DEG);
    const rate = clamp(1.5 * (climb + this.trim * Math.cos(bank) - nose), -0.12, 0.12) + (GRAVITY / v) * Math.tan(clamp(bank, -1.2, 1.2)) * Math.sin(bank);
    this.pull = clamp(this.pull + (rate - f.rates.x) * 3.6 * dt, -0.5, 0.8);
    this.power = clamp(this.power + (PACE - f.airspeed) * 0.024 * dt, 0, 0.9);
    return {
      pitch: clamp(this.pull + (rate - f.rates.x) * 2, -1, 1), roll: clamp((wanted - bank) * 1.5, -0.6, 0.6), yaw: 0,
      throttle: clamp(this.power + (PACE - f.airspeed) * 0.05, 0, 1), speedBrake: false, gear: false,
    };
  }
}
