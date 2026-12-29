import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import kestrel from '../src/data/aircraft/kestrel.json';
import { parseAircraft } from '../src/sim/aircraft';
import { airDensity, speedOfSound } from '../src/sim/atmosphere';
import { FixedClock } from '../src/sim/clock';
import { DEG, integrateBodyRates, quat, rotate, rotateInverse, sampleCurve, setFromHeadingPitchRoll, vec3 } from '../src/sim/math';

describe('maths', () => {
  it('rotates to world and back', () => {
    const q = setFromHeadingPitchRoll(quat(), 1.1, 0.4, -0.8);
    const v = rotateInverse(vec3(), q, rotate(vec3(), q, vec3(1, 2, 3)));
    expect(v.x).toBeCloseTo(1);
    expect(v.y).toBeCloseTo(2);
    expect(v.z).toBeCloseTo(3);
  });

  it('heading 90 degrees faces east', () => {
    const f = rotate(vec3(), setFromHeadingPitchRoll(quat(), 90 * DEG, 0, 0), vec3(0, 0, -1));
    expect(f.x).toBeCloseTo(1);
    expect(f.z).toBeCloseTo(0);
  });

  it('keeps quaternions normalised over many steps', () => {
    const q = quat();
    for (let i = 0; i < 20000; i++) integrateBodyRates(q, vec3(0.7, -0.3, 2), 1 / 120);
    expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 10);
  });

  it('samples curves and holds the ends', () => {
    const c = [[0, 0], [10, 5]] as const;
    expect([-1, 5, 99].map((x) => sampleCurve(c, x))).toEqual([0, 2.5, 5]);
  });
});

describe('atmosphere', () => {
  it('matches standard values', () => {
    expect(airDensity(0)).toBeCloseTo(1.225, 3);
    expect(airDensity(5000)).toBeCloseTo(0.736, 2);
    expect(airDensity(15000)).toBeCloseTo(0.195, 2);
    expect(speedOfSound(0)).toBeCloseTo(340.3, 0);
  });
});

describe('fixed clock', () => {
  it('runs the same steps whatever the frame rate', () => {
    const count = (fps: number): number => {
      const clock = new FixedClock(1 / 120);
      let steps = 0;
      for (let i = 0; i < fps * 2; i++) steps += clock.advance(1 / fps);
      return steps;
    };
    for (const fps of [30, 60, 75, 144, 240]) expect(Math.abs(count(fps) - 240)).toBeLessThanOrEqual(1);
  });

  it('caps a long stall', () => {
    expect(new FixedClock(1 / 120).advance(10)).toBe(12);
  });
});

describe('aircraft files', () => {
  it('accepts the shipped file', () => {
    expect(parseAircraft(kestrel).name).toBe('K-1 Kestrel');
  });

  it('names every bad field', () => {
    const bad = { ...kestrel, mass: -1, aero: { ...kestrel.aero, liftCurve: [[1, 0], [0, 1]] } };
    expect(() => parseAircraft(bad)).toThrow(/kestrel[\s\S]*mass[\s\S]*liftCurve/);
    expect(() => parseAircraft(null)).toThrow(/Invalid aircraft/);
  });
});

describe('simulation boundary', () => {
  it('imports nothing from outside src/sim', () => {
    const dir = new URL('../src/sim/', import.meta.url);
    for (const file of readdirSync(dir)) {
      const source = readFileSync(new URL(file, dir), 'utf8');
      for (const [, from] of source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        expect(from, `${file} imports ${from}`).toMatch(/^\.\/[\w-]+$/);
      }
    }
  });
});
