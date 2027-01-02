import { describe, expect, it } from 'vitest';
import { BarrelSpin } from '../src/audio/barrels';
import { alarmOf, barrelsAt, deafness, type Ear, flybyPitch, gunAt, lateness, loudnessAt, missileAt, mixOf, outrun, strikeLoudness, WARNING_ONCE, WarningTune } from '../src/audio/mix';
import { ENGINES, engineOf } from '../src/audio/engines';
import { AIRCRAFT } from '../src/data/aircraft';
import { groundWarning } from '../src/hud/hud';
import { defaultBindings, readBindings } from '../src/input/bindings';
import type { Warning } from '../src/sim/combat';
import { quat, vec3 } from '../src/sim/math';
import { Ace } from '../src/sim/ace';
import { aimPoint, Combat } from '../src/sim/combat';
import { Simulation, STEP } from '../src/sim/simulation';
import { createMissile, parseMissile, stepMissile } from '../src/sim/missile';
import missileFile from '../src/data/weapons/missile.json';

const jet = { power: 0.5, afterburner: 0, airspeed: 200, speedBrake: 0, onGround: false, gear: 0, crashed: false };

describe('the sound mix', () => {
  it('follows the engine, the speed and the wheels', () => {
    const [idle, full] = [mixOf({ ...jet, power: 0 }, 0), mixOf({ ...jet, power: 1, afterburner: 1 }, 0)];
    expect(full.engine).toBeGreaterThan(idle.engine * 2);
    expect(full.enginePitch).toBeGreaterThan(idle.enginePitch * 1.3);
    expect([idle.burner, full.burner]).toEqual([0, 1]);
    expect(mixOf({ ...jet, airspeed: 300 }, 0).wind).toBeGreaterThan(mixOf({ ...jet, airspeed: 100 }, 0).wind * 4);
    expect(mixOf(jet, 0).rolling).toBe(0);
    expect(mixOf({ ...jet, onGround: true, airspeed: 60 }, 0).rolling).toBeGreaterThan(0.5);
    expect([0, 0.5, 1].map((gear) => mixOf({ ...jet, gear }, 0).gear)).toEqual([0, 1, 0]);
    expect(mixOf({ ...jet, speedBrake: 1 }, 0).buffet).toBeGreaterThan(0.2);
    const { engine, wind, burner } = mixOf({ ...jet, crashed: true }, 1);
    expect([engine, wind, burner]).toEqual([0, 0, 0]);
  });

  it('rattles as soon as the jet shakes, more the harder it does, and not from the speed brake', () => {
    const [calm, some, most] = [0, 0.3, 1].map((shaking) => mixOf({ ...jet, speedBrake: 1 }, shaking));
    expect(calm!.rattle).toBe(0);
    expect(some!.rattle).toBeGreaterThan(0.4);
    expect(most!.rattle).toBe(1);
    expect(most!.rattlePitch).toBeGreaterThan(some!.rattlePitch);
    expect(mixOf({ ...jet, crashed: true }, 1).rattle).toBe(0);
  });

  it('cannot be heard from ahead of a jet that is as fast as sound, only from inside the cone behind it', () => {
    const from = (mach: number, x: number, z: number): number => outrun({ position: vec3(0, 500, 0), velocity: vec3(0, 0, -340 * mach), mach }, vec3(x, 500, z));
    // Ahead is -z. It fades on the way to Mach 1, without a jump.
    const ahead = [0, 0.3, 0.6, 0.8, 0.9, 0.97, 0.999].map((mach) => from(mach, 0, -25));
    for (let i = 1; i < ahead.length; i++) expect(ahead[i]).toBeLessThanOrEqual(ahead[i - 1]!);
    expect(ahead[1]).toBeGreaterThan(0.9);
    expect(ahead[4]).toBeLessThan(0.5);
    expect(ahead[6]).toBeLessThan(0.02);
    for (const mach of [1, 1.05, 1.5, 2]) expect([from(mach, 0, -25), from(mach, 25, 0)], `Mach ${mach}`).toEqual([0, 0]);
    // From straight behind it is as loud as ever, right through Mach 1.
    for (const mach of [0.5, 0.9, 0.9999, 1, 1.0001, 1.2, 2]) expect(from(mach, 0, 25), `Mach ${mach}`).toBeCloseTo(1, 5);
    // The cone narrows with speed: its half angle is the arcsine of 1 / Mach, 30 degrees at Mach 2.
    const at = (degrees: number): number => from(2, 25 * Math.sin((degrees * Math.PI) / 180), 25 * Math.cos((degrees * Math.PI) / 180));
    expect([at(29) > 0.5, at(31)]).toEqual([true, 0]);
  });

  it('fades with distance, and comes a little late', () => {
    expect(loudnessAt(0)).toBe(1);
    expect(loudnessAt(500)).toBeLessThan(0.2);
    expect(loudnessAt(500)).toBeGreaterThan(loudnessAt(1000));
    expect(lateness(170)).toBeCloseTo(0.5);
    expect(lateness(5000)).toBeLessThan(1);
  });

  it('lets a hit on the enemy be heard close by, and never loses one far away', () => {
    expect(strikeLoudness(60)).toBeGreaterThan(0.9);
    expect(strikeLoudness(400)).toBeLessThan(0.6);
    expect(strikeLoudness(3000)).toBe(0.4);
  });

  it('sounds the most urgent alarm only', () => {
    expect(alarmOf({ ground: 'PULL UP', stalled: true })).toBe('pull up');
    expect(alarmOf({ ground: 'GEAR UP', stalled: true })).toBe('stall');
    expect(alarmOf({ ground: 'GEAR UP', stalled: false })).toBe('gear');
    expect(alarmOf({ ground: null, stalled: false })).toBeNull();
  });

  it('warns of the ground in a dive, not on a landing', () => {
    const about = { parkedHeight: 2, maxSinkRate: 6, gearDown: false };
    const diving = { ...jet, position: vec3(0, 300, 0), velocity: vec3(0, -100, -170) };
    expect(groundWarning(diving, about)).toBe('PULL UP');
    expect(groundWarning({ ...diving, velocity: vec3(0, 0, -200) }, about)).toBeNull();
    expect(groundWarning({ ...diving, gear: 1, airspeed: 75, position: vec3(0, 10, 0), velocity: vec3(0, -4, -75) }, { ...about, gearDown: true })).toBeNull();
    expect(groundWarning({ ...diving, airspeed: 90, position: vec3(0, 200, 0), velocity: vec3(0, -4, -90) }, about)).toBe('GEAR UP');
  });
});

it('a new action takes a spare key when a player already uses its own, and keeps the rest', () => {
  const { sound: _, ...old } = { ...defaultBindings(), gear: ['KeyN'], mouse: ['KeyG'] };
  const now = readBindings(old);
  expect(now.gear).toEqual(['KeyN']);
  expect(now.sound).toEqual(['KeyJ']);
});

describe('the engines', () => {
  it('give every jet a voice of its own, deeper for bigger engines', () => {
    const voices = AIRCRAFT.map(({ id }) => ENGINES[id]);
    expect(voices.every(Boolean)).toBe(true);
    expect(new Set(voices.map((v) => JSON.stringify(v))).size).toBe(AIRCRAFT.length);
    const order = ['tejas', 'rafale', 'fa-18e', 'su-30mki'].map(engineOf);
    for (const [i, bigger] of order.slice(1).entries()) {
      expect(bigger.bass).toBeGreaterThan(order[i]!.bass);
      expect(bigger.pitch).toBeLessThan(order[i]!.pitch);
      expect(bigger.burnerPitch).toBeLessThan(order[i]!.burnerPitch);
    }
    expect(engineOf('a jet from later')).toBeDefined();
  });
});

describe('the missile warning', () => {
  /** Which parts play, and for how long, s. */
  const play = (story: readonly (readonly [Warning, number])[]): [string, number][] => {
    const tune = new WarningTune();
    const parts: [string, number][] = [];
    let now = 100;
    for (const [warning, seconds] of story) {
      for (let i = 0; i < seconds * 60; i++) {
        const part = tune.update(warning, now += 1 / 60) ?? 'quiet';
        if (parts.at(-1)?.[0] === part) parts.at(-1)![1] += 1 / 60;
        else parts.push([part, 1 / 60]);
      }
    }
    return parts;
  };
  const names = (story: readonly (readonly [Warning, number])[]): string[] => play(story).map(([part]) => part);

  it('warns slowly while the enemy locks on, fast once locked on until the missile is gone, and then says it is over', () => {
    expect(names([[null, 1], ['locking', 3], ['locked', 1], ['missile', 5], [null, 3]])).toEqual(['quiet', 'slow', 'fast', 'over', 'quiet']);
    expect(names([['locked', 1], ['missile', 5], ['locking', 4]])).toEqual(['fast', 'slow']);
    const over = play([['missile', 1], [null, 6]]).find(([part]) => part === 'over')!;
    expect(over[1]).toBeCloseTo(WARNING_ONCE.over, 1);
  });

  it('does not stutter when the enemy loses sight for a moment', () => {
    expect(names([['locking', 3], [null, 0.3], ['locking', 1], ['locked', 1], ['locking', 0.3], ['locked', 1]])).toEqual(['slow', 'fast']);
    // A hard turn, in which it finds and loses the player over and over: one steady alarm.
    expect(names(Array.from({ length: 12 }, () => [['locking', 0.6], [null, 1.5]] as const).flat())).toEqual(['slow']);
    expect(names([['locking', 0.2], [null, 6]])).toEqual(['slow', 'quiet']);
  });
});

describe('a missile being fired', () => {
  const spec = parseMissile(missileFile);
  /** What the pilot hears each tenth of a second of a missile that leaves the right wing, flying north at 250 m/s. */
  const flight = (): ReturnType<typeof missileAt>[] => {
    const missile = Object.assign(createMissile(), { live: true, position: vec3(4, 1000, 0), velocity: vec3(0, 0, -250) });
    const ear: Ear = { position: vec3(0, 1000, 0), facing: quat() };
    return Array.from({ length: 30 }, () => {
      const heard = missileAt(missile, ear, true);
      for (let i = 0; i < 12; i++) {
        stepMissile(missile, { position: vec3(0, 1000, -9000), velocity: vec3() }, spec, 1 / 120);
        ear.position.z -= 250 / 120;
      }
      return heard;
    });
  };

  it('is loudest at once, then goes away ahead: quieter and duller', () => {
    const heard = flight();
    expect(heard[0]!.loud).toBeGreaterThan(0.95);
    for (let i = 1; i < heard.length; i++) expect(heard[i]!.loud).toBeLessThan(heard[i - 1]!.loud);
    expect(heard[29]!.tone).toBeLessThan(heard[0]!.tone / 2);
  });

  it('comes from the wing it left, then from straight ahead', () => {
    const heard = flight();
    expect(heard[0]!.side).toBeGreaterThan(0.6);
    expect(heard[20]!.side).toBeLessThan(0.05);
  });

  it('is duller behind a pilot who looks back, and on the right of one who looks left', () => {
    const missile = { position: vec3(0, 0, -100), velocity: vec3(0, 0, -300) };
    const way = (yaw: number) => missileAt(missile, { position: vec3(), facing: quat(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)) }, true);
    expect(way(Math.PI).tone).toBeLessThan(way(0).tone * 0.7);
    expect(way(Math.PI / 2).side).toBeGreaterThan(0.6);
    expect(way(-Math.PI / 2).side).toBeLessThan(-0.6);
  });

  it('sinks in pitch as it races away, and never by more than a third', () => {
    expect(flybyPitch(0)).toBe(1);
    expect(flybyPitch(200)).toBeLessThan(0.85);
    expect(flybyPitch(-200)).toBeGreaterThan(1.1);
    for (const speed of [-5000, -340, 340, 5000]) {
      expect(flybyPitch(speed)).toBeGreaterThan(0.7);
      expect(flybyPitch(speed)).toBeLessThan(1.3);
    }
  });

  it('deafens the pilot only for a moment', () => {
    expect([deafness(-1), deafness(0)]).toEqual([0, 1]);
    expect(deafness(0.3)).toBeGreaterThan(0.8);
    expect(deafness(2)).toBeLessThan(0.01);
    expect(deafness(Infinity)).toBe(0);
  });

  it('never gives the speakers a number they cannot play, in real fights with missiles from both sides', () => {
    let [heard, shots] = [0, 0];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const player = new Simulation(AIRCRAFT[seed % AIRCRAFT.length]!, { position: vec3(0, 2500, 0), heading: 0.4, airspeed: 220, throttle: 0.8 }, null);
      const combat = new Combat(player, AIRCRAFT[(seed + 1) % AIRCRAFT.length]!, 'hard', spec, seed);
      const pilot = new Ace('hard', player.spec, aimPoint);
      const flying = new Set<unknown>();
      for (let i = 0; i < 90 / STEP; i++) {
        player.step(pilot.next(player.flight, combat.enemy.flight, STEP, null, null, player.body.load));
        combat.step(pilot.firing, false, combat.lock.locked && i % 240 < 5);
        for (const missile of [...combat.mine.missiles, ...combat.theirs.missiles]) {
          if (!missile.live) {
            flying.delete(missile);
            continue;
          }
          if (!flying.has(missile)) shots++;
          flying.add(missile);
          const { position, orientation } = player.flight;
          for (const riding of [true, false]) {
            const { loud, tone, side } = missileAt(missile, { position, facing: orientation }, riding);
            heard++;
            if (![loud, tone, side].every(Number.isFinite) || loud < 0 || loud > 1) throw new Error(JSON.stringify({ seed, i, loud, tone, side, missile }));
          }
        }
      }
    }
    expect(shots).toBeGreaterThan(8);
    expect(heard).toBeGreaterThan(5000);
  }, 30000);
});

describe('the rotary gun', () => {
  const run = (spin: BarrelSpin, firing: boolean, seconds: number, dt = 1 / 60): number[] => {
    const speeds: number[] = [];
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      spin.update(firing, dt);
      speeds.push(spin.speed);
    }
    return speeds;
  };

  it('gathers speed, holds it, and runs down slowly, never in a jump', () => {
    const spin = new BarrelSpin();
    const up = run(spin, true, 1);
    expect(up[0]).toBeLessThan(0.1);
    expect(up[15]).toBeGreaterThan(0.5);
    expect(up.slice(30).every((v) => v === 1)).toBe(true);
    const down = run(spin, false, 3);
    expect(down[0]).toBeGreaterThan(0.95);
    expect(down[60]).toBeGreaterThan(0.1);
    expect(down.every((v, i) => i === 0 || v <= down[i - 1]!)).toBe(true);
    expect(down.at(-1)).toBe(0);
  });

  it('sounds with the barrels: silent when they stand, higher as they turn faster, and behind the rounds', () => {
    expect(barrelsAt(0, false).loud).toBe(0);
    expect(barrelsAt(1, false).pitch).toBe(1);
    expect(barrelsAt(0.5, false).pitch).toBeLessThan(barrelsAt(0.8, false).pitch);
    expect(barrelsAt(1, true).loud).toBeLessThan(barrelsAt(1, false).loud);
  });

  it('is full from the seat, and fades, dulls and moves aside with the camera', () => {
    const ear = (z: number, yaw = 0): Ear => ({ position: vec3(0, 0, z), facing: quat(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)) });
    const gun = { position: vec3(), velocity: vec3(0, 0, -10) };
    const [near, mid, far] = [2, 150, 900].map((z) => gunAt(gun, ear(z), true)) as [ReturnType<typeof gunAt>, ReturnType<typeof gunAt>, ReturnType<typeof gunAt>];
    expect(near.loud).toBeGreaterThan(0.98);
    expect(near.loud).toBeGreaterThan(mid.loud);
    expect(mid.loud).toBeGreaterThan(3 * far.loud);
    expect(near.tone).toBeGreaterThan(mid.tone);
    expect(mid.tone).toBeGreaterThan(far.tone);
    expect(gunAt(gun, ear(100, 1), true).side).toBeGreaterThan(0.3);
    expect(gunAt(gun, ear(100, -1), true).side).toBeLessThan(-0.3);
  });
});
