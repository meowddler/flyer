import { GRAVITY } from '../src/sim/atmosphere';
import type { FlightInputs } from '../src/sim/flight';
import { type Area, middleOf } from '../src/sim/airfield';
import { clamp, DEG, rotate, vec3 } from '../src/sim/math';
import type { Simulation } from '../src/sim/simulation';

export const idle = (over: Partial<FlightInputs> = {}): FlightInputs => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, speedBrake: false, gear: true, ...over,
});

const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Flies a right-hand circuit from the runway, over the coast and clear of the mountains in the west, and lands again, using only what a player can press. */
export class CircuitPilot {
  phase: 'roll' | 'climb' | 'downwind' | 'final' | 'flare' | 'stop' = 'roll';
  private pull = 0;
  private trim = 5 * DEG;
  private power = 1;

  /** `pace` scales the speeds for jets that land faster or slower than the Kestrel. */
  constructor(private readonly sim: Simulation, private readonly pace = 1, private readonly runway: Area = { minX: 0, maxX: 0, minZ: -3048, maxZ: 0 }) {}

  next(): FlightInputs {
    const f = this.sim.flight;
    const { y } = f.position;
    // Measured from the south end of its runway.
    const [x, z] = [f.position.x - middleOf(this.runway).x, f.position.z - this.runway.maxZ];
    const course = Math.atan2(f.velocity.x, -f.velocity.z);
    if (this.phase === 'roll' && f.onGround) return idle({ throttle: 1, pitch: f.airspeed > 68 * this.pace ? 0.6 : 0, yaw: this.steer(0) });
    if (this.phase === 'roll') this.phase = 'climb';
    if (this.phase === 'climb' && y > 350) this.phase = 'downwind';
    if (this.phase === 'downwind' && z > 9000) this.phase = 'final';
    if (this.phase === 'final' && y < 12) this.phase = 'flare';
    if (f.onGround && (this.phase === 'final' || this.phase === 'flare')) this.phase = 'stop';

    switch (this.phase) {
      case 'climb':
        return this.fly(0, 10 * DEG, 160, y < 40);
      case 'downwind':
        // Turn right to fly back beside the runway, 5 km out.
        return this.fly(wrap(Math.PI + clamp((x - 5000) / 3000, -0.8, 0.8)), (500 - y) / 1500, 140, z > 3000);
      case 'final': {
        // Aim at a point 300 m past the threshold down a 3 degree slope.
        const distance = z + 300;
        const slope = clamp((Math.min(500, distance * Math.tan(3 * DEG)) + 2.4 - y) / 600, -0.08, 0.05) - (y < 480 && distance < 9600 ? 3 * DEG : 0);
        return this.fly(clamp(-x / 1500, -1.3, 1.3), slope, 79 * this.pace, true, course);
      }
      case 'flare': {
        // Ease the descent to under 1 m/s by the time the wheels touch, with direct pulls.
        const sink = 0.8 + 0.25 * (y - 2.4);
        const input = this.fly(clamp(-x / 1500, -0.1, 0.1), -sink / f.airspeed, 74 * this.pace, true, course);
        return { ...input, pitch: clamp(input.pitch - 0.15 * (f.velocity.y + sink), -1, 1), throttle: 0 };
      }
      default:
        return idle({ speedBrake: true, yaw: this.steer(clamp(-x / 100, -0.1, 0.1)) });
    }
  }

  private steer(heading: number): number {
    const f = this.sim.flight;
    const nose = rotate(vec3(), f.orientation, vec3(0, 0, -1));
    return clamp(6 * wrap(heading - Math.atan2(nose.x, -nose.z)), -1, 1);
  }

  /** Hold a course, a climb angle and a speed. */
  private fly(course: number, climb: number, speed: number, gear: boolean, now?: number): FlightInputs {
    const f = this.sim.flight;
    const v = Math.max(f.airspeed, 50);
    const heading = now ?? Math.atan2(f.velocity.x, -f.velocity.z);
    const right = rotate(vec3(), f.orientation, vec3(1, 0, 0));
    const bank = Math.atan2(-right.y, rotate(vec3(), f.orientation, vec3(0, 1, 0)).y);
    const wantBank = clamp(((wrap(course - heading) * v) / GRAVITY) * 0.35, -0.9, 0.9);
    const path = Math.asin(clamp(f.velocity.y / v, -1, 1));
    // Hold the nose where the climb needs it, as a pilot does; the path follows. Turning needs it to keep coming round.
    this.trim = clamp(this.trim + (f.alpha - this.trim) * 0.004 + (climb - path) * 0.0015, -2 * DEG, 14 * DEG);
    const nose = Math.asin(clamp(rotate(vec3(), f.orientation, vec3(0, 0, -1)).y, -1, 1));
    const rate = clamp(1.5 * (climb + this.trim * Math.cos(bank) - nose), -0.12, 0.12) + (GRAVITY / v) * Math.tan(bank) * Math.sin(bank);
    this.pull = clamp(this.pull + (rate - f.rates.x) * 0.03, -0.5, 0.8);
    this.power = clamp(this.power + (speed - f.airspeed) * 0.0002, 0, 0.9);
    return {
      pitch: clamp(this.pull + (rate - f.rates.x) * 2, -1, 1), roll: clamp((wantBank - bank) * 1.5, -0.6, 0.6), yaw: 0,
      throttle: clamp(this.power + (speed - f.airspeed) * 0.05, 0, 1), speedBrake: f.airspeed > speed + 15, gear,
    };
  }
}
