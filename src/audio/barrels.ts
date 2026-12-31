/** Seconds from standing still to full speed. A real rotary gun needs about as long. */
const SPIN_UP = 0.38;
/** How the barrels run down: drag that grows with their speed, and the rub of the bearings, a second. Together they stop them after about two seconds. */
const [DRAG, RUB] = [0.95, 0.2];

/** How fast the gun's barrels turn. For the sound only: nothing turns in the picture, and the first round leaves at once. */
export class BarrelSpin {
  /** 0 still to 1 at full speed. */
  speed = 0;

  update(firing: boolean, dt: number): void {
    this.speed = firing ? Math.min(1, this.speed + dt / SPIN_UP) : Math.max(0, this.speed - (DRAG * this.speed + RUB) * dt);
  }
}
