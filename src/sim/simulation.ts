import type { AircraftSpec } from './aircraft';
import type { Airfield } from './airfield';
import { Body } from './body';
import { createFlightState, type FlightInputs, type FlightState, type Spawn, stepFlight } from './flight';
import { copyQuat, copyVec, type Quat, quat, type Vec3, vec3 } from './math';

export const STEP_RATE = 120;
export const STEP = 1 / STEP_RATE;
/** Seconds between a crash and the automatic respawn. */
export const RESPAWN_DELAY = 3;

/** One aircraft in the world. Runs the same in a browser or on a server. */
export class Simulation {
  flight: FlightState;
  /** Pose before the latest step, for render interpolation. */
  readonly previousPosition: Vec3 = vec3();
  readonly previousOrientation: Quat = quat();
  /** Counts spawns, so a view can tell a teleport from movement. */
  spawnCount = 0;
  /** The pilot, and what the hands really did in the latest step. */
  readonly body = new Body();
  hands: FlightInputs | null = null;
  private crashTime = 0;

  constructor(
    readonly spec: AircraftSpec,
    /** Where the next respawn happens. */
    public spawn: Spawn,
    readonly field: Airfield | null = null,
  ) {
    this.flight = createFlightState(spec, spawn);
    this.respawn();
  }

  /** The next step brings it back after a crash. */
  get returning(): boolean {
    return this.flight.crashed && this.crashTime + STEP >= RESPAWN_DELAY;
  }

  respawn(): void {
    this.flight = createFlightState(this.spec, this.spawn);
    this.crashTime = 0;
    this.body.clear();
    this.spawnCount++;
    this.rememberPose();
  }

  /** Advance exactly one fixed step. */
  step(input: FlightInputs): void {
    this.rememberPose();
    this.hands = this.body.hands(input);
    stepFlight(this.flight, this.hands, this.spec, STEP, this.field);
    // Bumps on the wheels are not a load on the pilot.
    this.body.step(this.flight.onGround || this.flight.crashed ? 1 : this.flight.g, STEP);
    if (this.flight.crashed) {
      this.crashTime += STEP;
      if (this.crashTime >= RESPAWN_DELAY) this.respawn();
    }
  }

  private rememberPose(): void {
    copyVec(this.previousPosition, this.flight.position);
    copyQuat(this.previousOrientation, this.flight.orientation);
  }
}
