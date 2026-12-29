import { describe, expect, it } from 'vitest';
import { statusWords, wingWarning } from '../src/hud/hud';
import { readSettings } from '../src/input/settings';
import { onPane } from '../src/render/instruments';
import { FLANKER_PANEL, HORNET_PANEL, RAFALE_PANEL, TEJAS_PANEL } from '../src/render/panels';

const words = (gear: number, over: { gearDown?: boolean; wheelsBraked?: boolean; speedBrake?: number; onGround?: boolean } = {}): string[] => statusWords({
  flight: { gear, speedBrake: over.speedBrake ?? 0, onGround: over.onGround ?? false }, gearDown: over.gearDown ?? gear > 0, wheelsBraked: over.wheelsBraked ?? false,
});

describe('the outside display', () => {
  it('says nothing about a clean jet, and names what is out or moving', () => {
    expect(words(0)).toEqual([]);
    expect(words(0, { speedBrake: 0.4 })).toEqual(['AIR BRAKE']);
    expect(words(0.5, { gearDown: true })).toEqual(['GEAR ▼']);
    expect(words(0.5, { gearDown: false })).toEqual(['GEAR ▲']);
    expect(words(1)).toEqual(['GEAR DOWN']);
    expect(words(1, { onGround: true })).toEqual([]);
    expect(words(1, { onGround: true, wheelsBraked: true, speedBrake: 1 })).toEqual(['WHEEL BRAKES']);
  });
});

it('warns of a stall everywhere, and of a high angle of attack only on the glass', () => {
  const at = (degrees: number, stalled = false): (string | null)[] =>
    [true, false].map((onGlass) => wingWarning({ alpha: (degrees * Math.PI) / 180, stalled }, 24, onGlass));
  expect(at(10)).toEqual([null, null]);
  expect(at(28)).toEqual(['HIGH AOA', null]);
  expect(at(38, true)).toEqual(['STALL', 'STALL']);
});

describe.each([['F/A-18E', HORNET_PANEL], ['Rafale', RAFALE_PANEL], ['Tejas', TEJAS_PANEL], ['Su-30', FLANKER_PANEL]])('the glass of the %s', (_, { pane }) => {
  /** Degrees above the nose and to the right of it. */
  const seen = (across: number, up: number): [number, number] => {
    const { x, y, z } = onPane(pane!, across, up);
    return [(Math.atan2(y, -z) * 180) / Math.PI, (Math.atan2(x, -z) * 180) / Math.PI];
  };
  it('shows the horizon in level flight and on an approach, and is wide enough to read', () => {
    expect(seen(0, 1)[0]).toBeGreaterThan(5);
    // The path runs below the nose by the angle of attack.
    expect(seen(0, 0)[0]).toBeLessThan(-10);
    expect(seen(1, 0.5)[1] - seen(-1, 0.5)[1]).toBeGreaterThan(18);
  });
});

it('remembers the time of day, and starts with the evening', () => {
  expect(readSettings(null).time).toBe('evening');
  expect(readSettings('{"time":"morning"}').time).toBe('morning');
  expect(readSettings('{"time":"midnight"}').time).toBe('evening');
});
