import { describe, expect, it } from 'vitest';
import { alarmOf, lateness, loudnessAt, mixOf, strikeLoudness } from '../src/audio/mix';
import { ENGINES, engineOf } from '../src/audio/engines';
import { AIRCRAFT } from '../src/data/aircraft';
import { groundWarning } from '../src/hud/hud';
import { defaultBindings, readBindings } from '../src/input/bindings';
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
    expect(alarmOf({ ground: 'PULL UP', stalled: true, chased: true })).toBe('pull up');
    expect(alarmOf({ ground: 'GEAR UP', stalled: true, chased: true })).toBe('stall');
    expect(alarmOf({ ground: 'GEAR UP', stalled: false, chased: true })).toBe('gear');
    expect(alarmOf({ ground: null, stalled: false, chased: true })).toBe('behind');
    expect(alarmOf({ ground: null, stalled: false, chased: false })).toBeNull();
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
