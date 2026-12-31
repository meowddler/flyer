import { describe, expect, it } from 'vitest';
import { airPressure } from '../src/sim/atmosphere';
import { AIRCRAFT } from '../src/data/aircraft';
import { cloudBox } from '../src/render/vapour';
import { coolingAt, humidity, type Vapour, vapourOf } from '../src/sim/vapour';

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

  /** Cold enough for cloud, so many metres over (or under) the wing, `out` along it and `back` along its depth, both 0 to 1. */
  const cloudy = (id: string, v: ReturnType<typeof at>, out: number, height: number, back: number): boolean => {
    const { wing } = by(id);
    const x = out * wing[wing.length - 1]![0];
    const n = Math.max(1, wing.findIndex((w) => w[0] >= x));
    const [a, b] = [wing[n - 1]!, wing[n]!];
    const t = Math.max(0, (x - a[0]) / (b[0] - a[0]));
    const [up, front, end] = [1, 2, 3].map((k) => a[k]! + (b[k]! - a[k]!) * t) as [number, number, number];
    return coolingAt(wing, v, x, up + height, front + back * (end - front)) > v.need;
  };

  it('stands above the wing in a turn, never below it, and ends at the shock wave before the back edge, as NASA found', () => {
    for (const { id } of AIRCRAFT) {
      const v = at(id, 9, 500, 265);
      // The light Tejas asks so little of each square metre that its cloud keeps to the front of the wing.
      expect(cloudy(id, v, 0.5, 0.5, id === 'tejas' ? 0.2 : 0.4), id).toBe(true);
      expect(cloudy(id, v, 0.5, 0.5, 0.97), id).toBe(false);
      for (const out of [0, 0.3, 0.6, 0.9]) for (const back of [0.1, 0.4, 0.7, 1]) expect(cloudy(id, v, out, -0.5, back), id).toBe(false);
    }
  });

  it('starts at the middle of each wing, and closes over the fuselage only in a harder turn', () => {
    const v = (g: number) => at('su-30mki', g, 500, 265);
    const g = [3, 3.5, 4, 4.5, 5, 5.5, 6].find((n) => cloudy('su-30mki', v(n), 0.5, 0.3, 0.3))!;
    expect(g).toBeDefined();
    expect(cloudy('su-30mki', v(g), 0, 0.3, 0.3)).toBe(false);
    expect(cloudy('su-30mki', v(g), 0.95, 0.3, 0.3)).toBe(false);
    expect(cloudy('su-30mki', v(9), 0, 0.3, 0.3)).toBe(true);
  });

  it('wraps the whole jet near the speed of sound, above and below, even in level flight, and is gone soon after', () => {
    for (const { id, wing } of AIRCRAFT) {
      const [, up, front, back] = wing[0]!;
      const seen = (mach: number, y: number): boolean => {
        const v = at(id, 1, 300, mach * 340, 0.03);
        return Array.from({ length: 20 }, (_, i) => front + ((back - front) * i) / 18).some((z) => coolingAt(wing, v, 0, up + y, z) > v.need);
      };
      expect([0.8, 0.86, 0.97, 1, 1.09].map((m) => seen(m, 1.2)), id).toEqual([false, false, true, true, false]);
      expect(seen(0.98, -1.2), id).toBe(true);
    }
  });

  it('grows higher over the wing the closer the jet is to the speed of sound', () => {
    const height = (g: number, airspeed: number): number => 2 * cloudBox(by('fa-18e').wing, at('fa-18e', g, 500, airspeed)).half.y;
    expect(height(9, 200)).toBeGreaterThan(height(5, 200) * 1.3);
    expect(height(9, 310)).toBeGreaterThan(height(9, 200));
  });

  it('streams from the wing roots with the nose high, and bursts sooner the higher it is', () => {
    const [low, high] = [at('fa-18e', 4, 500, 120, 0.12), at('fa-18e', 4, 500, 120, 0.42)];
    expect(low.root).toBeLessThan(low.need);
    expect(high.root).toBeGreaterThan(high.need * 1.5);
    expect(high.burst).toBeLessThan(low.burst - 3);
  });

  it('keeps all of the cloud inside the space it is drawn in, and over the missiles', () => {
    for (const { id, wing, wingSpan, pylons } of AIRCRAFT) {
      for (const v of [at(id, 5), at(id, 9, 500, 280), at(id, 1, 300, 333, 0.03)]) {
        const { middle, half } = cloudBox(wing, v);
        for (let x = 0; x < wingSpan; x += 0.5) for (let y = -6; y < 12; y += 0.5) for (let z = -8; z < 7; z += 0.5) {
          if (coolingAt(wing, v, x, y, z) < v.need) continue;
          expect(Math.abs(x) <= half.x && Math.abs(y - middle.y) <= half.y && Math.abs(z - middle.z) <= half.z, `${id} ${x} ${y} ${z}`).toBe(true);
        }
      }
      for (const [x, y] of pylons) {
        const n = wing.findIndex((w) => w[0] >= x);
        expect(Math.max(wing[n - 1]![1], wing[n]![1]), id).toBeGreaterThan(y);
      }
    }
  });

  it('leaves out no cloud when it skips the empty part of that space', () => {
    for (const { id, wing } of AIRCRAFT) for (const v of [at(id, 5), at(id, 9, 500, 280), at(id, 7, 900, 240), at(id, 9, 900, 305), at(id, 1, 300, 333, 0.03)]) {
      const { middle, half, room, step } = cloudBox(wing, v);
      // Finer than its own steps, and down to the faintest wisp the shader draws.
      for (let x = 0; x < half.x; x += 0.23) for (let z = middle.z - half.z; z < middle.z + half.z; z += 0.23) for (let y = middle.y - half.y; y < middle.y + half.y; y += 0.17) {
        if (coolingAt(wing, v, x, y, z) * 1.2 < v.need) continue;
        const spot = 2 * (Math.min(6, Math.floor(x / step.x + 0.5)) * 8 + Math.max(0, Math.min(7, Math.floor((z - wing[0]![2]) / step.y + 0.5))));
        if (y < room[spot]! || y > room[spot + 1]!) expect.fail(`${id}: cloud at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}, room ${room[spot]} to ${room[spot + 1]}`);
      }
    }
  });

  /** How high the cloud stands over the wing roots, m, at this Mach number and G. */
  const fast = (id: string, mach: number, g: number, damp?: number): Vapour => vapourOf(by(id), { g, airspeed: mach * 338, mach, alpha: 0.12, position: { y: 900 } }, damp);
  const top = (id: string, v: Vapour): number => {
    const { wing } = by(id);
    let most = 0;
    const cloud = (x: number, h: number, z: number): boolean => coolingAt(wing, v, x, wing[0]![1] + h, z) > v.need;
    for (let x = 0; x < wing[wing.length - 1]![0]; x += 0.6) for (let z = wing[0]![2]; z < 4; z += 0.4) for (let h = most + 0.1; h < 14; h += 0.5) if (cloud(x, h, z)) for (most = h; cloud(x, most + 0.05, z); ) h = most += 0.05;
    return most;
  };
  const MACHS = [0.7, 0.8, 0.9, 0.95];

  it('is a low sheet in a 9 g pull of the Su-30, at every speed, and as wide as the wing', () => {
    [[2, 3], [2.5, 3.5], [3, 5], [3, 5]].forEach(([low, high], i) => {
      const v = fast('su-30mki', MACHS[i]!, 9);
      expect(top('su-30mki', v), `Mach ${MACHS[i]}`).toBeGreaterThan(low!);
      expect(top('su-30mki', v), `Mach ${MACHS[i]}`).toBeLessThan(high!);
      expect(cloudy('su-30mki', v, 0.85, 0.2, 0.15)).toBe(true);
    });
  });

  it('never towers in any jet from 3 to 9 g, grows with the pull, and is each jet\'s own', () => {
    for (const { id } of AIRCRAFT) for (const mach of MACHS) {
      const heights = [3, 5, 7, 9].map((g) => top(id, fast(id, mach, g)));
      for (let i = 1; i < 4; i++) expect(heights[i], `${id} Mach ${mach}`).toBeGreaterThanOrEqual(heights[i - 1]! - 0.11);
      expect(heights[3], `${id} Mach ${mach}`).toBeGreaterThan(0.8);
      expect(heights[3], `${id} Mach ${mach}`).toBeLessThan(5);
    }
    const [flanker, hornet, rafale, tejas] = ['su-30mki', 'fa-18e', 'rafale', 'tejas'].map((id) => top(id, fast(id, 0.9, 9))) as [number, number, number, number];
    expect(flanker).toBeGreaterThan(hornet);
    expect(hornet).toBeGreaterThan(rafale);
    expect(rafale).toBeGreaterThan(tejas);
  });

  it('needs no more suction than the lift allows: over any level the pull of the air adds up to at most the upper side\'s share', () => {
    const pressure = airPressure(900);
    for (const { id, wing, mass } of AIRCRAFT) for (const mach of [0.6, ...MACHS, 1, 1.05]) for (const g of [5, 7, 9]) {
      const v = { ...fast(id, mach, g), cone: 0 };
      for (const h of [0.5, 1, 3, 6]) {
        let sum = 0;
        for (let x = 0.2; x < wing[wing.length - 1]![0] + 0.5; x += 0.4) for (let z = -8; z < 8; z += 0.4) sum += 2 * 0.16 * pressure * (1 - (1 - Math.max(0, coolingAt(wing, v, x, wing[0]![1] + h, z)) / v.kelvin) ** 3.5);
        expect(sum / (g * mass * 9.81), `${id} Mach ${mach} ${g} g at ${h} m`).toBeLessThan(0.75);
      }
    }
  });

  it('does not pile the cone near the speed of sound on top of the cloud of a turn', () => {
    for (const { id } of AIRCRAFT) for (const mach of [0.9, 0.93, 0.95, 0.98, 1]) for (const g of [5, 9]) {
      const v = fast(id, mach, g);
      expect(top(id, v), `${id} Mach ${mach}`).toBeLessThan(Math.max(top(id, { ...v, cone: 0 }), top(id, { ...v, wing: 0, lift: 0 })) + 1);
    }
  });

  it('changes without a jump on the way through the speed of sound', () => {
    for (const { id } of AIRCRAFT) for (const g of [1, 9]) {
      let last = top(id, fast(id, 0.8, g));
      for (let mach = 0.804; mach < 1.12; mach += 0.004) {
        const now = top(id, fast(id, mach, g));
        // The cone starts as a wisp by the body, and a jet at full power needs about a tenth of a second for each of these steps.
        expect(Math.abs(now - last), `${id} ${g} g Mach ${mach.toFixed(3)}`).toBeLessThan(1.3);
        last = now;
      }
    }
  });

  it('is thicker in damp air and gone in dry air', () => {
    for (const { id } of AIRCRAFT) {
      const [dry, usual, damp] = [0.1, 0.75, 0.95].map((n) => fast(id, 0.9, 9, n)) as [Vapour, Vapour, Vapour];
      expect(top(id, damp), id).toBeGreaterThan(top(id, usual));
      expect(top(id, dry), id).toBeLessThan(top(id, usual) / 2);
      expect(dry.water, id).toBeLessThan(usual.water / 2);
    }
  });
});
