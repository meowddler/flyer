import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { airDensity, GRAVITY, speedOfSound } from '../src/sim/atmosphere';
import { createFlightState, dragCoefficient, engineThrust, type FlightInputs, type FlightState, stepFlight } from '../src/sim/flight';
import { DEG, sampleCurve, setFromHeadingPitchRoll, vec3 } from '../src/sim/math';
import { STEP, STEP_RATE } from '../src/sim/simulation';
import { accelerationTime, ceiling, climbRate, excessThrust, FEET, instantaneousTurn, KNOTS, sustainedTurn, topMach } from './performance';

// Reference values and their sources are listed in docs/flight-model.md.
const spec = AIRCRAFT.find((a) => a.id === 'kestrel')!;
/** Quoted turn rates are for a 22,000 lb jet, so compare at that weight. */
const light = { ...spec, mass: 22000 * 0.45359237 };
const FT = 1 / FEET;

/** Expect `actual` within `percent` of `real`. */
const near = (actual: number, real: number, percent: number): void => {
  expect(Math.abs(actual / real - 1) * 100, `${actual.toFixed(3)} against ${real}`).toBeLessThanOrEqual(percent);
};
const start = (airspeed: number, altitude: number, throttle: number): FlightState =>
  createFlightState(spec, { position: vec3(0, altitude, 0), heading: 0, airspeed, throttle });
const stick = (over: Partial<FlightInputs> = {}): FlightInputs => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0, speedBrake: false, gear: false, ...over });
const fly = (s: FlightState, seconds: number, input: FlightInputs, each?: (s: FlightState) => void): FlightState => {
  for (let i = 0; i < Math.round(seconds * STEP_RATE); i++) {
    stepFlight(s, input, spec, STEP);
    each?.(s);
  }
  return s;
};

describe('aerodynamics against published data', () => {
  it.each([[5, 0.37], [10, 0.75], [15, 1.1], [20, 1.39], [25, 1.56]])('lift at %i degrees (NASA TP-1538)', (alpha, cl) => {
    near(sampleCurve(spec.aero.liftCurve, alpha), cl, 3);
  });

  it.each([
    [0.9, 0, 0.0185], [0.9, 0.4, 0.0357], [0.9, 0.6, 0.062],
    [1.2, 0, 0.044], [1.2, 0.4, 0.0675], [1.2, 0.6, 0.1],
    [1.6, 0, 0.046], [1.6, 0.4, 0.082],
  ])('drag at Mach %f and lift %f (YF-16 flight test)', (mach, cl, cd) => {
    const { liftCurve } = spec.aero;
    let alpha = 0;
    while (sampleCurve(liftCurve, alpha) < cl) alpha += 0.01;
    near(dragCoefficient(spec, alpha, cl, mach), cd, 8);
  });

  it.each([[10, 0.082], [15, 0.184], [20, 0.364], [25, 0.583]])('low-speed drag at %i degrees (NASA TP-1538)', (alpha, cd) => {
    near(dragCoefficient(spec, alpha, sampleCurve(spec.aero.liftCurve, alpha), 0.3), cd, 12);
  });

  it('drag rises steeply through Mach 1', () => {
    const cd = (m: number): number => dragCoefficient(spec, 0, 0, m);
    expect(cd(1.2)).toBeGreaterThan(cd(0.85) * 2);
    expect(cd(0.95)).toBeGreaterThan(cd(0.85));
    expect(cd(1.05)).toBeGreaterThan(cd(0.95));
  });
});

describe('engine against NASA TP-1538 table VI, scaled to 27,000 lb', () => {
  it.each([
    [0.9, 0, 0.2, 56401], [0.9, 6096, 0.8, 34472], [1, 0, 0.8, 115959], [1, 9144, 1, 59977], [1, 12192, 0.6, 25354],
  ])('power %f at %i m and Mach %f', (power, altitude, mach, newtons) => {
    near(engineThrust(spec, power, altitude, mach), newtons * 1.133, 0.1);
  });

  it('blends between table points and keeps fading above the table', () => {
    const middle = engineThrust(spec, 1, 1524, 0.3);
    expect(middle).toBeLessThan(engineThrust(spec, 1, 0, 0.3));
    expect(middle).toBeGreaterThan(engineThrust(spec, 1, 3048, 0.3));
    near(engineThrust(spec, 1, 20000, 0.9) / engineThrust(spec, 1, 15240, 0.9), 0.47, 5);
  });
});

describe('performance against published figures', () => {
  it('top speed is about Mach 1.2 at sea level and Mach 2 at 40,000 ft', () => {
    near(topMach(spec, 0), 1.2, 5);
    near(topMach(spec, 40000 * FT), 2, 5);
  });

  it('climbs at roughly 50,000 ft/min and reaches above 50,000 ft', () => {
    near(climbRate(spec, 0) * FEET * 60, 50000, 20);
    expect(ceiling(spec) * FEET).toBeGreaterThan(50000);
    expect(ceiling(spec) * FEET).toBeLessThan(65000);
  });

  it.each([[15, 9], [20.4, 7.26], [25, 1.18]])('allows NASA TP-1538 G at %f degrees', (alpha, g) => {
    near(sampleCurve(spec.limits.gLimitCurve, alpha), g, 2);
  });

  it('sustains the quoted turn rates', () => {
    near(sustainedTurn(light, 0, 0.7).rate, 21.5, 8);
    near(sustainedTurn(light, 10000 * FT, 0.88).rate, 17.5, 10);
  });

  it('has a corner speed of 350 to 450 knots and a 9 G limit', () => {
    const corner = instantaneousTurn(spec, 0);
    expect(corner.knots).toBeGreaterThan(350);
    expect(corner.knots).toBeLessThan(450);
    expect(corner.g).toBeGreaterThan(7);
    near(instantaneousTurn(spec, 0, 0.75).g, 9, 1);
    near(instantaneousTurn(light, 0, 0.54).rate, 24.9, 10);
    near(instantaneousTurn(light, 10000 * FT, 0.64).rate, 20.9, 10);
  });

  it('accelerates through Mach 1 with afterburner but not without', () => {
    expect(accelerationTime(spec, 30000 * FT, 0.9, 1.6)).toBeLessThan(90);
    expect(topMach(spec, 0, spec.engine.afterburnerThreshold)).toBeLessThan(1.02);
  });
});

describe('the simulation flies the same numbers', () => {
  it('settles at the calculated top speed', () => {
    const s = fly(start(380, 1000, 1), 90, stick({ throttle: 1 }), (t) => { t.position.y = 1000; t.velocity.y = 0; });
    near(s.mach, topMach(spec, 1000), 3);
  });

  it('accelerates level as calculated', () => {
    const a = speedOfSound(1000);
    const s = start(0.5 * a, 1000, 1);
    let time = 0;
    while (s.mach < 0.9 && time < 60) {
      fly(s, STEP, stick({ throttle: 1 }), (t) => { t.position.y = 1000; t.velocity.y = 0; });
      time += STEP;
    }
    near(time, accelerationTime(spec, 1000, 0.5, 0.9), 8);
  });

  it('bleeds speed in a full pull as calculated', () => {
    const s = start(230, 1000, 1);
    setFromHeadingPitchRoll(s.orientation, 0, s.alpha, 83.6 * DEG);
    fly(s, 2, stick({ pitch: 1, throttle: 1 }));
    expect(s.g).toBeGreaterThan(8.5);
    const [v, h] = [s.airspeed, s.position.y];
    // The chart wants G square to the flight path. The cockpit reading is square to the jet and includes some drag.
    const lift = sampleCurve(spec.aero.liftCurve, s.alpha / DEG) * 0.5 * airDensity(h) * v * v * spec.wingArea;
    const pathG = (lift + engineThrust(spec, s.power, h, s.mach) * Math.sin(s.alpha)) / (spec.mass * GRAVITY);
    const energy = (): number => s.position.y + s.airspeed ** 2 / (2 * GRAVITY);
    const before = energy();
    fly(s, 0.5, stick({ pitch: 1, throttle: 1 }));
    near((energy() - before) / 0.5, (excessThrust(spec, h, v, pathG, 1) * v) / (spec.mass * GRAVITY), 5);
  });

  it('reaches 9 G within about a second and rolls at the commanded 308 degrees per second', () => {
    const pull = fly(start(260, 1500, 1), 1.1, stick({ pitch: 1, throttle: 1 }));
    near(pull.g, 9, 5);
    const roll = fly(start(220, 1500, 0.5), 0.8, stick({ roll: 1, throttle: 0.5 }));
    near(-roll.rates.z / DEG, 308, 5);
  });
});

describe('speed brake', () => {
  it('opens and shuts smoothly over about a second', () => {
    const s = start(200, 1000, 0);
    fly(s, 0.5, stick({ speedBrake: true }));
    expect(s.speedBrake).toBeCloseTo(0.5, 1);
    fly(s, 0.6, stick({ speedBrake: true }));
    expect(s.speedBrake).toBe(1);
    fly(s, 0.5, stick());
    expect(s.speedBrake).toBeCloseTo(0.5, 1);
    fly(s, 0.6, stick());
    expect(s.speedBrake).toBe(0);
  });

  it('adds drag in proportion to air density and speed squared', () => {
    // The coefficient depends only on angle of attack, so at one angle the force follows density and speed squared.
    const extra = (mach: number): number => dragCoefficient(spec, 5, 0.36, mach, 1) - dragCoefficient(spec, 5, 0.36, mach);
    near(extra(0.7) / extra(0.2), 1, 0.1);
  });

  it("matches NASA's table at every angle of attack", () => {
    // TP-1538 table III, 60 degrees of brake: body-axis force increments, turned into drag here.
    const table: [alpha: number, x: number, z: number][] = [
      [0, -0.0101, -0.3858], [5, -0.0358, -0.2685], [10, -0.079, -0.3021], [15, -0.1227, -0.4248], [20, -0.1827, -0.2094],
      [25, -0.1892, -0.0969], [30, -0.1988, 0.0438], [35, -0.2, 0.0947], [45, -0.1673, -0.0097],
    ];
    for (const [alpha, x, z] of table) {
      const drag = -x * Math.cos(alpha * DEG) - z * Math.sin(alpha * DEG);
      expect(Math.abs(dragCoefficient(spec, alpha, 0, 0.3, 1) - dragCoefficient(spec, alpha, 0, 0.3) - drag), `${alpha}`).toBeLessThan(0.001);
    }
  });

  it('slows the jet much faster than closing the throttle alone', () => {
    const gain = (v: number): number => {
      const loss = (speedBrake: boolean): number => v - fly(start(v, 1000, 0), 5, stick({ speedBrake })).airspeed;
      return loss(true) / loss(false);
    };
    // Fast, the nose is low and NASA's brake adds less.
    expect(gain(250)).toBeGreaterThan(1.6);
    expect(gain(130)).toBeGreaterThan(2);
  });
});

it('keeps the clean 1 g stall near 125 knots by calculation', () => {
  const peak = sampleCurve(spec.aero.liftCurve, spec.stallAngle);
  near(Math.sqrt((2 * spec.mass * GRAVITY) / (1.225 * spec.wingArea * peak)) * KNOTS, 125, 4);
});
