import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { MISSILE } from '../src/data/weapons';
import { Combat } from '../src/sim/combat';
import type { FlightInputs, FlightState } from '../src/sim/flight';
import { defaultBindings, readBindings } from '../src/input/bindings';
import { addScaled, clamp, copyVec, DEG, length, rotate, rotateInverse, setFromHeadingPitchRoll, type Vec3, vec3 } from '../src/sim/math';
import { createMissile, homingPull, parseMissile, stationOf, stepMissile } from '../src/sim/missile';
import { Simulation, STEP } from '../src/sim/simulation';
import { idle } from './pilot';

const apart = (a: Vec3, b: Vec3): number => length(addScaled(copyVec(vec3(), a), b, -1));
const shot = (velocity: Vec3) => Object.assign(createMissile(), { live: true, homing: true, position: vec3(0, 2000, 0), velocity });

describe('homing', () => {
  it('turns three times as fast as the line to the target', () => {
    const own = { position: vec3(), velocity: vec3(0, 0, -500) };
    // Crossing at 100 m/s, 1000 m ahead: the line turns by 0.1 rad/s.
    const pull = homingPull(own, { position: vec3(0, 0, -1000), velocity: vec3(100, 0, -200) }, 3);
    expect(pull.x / 500).toBeCloseTo(0.3);
    expect([pull.y, pull.z].every((v) => Math.abs(v) < 1e-9)).toBe(true);
  });

  it('meets a jet that flies straight or circles', () => {
    for (const [heading, turn] of [[0, 0], [90, 0], [180, 0], [30, 0.1], [-120, -0.1]] as const) {
      const missile = shot(vec3(0, 0, -500));
      const target = { position: vec3(300, 2200, -3000), velocity: vec3() };
      let nearest = Infinity;
      for (let i = 0; i < 15 / STEP; i++) {
        const way = heading * DEG + turn * i * STEP;
        target.velocity = vec3(Math.sin(way) * 200, 0, -Math.cos(way) * 200);
        addScaled(target.position, target.velocity, STEP);
        stepMissile(missile, target, MISSILE, STEP);
        nearest = Math.min(nearest, apart(missile.position, target.position));
      }
      expect(nearest, `${heading} ${turn}`).toBeLessThan(MISSILE.blast);
    }
  });

  it('gives up on a target far off its nose, and flies straight', () => {
    const missile = shot(vec3(0, 0, -500));
    const target = { position: vec3(1000, 2000, -200), velocity: vec3() };
    for (let i = 0; i < 3 / STEP; i++) stepMissile(missile, target, MISSILE, STEP);
    expect(missile.homing).toBe(false);
    expect(missile.position.x).toBe(0);
    expect(missile.position.y).toBeCloseTo(2000, 0);
  });

  it('names every bad number in its file', () => {
    expect(() => parseMissile({ ...MISSILE, drag: -1, gain: 'x' })).toThrow(/gain, drag|drag, gain/);
  });
});

const by = (id: string) => AIRCRAFT.find((a) => a.id === id)!;
const air = idle({ gear: false, throttle: 0.6 });
/** The practice jet `ahead` of the player, flying `heading` degrees off the player's own way. */
const meet = (ahead: number, heading = 0, height = 2000, spec = MISSILE) => {
  const player = new Simulation(by('fa-18e'), { position: vec3(0, height, 0), heading: 0, airspeed: 220, throttle: 0.6 }, null);
  const combat = new Combat(player, by('tejas'), 'practice', spec);
  combat.enemy.spawn = { ...combat.enemy.spawn, position: vec3(0, height, -ahead), heading: heading * DEG, airspeed: 220 };
  combat.enemy.respawn();
  combat.step(false);
  return { player, combat };
};
/** Keep the nose `off` degrees to the side of the enemy. */
const face = (player: Simulation, combat: Combat, off = 0): void => {
  const [p, e] = [player.flight.position, combat.enemy.flight.position];
  setFromHeadingPitchRoll(player.flight.orientation, Math.atan2(e.x - p.x, p.z - e.z) + off * DEG, Math.atan2(e.y - p.y, Math.hypot(e.x - p.x, e.z - p.z)), 0);
};
const fly = (player: Simulation, combat: Combat, seconds: number, off = 0, homing = false): void => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    player.step(air);
    face(player, combat, off);
    combat.step(false, false, homing);
  }
};
const flying = (combat: Combat) => combat.missiles.filter((m) => m.live).length;

describe('the lock', () => {
  it('is quick and easy close behind the jet, slow and hard far away, and impossible beyond 5 km', () => {
    const takes = (ahead: number, off: number): number => {
      const { player, combat } = meet(ahead);
      combat.lock.hold = 0;
      let t = 0;
      // Both fly at one speed, so the distance hardly changes.
      for (; t < 6 && !combat.lock.locked; t += STEP) fly(player, combat, STEP, off);
      return combat.lock.locked ? t : Infinity;
    };
    const times = [600, 1000, 2333, 3500, 4800].map((d) => takes(d, 0));
    expect(times[0]).toBeCloseTo(1, 1);
    expect(times[1]).toBeCloseTo(1, 1);
    expect(times[2]).toBeGreaterThan(1.8);
    expect(times[2]).toBeLessThan(2.2);
    expect(times[3]).toBeGreaterThan(times[2]! + 0.5);
    expect(times[4]).toBeGreaterThan(3.5);
    expect(takes(5400, 0)).toBe(Infinity);
    // A wide look close up, as with real missiles, and a narrow one far away.
    expect(takes(800, 43)).toBeLessThan(1.1);
    expect(takes(800, 48)).toBe(Infinity);
    expect(takes(4500, 26)).toBe(Infinity);
    expect(takes(4500, 18)).toBeLessThan(5);
  });

  it('holds on farther off the nose than it takes hold, and remembers for a moment', () => {
    const { player, combat } = meet(1500);
    fly(player, combat, 2);
    expect(combat.lock.locked).toBe(true);
    fly(player, combat, 1, 55);
    expect(combat.lock.locked).toBe(true);
    // Out of sight it cannot be fired, but what it had is kept for a moment.
    fly(player, combat, 0.3, 90);
    expect(combat.lock.locked).toBe(false);
    expect(combat.lock.progress).toBeLessThan(1);
    fly(player, combat, 2 * STEP);
    expect(combat.lock.locked).toBe(true);
    fly(player, combat, MISSILE.lockMemory + 0.1, 90);
    expect(combat.lock.hold).toBe(0);
  });

  it('works from every side, but from the front only close up', () => {
    const starts = (ahead: number, heading: number): boolean => {
      const { player, combat } = meet(ahead, heading);
      combat.lock.hold = 0;
      fly(player, combat, 0.1);
      return combat.lock.hold > 0;
    };
    for (const heading of [0, 60, -60, 90, -90]) expect(starts(2000, heading), `${heading}`).toBe(true);
    expect(starts(2000, 180)).toBe(false);
    expect(starts(900, 180)).toBe(true);
    expect(starts(4000, 0)).toBe(true);
    expect(starts(4000, 90)).toBe(false);
  });

  it('cannot follow a jet that whips past', () => {
    const { player, combat } = meet(250, 90);
    combat.lock.hold = 0;
    fly(player, combat, 0.1);
    expect(combat.lock.hold).toBe(0);
  });

  it('is true to its word: close up, a missile sent at 40 degrees off the nose hits a jet that turns hard', () => {
    for (const ahead of [400, 700, 1200]) {
      const { player, combat } = meet(ahead);
      fly(player, combat, 1.6, 40);
      expect(combat.lock.locked, `${ahead}`).toBe(true);
      fly(player, combat, STEP, 40, true);
      for (let i = 0; i < 10 / STEP && combat.missiles.some((m) => m.live); i++) fly(player, combat, STEP, 40);
      expect(combat.kills, `${ahead}`).toBe(1);
    }
  });

  it('is needed to launch, and each press sends one', () => {
    const { player, combat } = meet(2500);
    fly(player, combat, 0.5, 0, true);
    fly(player, combat, 2.2);
    expect(flying(combat)).toBe(0);
    expect(combat.sinceRefused).toBeCloseTo(2.7, 1);
    fly(player, combat, 0.5, 0, true);
    expect([flying(combat), combat.missilesLeft]).toEqual([1, MISSILE.count - 1]);
    fly(player, combat, STEP);
    fly(player, combat, STEP, 0, true);
    expect(flying(combat)).toBe(2);
    player.respawn();
    combat.step(false);
    expect([flying(combat), combat.missilesLeft]).toEqual([0, MISSILE.count]);
  });
});

/** Send one from `ahead` metres, and let the enemy break hard this many seconds before it arrives (0: never). */
const duel = (ahead: number, heading: number, late: number) => {
  // The sight is tested on its own. Here it takes any shot, to see how the missile flies.
  const { player, combat } = meet(ahead, heading, 1500, { ...MISSILE, lockRange: 9000, lockRangeFront: 9000, lockSweep: 9999 });
  const inner = combat as unknown as { drone: { next: (f: FlightState, dt: number) => FlightInputs } };
  const routine = inner.drone;
  const missile = combat.missiles[0]!;
  let breaking = false;
  inner.drone = {
    next: (f, dt) => {
      const gap = apart(missile.position, f.position);
      breaking ||= missile.live && gap / apart(missile.velocity, f.velocity) < late;
      if (!breaking) return routine.next(f, dt);
      // Roll onto the side and pull, as a player would.
      const bank = Math.atan2(-rotate(vec3(), f.orientation, vec3(1, 0, 0)).y, rotate(vec3(), f.orientation, vec3(0, 1, 0)).y);
      return idle({ gear: false, throttle: 1, roll: clamp((80 * DEG - bank) * 2, -1, 1), pitch: bank > 45 * DEG ? 1 : 0.1 });
    },
  };
  combat.lock.hold = 1;
  combat.step(false, false, true);
  expect(missile.live).toBe(true);
  const kinds: string[] = [];
  let peak = 0;
  while (missile.live) {
    player.step(air);
    combat.step(false);
    peak = Math.max(peak, length(missile.velocity));
    kinds.push(...combat.events.splice(0).map((e) => e.kind));
  }
  return { hit: combat.kills === 1, kinds, peak, broke: breaking, age: missile.age, slow: length(missile.velocity) };
};

describe('the flight of a missile', () => {
  it('starts at the speed of the jet, peaks near 550 m/s before its motor stops, then slows down', () => {
    for (const speed of [130, 220, 340]) {
      const missile = shot(vec3(0, 0, -speed));
      missile.homing = false;
      const target = { position: vec3(0, 0, 9000), velocity: vec3() };
      const speeds: number[] = [];
      while (stepMissile(missile, target, MISSILE, STEP)) speeds.push(length(missile.velocity));
      const peak = Math.max(...speeds);
      expect(speeds[0]).toBeLessThan(speed + 3);
      expect(peak).toBeGreaterThan(500);
      expect(peak).toBeLessThanOrEqual(550);
      expect(speeds.indexOf(peak) * STEP).toBeLessThan(MISSILE.burn + 0.05);
      expect(speeds.at(-1)!).toBeLessThan(300);
      expect(missile.age).toBeLessThanOrEqual(MISSILE.life + STEP);
    }
  });

  it('is slowed less in thin air, and more by a hard turn', () => {
    const after = (height: number, aside: number): number => {
      const missile = shot(vec3(0, 0, -500));
      Object.assign(missile, { age: MISSILE.burn });
      missile.position.y = height;
      stepMissile(missile, { position: vec3(aside, height, -300), velocity: vec3(aside, 0, 0) }, MISSILE, STEP);
      return length(missile.velocity);
    };
    expect(after(9000, 0)).toBeGreaterThan(after(0, 0));
    expect(after(2000, 100)).toBeLessThan(after(2000, 0) - 0.5);
  });

  it('turns by 30 g at most, and a quarter of that at half speed', () => {
    for (const [speed, most] of [[550, 30], [275, 7.5]] as const) {
      const missile = shot(vec3(0, 0, -speed));
      missile.age = MISSILE.burn;
      stepMissile(missile, { position: vec3(100, 2000, -200), velocity: vec3(300, 0, 0) }, MISSILE, STEP);
      const { x, z } = missile.velocity;
      const pull = (Math.atan2(x, -z) * speed) / STEP / 9.80665;
      expect(pull).toBeLessThan(most * 1.01);
      expect(pull).toBeGreaterThan(most * 0.95);
    }
  });

  it('hits from close up, even when the jet breaks', () => {
    for (const late of [0, 1.5, 3]) {
      const { hit, kinds } = duel(800, 0, late);
      expect(hit, `${late}`).toBe(true);
      expect(kinds).toEqual(['blast', 'down']);
    }
  });

  it('hits from far off when the jet comes on and does not break', () => {
    const { hit, peak, age } = duel(7900, 180, 0);
    expect(hit).toBe(true);
    expect(peak).toBeGreaterThan(530);
    expect(age).toBeGreaterThan(10);
  });

  it('reaches a jet that flies away from it, all the way out to where the sight locks on', () => {
    for (const ahead of [3000, 4000, 4800]) expect(duel(ahead, 0, 0).hit, `${ahead}`).toBe(true);
  });

  it('is beaten by a hard break at the last moment once it has slowed down', () => {
    for (const [ahead, heading, late] of [[2500, 0, 3], [3500, 0, 2], [4500, 0, 1.5], [4800, 0, 2], [7900, 180, 2]] as const) {
      const { hit, broke, kinds } = duel(ahead, heading, late);
      expect([broke, hit], `${ahead} ${late}`).toEqual([true, false]);
      expect(kinds).toEqual([]);
    }
  });

  it('runs out of speed behind a jet that is too far away', () => {
    expect(duel(6000, 0, 0).hit).toBe(false);
  });

  it('never skips past a target between two steps', () => {
    const { combat } = meet(4000);
    const missile = combat.missiles[0]!;
    const { position, velocity } = combat.enemy.flight;
    // One step takes it from well short of the jet to well past it.
    Object.assign(missile, { live: true, homing: true, age: 1, position: vec3(position.x, position.y, position.z + 60), velocity: vec3(0, 0, velocity.z - 15000) });
    combat.step(false);
    expect(combat.kills).toBe(1);
  });

  it('goes the same way every time', () => {
    expect(duel(7900, 180, 2.5)).toEqual(duel(7900, 180, 2.5));
  });
});

describe('the missiles under the wings', () => {
  it('leave from the left and the right in turn, three on each side', () => {
    for (const { id, pylons } of AIRCRAFT) {
      expect(pylons, id).toHaveLength(3);
      const xs = [0, 1, 2, 3, 4, 5].map((n) => stationOf(pylons, n)[0]);
      expect(xs.map(Math.sign), id).toEqual([-1, 1, -1, 1, -1, 1]);
      expect(new Set(xs).size, id).toBe(6);
    }
    const { player, combat } = meet(2500);
    fly(player, combat, 2.5);
    const sides = [0, 1].map(() => {
      fly(player, combat, STEP);
      const before = combat.missiles.filter((m) => m.live);
      fly(player, combat, STEP, 0, true);
      const fresh = combat.missiles.find((m) => m.live && !before.includes(m))!;
      const { position, orientation } = player.flight;
      return Math.sign(rotateInverse(vec3(), orientation, addScaled(copyVec(vec3(), fresh.position), position, -1)).x);
    });
    expect(sides).toEqual([-1, 1]);
  });
});

describe('the missile key', () => {
  /** As saved before the missile moved to the right mouse button. */
  const before = { ...defaultBindings(), missile: ['KeyZ'], look: ['Mouse2'], recentre: ['KeyC'], lookBehind: ['KeyX'], flares: ['Digit1'] };

  it('is the right mouse button, or C, also for players who had saved the old keys', () => {
    expect(defaultBindings().missile).toEqual(['Mouse2', 'KeyC']);
    expect(readBindings(before)).toEqual(defaultBindings());
    const { missile: _, ...older } = before;
    expect(readBindings(older)).toEqual(defaultBindings());
  });

  it('moves looking to Shift and Alt and the flares to X, for players who had saved the keys before that', () => {
    const last = { ...defaultBindings(), look: ['Mouse1', 'KeyZ'], lookBehind: ['KeyX'], flares: ['Digit1'] };
    expect(readBindings(last)).toEqual(defaultBindings());
    const { flares: _, ...older } = last;
    expect(readBindings(older)).toEqual(defaultBindings());
    expect(readBindings({ ...defaultBindings(), lookBehind: ['ControlLeft', 'KeyZ'] })).toEqual(defaultBindings());
    const mine = readBindings({ ...last, lookBehind: ['KeyU'], gear: ['ShiftLeft'] });
    expect(mine).toMatchObject({ lookBehind: ['KeyU', 'AltLeft'], gear: ['ShiftLeft'], flares: ['KeyX'] });
    expect(readBindings(mine)).toEqual(mine);
  });

  it('leaves alone what a player chose', () => {
    const mine = readBindings({ ...before, missile: ['KeyJ'], gear: ['KeyZ'], up: ['KeyI', 'ArrowDown'] });
    expect(mine.missile).toEqual(['KeyJ', 'Mouse2']);
    expect([mine.gear, mine.up]).toEqual([['KeyZ'], ['KeyI', 'ArrowDown']]);
    expect(mine.look).toEqual(['ShiftLeft', 'Mouse1']);
    const codes = Object.values(mine).flat();
    expect(new Set(codes).size).toBe(codes.length);
    // The rockets' key, from longer ago.
    expect(readBindings({ ...before, rocket: ['KeyJ'], missile: ['Digit4'] }).missile[0]).toBe('KeyJ');
    expect(readBindings(mine)).toEqual(mine);
  });
});
