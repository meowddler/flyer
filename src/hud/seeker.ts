import { MathUtils, Quaternion, Vector3 } from 'three';

/** It looks for a jet this near to the nose, degrees, and up to this many times as far as a lock can reach. */
const LOOK = 40;
const FAR = 1.6;
/** How far from the nose it roams, rad: inside the 12 degrees where a lock is possible. */
const ROAM = [0.15, 0.09] as const;
/** Seconds to close most of the way to the jet, or to wander off again. */
const GLIDE = 0.12;

export interface Seen {
  hold: number;
  left: number;
  lockRange: number;
  /** In the air and able to shoot. */
  ready: boolean;
}

/** The small square that looks for the enemy, slides onto it and stays with it. For show only: the lock itself is `MissileLock`. */
export class Seeker {
  /** Where it is, in the world. */
  readonly at = new Vector3();
  shown = false;
  /** 0 roaming to 1 on the jet. */
  private grip = 0;
  private time = 0;
  private readonly nose = new Vector3();
  private readonly way = new Vector3();

  update(from: Vector3, facing: Quaternion, enemy: Vector3 | null, { hold, left, lockRange, ready }: Seen, dt: number): void {
    this.shown = false;
    if (enemy) {
      const far = this.way.copy(enemy).sub(from).length();
      const off = this.way.angleTo(this.nose.set(0, 0, -1).applyQuaternion(facing));
      this.shown = ready && left > 0 && (hold > 0 || (off < LOOK * MathUtils.DEG2RAD && far < lockRange * FAR));
      if (this.shown) {
        this.time += dt;
        this.grip = hold >= 1 ? 1 : MathUtils.lerp(this.grip, hold > 0 ? 1 : 0, 1 - Math.exp(-dt / GLIDE));
        // It never goes the same way twice running, and still trembles a little until it is locked on.
        const t = this.time;
        const [x, y] = [ROAM[0] * (0.85 * Math.sin(1.9 * t) + 0.15 * Math.sin(3.1 * t + 2)), ROAM[1] * (0.7 * Math.sin(2.6 * t + 1) + 0.3 * Math.sin(1.1 * t))];
        this.nose.set(Math.tan(x), Math.tan(y), -1).normalize().applyQuaternion(facing).multiplyScalar(far).add(from);
        this.at.lerpVectors(this.nose, enemy, this.grip);
        const tremble = 0.006 * (1 - Math.min(1, hold)) * this.grip * far;
        this.at.x += tremble * Math.sin(17 * t);
        this.at.y += tremble * Math.sin(23 * t);
      }
    }
    if (!this.shown) this.grip = 0;
  }
}
