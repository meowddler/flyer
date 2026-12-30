import { describe, expect, it } from 'vitest';
import { HOME_BASE } from '../src/data/airfields';
import { inBuilding, inside, isPaved } from '../src/sim/airfield';
import { createFlightState, type FlightInputs, groundEffect, type Spawn } from '../src/sim/flight';
import { parkedHeight, steerAngle } from '../src/sim/gear';
import { DEG, rotate, setFromHeadingPitchRoll, vec3 } from '../src/sim/math';
import { Simulation, STEP_RATE } from '../src/sim/simulation';
import { KESTREL } from './kestrel';
import { CircuitPilot, idle } from './pilot';

const spec = KESTREL;
const FEET = 3.28084;
const KNOTS = 1.943844;
const onRunway = (): Simulation => new Simulation(spec, HOME_BASE.starts.runway, HOME_BASE);
const near = (ours: number, real: number, percent: number): void =>
  expect(Math.abs(ours / real - 1) * 100, `${ours} against ${real}`).toBeLessThanOrEqual(percent);

function run(sim: Simulation, seconds: number, input: FlightInputs | (() => FlightInputs), each?: () => void): Simulation {
  for (let i = 0; i < Math.round(seconds * STEP_RATE) && !sim.flight.crashed; i++) {
    sim.step(typeof input === 'function' ? input() : input);
    each?.();
  }
  return sim;
}

/** Wheels down just above the ground, about to touch. */
function arriving(over: { sink?: number; pitch?: number; bank?: number; speed?: number; x?: number; gear?: number } = {}): Simulation {
  const { sink = 1.5, pitch = 10, bank = 0, speed = 77, x = 0, gear = 1 } = over;
  const spawn: Spawn = { position: vec3(x, parkedHeight(spec) + 0.9, -300), heading: 0, airspeed: speed, throttle: 0 };
  const sim = new Simulation(spec, spawn, HOME_BASE);
  const f = sim.flight;
  f.gear = f.flaps = gear;
  f.airborneTime = 10;
  f.velocity.y = -sink;
  setFromHeadingPitchRoll(f.orientation, 0, pitch * DEG, bank * DEG);
  return sim;
}

describe('parked', () => {
  it('stays still for a minute', () => {
    const sim = run(onRunway(), 2, idle());
    const { x, y, z } = sim.flight.position;
    run(sim, 60, idle());
    const p = sim.flight.position;
    expect(Math.hypot(p.x - x, p.y - y, p.z - z)).toBeLessThan(0.005);
    expect(sim.flight.g).toBeCloseTo(1, 2);
    expect(sim.flight.onGround).toBe(true);
    expect(sim.flight.stalled).toBe(false);
  });

  it('ignores the stick and cannot fold its wheels', () => {
    const sim = run(onRunway(), 5, idle({ pitch: 1, roll: 1, gear: false }));
    expect(sim.flight.crashed).toBe(false);
    expect(sim.flight.gear).toBe(1);
    expect(rotate(vec3(), sim.flight.orientation, vec3(0, 1, 0)).y).toBeGreaterThan(0.999);
  });

  it('stands on the paved runway', () => {
    const { x, z } = HOME_BASE.starts.runway.position;
    expect(inside(HOME_BASE.runways[0], x, z)).toBe(true);
    expect(isPaved(HOME_BASE, 300, 300)).toBe(false);
  });
});

describe('take-off', () => {
  const takeOff = (throttle: number): Simulation => {
    const sim = onRunway();
    const flying = (): boolean => sim.flight.airborneTime > 0.5;
    run(sim, 40, () => idle({ throttle, pitch: sim.flight.airspeed > 65 && !flying() ? 1 : 0 }), () => {
      if (flying() && !lift) lift = { roll: (sim.spawn.position.z - sim.flight.position.z) * FEET, knots: sim.flight.airspeed * KNOTS };
    });
    return sim;
  };
  let lift: { roll: number; knots: number } | null = null;

  it('leaves the ground in about the quoted distance with afterburner', () => {
    lift = null;
    const sim = takeOff(1);
    expect(sim.flight.crashed).toBe(false);
    // 1,750 ft quoted by aerospaceweb.org for an F-16A carrying 4,000 lb. It had about 12% less thrust, so ours should be shorter.
    near(lift!.roll, 1750, 25);
    expect(lift!.roll).toBeLessThan(1750);
    expect(lift!.knots).toBeGreaterThan(140);
    expect(lift!.knots).toBeLessThan(185);
  });

  it('needs more runway without afterburner, but fits', () => {
    lift = null;
    takeOff(0.9);
    expect(lift!.roll).toBeGreaterThan(1750);
    expect(lift!.roll).toBeLessThan(4000);
  });

  it('needs the pilot to raise the nose', () => {
    const sim = run(onRunway(), 11, idle({ throttle: 1 }));
    expect(sim.flight.airspeed).toBeGreaterThan(70);
    expect(sim.flight.onGround).toBe(true);
  });

  it('full back stick never strikes the tail', () => {
    for (const from of [0, 60, 75, 90]) {
      const sim = onRunway();
      run(sim, 20, () => idle({ throttle: 1, pitch: sim.flight.airspeed >= from ? 1 : 0 }));
      expect(sim.flight.crashReason, `pulled from ${from} m/s`).toBe('');
    }
  });
});

describe('steering', () => {
  const heading = (sim: Simulation): number => {
    const n = rotate(vec3(), sim.flight.orientation, vec3(0, 0, -1));
    return Math.atan2(n.x, -n.z);
  };

  it('turns tightly at taxi speed and gently when fast', () => {
    expect(steerAngle(spec, 1, 2) / DEG).toBeGreaterThan(25);
    expect(steerAngle(spec, 1, 70) / DEG).toBeLessThan(0.5);
    const sim = onRunway();
    run(sim, 8, () => idle({ throttle: sim.flight.airspeed < 6 ? 0.25 : 0.03, yaw: sim.flight.time > 3 ? 1 : 0 }));
    expect(heading(sim)).toBeGreaterThan(0.5);
  });

  it.each([10, 30, 60, 80])('settles after a kick of rudder at %i m/s', (speed) => {
    const sim = arriving({ speed, sink: 0.5, pitch: speed > 65 ? 3 : 0 });
    run(sim, 2, idle({ throttle: 0.3 }));
    let slip = 0;
    run(sim, 0.7, idle({ throttle: 0.3, yaw: 1 }));
    run(sim, 3, idle({ throttle: 0.3 }), () => { slip = Math.abs(sim.flight.beta); });
    expect(sim.flight.crashReason).toBe('');
    expect(slip / DEG).toBeLessThan(1);
    expect(Math.abs(sim.flight.rates.y)).toBeLessThan(0.02);
  });

  it('full rudder and brakes cannot tip it over', () => {
    for (const speed of [15, 40, 65]) {
      const sim = arriving({ speed, sink: 0.5, pitch: 0 });
      run(sim, 6, idle({ yaw: 1, speedBrake: true }));
      expect(sim.flight.crashReason, `${speed} m/s`).toBe('');
    }
  });
});

describe('landing', () => {
  it('rolls to a stop in about the quoted distance on the brakes', () => {
    const sim = arriving();
    run(sim, 60, () => idle({ speedBrake: sim.flight.onGround }));
    expect(sim.flight.airspeed).toBeLessThan(0.05);
    // 2,650 ft quoted by aerospaceweb.org for an F-16A carrying 4,000 lb. How it was measured is not stated.
    near((-300 - sim.flight.position.z) * FEET, 2650, 20);
    const rolling = run(arriving(), 20, idle());
    expect(rolling.flight.airspeed).toBeGreaterThan(30);
  });

  it('lowers the nose by itself, unless the stick is held back', () => {
    expect(run(arriving(), 5, idle()).flight.wheels[0]!.compression).toBeGreaterThan(0);
    const held = run(arriving(), 5, idle({ pitch: 1 }));
    expect(held.flight.wheels[0]!.compression).toBe(0);
    expect(held.flight.crashReason).toBe('');
  });

  it('reports the touchdown once, not on every bounce', () => {
    const sim = arriving({ sink: 3 });
    const times = new Set<number>();
    run(sim, 6, idle(), () => { if (sim.flight.touchdown) times.add(sim.flight.touchdown.time); });
    expect(times.size).toBe(1);
    expect(sim.flight.touchdown!.sinkRate).toBeGreaterThan(1.5);
    expect(sim.flight.touchdown!.sinkRate).toBeLessThan(5);
  });

  it.each([[3, 8, 0], [5, 9, 0], [2, 10, 8], [2, 2, 0], [2, 9, -12]])('survives sinking %f m/s with %f degrees of pitch and %f of bank', (sink, pitch, bank) => {
    const sim = run(arriving({ sink, pitch, bank }), 8, idle({ speedBrake: true }));
    expect(sim.flight.crashReason).toBe('');
    expect(sim.flight.onGround).toBe(true);
  });

  it.each([
    ['LANDED TOO HARD', { sink: 8, speed: 60, pitch: 0 }],
    ['HIT THE GROUND', { gear: 0, pitch: 3 }],
    ['TAIL STRIKE', { pitch: 21, sink: 3 }],
    ['WINGTIP STRIKE', { bank: 40, sink: 3 }],
  ])('crashes: %s', (reason, over) => {
    const sim = arriving(over);
    run(sim, 3, idle({ gear: over !== undefined && !('gear' in over) }));
    expect(sim.flight.crashReason).toBe(reason);
  });

  it('grass is survivable and slows the jet more', () => {
    const [paved, grass] = [0, 80].map((x) => run(arriving({ x }), 14, idle()));
    expect(grass!.flight.crashReason).toBe('');
    expect(grass!.flight.airspeed).toBeLessThan(paved!.flight.airspeed - 5);
  });
});

describe('gear, flaps and ground effect', () => {
  const cruise = (airspeed: number): Simulation =>
    new Simulation(spec, { position: vec3(0, 1000, 0), heading: 0, airspeed, throttle: 0.5 });

  it('takes the stated time to lower, and slows the jet', () => {
    const down = run(cruise(130), spec.gear.travelTime / 2, idle({ throttle: 0.5 }));
    expect(down.flight.gear).toBeCloseTo(0.5, 1);
    run(down, 6, idle({ throttle: 0.5 }));
    const up = run(cruise(130), 8, idle({ throttle: 0.5, gear: false }));
    expect(down.flight.gear).toBe(1);
    expect(down.flight.airspeed).toBeLessThan(up.flight.airspeed - 5);
  });

  it('lowering at high speed gives no lurch', () => {
    // Without the speed limit, which would keep the gear in.
    const sim = new Simulation({ ...spec, gear: { ...spec.gear, maxSpeed: 1000 } }, { position: vec3(0, 1000, 0), heading: 0, airspeed: 260, throttle: 0.5 });
    let [low, high] = [9, -9];
    run(sim, 6, idle({ throttle: 0.7 }), () => { low = Math.min(low, sim.flight.g); high = Math.max(high, sim.flight.g); });
    expect(high).toBeLessThan(1.5);
    expect(low).toBeGreaterThan(0.6);
    expect(sim.flight.flaps).toBe(0);
  });

  it('stays in above its speed limit, by the airspeed that the pilot sees', () => {
    const limit = spec.gear.maxSpeed;
    const after = (airspeed: number, height: number, gear = 0): number => {
      const sim = new Simulation(spec, { position: vec3(0, height, 0), heading: 0, airspeed, throttle: 0.5 });
      sim.flight.gear = gear;
      return run(sim, 0.5, idle({ throttle: 0.5 })).flight.gear;
    };
    expect(after(limit + 15, 100)).toBe(0);
    expect(after(limit - 5, 100)).toBeGreaterThan(0.1);
    // High up, the true speed is far above the indicated one.
    expect(after(limit + 40, 8000)).toBeGreaterThan(0.1);
    // Already out: it comes up.
    expect(after(limit + 30, 100, 1)).toBeLessThan(0.9);
  });

  it('changes nothing high up, and cuts induced drag near the ground', () => {
    expect(groundEffect(100, 10)).toBeGreaterThan(0.999);
    expect(groundEffect(1, 10)).toBeLessThan(0.8);
  });

  it('the wheels start up in the air and down on the runway', () => {
    expect(createFlightState(spec, HOME_BASE.starts.air).gear).toBe(0);
    expect(createFlightState(spec, HOME_BASE.starts.runway).gear).toBe(1);
  });
});

describe('automatic lift-off', () => {
  const roll = (over: Partial<FlightInputs>, seconds = 30): { sim: Simulation; liftOff: number; sank: boolean; peakG: number } => {
    const sim = onRunway();
    const f = sim.flight;
    let liftOff = 0;
    let sank = false;
    let peakG = 0;
    run(sim, seconds, () => {
      if (!liftOff && f.airborneTime > 0.3) liftOff = f.airspeed * KNOTS;
      if (liftOff) {
        sank ||= f.velocity.y < 0;
        peakG = Math.max(peakG, f.g);
      }
      return idle(over);
    });
    return { sim, liftOff, sank, peakG };
  };

  it.each([0.7, 0.85, 1])('flies itself off at throttle %f, smoothly and without a tail strike', (throttle) => {
    const { sim, liftOff, sank, peakG } = roll({ throttle }, 36);
    expect(sim.flight.crashReason).toBe('');
    expect(liftOff).toBeGreaterThan(170);
    expect(liftOff).toBeLessThan(190);
    expect(sank).toBe(false);
    expect(peakG).toBeLessThan(1.3);
    expect(sim.flight.position.y).toBeGreaterThan(20);
  });

  it('leaves the ground sooner with a pull, and not at all while the stick is held forward', () => {
    expect(roll({ throttle: 1, pitch: 1 }).liftOff).toBeLessThan(roll({ throttle: 1 }).liftOff);
    // 18 s stops short of the end of the runway.
    const held = roll({ throttle: 1, pitch: -1 }, 18);
    expect(held.liftOff).toBe(0);
    expect(held.sim.flight.airspeed * KNOTS).toBeGreaterThan(220);
  });

  it('never acts with the throttle low, so a landed jet stays down', () => {
    const sim = onRunway();
    sim.flight.velocity.z = -95;
    sim.flight.airspeed = 95;
    let highest = 0;
    run(sim, 10, () => {
      highest = Math.max(highest, sim.flight.position.y);
      return idle({ throttle: 0.4 });
    });
    expect(highest).toBeLessThan(parkedHeight(spec) + 0.3);
  });
});

describe('a whole flight', () => {
  const circuit = (): { sim: Simulation; phases: string[] } => {
    const sim = onRunway();
    const pilot = new CircuitPilot(sim);
    const phases: string[] = [];
    run(sim, 480, () => {
      const input = pilot.next();
      if (phases.at(-1) !== pilot.phase) phases.push(pilot.phase);
      return pilot.phase === 'stop' && sim.flight.airspeed < 0.1 ? idle() : input;
    });
    return { sim, phases };
  };

  it('takes off, flies a circuit, lands and stops on the runway, the same way every time', () => {
    const { sim, phases } = circuit();
    const f = sim.flight;
    expect(f.crashReason).toBe('');
    expect(phases).toEqual(['roll', 'climb', 'downwind', 'final', 'flare', 'stop']);
    expect(f.airspeed).toBeLessThan(0.05);
    expect(inside(HOME_BASE.runways[0], f.position.x, f.position.z)).toBe(true);
    expect(f.touchdown!.sinkRate).toBeLessThan(3);
    expect(f.touchdown!.airspeed * KNOTS).toBeGreaterThan(135);
    expect(f.touchdown!.airspeed * KNOTS).toBeLessThan(165);
    expect(JSON.stringify(circuit().sim.flight)).toBe(JSON.stringify(f));
  });
});

describe('the buildings', () => {
  const level = (x: number, y: number, z: number, heading = Math.PI / 2): Simulation =>
    new Simulation(spec, { position: vec3(x, y, z), heading, airspeed: 200, throttle: 0.8 }, HOME_BASE);

  it('are solid, from the hangars to the top of the tower', () => {
    for (const { x, z, depth, height, facing, kind } of HOME_BASE.buildings) {
      // Pipes and low banks: a jet in the air passes over them.
      if (height < 2.5) continue;
      const front = (facing * Math.PI) / 180;
      const out = depth / 2 + 16;
      const from = (y: number): Simulation => level(x + Math.sin(front) * out, y, z - Math.cos(front) * out, front + Math.PI);
      const { flight } = run(from(Math.max(2.5, height * 0.6)), 0.5, idle({ gear: false, throttle: 0.8 }));
      expect(flight.crashReason, `${kind} ${x} ${z}`).toBe('HIT A BUILDING');
      expect(Math.hypot(flight.position.x - x, flight.position.z - z), `${kind} ${x} ${z}`).toBeLessThan(depth / 2 + 18);
      expect(run(from(height + 40), 0.4, idle({ gear: false, throttle: 0.8 })).flight.crashed, kind).toBe(false);
    }
  });

  it('leave the runway, the taxiways and the gaps between hangars free', () => {
    for (const { minX, maxX, minZ, maxZ } of HOME_BASE.runways) {
      for (let x = minX - 30; x <= maxX + 30; x += 10) for (let z = minZ; z <= maxZ; z += 10) expect(inBuilding(HOME_BASE, x, 2, z)).toBe(false);
    }
    // The widest jet needs 7.4 m each side of the yellow line. The way into a shelter ends at its door.
    for (const { name, points } of HOME_BASE.taxiways) points.slice(1).forEach((b, i) => {
      const a = points[i]!;
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let d = 0; d <= long - (name ? 0 : 10); d += 4) for (const side of [-9, 0, 9]) {
        const [u, v] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
        expect(inBuilding(HOME_BASE, a[0] + u * d - v * side, 2, a[1] + v * d + u * side), `${name} ${a} ${b}`).toBe(false);
      }
    });
    expect(run(level(215, 8, -1325), 1, idle({ gear: false, throttle: 0.8 })).flight.crashReason).not.toBe('HIT A BUILDING');
  });
});
