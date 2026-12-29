import { Quaternion, Vector3 } from 'three';
import { ease } from './title';

/** Round the airbase, m: wide enough for a gentle bank, near enough to find the runway again. */
export const PATROL_RADIUS = 10_000;
const GRAVITY = 9.81;
const [RIGHT, UP, AHEAD] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, -1)];

/**
 * The jet on the main screen when the flight starts in the air. It circles to the left round the airbase for as long as the player
 * stays, and levels its wings while the camera swings in behind it, so that the flight can go on from there.
 */
export class Patrol {
  readonly position = new Vector3();
  readonly orientation = new Quaternion();
  /** Clockwise from north, rad. */
  heading = 0;
  /** How far the nose stands above the path, rad: each jet has its own. */
  alpha = 0;
  private readonly turn = new Quaternion();
  private readonly bank: number;

  constructor(private readonly middle: { x: number; z: number }, private readonly height: number, readonly airspeed: number) {
    this.bank = Math.atan(airspeed ** 2 / (GRAVITY * PATROL_RADIUS));
    this.step(0, 0);
  }

  /** `swing` is the camera's way into the flight, 0 to 1. */
  step(dt: number, swing: number): void {
    const { position, middle, airspeed } = this;
    const bank = this.bank * (1 - ease(swing));
    const turned = (airspeed / PATROL_RADIUS) * (Math.tan(bank) / Math.tan(this.bank)) * dt;
    if (swing === 0) {
      this.heading = (this.heading - turned) % (2 * Math.PI);
      position.set(middle.x + PATROL_RADIUS * Math.cos(this.heading), this.height, middle.z + PATROL_RADIUS * Math.sin(this.heading));
    } else {
      const way = this.heading - turned / 2;
      position.x += Math.sin(way) * airspeed * dt;
      position.z -= Math.cos(way) * airspeed * dt;
      this.heading -= turned;
    }
    this.orientation.setFromAxisAngle(UP, -this.heading)
      .multiply(this.turn.setFromAxisAngle(AHEAD, -bank))
      .multiply(this.turn.setFromAxisAngle(RIGHT, this.alpha));
  }
}
