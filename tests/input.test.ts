import { type Bindings, defaultBindings, findSlot, keyName, rebind, refusal } from '../src/input/bindings';
import { describe, expect, it } from 'vitest';
import { headingAndPitch, landingGrade, timeToGround } from '../src/hud/hud';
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

  it('holds through the false jumps that browsers send while they have the mouse', () => {
    for (const jump of [-540, -1200, 540]) {
      const m = new MouseStick();
      m.press();
      for (let i = 0; i < 15; i++) m.move(8, 0, 1);
      const { x } = m;
      m.move(jump, 0, 1);
      m.move(0, jump, 1);
      expect(Math.abs(m.x - x)).toBeLessThan(0.05);
      expect(Math.abs(m.y)).toBeLessThan(0.05);
      for (let i = 0; i < 3; i++) m.move(-8, 0, 1);
      expect(m.x).toBeLessThan(x);
    }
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
    expect(defaults).toEqual({ mouseStick: true, mouseSensitivity: 1, invertY: false, gEffects: true, graphics: null, volume: 0.7, muted: false, base: 'home', start: 'runway', time: 'evening', mode: 'practice', enemy: 'easy', jet: '', showControls: true, keys: defaultBindings() });
    for (const bad of ['{oops', 'null', '7']) expect(readSettings(bad)).toEqual(defaults);
    expect(readSettings('{"mouseSensitivity":99,"invertY":true}')).toMatchObject({ mouseSensitivity: 3, invertY: true });
    expect(readSettings('{"start":"moon","showControls":"no"}')).toEqual(defaults);
    expect(readSettings('{"start":"air","showControls":false}')).toMatchObject({ start: 'air', showControls: false });
  });
});

describe('key settings', () => {
  const save = (keys: unknown): Bindings => readSettings(JSON.stringify({ keys })).keys;

  it('gives every default key one job, and none that is refused', () => {
    const codes = Object.values(defaultBindings()).flat();
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.filter((c) => refusal(c))).toEqual([]);
  });

  it('refuses keys that Windows, the browser or the game needs', () => {
    for (const code of ['ControlLeft', 'MetaLeft', 'F5', 'F11', 'F12', 'Tab', 'Escape', 'Mouse3', '']) {
      expect(refusal(code), code).not.toBeNull();
    }
    for (const code of ['KeyZ', 'Digit1', 'Mouse1', 'Numpad8', 'F2', 'Enter']) expect(refusal(code), code).toBeNull();
  });

  it('changes a key, and swaps on a clash so nothing loses its key', () => {
    const keys = defaultBindings();
    const moved = rebind(keys, { action: 'gear', index: 0 }, 'KeyZ');
    expect(moved.gear).toEqual(['KeyZ']);
    expect(keys.gear).toEqual(['KeyG']);
    expect(findSlot(keys, 'ArrowDown')).toEqual({ action: 'up', index: 1 });
    const swapped = rebind(keys, { action: 'gear', index: 0 }, 'ArrowDown');
    expect([swapped.gear, swapped.up]).toEqual([['ArrowDown'], ['KeyS', 'KeyG']]);
    const within = rebind(keys, { action: 'up', index: 0 }, 'ArrowDown');
    expect(within.up).toEqual(['ArrowDown', 'KeyS']);
  });

  it('remembers changes, and falls back to the defaults when the saved keys are bad', () => {
    const mine = rebind(defaultBindings(), { action: 'look', index: 0 }, 'KeyU');
    expect(save(mine)).toEqual(mine);
    const { track: _, ...older } = mine;
    expect(save(older)).toEqual(mine);
    for (const bad of [null, 5, [], { gear: 'KeyG' }, { gear: [] }, { gear: [7] }, { gear: ['ControlLeft'] }, { gear: ['KeyS'] }]) {
      expect(save(bad)).toEqual(defaultBindings());
    }
  });

  it('names keys the way the keyboard does', () => {
    expect(['KeyS', 'Digit4', 'ArrowUp', 'Mouse2', 'Numpad8', 'PageUp'].map(keyName)).toEqual(['S', '4', '↑', 'Right mouse', 'Num 8', 'Page Up']);
  });
});

describe('instruments', () => {
  it('reads heading and pitch', () => {
    expect(headingAndPitch({ x: 1, y: 0, z: 0 }).heading).toBeCloseTo(90);
    expect(headingAndPitch({ x: -1, y: 0, z: 0 }).heading).toBeCloseTo(270);
    expect(headingAndPitch({ x: 0, y: 1, z: 0 }).pitch).toBeCloseTo(90);
  });

  it('grades landings by how hard they were', () => {
    expect([1, 2, 4, 5.5].map((sink) => landingGrade(sink, 6))).toEqual(['SMOOTH', 'GOOD', 'FIRM', 'HARD']);
  });

  it('predicts ground contact only when sinking', () => {
    expect(timeToGround(1000, -100)).toBe(10);
    expect(timeToGround(1000, 5)).toBe(Infinity);
  });
});
