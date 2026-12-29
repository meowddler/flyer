import type { Settings } from './settings';

const DEAD_ZONE = 0.04;
const CURVE = 1.3;
const TRAVEL_PER_PIXEL = 0.0036;
/** No hand moves this far in one mouse event, px. */
const FALSE_JUMP = 150;

/**
 * Takes out the false jumps, hundreds of pixels long and often backwards, that browsers send while they have the mouse. Even a part of
 * one would throw a held stick back to the centre, so the last true movement stands in when it goes the same way, and nothing otherwise.
 */
export class MouseFilter {
  /** How many were taken out. */
  jumps = 0;
  private last = { x: 0, y: 0 };

  pass(x: number, y: number): { x: number; y: number } {
    if (Math.hypot(x, y) <= FALSE_JUMP) return (this.last = { x, y });
    this.jumps++;
    return x * this.last.x + y * this.last.y > 0 ? this.last : { x: 0, y: 0 };
  }
}

/** Dead zone and a soft centre, keeping full deflection reachable. */
export function shapeAxis(v: number): number {
  const size = Math.min(1, Math.abs(v));
  if (size <= DEAD_ZONE) return 0;
  return Math.sign(v) * Math.pow((size - DEAD_ZONE) / (1 - DEAD_ZONE), CURVE);
}

/** Move a value towards a target at a limited rate. */
export function approach(value: number, target: number, maxChange: number): number {
  return Math.abs(target - value) <= maxChange ? target : value + Math.sign(target - value) * maxChange;
}

/** A virtual stick, pushed by mouse movement while the button is held and centred otherwise. */
export class MouseStick {
  /** -1..1, right positive. */
  x = 0;
  /** -1..1, positive is mouse towards you. */
  y = 0;
  readonly filter = new MouseFilter();
  private isHeld = false;

  get held(): boolean {
    return this.isHeld;
  }

  /** Every press starts from centre. */
  press(): void {
    this.recentre();
    this.isHeld = true;
  }

  release(): void {
    this.recentre();
    this.isHeld = false;
  }

  move(dx: number, dy: number, sensitivity: number): void {
    if (!this.isHeld) return;
    const moved = this.filter.pass(dx, dy);
    this.x += moved.x * TRAVEL_PER_PIXEL * sensitivity;
    this.y += moved.y * TRAVEL_PER_PIXEL * sensitivity;
    const reach = Math.hypot(this.x, this.y);
    if (reach > 1) {
      this.x /= reach;
      this.y /= reach;
    }
  }

  recentre(): void {
    this.x = 0;
    this.y = 0;
  }

  roll(): number {
    return shapeAxis(this.x);
  }

  pitch(settings: Pick<Settings, 'invertY'>): number {
    return shapeAxis(this.y) * (settings.invertY ? -1 : 1);
  }
}
