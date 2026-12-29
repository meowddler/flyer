import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { airDensity, GRAVITY, indicatedAirspeed } from '../src/sim/atmosphere';
import { createFlightState, type FlightInputs, type FlightState, stepFlight } from '../src/sim/flight';
import { DEG, rotate, vec3 } from '../src/sim/math';
import { RESPAWN_DELAY, Simulation, STEP, STEP_RATE } from '../src/sim/simulation';

const spec = AIRCRAFT[0]!;
const stick = (over: Partial<FlightInputs> = {}): FlightInputs => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0.6, speedBrake: false, gear: false, ...over });
const spawn = (airspeed = 220, altitude = 2000, throttle = 0.6): FlightState =>
  createFlightState(spec, { position: vec3(0, altitude, 0), heading: 0, airspeed, throttle });

function fly(state: FlightState, seconds: number, input: FlightInputs, each?: (s: FlightState) => void): FlightState {
  for (let i = 0; i < Math.round(seconds * STEP_RATE); i++) {
    stepFlight(state, input, spec, STEP);
    each?.(state);
  }
  return state;
}
/** Bank angle, positive right wing down. */
const bank = (s: FlightState): number => -rotate(vec3(), s.orientation, vec3(1, 0, 0)).y;
const noseUp = (s: FlightState): number => rotate(vec3(), s.orientation, vec3(0, 0, -1)).y;
const energyHeight = (s: FlightState): number => s.position.y + s.airspeed ** 2 / (2 * GRAVITY);

describe('level flight', () => {
  it('stays close to level with the stick centred', () => {
    const s = fly(spawn(), 10, stick({ throttle: 0.45 }));
    expect(Math.abs(s.position.y - 2000)).toBeLessThan(150);
    expect(Math.abs(bank(s))).toBeLessThan(0.01);
    expect(s.g).toBeGreaterThan(0.9);
    expect(s.g).toBeLessThan(1.1);
  });

  it('reaches a finite top speed, higher with afterburner', () => {
    const dry = fly(spawn(220, 1000), 60, stick({ throttle: 0.9 }), (s) => { s.position.y = 1000; });
    const wet = fly(spawn(220, 1000), 60, stick({ throttle: 1 }), (s) => { s.position.y = 1000; });
    expect(dry.airspeed).toBeGreaterThan(250);
    expect(wet.airspeed).toBeGreaterThan(dry.airspeed + 20);
    expect(wet.mach).toBeLessThan(1.6);
  });
});

describe('controls', () => {
  it('pitch, roll and yaw move the right way', () => {
    expect(noseUp(fly(spawn(), 1, stick({ pitch: 1 })))).toBeGreaterThan(0.1);
    expect(noseUp(fly(spawn(), 1, stick({ pitch: -1 })))).toBeLessThan(-0.05);
    expect(bank(fly(spawn(), 0.4, stick({ roll: 1 })))).toBeGreaterThan(0.3);
    expect(bank(fly(spawn(), 0.4, stick({ roll: -1 })))).toBeLessThan(-0.3);
    const yawed = fly(spawn(), 1.5, stick({ yaw: 1 }));
    expect(rotate(vec3(), yawed.orientation, vec3(0, 0, -1)).x).toBeGreaterThan(0.04);
  });

  it('a banked pull turns towards the low wing without much sideslip', () => {
    const s = spawn();
    while (bank(s) < 0.95) fly(s, STEP, stick({ roll: 1 }));
    let slip = 0;
    fly(s, 4, stick({ pitch: 0.7, throttle: 1 }), (t) => { slip = Math.max(slip, Math.abs(t.beta)); });
    expect(s.velocity.x).toBeGreaterThan(50);
    expect(slip / DEG).toBeLessThan(3);
  });

  it('respond alike at the same indicated airspeed, and more slowly in thin air', () => {
    const rollRate = (speed: number, altitude: number): number => -fly(spawn(speed, altitude), 0.5, stick({ roll: 1 })).rates.z;
    const thin = Math.sqrt(airDensity(9144) / 1.225);
    expect(rollRate(95 / thin, 9144) / rollRate(95, 100)).toBeGreaterThan(0.9);
    expect(rollRate(95 / thin, 9144) / rollRate(95, 100)).toBeLessThan(1.1);
    expect(rollRate(110, 9144)).toBeLessThan(rollRate(110, 100) * 0.7);
  });

  it('respond more slowly at low airspeed', () => {
    const fast = fly(spawn(220), 0.5, stick({ roll: 1 }));
    const slow = fly(spawn(75), 0.5, stick({ roll: 1 }));
    expect(Math.abs(slow.rates.z)).toBeLessThan(Math.abs(fast.rates.z) * 0.5);
  });
});

describe('limits', () => {
  it('allows less than the G limit near the stall angle, as the limiter backs off', () => {
    let peak = 0;
    fly(spawn(200, 1500), 4, stick({ pitch: 1, throttle: 1 }), (s) => { peak = Math.max(peak, s.g); });
    expect(peak).toBeGreaterThan(6.5);
    expect(peak).toBeLessThan(8);
  });

  it.each([260, 320, 400])('holds the G limit in a full pull at %i m/s', (speed) => {
    let peak = 0;
    fly(spawn(speed, 1500), 4, stick({ pitch: 1, throttle: 1 }), (s) => { peak = Math.max(peak, s.g); });
    expect(peak).toBeLessThan(spec.limits.maxG * 1.1);
    expect(peak).toBeGreaterThan(spec.limits.maxG * 0.95);
  });

  it('holds the negative G limit', () => {
    let low = 0;
    fly(spawn(320, 4000), 2, stick({ pitch: -1 }), (s) => { low = Math.min(low, s.g); });
    expect(low).toBeGreaterThan(spec.limits.minG * 1.2);
    expect(low).toBeLessThan(spec.limits.minG * 0.7);
  });
});

describe('energy', () => {
  it('a hard turn costs far more energy than flying straight', () => {
    const turning = spawn(260, 3000);
    while (bank(turning) < 0.95) fly(turning, STEP, stick({ roll: 1, throttle: 0.9 }));
    const straight = spawn(260, 3000);
    const before = energyHeight(turning);
    fly(turning, 5, stick({ pitch: 1, throttle: 0.9 }));
    fly(straight, 5, stick({ throttle: 0.9 }));
    expect(energyHeight(turning)).toBeLessThan(before - 400);
    expect(energyHeight(straight)).toBeGreaterThan(before - 100);
  });

  it('trades height for speed in a dive', () => {
    const s = spawn(200, 5000);
    while (noseUp(s) > -0.6) fly(s, STEP, stick({ pitch: -0.6, throttle: 0.3 }));
    const speed = s.airspeed;
    fly(s, 5, stick({ throttle: 0.3 }));
    expect(s.airspeed).toBeGreaterThan(speed + 15);
  });
});

describe('stall', () => {
  /** Slow down with the throttle closed, holding height, until the wing stalls. Returns knots. */
  const levelStallSpeed = (altitude: number): number => {
    const s = spawn(90 / Math.sqrt(airDensity(altitude) / 1.225), altitude, 0);
    for (let i = 0; i < 60 * STEP_RATE && !s.stalled; i++) {
      stepFlight(s, stick({ pitch: (altitude - s.position.y) * 0.05 - s.velocity.y * 0.25, throttle: 0 }), spec, STEP);
    }
    expect(s.stalled).toBe(true);
    expect(s.g).toBeGreaterThan(0.85);
    expect(s.g).toBeLessThan(1.15);
    // The jet is sagging slightly by now; this is the standard correction to exactly 1 g.
    return (indicatedAirspeed(s.airspeed, s.position.y) / Math.sqrt(s.g)) * 1.943844;
  };

  it('happens near 125 knots indicated in clean, level, 1 g flight at any height', () => {
    const seaLevel = levelStallSpeed(100);
    expect(Math.abs(seaLevel - 125)).toBeLessThan(5);
    expect(Math.abs(levelStallSpeed(4572) - 125)).toBeLessThan(6);
    expect(Math.abs(levelStallSpeed(9144) - 125)).toBeLessThan(6);
  });

  it('is held off by the limiter in hard pulls at any speed worth fighting at', () => {
    for (const altitude of [500, 4572, 9144]) {
      for (const speed of [90, 110, 130, 155, 180, 220]) {
        const s = spawn(speed / Math.sqrt(airDensity(altitude) / 1.225), altitude, 1);
        while (bank(s) < 0.95) fly(s, STEP, stick({ roll: 1, throttle: 1 }));
        fly(s, 2.5, stick({ pitch: 1, throttle: 1 }), (t) => { expect(t.stalled, `${speed} m/s at ${altitude} m`).toBe(false); });
      }
    }
  });

  it('is not hidden by cruise power', () => {
    const s = fly(spawn(75, 3000, 0.7), 12, stick({ pitch: 1, throttle: 0.7 }));
    expect(s.stalled).toBe(true);
    expect(s.velocity.y).toBeLessThan(-5);
  });

  it('stalls when held fully back at low speed, and sinks', () => {
    const s = fly(spawn(80, 3000, 0.1), 9, stick({ pitch: 1, throttle: 0.1 }));
    expect(s.stalled).toBe(true);
    expect(s.velocity.y).toBeLessThan(-10);
  });

  it('recovers after releasing the stick and adding power', () => {
    const s = fly(spawn(80, 5000, 0.1), 6, stick({ pitch: 1, throttle: 0.1 }));
    fly(s, 10, stick({ throttle: 1 }));
    expect(s.stalled).toBe(false);
    expect(s.airspeed).toBeGreaterThan(100);
  });

  it('comes back nose-down from a vertical climb that runs out of speed', () => {
    const s = spawn(200, 6000);
    while (noseUp(s) < 0.99) fly(s, STEP, stick({ pitch: 0.6, throttle: 1 }));
    let slowest = Infinity;
    fly(s, 45, stick({ throttle: 0 }), (t) => { slowest = Math.min(slowest, t.airspeed); });
    expect(slowest).toBeLessThan(50);
    expect(Number.isFinite(s.position.y)).toBe(true);
    expect(s.crashed || s.airspeed > 90).toBe(true);
  });
});

describe('simulation', () => {
  const make = (altitude = 2000): Simulation =>
    new Simulation(spec, { position: vec3(0, altitude, 0), heading: 1, airspeed: 220, throttle: 0.7 });

  it('is deterministic', () => {
    const run = (): string => {
      const sim = make();
      for (let i = 0; i < 2400; i++) sim.step(stick({ pitch: Math.sin(i / 90), roll: Math.cos(i / 130), yaw: Math.sin(i / 70) }));
      return JSON.stringify(sim.flight);
    };
    expect(run()).toBe(run());
  });

  it('stays finite under violent inputs', () => {
    const sim = make(9000);
    for (let i = 0; i < 12000; i++) {
      const flip = Math.floor(i / 50) % 2 ? 1 : -1;
      sim.step({ pitch: flip, roll: -flip, yaw: flip, throttle: flip, speedBrake: flip > 0, gear: false });
      expect(Number.isFinite(sim.flight.position.x + sim.flight.orientation.w + sim.flight.g)).toBe(true);
    }
  });

  it('crashes into the ground, then respawns', () => {
    const sim = make(60);
    let steps = 0;
    while (!sim.flight.crashed && steps++ < 3000) sim.step(stick({ pitch: -1 }));
    expect(sim.flight.crashed).toBe(true);
    for (let i = 0; i <= RESPAWN_DELAY * STEP_RATE; i++) sim.step(stick());
    expect(sim.flight.crashed).toBe(false);
    expect(sim.spawnCount).toBe(2);
  });
});
