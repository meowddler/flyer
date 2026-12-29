/** Turns uneven frame times into a whole number of fixed steps. */
export class FixedClock {
  private accumulator = 0;

  constructor(
    private readonly step: number,
    /** Longest frame honoured, so a stalled tab cannot cause a burst of steps. */
    private readonly maxFrame = 0.1,
  ) {}

  /** Add a frame and return how many steps to run now. */
  advance(frameSeconds: number): number {
    this.accumulator += Math.min(Math.max(frameSeconds, 0), this.maxFrame);
    // The tolerance absorbs rounding when frames are exact multiples of a step.
    const steps = Math.floor(this.accumulator / this.step + 1e-9);
    this.accumulator = Math.max(0, this.accumulator - steps * this.step);
    return steps;
  }

  /** Fraction of the way from the previous step to the latest one. */
  get alpha(): number {
    return Math.min(1, this.accumulator / this.step);
  }
}
