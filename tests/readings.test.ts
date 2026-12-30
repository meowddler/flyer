import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import type { ScreenSpec } from '../src/render/instruments';
import { FLANKER_PANEL, HORNET_PANEL, RAFALE_PANEL, TEJAS_PANEL } from '../src/render/panels';
import { type Contact, readInstruments, scaleFor, turnBetween } from '../src/render/readings';
import { createFlightState } from '../src/sim/flight';
import { DEG, setFromHeadingPitchRoll, vec3 } from '../src/sim/math';

const MILE = 1852;
const at = (heading: number, pitch: number, roll: number, contacts: Contact[] = []) => {
  const flight = createFlightState(AIRCRAFT[0]!, { position: vec3(0, 1000, 0), heading: 0, airspeed: 200, throttle: 0.7 });
  setFromHeadingPitchRoll(flight.orientation, heading * DEG, pitch * DEG, roll * DEG);
  return readInstruments(flight, { throttle: 0.7, maxG: 7.5, parkedHeight: 2, contacts });
};
const enemy = (x: number, y: number, z: number): Contact => ({ kind: 'enemy', position: vec3(x, y, z), heading: 0 });

describe('what the instruments read', () => {
  it.each([[0, 0, 0], [90, 10, 30], [225, -20, -60], [350, 45, 170]])('heading %d, pitch %d, roll %d', (heading, pitch, roll) => {
    const reading = at(heading, pitch, roll);
    expect(reading.heading).toBeCloseTo(heading, 3);
    expect(reading.pitch).toBeCloseTo(pitch, 3);
    expect(reading.roll).toBeCloseTo(roll, 3);
  });

  it('height is above the ground, in feet, and speed is indicated', () => {
    const reading = at(0, 0, 0);
    expect(reading.feet).toBeCloseTo(998 * 3.28084, 0);
    expect(reading.knots).toBeLessThan(200 * 1.944);
    expect(reading.knots).toBeGreaterThan(200 * 1.944 * 0.9);
  });

  it('places contacts by bearing from the nose and miles', () => {
    const [ahead, right] = at(0, 0, 0, [enemy(0, 1000, -5 * MILE), enemy(3 * MILE, 1000, 0)]).tracks;
    expect(ahead!.bearing).toBeCloseTo(0);
    expect(ahead!.range).toBeCloseTo(5);
    expect(ahead!.onRadar).toBe(true);
    expect(right!.bearing).toBeCloseTo(Math.PI / 2);
  });

  it('the radar sees all the way round, also above and in any attitude, but not too far off', () => {
    for (const [x, y, z] of [[0, 1000, -5], [3, 1000, 0], [0, 1000, 5], [-4, 1000, 4], [0, 9000, -1]] as const) {
      expect(at(0, 0, 0, [enemy(x * MILE, y, z * MILE)]).tracks[0]!.onRadar).toBe(true);
      expect(at(90, 40, 170, [enemy(x * MILE, y, z * MILE)]).tracks[0]!.onRadar).toBe(true);
    }
    expect(Math.abs(at(0, 0, 0, [enemy(0, 1000, 5 * MILE)]).tracks[0]!.bearing)).toBeCloseTo(Math.PI);
    expect(at(0, 0, 0, [enemy(0, 1000, -60 * MILE)]).tracks[0]!.onRadar).toBe(false);
  });

  it('turns the short way, and picks a scale that fits', () => {
    expect(turnBetween(350 * DEG, 10 * DEG)).toBeCloseTo(20 * DEG);
    expect(turnBetween(10 * DEG, 350 * DEG)).toBeCloseTo(-20 * DEG);
    const track = at(0, 0, 0, [enemy(0, 1000, -7 * MILE)]).tracks;
    expect(scaleFor(track)).toBe(10);
    expect(scaleFor([])).toBe(40);
  });
});

describe.each([['F/A-18E', HORNET_PANEL], ['Rafale', RAFALE_PANEL], ['Tejas', TEJAS_PANEL], ['Su-30', FLANKER_PANEL]])('the %s panel', (_, { screens }) => {
  it('shows attitude, radar, engine, speed and height, ahead of and below the pilot', () => {
    const pages = screens.map((s) => s.page);
    expect(pages).toContain('flight');
    expect(pages).toContain('radar');
    expect(pages.some((p) => p.startsWith('engine'))).toBe(true);
    for (const { at: [, up, back] } of screens) {
      expect(up).toBeLessThan(0);
      expect(back).toBeLessThan(-0.3);
    }
  });

  it('has no screen on top of another', () => {
    // As the pilot sees them.
    const edges = ({ at: [x, y, z], size, frame = 0 }: ScreenSpec) => {
      const [w, h] = typeof size === 'number' ? [size * 2, size * 2] : size;
      return { left: (x - w / 2 - frame) / -z, right: (x + w / 2 + frame) / -z, low: (y - h / 2 - frame) / -z, high: (y + h / 2 + frame) / -z };
    };
    screens.map(edges).forEach((a, i, all) => all.slice(i + 1).forEach((b, k) => {
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const up = Math.min(a.high, b.high) - Math.max(a.low, b.low);
      expect(Math.min(across, up), `${screens[i]!.page} and ${screens[i + 1 + k]!.page}`).toBeLessThan(0.025);
    }));
  });
});
