import { DataUtils } from 'three';
import { describe, expect, it } from 'vitest';
import { airOf, RAYS, sunThrough } from '../src/render/air';
import { horizonAt } from '../src/render/haze';
import { COVER, evened, halves, HILL_CORNER, HILL_SPAN, HILLS, hillShade, WEATHER, weather } from '../src/render/sky-maps';

describe('the sky', () => {
  const at = (up: number): { y: number } => ({ y: up });
  it('is blue above, paler at the horizon, and brighter towards the sun', () => {
    const { table } = airOf(at(0.5), 4e-3, 15);
    const top = (RAYS - 1) * 4;
    expect(table[top + 2]! / table[top]!).toBeGreaterThan(3);
    expect(table[2]! / table[0]!).toBeLessThan(2);
    const air = airOf(at(0.5), 4e-3, 15);
    expect(horizonAt(air, 1).r).toBeGreaterThan(horizonAt(air, 0).r);
  });
  it('reddens a low sun, less so high up', () => {
    const [r, , b] = sunThrough(0, 0.1, 6e-3);
    expect(r / b).toBeGreaterThan(5);
    const [high, , blue] = sunThrough(6, 0.1, 6e-3);
    expect(high / blue).toBeLessThan(r / b);
  });
  it('takes more blue than red out of what is far away', () => {
    const { haze } = airOf(at(0.5), 4e-3, 15);
    expect(haze[2]).toBeGreaterThan(haze[0] * 2);
  });
});

describe('the shade of mountains', () => {
  const step = HILL_SPAN / HILLS;
  const heights = new Float32Array(HILLS * HILLS);
  const [i, j] = [500, 400];
  // One wall, 1000 m high, across the way of a sun in the east.
  for (let k = -40; k <= 40; k++) heights[(j + k) * HILLS + i] = 1000;
  const shade = hillShade(heights, { x: Math.cos(0.4), y: Math.sin(0.4), z: 0 });
  const top = (cells: number): number => shade[(j * HILLS + i + cells) * 2]!;
  it('falls away from the sun, as long as the sun is low', () => {
    const reach = 1000 / Math.tan(0.4);
    expect(top(-Math.floor((reach - 2 * step) / step))).toBeGreaterThan(0);
    expect(top(-Math.ceil((reach + 2 * step) / step))).toBeLessThan(0);
    expect(top(3)).toBeLessThan(0);
  });
  it('has a softer edge further off', () => {
    expect(shade[(j * HILLS + i - 30) * 2 + 1]!).toBeGreaterThan(shade[(j * HILLS + i - 2) * 2 + 1]!);
  });
  it('goes to the graphics card as it is', () => {
    [...halves(Float32Array.of(0, 1, -12, 2345.5, 9.25))].forEach((half, n) => expect(DataUtils.fromHalfFloat(half)).toBeCloseTo([0, 1, -12, 2345.5, 9.25][n]!, -0.5));
  });
  it('covers the whole map', () => expect(HILL_CORNER.x + HILL_SPAN).toBeGreaterThan(39_000));
});

describe('clouds', () => {
  it('cover the share of the sky they should', () => {
    const map = weather();
    let covered = 0;
    for (let n = 0; n < WEATHER * WEATHER; n++) if (map[n * 2]! > 0) covered++;
    expect(covered / (WEATHER * WEATHER)).toBeCloseTo(COVER, 1);
  });
  it('spreads numbers evenly without changing their order', () => {
    const even = evened(Float32Array.from({ length: 1000 }, (_, n) => (n / 1000) ** 4));
    expect(even[500]! - even[250]!).toBeCloseTo(0.25, 1);
    for (let n = 1; n < even.length; n++) expect(even[n]!).toBeGreaterThanOrEqual(even[n - 1]!);
  });
});
