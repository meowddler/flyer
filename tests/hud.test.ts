import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { bearingTo, statusWords, wingWarning } from '../src/hud/hud';
import { readSettings } from '../src/input/settings';
import { AIRCRAFT } from '../src/data/aircraft';
import { halfWidth, outlineOf } from '../src/hud/glass';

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

describe.each(AIRCRAFT.map((a) => [a.name, a] as const))('the glass of the %s', (_, { hudGlass }) => {
  it('shows the horizon in level flight and on an approach, and is wide enough to read', () => {
    const outline = outlineOf(hudGlass!);
    const angle = (slope: number): number => (Math.atan(slope / 1000) * 180) / Math.PI;
    expect(angle(Math.max(...outline.map(({ y }) => y)))).toBeGreaterThan(5);
    // The path runs below the nose by the angle of attack.
    expect(angle(Math.min(...outline.map(({ y }) => y)))).toBeLessThan(-10);
    expect(2 * angle(halfWidth(outline, 0))).toBeGreaterThan(18);
  });
});

it('remembers the time of day, and starts with the evening', () => {
  expect(readSettings(null).time).toBe('evening');
  expect(readSettings('{"time":"morning"}').time).toBe('morning');
  expect(readSettings('{"time":"midnight"}').time).toBe('evening');
});

describe('the arrow to a missile', () => {
  it('points to the side it comes from, however the jet is banked', () => {
    // Heading east, rolled on its side.
    const facing = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1.4));
    const from = (x: number, z: number): number => bearingTo(new Vector3(100, 0, 100), facing, { x: 100 + x, z: 100 + z });
    expect(from(500, 0)).toBeCloseTo(0);
    expect(from(0, 500)).toBeCloseTo(Math.PI / 2);
    expect(from(0, -500)).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(from(-500, 0))).toBeCloseTo(Math.PI);
  });
});
