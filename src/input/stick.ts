import type { Settings } from './settings';

const DEAD_ZONE = 0.04;
const CURVE = 1.5;
const TRAVEL_PER_PIXEL = 0.0024;
/** Largest single mouse event honoured; browsers sometimes report huge jumps. */
const MAX_EVENT_PIXELS = 150;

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
    const limit = (v: number): number => Math.max(-MAX_EVENT_PIXELS, Math.min(MAX_EVENT_PIXELS, v));
    this.x += limit(dx) * TRAVEL_PER_PIXEL * sensitivity;
    this.y += limit(dy) * TRAVEL_PER_PIXEL * sensitivity;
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
