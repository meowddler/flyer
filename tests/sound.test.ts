import { describe, expect, it } from 'vitest';
import { alarmOf, lateness, loudnessAt, mixOf, outrun, strikeLoudness, WARNING_ONCE, WarningTune } from '../src/audio/mix';
import { ENGINES, engineOf } from '../src/audio/engines';
import { AIRCRAFT } from '../src/data/aircraft';
import { groundWarning } from '../src/hud/hud';
import { defaultBindings, readBindings } from '../src/input/bindings';
import type { Warning } from '../src/sim/combat';
import { vec3 } from '../src/sim/math';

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
