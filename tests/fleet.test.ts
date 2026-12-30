import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE } from '../src/data/airfields';
import { inside, middleOf } from '../src/sim/airfield';
import { GRAVITY, SEA_LEVEL_DENSITY } from '../src/sim/atmosphere';
import { createFlightState, type FlightInputs, stepFlight } from '../src/sim/flight';
import { rotate, sampleCurve, vec3 } from '../src/sim/math';
import { Simulation, STEP, STEP_RATE } from '../src/sim/simulation';
import { ceiling, climbRate, instantaneousTurn, KNOTS, sustainedTurn, topMach } from './performance';
import { CircuitPilot, idle } from './pilot';

/** Published figures. Sources and gaps are in docs/flight-model.md. A pair is the range of the sources. */
const PUBLISHED: Record<string, { sea?: number; high: number; ceiling: number; climb?: [number, number]; g: number }> = {
  'fa-18e': { sea: 1.06, high: 1.8, ceiling: 15940, climb: [228, 228], g: 9 },
  rafale: { sea: 1.13, high: 1.8, ceiling: 15835, climb: [305, 305], g: 9 },
  tejas: { high: 1.8, ceiling: 16000, g: 9 },
  'su-30mki': { sea: 1.09, high: 2, ceiling: 17300, climb: [230, 300], g: 9 },
};

describe.each(AIRCRAFT.map((spec) => ({ id: spec.id, spec })))('$id', ({ id, spec }) => {
  const real = PUBLISHED[id]!;
  const peakLift = sampleCurve(spec.aero.liftCurve, spec.stallAngle);
  const stallSpeed = Math.sqrt((2 * spec.mass * GRAVITY) / (SEA_LEVEL_DENSITY * spec.wingArea * peakLift));
  const fly = (airspeed: number, altitude: number, seconds: number, over: Partial<FlightInputs>) => {
    const s = createFlightState(spec, { position: vec3(0, altitude, 0), heading: 0, airspeed, throttle: over.throttle ?? 0.8 });
    for (let i = 0; i < seconds * STEP_RATE; i++) {
      stepFlight(s, { ...idle({ gear: false, throttle: 0.8 }), ...over }, spec, STEP);
    }
    return s;
  };

  it('matches the published speeds, ceiling and climb', () => {
    if (real.sea) expect(Math.abs(topMach(spec, 0) - real.sea)).toBeLessThan(0.03);
    expect(Math.abs(topMach(spec, 12192) - real.high)).toBeLessThan(0.04);
    expect(Math.abs(ceiling(spec) / real.ceiling - 1)).toBeLessThan(0.03);
    if (real.climb) {
      expect(climbRate(spec, 0)).toBeGreaterThan(real.climb[0] * 0.9);
      expect(climbRate(spec, 0)).toBeLessThan(real.climb[1] * 1.25);
    }
    expect(topMach(spec, 0, spec.engine.afterburnerThreshold)).toBeLessThan(1);
  });

  it('keeps its speed in a turn better than the real drag would let it, and flies level just the same', () => {
    const real = { ...spec, handling: { ...spec.handling, turnDrag: 1 } };
    const after = (jet: typeof spec): number => {
      const s = createFlightState(jet, { position: vec3(0, 6000, 0), heading: 0, airspeed: 260, throttle: 1 });
      for (let i = 0; i < 6 * STEP_RATE; i++) stepFlight(s, idle({ gear: false, throttle: 1, pitch: 1, roll: i < 60 ? 1 : 0 }), jet, STEP);
      return s.airspeed ** 2 / 2 + GRAVITY * s.position.y;
    };
    expect(after(spec)).toBeGreaterThan(after(real) + 2000);
    expect(sustainedTurn(spec, 1500).rate).toBeGreaterThan(sustainedTurn(real, 1500).rate + 1);
    // Pulling hard without the afterburner still costs speed.
    expect(sustainedTurn(spec, 1500, undefined, 0.9).rate).toBeLessThan(instantaneousTurn(spec, 1500).rate - 3);
    for (const altitude of [0, 12192]) expect(Math.abs(topMach(spec, altitude) - topMach(real, altitude))).toBeLessThan(0.0051);
  });

  it('comes round a full circle quicker than the real thing, showing no more G, and flies level just the same', () => {
    const real = { ...spec, handling: { ...spec.handling, turnBoost: 1 } };
    const circle = (jet: typeof spec): { time: number; g: number } => {
      const s = createFlightState(jet, { position: vec3(0, 3000, 0), heading: 0, airspeed: 190, throttle: 1 });
      let [turned, last, time, g] = [0, 0, 0, 0];
      while (turned < 2 * Math.PI && time < 60) {
        stepFlight(s, idle({ gear: false, throttle: 1, pitch: time > 0.4 ? 1 : 0, roll: Math.max(-1, Math.min(1, 3 * (1.4 - Math.atan2(-rotate(vec3(), s.orientation, vec3(1, 0, 0)).y, rotate(vec3(), s.orientation, vec3(0, 1, 0)).y)))) }), jet, STEP);
        const way = Math.atan2(s.velocity.x, -s.velocity.z);
        turned += Math.abs(Math.atan2(Math.sin(way - last), Math.cos(way - last)));
        last = way;
        time += STEP;
        g = Math.max(g, s.g);
      }
      return { time, g };
    };
    const [quick, slow] = [circle(spec), circle(real)];
    expect(quick.time / slow.time).toBeLessThan(0.85);
    expect(quick.time / slow.time).toBeGreaterThan(0.65);
    expect(quick.g).toBeLessThan(spec.limits.maxG * 1.08);
    expect(topMach(spec, 0)).toBe(topMach(real, 0));
  });

  it('stalls at a believable speed', () => {
    expect(stallSpeed * KNOTS).toBeGreaterThan(100);
    expect(stallSpeed * KNOTS).toBeLessThan(130);
  });

  it('pulls to its G limit and no further, without stalling', () => {
    let peak = 0;
    let stalled = false;
    const s = createFlightState(spec, { position: vec3(0, 3000, 0), heading: 0, airspeed: 290, throttle: 1 });
    for (let i = 0; i < 3 * STEP_RATE; i++) {
      stepFlight(s, idle({ gear: false, throttle: 1, pitch: 1 }), spec, STEP);
      peak = Math.max(peak, s.g);
      stalled ||= s.stalled;
    }
    expect(peak).toBeGreaterThan(real.g * 0.9);
    expect(peak).toBeLessThan(real.g * 1.08);
    expect(stalled).toBe(false);
  });

  it('keeps to its G limits when rolled with full rudder at high speed', () => {
    for (const pitch of [0, 1, -1]) {
      const s = createFlightState(spec, { position: vec3(0, 3000, 0), heading: 0, airspeed: 330, throttle: 0.9 });
      let [low, high] = [1, 1];
      for (let i = 0; i < 6 * STEP_RATE; i++) {
        const roll = i % 168 < 84 ? 1 : -1;
        stepFlight(s, idle({ gear: false, throttle: 0.9, pitch, roll: pitch === 0 ? 1 : roll, yaw: 1 }), spec, STEP);
        low = Math.min(low, s.g);
        high = Math.max(high, s.g);
      }
      expect(high).toBeLessThan(spec.limits.maxG + 1);
      expect(low).toBeGreaterThan(spec.limits.minG - 1.2);
    }
  });

  it('flies level hands off, and stays finite when thrown about', () => {
    expect(Math.abs(fly(230, 2000, 10, {}).position.y - 2000)).toBeLessThan(150);
    const s = createFlightState(spec, { position: vec3(0, 9000, 0), heading: 0, airspeed: 200, throttle: 1 });
    for (let i = 0; i < 40 * STEP_RATE; i++) {
      const flip = Math.floor(i / 150) % 2 ? 1 : -1;
      stepFlight(s, idle({ gear: false, throttle: 1, pitch: flip, roll: -flip, yaw: flip }), spec, STEP);
    }
    expect(Number.isFinite(s.position.x + s.velocity.y + s.rates.x)).toBe(true);
  });

  it.each([0.7, 1])('lifts itself off at throttle %f without scraping', (throttle) => {
    const sim = new Simulation(spec, HOME_BASE.starts.runway, HOME_BASE);
    let liftOff = 0;
    for (let i = 0; i < 40 * STEP_RATE && !sim.flight.crashed; i++) {
      sim.step(idle({ throttle }));
      if (!liftOff && sim.flight.airborneTime > 0.3) liftOff = sim.flight.airspeed * KNOTS;
    }
    expect(sim.flight.crashReason).toBe('');
    expect(liftOff, `lift-off at ${liftOff} knots`).toBeGreaterThan(145);
    expect(liftOff, `lift-off at ${liftOff} knots`).toBeLessThan(195);
    expect(sim.flight.position.y).toBeGreaterThan(20);
  });

  it.each([0, 1])('takes off, flies a circuit, lands and stops on runway %i', (which) => {
    const runway = HOME_BASE.runways[which]!;
    const { runway: start } = HOME_BASE.starts;
    const sim = new Simulation(spec, { ...start, position: { ...start.position, x: middleOf(runway).x, z: runway.maxZ - 60 } }, HOME_BASE);
    const pilot = new CircuitPilot(sim, Math.max(1, (stallSpeed * 1.3) / 82), runway);
    for (let i = 0; i < 480 * STEP_RATE && !sim.flight.crashed; i++) {
      const input = pilot.next();
      sim.step(pilot.phase === 'stop' && sim.flight.airspeed < 0.1 ? idle() : input);
    }
    const f = sim.flight;
    expect(f.crashReason).toBe('');
    expect(pilot.phase).toBe('stop');
    expect(f.airspeed).toBeLessThan(0.05);
    expect(inside(runway, f.position.x, f.position.z)).toBe(true);
    expect(f.touchdown!.sinkRate).toBeLessThan(spec.gear.maxSinkRate * 0.65);
  });
});

describe('the jets differ', () => {
  const jet = (id: string) => AIRCRAFT.find((a) => a.id === id)!;
  it('each in its own way', () => {
    const [hornet, rafale, tejas, sukhoi] = ['fa-18e', 'rafale', 'tejas', 'su-30mki'].map(jet) as [typeof AIRCRAFT[0], typeof AIRCRAFT[0], typeof AIRCRAFT[0], typeof AIRCRAFT[0]];
    expect(topMach(sukhoi, 12192)).toBeGreaterThan(topMach(hornet, 12192) + 0.1);
    expect(instantaneousTurn(rafale, 0).rate).toBeGreaterThan(instantaneousTurn(hornet, 0).rate + 2);
    expect(sustainedTurn(rafale, 0).rate).toBeGreaterThan(sustainedTurn(tejas, 0).rate);
    expect(rafale.handling.maxRollRate).toBeGreaterThan(sukhoi.handling.maxRollRate);
  });
});
