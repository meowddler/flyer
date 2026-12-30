import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { wingSheets } from '../src/render/vapour';
import { humidity, vapourOf } from '../src/sim/vapour';

const by = (id: string) => AIRCRAFT.find((a) => a.id === id)!;
const at = (id: string, g: number, y = 500, airspeed = 230) => vapourOf(by(id), { g, airspeed, position: { y } });
/** The least G with cloud on the wing. */
const onset = (id: string, y = 500): number => {
  let g = 1;
  while (g < 12 && at(id, g, y).wing < at(id, g, y).need) g += 0.1;
  return g;
};

describe('cloud on the wings', () => {
  it('needs a hard turn, in every jet, and never comes in level flight, a push or on the ground', () => {
    for (const { id } of AIRCRAFT) {
      expect(onset(id), id).toBeGreaterThan(3);
      expect(onset(id), id).toBeLessThan(7.5);
      for (const g of [-3, 0, 1, 1.5]) for (const y of [0, 2000]) expect(at(id, g, y).wing, id).toBeLessThan(at(id, g, y).need);
      expect(at(id, 1).tip).toBeLessThan(1);
    }
  });

  it('comes sooner the more each square metre of wing has to lift', () => {
    const flight = { g: 6, airspeed: 230, position: { y: 500 } };
    for (const spec of AIRCRAFT) expect(vapourOf({ ...spec, mass: spec.mass * 1.2 }, flight).wing).toBeGreaterThan(vapourOf(spec, flight).wing * 1.1);
  });

  it('covers a good part of every wing at 9 g, the light delta too', () => {
    for (const { id } of AIRCRAFT) expect(at(id, 9).wing - at(id, 9).need, id).toBeGreaterThan(14);
  });

  it('cannot be seen high up, where the air is cold and dry', () => {
    expect(at('fa-18e', 9, 500).water).toBeGreaterThan(0.85);
    expect(at('fa-18e', 9, 3000).water).toBeLessThan(0.6);
    expect(at('fa-18e', 9, 10000).water).toBeLessThan(0.01);
    expect(humidity(0)).toBeGreaterThan(humidity(5000));
  });

  it('is stronger behind the wingtips in a slow hard turn than in a fast one', () => {
    expect(at('rafale', 6, 500, 160).tip).toBeGreaterThan(at('rafale', 6, 500, 260).tip * 1.5);
  });

  it('lies on the real wings: as wide as the jet, over the missiles, and on both sides', () => {
    for (const { id, wing, wingSpan, pylons } of AIRCRAFT) {
      const geometry = wingSheets(wing);
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox!;
      expect(max.x, id).toBeCloseTo(-min.x, 5);
      expect(Math.abs(2 * max.x - wingSpan), id).toBeLessThan(1.4);
      for (const [x, y] of pylons) {
        const n = wing.findIndex((w) => w[0] >= x);
        expect(Math.max(wing[n - 1]![1], wing[n]![1]), id).toBeGreaterThan(y);
      }
      expect([...geometry.attributes['position']!.array].every(Number.isFinite), id).toBe(true);
    }
  });
});
