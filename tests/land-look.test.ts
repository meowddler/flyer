import { describe, expect, it } from 'vitest';
import { CLEAR, isSunk } from '../src/render/patch';
import { HILLS, water } from '../src/render/sky-maps';
import { swell } from '../src/render/waves';
import { SEA } from '../src/sim/terrain';

describe('water on the land', () => {
  // A valley that falls to the south, with its bed in the middle.
  const middle = HILLS / 2;
  const valley = Float32Array.from({ length: HILLS * HILLS }, (_, at) => 3000 - 2 * Math.floor(at / HILLS) + 3 * Math.abs((at % HILLS) - middle));
  const flow = water(valley);
  const at = (i: number, j: number): number => flow[j * HILLS + i]!;

  it('gathers in the bed of a valley and not on its sides', () => {
    expect(at(middle, 900)).toBeGreaterThan(200);
    expect(at(middle + 200, 900)).toBeLessThan(at(middle, 900) * 0.7);
  });
  it('grows on its way down', () => expect(at(middle, 900)).toBeGreaterThanOrEqual(at(middle, 60)));
  it('ends in the sea', () => expect(Math.max(...water(new Float32Array(HILLS * HILLS).fill(SEA)).subarray(HILLS, 3 * HILLS))).toBe(0));
});

describe('the sea', () => {
  const waves = swell();
  it('repeats without a seam', () => waves.forEach(({ x, y }) => { expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true); expect(Math.hypot(x, y)).toBeGreaterThan(0); }));
  it('is as steep as whoever draws it says', () => expect(waves.reduce((sum, { x, y, z }) => sum + (x * x + y * y) * z * z / 2, 0)).toBeCloseTo(1, 6));
  it('is the same each time', () => expect(swell()).toEqual(waves));
  it('has waves smaller than the picture can hold in none', () => expect(Math.max(...waves.map(({ x, y }) => Math.hypot(x, y)))).toBeLessThan(128));
  it('shows its bottom only where it is shallow', () => {
    expect(isSunk({ highest: SEA - CLEAR + 1 })).toBe(false);
    expect(isSunk({ highest: SEA - CLEAR - 1 })).toBe(true);
  });
});
