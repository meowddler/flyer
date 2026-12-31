import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE } from '../src/data/airfields';
import { FLARE, MISSILE } from '../src/data/weapons';
import { isBuried, isClear, placeInArena, surfaceAt, timeToImpact, timeToLand } from '../src/sim/airfield';
import { Combat } from '../src/sim/combat';
import { Drone } from '../src/sim/drone';
import { seeded, vec3 } from '../src/sim/math';
import { Simulation, STEP, STEP_RATE } from '../src/sim/simulation';
import { GRID, HIGHEST, MAP, SEA, SECOND_BASE, shapeOf, Terrain } from '../src/sim/terrain';
import { chooseSquares, distanceTo, LEVELS, MELT, REACH } from '../src/render/land';
import { buildPatch, FINEST, patchCorners, patchIndex, SQUARES, STEEPEST } from '../src/render/patch';
import { CANYONS } from '../src/sim/canyons';
import { PATROL_RADIUS } from '../src/render/patrol';
import { flyCanyon } from './canyon-pilot';
import { idle } from './pilot';

const land = HOME_BASE.land!;
const jet = (id: string) => AIRCRAFT.find((a) => a.id === id)!;
/** Heights every 250 m over the whole map. */
const survey = (() => {
  const spots: { x: number; z: number; h: number }[] = [];
  for (let x = -30_000; x <= 46_000; x += 250) for (let z = -44_000; z <= 32_000; z += 250) spots.push({ x, z, h: shapeOf(x, z) });
  return spots;
})();

describe('the land', () => {
  it('is dead level under the whole base and its approaches', () => {
    const xs = HOME_BASE.boundary.map((p) => p[0]);
    for (let x = Math.min(...xs) - 200; x <= Math.max(...xs) + 900; x += 64) for (let z = -4950; z <= 1550; z += 64) expect(land.land(x, z)).toBe(0);
    // Nothing reaches a 3 degree approach, seen from either end of either runway.
    for (const r of HOME_BASE.runways) for (const [end, out] of [[r.maxZ, 1], [r.minZ, -1]] as const) for (let d = 100; d < 12_000; d += 100) {
      for (const side of [-300, 0, 300]) expect(land.surface((r.minX + r.maxX) / 2 + side, end + out * d)).toBeLessThan(Math.max(1, d * 0.052 * 0.6));
    }
  });

  it('has land on both sides of a strait, and the airbase well off the middle', () => {
    expect(Math.hypot(1000 - MAP.x, -1700 - MAP.z)).toBeGreaterThan(6000);
    expect(survey.filter((s) => s.h > SEA).length / 16).toBeGreaterThan(1700);
    // Going east from the base there is water, 2.5 to 6 km of it, and then land again.
    for (const z of [-24_000, -14_000, -8000, -2000]) {
      const row = Array.from({ length: 300 }, (_, i) => land.isWater(4000 + i * 100, z));
      const first = row.indexOf(true);
      const wide = row.slice(first, first + 90).filter(Boolean).length / 10;
      expect(first).toBeGreaterThan(20);
      expect(wide, `at ${z}`).toBeGreaterThan(2.5);
      expect(wide, `at ${z}`).toBeLessThan(6.5);
    }
    // And south from the runways.
    expect(Array.from({ length: 100 }, (_, i) => land.isWater(0, 5000 + i * 100)).filter(Boolean).length).toBeGreaterThan(20);
    // Sea all round, so that there is no edge to see.
    for (const { x, z, h } of survey) if (Math.hypot(x - MAP.x, z - MAP.z) > MAP.reach) expect(h).toBeLessThan(SEA);
  });

  it('has high ground close to the base on three sides, and no empty plain', () => {
    // Within 9 km to the west and north-west, and hills to the east.
    const top = (west: number, east: number, north: number, south: number): number => Math.max(...survey.filter((s) => s.x > west && s.x < east && s.z > north && s.z < south).map((s) => s.h));
    expect(top(-9000, -4000, -6000, 4000)).toBeGreaterThan(900);
    expect(top(-9000, 0, -13_000, -8000)).toBeGreaterThan(400);
    expect(top(5000, 9000, -8000, 0)).toBeGreaterThan(150);
    const inland = survey.filter((s) => s.h > SEA + 5 && Math.hypot(s.x - 1000, s.z + 1700) > 9000 && Math.hypot(s.x - SECOND_BASE.x, s.z - SECOND_BASE.z) > 3000);
    const flat = inland.filter(({ x, z, h }) => [[600, 0], [-600, 0], [0, 600], [0, -600]].every(([a, b]) => Math.abs(shapeOf(x + a!, z + b!) - h) < 15));
    expect(flat.length / inland.length).toBeLessThan(0.06);
  });

  it('has high mountains, level ground for a second base, and never passes its highest', () => {
    const top = Math.max(...survey.map((s) => s.h));
    expect(top).toBeGreaterThan(3000);
    expect(top).toBeLessThan(HIGHEST);
    for (const [a, b] of [[0, 0], [400, 0], [0, -1500], [-900, 900]] as const) expect(land.land(SECOND_BASE.x + a, SECOND_BASE.z + b)).toBeCloseTo(SECOND_BASE.height, 3);
  });

  it('has V canyons: narrow at the bottom, wider at the top, deep all along, and open at the end by the base', () => {
    for (const { name, kind, pieces } of CANYONS) {
      const length = pieces.at(-1)!.at + pieces.at(-1)!.length;
      const spots = pieces.filter((p) => p.at > 3500 && p.at < length - 3500);
      const widths = [30, 150, 300].map((up) => {
        const all = spots.map((p) => {
          const across = (way: number): number => { let d = 0; while (d < 1500 && land.land(p.x - p.dz * d * way, p.z + p.dx * d * way) < p.floor + up) d += 8; return d; };
          return across(1) + across(-1);
        }).sort((a, b) => a - b);
        return all[Math.floor(all.length / 2)]!;
      });
      if (kind === 'u') expect(widths[0]).toBeGreaterThan(400);
      else {
        expect(widths[0], name).toBeLessThan(110);
        expect(widths[1]! - widths[0]!, name).toBeGreaterThan(80);
        expect(widths[2]! - widths[1]!, name).toBeGreaterThan(100);
        expect(widths[2], name).toBeLessThan(480);
      }
    }
    const mouth = CANYONS[0]!.pieces[0]!;
    expect(Math.hypot(mouth.x, mouth.z + 3048)).toBeLessThan(6000);
    for (const p of CANYONS[0]!.pieces) if (p.at < 1500) expect(land.land(p.x, p.z)).toBeLessThan(20);
  });

  it.each(AIRCRAFT.map((a) => a.id))('lets a %s fly every canyon at 320 knots, below the rim, with a player\'s controls', (id) => {
    CANYONS.forEach(({ name }, run) => {
      const { why, off, g, warned } = flyCanyon(id, run, 165, 110);
      // PULL UP keeps quiet for a pilot who makes the bends.
      expect(warned, name).toBeLessThan(0.02);
      expect(why, name).toBe('');
      expect(off, name).toBeLessThan(25);
      // The walls ask for real turns, with something left for a player who is late.
      expect(g, name).toBeLessThan(6);
      if (CANYONS[run]!.kind !== 'u') expect(g, name).toBeGreaterThan(4);
    });
  }, 60_000);

  it('is the same whatever was asked before', () => {
    const [a, b] = [new Terrain(), new Terrain()];
    const spots = Array.from({ length: 300 }, (_, i) => [-15_000 + i * 97.3, -20_000 + ((i * 7919) % 300) * 55.1] as const);
    const first = spots.map(([x, z]) => a.land(x, z));
    const back = [...spots].reverse().map(([x, z]) => b.land(x, z)).reverse();
    expect(back).toEqual(first);
    // A corner of the grid is the shape itself.
    expect(a.land(-12_000 * 1, -375 * GRID)).toBeCloseTo(shapeOf(-12_000, -375 * GRID), 2);
  });
});

describe('flying over the land', () => {
  const peak = survey.reduce((a, b) => (b.h > a.h ? b : a));

  it('crashes a jet into a mountain, with a warning first', () => {
    const sim = new Simulation(jet('rafale'), { position: vec3(peak.x, peak.h - 500, peak.z + 7000), heading: 0, airspeed: 250, throttle: 0.9 }, HOME_BASE);
    let warned = Infinity;
    let i = 0;
    for (; i < 60 * STEP_RATE && !sim.flight.crashed; i++) {
      if (warned === Infinity && timeToLand(HOME_BASE, sim.flight.position, sim.flight.velocity, 4) < 4) warned = i;
      sim.step(idle({ gear: false, throttle: 0.9 }));
    }
    expect(sim.flight.crashed).toBe(true);
    expect((i - warned) * STEP).toBeGreaterThan(2);
    expect(sim.flight.position.y).toBeGreaterThan(500);
    expect(isBuried(HOME_BASE, sim.flight.position.x, sim.flight.position.y, sim.flight.position.z)).toBe(false);
  });

  it('warns in a canyon too, when a bend is missed', () => {
    const p = CANYONS[0]!.pieces.find((q) => q.at > 9000)!;
    const sim = new Simulation(jet('rafale'), { position: vec3(p.x, p.floor + 110, p.z), heading: Math.atan2(p.dx, -p.dz), airspeed: 165, throttle: 0.7 }, HOME_BASE);
    let [first, i] = [-1, 0];
    for (; i < 30 * STEP_RATE && !sim.flight.crashed; i++) {
      if (first < 0 && timeToImpact(HOME_BASE, sim.flight) < Infinity) first = i;
      sim.step(idle({ gear: false, throttle: 0.7 }));
    }
    expect(sim.flight.crashed).toBe(true);
    expect((i - first) * STEP).toBeGreaterThan(0.9);
  });

  it('gives no support on water', () => {
    const wet = survey.find((s) => s.h < SEA - 20 && Math.abs(s.x - 12_000) < 1500 && Math.abs(s.z + 6000) < 3000)!;
    const sim = new Simulation(jet('tejas'), { position: vec3(wet.x, SEA + 40, wet.z), heading: 0, airspeed: 90, throttle: 0 }, HOME_BASE);
    for (let i = 0; i < 40 * STEP_RATE && !sim.flight.crashed; i++) sim.step(idle({ gear: true, throttle: 0 }));
    expect(sim.flight.crashReason).toBe('HIT THE WATER');
  });

  it('hides a jet behind a mountain from a seeker, and bullets stop in the ground', () => {
    const [a, b] = [vec3(peak.x - 5000, peak.h - 700, peak.z), vec3(peak.x + 5000, peak.h - 700, peak.z)];
    expect(isClear(HOME_BASE, a, b)).toBe(false);
    expect(isClear(HOME_BASE, { ...a, y: HIGHEST + 10 }, { ...b, y: HIGHEST + 10 })).toBe(true);
    expect(isBuried(HOME_BASE, peak.x, peak.h - 50, peak.z)).toBe(true);
  });

  it('keeps the jet on the main screen clear of the hills', () => {
    const { x, z } = { x: 0, z: -1524 };
    for (let a = 0; a < 360; a++) expect(1500 - surfaceAt(HOME_BASE, x + PATROL_RADIUS * Math.cos(a), z + PATROL_RADIUS * Math.sin(a))).toBeGreaterThan(500);
  });

  it('starts every fight well above the ground', () => {
    const chance = seeded(3);
    for (const middle of [{ x: 0, z: -1500 }, { x: peak.x, z: peak.z }]) for (let i = 0; i < 200; i++) {
      const { position: p } = placeInArena(middle, chance, HOME_BASE);
      expect(p.y - surfaceAt(HOME_BASE, p.x, p.z)).toBeGreaterThan(699);
    }
  });

  it.each([['the canyons', -6000, -16_000], ['the big mountains', 25_000, -12_000], ['the mountains by the base', -11_000, 0]] as const)('an enemy fights over %s without flying into them', (_, x, z) => {
    let [crashes, seconds] = [0, 0];
    for (let seed = 1; seed <= 6; seed++) for (const level of ['normal', 'hard'] as const) {
      const start = vec3(x + seed * 700, surfaceAt(HOME_BASE, x + seed * 700, z) + 900, z);
      const player = new Simulation(jet('fa-18e'), { position: start, heading: seed, airspeed: 200, throttle: 0.7 }, HOME_BASE);
      const combat = new Combat(player, jet(seed % 2 ? 'tejas' : 'su-30mki'), level, MISSILE, seed, FLARE);
      const pilot = new Drone(start.y, HOME_BASE);
      let down = false;
      for (let i = 0; i < 60 * STEP_RATE; i++) {
        player.step(pilot.next(player.flight, STEP));
        // The player cannot be shot down here: this is about the land.
        combat.me.health = 100;
        combat.step(false);
        const { crashed, crashReason } = combat.enemy.flight;
        if (crashed && !down && crashReason !== 'HIT THE OTHER JET') crashes++;
        down = crashed;
      }
      seconds += 60;
    }
    // Real pilots hit mountains too, but hardly ever.
    expect(crashes, `${crashes} in ${seconds} s`).toBeLessThanOrEqual(1);
  }, 60_000);
});

describe('drawing the land', () => {
  it('draws close by exactly what is solid', () => {
    const [x, z] = [-8 * FINEST, -10 * FINEST];
    const { heights } = buildPatch(shapeOf, x, z, FINEST);
    const [index, corners] = [patchIndex(), patchCorners()];
    const place = (at: number): number[] => [(corners[2 * at]! * FINEST) / SQUARES, heights[2 * at]!, (corners[2 * at + 1]! * FINEST) / SQUARES];
    for (let t = 0; t < index.length; t += 3 * 7) {
      // The middle of each triangle, where a cut the other way would show.
      const middle = [0, 1, 2].map((k) => [0, 1, 2].reduce((sum, c) => sum + place(index[t + c]!)[k]! / 3, 0));
      expect(land.land(x + middle[0]!, z + middle[2]!)).toBeCloseTo(middle[1]!, 1);
    }
  });

  it('covers each patch with every square once, and keeps slopes true', () => {
    const index = patchIndex();
    const squares = new Set(Array.from({ length: index.length / 6 }, (_, k) => index[6 * k]!));
    expect(squares.size).toBe(SQUARES * SQUARES);
    const { slope, heights } = buildPatch(shapeOf, -8 * FINEST, -10 * FINEST, FINEST);
    const [at, step] = [30 * (SQUARES + 1) + 20, FINEST / SQUARES];
    expect((slope[4 * at]! / 32_767) * STEEPEST).toBeCloseTo((heights[2 * (at + 1)]! - heights[2 * (at - 1)]!) / (2 * step), 3);
  });

  it('melts each patch into exactly the coarser one next to it', () => {
    const fine = buildPatch(shapeOf, -8192, -18_432, FINEST);
    const wide = buildPatch(shapeOf, -8192, -18_432, FINEST * 2);
    for (let j = 0; j <= SQUARES; j += 2) for (let i = 0; i <= SQUARES; i += 2) {
      expect(fine.heights[2 * (j * (SQUARES + 1) + i) + 1]).toBeCloseTo(wide.heights[2 * ((j / 2) * (SQUARES + 1) + i / 2)]!, 3);
    }
  });

  it('covers the map once, fine close by, with no gap where two levels meet', () => {
    // A patch has melted wholly by the time it touches a coarser one, and that one has not begun to.
    expect(REACH * (2 * MELT - 1)).toBeGreaterThan(2 * Math.SQRT2);
    const whole = FINEST * 2 ** (LEVELS - 1);
    for (const eye of [{ x: 0, z: 0 }, { x: -7321, z: -15_777 }, { x: 25_000, z: -12_000 }]) for (const up of [2, 3000, 12_000]) {
      const drawn = chooseSquares(eye, up, () => true, () => { throw new Error('nothing is missing'); });
      expect(drawn.reduce((sum, s) => sum + s.size ** 2, 0)).toBe(whole ** 2);
      expect(drawn.length).toBeLessThan(420);
      for (const s of drawn) if (distanceTo(s, eye, up) < FINEST * REACH * 0.9) expect(s.level).toBe(0);
    }
  });

  it('draws the coarse patch until all four finer ones are there', () => {
    const missing: number[] = [];
    const drawn = chooseSquares({ x: 0, z: 0 }, 10, (s) => s.level >= 4, (s) => missing.push(s.level));
    expect(drawn.every((s) => s.level >= 4)).toBe(true);
    expect(new Set(missing)).toEqual(new Set([3]));
  });
});
