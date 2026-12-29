import { describe, expect, it } from 'vitest';
import { headingAndPitch, timeToGround } from '../src/hud/hud';
import { readSettings } from '../src/input/settings';
import { approach, MouseStick, shapeAxis } from '../src/input/stick';

describe('mouse stick', () => {
  it('moves only while held, from centre on each press and back to centre on release', () => {
    const m = new MouseStick();
    m.move(100, 50, 1);
    expect([m.x, m.y]).toEqual([0, 0]);
    m.press();
    m.move(100, 50, 1);
    expect(m.x).toBeGreaterThan(0.1);
    m.release();
    expect([m.held, m.x, m.y]).toEqual([false, 0, 0]);
    m.move(100, 50, 1);
    m.press();
    expect([m.x, m.y]).toEqual([0, 0]);
  });

  it('steers, inverts and recentres', () => {
    const m = new MouseStick();
    m.press();
    m.move(100, 50, 1);
    expect(m.roll()).toBeGreaterThan(0);
    expect(m.pitch({ invertY: false })).toBeGreaterThan(0);
    expect(m.pitch({ invertY: true })).toBeLessThan(0);
    m.recentre();
    expect([m.roll(), m.x, m.y]).toEqual([0, 0, 0]);
  });

  it('scales with sensitivity and never leaves the unit circle', () => {
    const slow = new MouseStick();
    const fast = new MouseStick();
    slow.press();
    fast.press();
    slow.move(50, 0, 0.5);
    fast.move(50, 0, 1);
    expect(fast.x).toBeCloseTo(slow.x * 2);
    for (let i = 0; i < 50; i++) fast.move(500, 500, 3);
    expect(Math.hypot(fast.x, fast.y)).toBeLessThanOrEqual(1.0001);
  });

  it('has a dead zone and reaches full deflection', () => {
    expect([0.02, 1, -1].map(shapeAxis)).toEqual([0, 1, -1]);
    expect(shapeAxis(0.5)).toBeLessThan(0.5);
  });
});

it('approach never overshoots', () => {
  expect([approach(0, 1, 0.3), approach(0.9, 1, 0.3), approach(0, -1, 0.3)]).toEqual([0.3, 1, -0.3]);
});

describe('settings', () => {
  it('survives missing, corrupt and out-of-range data', () => {
    const defaults = readSettings(null);
    expect(defaults).toEqual({ mouseStick: true, mouseSensitivity: 1, invertY: false });
    for (const bad of ['{oops', 'null', '7']) expect(readSettings(bad)).toEqual(defaults);
    expect(readSettings('{"mouseSensitivity":99,"invertY":true}')).toMatchObject({ mouseSensitivity: 3, invertY: true });
  });
});

describe('instruments', () => {
  it('reads heading and pitch', () => {
    expect(headingAndPitch({ x: 1, y: 0, z: 0 }).heading).toBeCloseTo(90);
    expect(headingAndPitch({ x: -1, y: 0, z: 0 }).heading).toBeCloseTo(270);
    expect(headingAndPitch({ x: 0, y: 1, z: 0 }).pitch).toBeCloseTo(90);
  });

  it('predicts ground contact only when sinking', () => {
    expect(timeToGround(1000, -100)).toBe(10);
    expect(timeToGround(1000, 5)).toBe(Infinity);
  });
});
