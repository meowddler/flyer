import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { cloudBox } from '../src/render/vapour';
import { humidity, vapourOf } from '../src/sim/vapour';

const by = (id: string) => AIRCRAFT.find((a) => a.id === id)!;
const at = (id: string, g: number, y = 500, airspeed = 230, alpha = 0.1) => vapourOf(by(id), { g, airspeed, mach: airspeed / 340, alpha, position: { y } });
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
    const flight = { g: 6, airspeed: 230, mach: 0.68, alpha: 0.1, position: { y: 500 } };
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

  it('grows from the wing into a dome near the speed of sound', () => {
    const height = (g: number, airspeed: number): number => 2 * cloudBox(by('fa-18e').wing, at('fa-18e', g, 500, airspeed)).half.y;
    expect(height(9, 200)).toBeGreaterThan(height(5, 200) * 1.3);
    expect(height(9, 310)).toBeGreaterThan(5);
    expect(height(9, 310)).toBeGreaterThan(height(9, 200) * 1.5);
  });

  it('streams from the wing roots with the nose high, and bursts sooner the higher it is', () => {
    const [low, high] = [at('fa-18e', 4, 500, 120, 0.12), at('fa-18e', 4, 500, 120, 0.42)];
    expect(low.root).toBeLessThan(low.need);
    expect(high.root).toBeGreaterThan(high.need * 1.5);
    expect(high.burst).toBeLessThan(low.burst - 3);
  });

  it('fits round the real wings: as wide as the jet, and over the missiles', () => {
    for (const { id, wing, wingSpan, pylons } of AIRCRAFT) {
      const { middle, half } = cloudBox(wing, at(id, 9));
      expect(middle.x, id).toBe(0);
      expect(half.x, id).toBeGreaterThan(wingSpan / 2 - 0.4);
      expect(middle.z - half.z, id).toBeLessThan(wing[0]![2]);
      expect(middle.z + half.z, id).toBeGreaterThan(wing[0]![3]);
      for (const [x, y] of pylons) {
        const n = wing.findIndex((w) => w[0] >= x);
        expect(Math.max(wing[n - 1]![1], wing[n]![1]), id).toBeGreaterThan(y);
      }
    }
  });
});
