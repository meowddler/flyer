import type { FlightInputs } from './flight';
import { clamp } from './math';

/** What G does to the pilot. The black-out line is NASA TP-1538's: 300 s at 5 g, 10 s at 9 g, straight between them on log-log axes. The rest is easier than life, by the user's choice. */
export const BODY = {
  /** Below this the blood comes back, and the faster the lower it is. */
  easyG: 5,
  /** Seconds to full recovery at 1 g. */
  recovery: 5,
  /** Sight goes in this order, as parts of the way to black: colour, then the edges, then all of it. Each fades slowly, by the user's choice. */
  grey: [0.35, 1],
  tunnel: [0.5, 1.2],
  black: [0.85, 1.4],
  /** Pulling on in the black this far ends in passing out. */
  faint: 1.6,
  /** Seconds unconscious, then with weak hands. In life about 12 and 16. */
  out: 4,
  dazed: 3,
  weakest: 0.3,
  /** Pushing: red begins past this, and is full after so many seconds at -3 g. */
  pushG: -1.5,
  redAt3: 9,
} as const;

/** Seconds until black-out at a steady G. */
export const timeToBlack = (g: number): number => 10 * (9 / g) ** (Math.log(30) / Math.log(9 / 5));

const part = (value: number, [from, to]: readonly [number, number]): number => clamp((value - from) / (to - from), 0, 1);

/** One pilot's body: how much blood has left the head, or rushed into it. */
export class Body {
  /** Off, G does nothing. */
  on = true;
  /** 0 fresh, 1 where NASA's line says black. Sight is all gone a little later. */
  load = 0;
  /** 0 fresh, 1 all red. */
  rush = 0;
  /** Seconds left of being unconscious, and of weak hands after it. */
  out = 0;
  dazed = 0;

  clear(): void {
    this.load = this.rush = this.out = this.dazed = 0;
  }

  step(g: number, dt: number): void {
    if (!this.on) return this.clear();
    this.load = clamp(this.load + dt * (g > BODY.easyG ? 1 / timeToBlack(g) : -(BODY.easyG - g) / (BODY.easyG - 1) / BODY.recovery), 0, BODY.faint);
    this.rush = clamp(this.rush + dt * (g < BODY.pushG ? (g / -3) ** 3 / BODY.redAt3 : -0.3), 0, 1);
    if (this.out > 0) {
      this.out = Math.max(0, this.out - dt);
      if (this.out === 0) this.dazed = BODY.dazed;
    } else {
      this.dazed = Math.max(0, this.dazed - dt);
      if (this.load >= BODY.faint) {
        this.out = BODY.out;
        this.load = 1;
      }
    }
  }

  /** What is left of sight, each from 0 to 1. */
  get grey(): number {
    return this.out > 0 ? 1 : Math.max(part(this.load, BODY.grey), this.dazed / BODY.dazed);
  }

  get tunnel(): number {
    return this.out > 0 ? 1 : Math.max(part(this.load, BODY.tunnel), this.dazed / BODY.dazed);
  }

  get black(): number {
    return this.out > 0 ? 1 : Math.max(part(this.load, BODY.black), part(this.dazed, [BODY.dazed * 0.5, BODY.dazed]));
  }

  get red(): number {
    return part(this.rush, [0.1, 1]);
  }

  /** What the hands still do of what is asked. Unconscious, they let go of the stick; the throttle and the gear handle stay where they are. */
  hands(input: FlightInputs): FlightInputs {
    if (this.out === 0 && this.dazed === 0) return input;
    const grip = this.out > 0 ? 0 : 1 - (1 - BODY.weakest) * (this.dazed / BODY.dazed);
    return { ...input, pitch: input.pitch * grip, roll: input.roll * grip, yaw: input.yaw * grip, speedBrake: input.speedBrake && this.out === 0 };
  }
}
