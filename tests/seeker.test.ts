import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { beepGap } from '../src/audio/mix';
import { MISSILE } from '../src/data/weapons';
import { Seeker } from '../src/hud/seeker';

const from = new Vector3(100, 2000, 50);
const ahead = new Vector3(0, 0, -1);
const enemy = new Vector3(300, 2050, -2400);
const seen = (hold: number, over = {}) => ({ hold, left: 6, lockRange: MISSILE.lockRange, ready: true, ...over });
const straight = new Quaternion();

describe('the square that looks for the enemy', () => {
  it('roams about the nose, inside the area where a lock is possible', () => {
    const seeker = new Seeker();
    const seenAt: number[] = [];
    let widest = 0;
    for (let i = 0; i < 1200; i++) {
      seeker.update(from, straight, enemy, seen(0), 1 / 60);
      expect(seeker.shown).toBe(true);
      const way = seeker.at.clone().sub(from);
      widest = Math.max(widest, way.angleTo(ahead));
      seenAt.push(way.x / way.length());
    }
    expect(widest * 57.3).toBeLessThan(MISSILE.lockAngle);
    expect(Math.max(...seenAt) - Math.min(...seenAt)).toBeGreaterThan(0.2);
    // It keeps sweeping: never two seconds without a wide swing.
    for (let i = 0; i + 120 < seenAt.length; i += 10) {
      const part = seenAt.slice(i, i + 120);
      expect(Math.max(...part) - Math.min(...part)).toBeGreaterThan(0.1);
    }
  });

  it('slides onto the jet once it is found, and sits still on it when locked', () => {
    const seeker = new Seeker();
    for (let i = 0; i < 60; i++) seeker.update(from, straight, enemy, seen(0), 1 / 60);
    const start = seeker.at.distanceTo(enemy);
    seeker.update(from, straight, enemy, seen(0.01), 1 / 60);
    expect(seeker.at.distanceTo(enemy)).toBeGreaterThan(start * 0.6);
    for (let i = 0; i < 40; i++) seeker.update(from, straight, enemy, seen(0.4), 1 / 60);
    expect(seeker.at.distanceTo(enemy)).toBeLessThan(25);
    seeker.update(from, straight, enemy, seen(1), 1 / 60);
    expect(seeker.at.distanceTo(enemy)).toBeLessThan(0.01);
  });

  it('stays away with nothing in front, no missiles, or on the ground, and holds still in a pause', () => {
    const seeker = new Seeker();
    for (const [place, state] of [[null, seen(0)], [new Vector3(0, 2000, 3000), seen(0)], [new Vector3(0, 2000, -20000), seen(0)],
      [enemy, seen(1, { left: 0 })], [enemy, seen(0, { ready: false })]] as const) {
      seeker.update(from, straight, place, state, 1 / 60);
      expect(seeker.shown).toBe(false);
    }
    seeker.update(from, straight, enemy, seen(0.3), 1 / 60);
    const before = seeker.at.clone();
    seeker.update(from, straight, enemy, seen(0.3), 0);
    expect(seeker.at.distanceTo(before)).toBe(0);
  });

  it('beeps faster and faster, a few times in a quick lock and many in a slow one', () => {
    expect(beepGap(0.9)).toBeLessThan(beepGap(0.1) / 2);
    const beeps = (time: number): number => {
      let n = 0;
      for (let t = 0; t < time; t += beepGap(t / time)) n++;
      return n;
    };
    expect(beeps(MISSILE.lockTime)).toBeGreaterThanOrEqual(4);
    expect(beeps(MISSILE.lockTimeFar)).toBeGreaterThan(15);
  });
});
