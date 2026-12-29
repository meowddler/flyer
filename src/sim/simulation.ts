import type { AircraftSpec } from './aircraft';
import type { Airfield } from './airfield';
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

  respawn(): void {
    this.flight = createFlightState(this.spec, this.spawn);
    this.crashTime = 0;
    this.spawnCount++;
    this.rememberPose();
  }

  /** Advance exactly one fixed step. */
  step(input: FlightInputs): void {
    this.rememberPose();
    stepFlight(this.flight, input, this.spec, STEP, this.field);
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
