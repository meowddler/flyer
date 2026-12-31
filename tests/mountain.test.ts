import { Box3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE, MOUNTAIN_BASE } from '../src/data/airfields';
import { build } from '../src/render/buildings';
import { isPlain } from '../src/render/environment';
import { plantTrees } from '../src/render/trees';
import { floorOf, fromOutpost, inBuilding, inOutline, isPaved, runwayNames, startAtBase, surfaceAt, toOutpost } from '../src/sim/airfield';
import { CANYONS } from '../src/sim/canyons';
import { vec3 } from '../src/sim/math';
import { Simulation, STEP_RATE } from '../src/sim/simulation';
import { COLD, SECOND_BASE } from '../src/sim/terrain';
import { idle } from './pilot';

const base = HOME_BASE.others[0]!;
const { buildings } = MOUNTAIN_BASE;
const caverns = buildings.filter((b) => b.name?.startsWith('SHELTER'));
const gate = buildings.find((b) => b.kind === 'arch')!;
/** The arch, its posts and the walls that end at it. */
const isGate = (b: { x: number; z: number }): boolean => b.z > 1750;
/** Down on the valley floor, and not part of the wall round it. */
const block = buildings.filter((b) => !b.up && !['wall', 'watch', 'arch'].includes(b.kind) && Math.hypot(b.x - gate.x, b.z - gate.z) > 60);
/** The height of the land at a spot of the base's own axes, over its own ground. */
const over = (x: number, z: number): number => surfaceAt(HOME_BASE, ...fromOutpost(base, x, z)) - base.height;
const heading = (base.turn * Math.PI) / 180;

describe('the mountain base', () => {
  it('has one runway along the valley, on level ground with everything else that is not up on a shelf', () => {
    expect(MOUNTAIN_BASE.runways).toHaveLength(1);
    const [r] = MOUNTAIN_BASE.runways;
    expect(r.maxZ - r.minZ).toBe(2750);
    expect(runwayNames(MOUNTAIN_BASE, 0)).toEqual({ south: '01', north: '19' });
    // In line with the valley, to a degree.
    const valley = CANYONS.find((c) => c.name === 'valley')!.pieces.filter((p) => Math.hypot(p.x - base.x, p.z - base.z) < 6000);
    const [a, b] = [valley[0]!, valley.at(-1)!];
    expect(Math.abs(Math.atan2(a.x - b.x, b.z - a.z) - heading)).toBeLessThan(0.02);
    for (let x = -30; x <= 30; x += 15) for (let z = -7000; z <= 7000; z += 20) expect(over(x, z)).toBeCloseTo(0, 3);
    for (const { points } of [...MOUNTAIN_BASE.taxiways, ...MOUNTAIN_BASE.roads]) for (const [x, z] of points) expect(over(x, z), `${x} ${z}`).toBeCloseTo(0, 3);
    for (const b of buildings) if (b.kind !== 'cavern') for (const [x, z] of [...floorOf(b), [b.x, b.z] as const]) expect(Math.abs(over(x, z) - (b.up ?? 0)), `${b.kind} ${b.x} ${b.z}`).toBeLessThan(0.4);
  });

  it('has room to come and go at both ends: wide level ground, and nothing above a shallow climb', () => {
    for (const way of [-1, 1]) for (let z = 1400; z <= 6500; z += 100) for (let x = -550; x <= 550; x += 50) {
      expect(over(x, way * z), `${x} ${way * z}`).toBeLessThan(5);
    }
    // A loaded transport climbs at least 1 in 30, and has 7 km and more before the valley bends.
    for (const way of [-1, 1]) for (let z = 1375; z <= 7600; z += 50) for (const x of [-60, 0, 60]) expect(over(x, way * z)).toBeLessThan(5 + (z - 1375) / 30);
    // The floor beside the base is about 1.6 km wide.
    const wide = Array.from({ length: 300 }, (_, i) => (i - 150) * 10).filter((x) => over(x, 0) < 1).length * 10;
    expect(wide).toBeGreaterThan(1500);
    expect(wide).toBeLessThan(1900);
  });

  it('takes a C-17, 52 m wide: on the runway, along the taxiway and on the cargo apron', () => {
    const wing = 26;
    const free = (x: number, z: number): void => {
      for (let w = -wing; w <= wing; w += 4) for (const [a, b] of [[x + w, z], [x, z + w]] as const) expect(inBuilding(MOUNTAIN_BASE, a, 5, b), `${a} ${b}`).toBe(false);
    };
    for (let z = -1350; z <= 1350; z += 10) free(0, z);
    for (const { points } of MOUNTAIN_BASE.taxiways.slice(0, 1)) for (const [x, z] of points) free(x, z);
    for (let z = -1250; z <= 1250; z += 10) free(180, z);
    for (const z of [355, 455]) for (let x = 200; x <= 350; x += 10) {
      free(x, z);
      expect(isPaved(MOUNTAIN_BASE, x, z)).toBe(true);
    }
  });

  it('is compact: one block on the east side, between the taxiway and the rock', () => {
    for (const b of block) {
      expect(b.x, `${b.kind} ${b.z}`).toBeGreaterThan(200);
      expect(b.x, `${b.kind} ${b.z}`).toBeLessThan(490);
      expect(Math.abs(b.z), b.kind).toBeLessThan(880);
      // Nothing stands alone: a neighbour within 115 m.
      expect(block.some((o) => o !== b && Math.hypot(o.x - b.x, o.z - b.z) < 115), `${b.kind} ${b.x} ${b.z}`).toBe(true);
    }
    const p = MOUNTAIN_BASE.boundary;
    expect(Math.abs(p.reduce((sum, [x, z], i) => sum + x * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * z, 0)) / 2e6).toBeLessThan(3);
    for (const site of ['helicopters', 'supplies', 'vehicles', 'power'] as const) expect(block.some((b) => b.site === site), site).toBe(true);
  });

  it('lies between high peaks, with its missiles up on the slopes and the ways in open', () => {
    let top = 0;
    for (let a = 0; a < 6.28; a += 0.05) for (let r = 1500; r < 3500; r += 100) top = Math.max(top, over(Math.cos(a) * r, Math.sin(a) * r));
    expect(top).toBeGreaterThan(2500);
    for (const z of [-900, 0, 900]) for (const side of [-1, 1]) expect(Math.max(...Array.from({ length: 20 }, (_, i) => over(side * (500 + i * 80), z)))).toBeGreaterThan(240);
    const up = buildings.filter((b) => b.site === 'missiles');
    expect(up.filter((b) => b.kind === 'launcher')).toHaveLength(12);
    for (const b of up) expect(b.up).toBeGreaterThan(300);
    // Nothing solid stands on the canyon floors that lead in, but the airbase itself further than 300 m from the runway.
    for (const { name, pieces } of CANYONS) if (name === 'valley' || name === 'east') for (const p of pieces) {
      for (const h of [60, 110]) expect(inBuilding(HOME_BASE, p.x, base.height + h, p.z)).toBe(false);
    }
  });

  it('has shelters in the rock: a jet rolls out of one by itself, and the mountain above is solid', () => {
    expect(caverns).toHaveLength(4);
    for (const b of caverns) {
      const [x, z] = fromOutpost(base, b.x, b.z);
      expect(isPaved(HOME_BASE, x, z)).toBe(true);
      expect(surfaceAt(HOME_BASE, x, z)).toBe(base.height);
      expect(inBuilding(HOME_BASE, x, base.height + 4, z)).toBe(false);
      expect(inBuilding(HOME_BASE, x, base.height + 12, z)).toBe(true);
      // Rock over its back and on both sides.
      expect(HOME_BASE.land.land(x + 16, z)).toBeGreaterThan(base.height + 14);
      for (const side of [-1, 1]) expect(over(b.x + 14, b.z + side * 40)).toBeGreaterThan(14);
    }
  });

  it.each(AIRCRAFT.map((a) => [a.name, a] as const))('lets a %s roll out of a shelter, and take off both ways', (_, spec) => {
    // Its own, as a free flight from here begins.
    const start = startAtBase(HOME_BASE, base, spec.id, 'shelter');
    const own = caverns.find((c) => Math.hypot(...toOutpost(base, start.position.x, start.position.z).map((v, i) => v - [c.x, c.z][i]!)) < 15)!;
    expect(own.x).toBe(caverns[1]!.x);
    const parked = new Simulation(spec, start, HOME_BASE);
    for (let i = 0; i < 12 * STEP_RATE; i++) parked.step(idle({ throttle: i < 6 * STEP_RATE ? 0.4 : 0, speedBrake: i > 7 * STEP_RATE }));
    expect(parked.flight.crashReason).toBe('');
    expect(isPaved(HOME_BASE, parked.flight.position.x, parked.flight.position.z)).toBe(true);
    expect(toOutpost(base, parked.flight.position.x, parked.flight.position.z)[0]).toBeLessThan(caverns[1]!.x - 25);
    for (const way of [1, -1]) {
      const [sx, sz] = fromOutpost(base, 0, way * 1325);
      if (way > 0) expect(startAtBase(HOME_BASE, base, spec.id, 'runway').position).toMatchObject({ x: sx, z: sz });
      const sim = new Simulation(spec, { position: vec3(sx, base.height, sz), heading: heading + (way > 0 ? 0 : Math.PI), airspeed: 0, throttle: 0, onGround: true }, HOME_BASE);
      for (let i = 0; i < 30 * STEP_RATE && !sim.flight.crashed && sim.flight.position.y < base.height + 60; i++) sim.step(idle({ throttle: 1 }));
      expect(sim.flight.crashReason).toBe('');
      expect(sim.flight.position.y).toBeGreaterThan(base.height + 40);
    }
  });

  it('gives every jet a shelter of its own', () => {
    expect(new Set(AIRCRAFT.map((a) => startAtBase(HOME_BASE, base, a.id, 'shelter').position.z)).size).toBe(AIRCRAFT.length);
  });

  it('can be bombed, has no homes, and is drawn where it is solid', () => {
    for (const site of ['fuel', 'ammunition', 'helicopters', 'command', 'missiles'] as const) expect(buildings.some((b) => b.site === site), site).toBe(true);
    for (const b of buildings) {
      const box = new Box3().setFromObject(build({ ...b, facing: 0 }));
      expect(Math.abs(box.max.y - (b.up ?? 0) - b.height - (b.kind === 'tower' ? 5.6 : 0)), b.kind).toBeLessThan(0.2);
      if (b.up) continue;
      const others = { ...MOUNTAIN_BASE, buildings: buildings.filter((o) => o !== b && !(b.kind === 'wall' && o.kind === 'wall') && !(isGate(b) && isGate(o))) };
      for (const [x, z] of [...floorOf({ ...b, width: b.width - 0.6, depth: b.depth - 0.6 }), [b.x, b.z] as const]) {
        expect(inBuilding(others, x, 1, z), `${b.kind} ${b.x} ${b.z}`).toBe(false);
        if (!b.open && !['helicopter', 'truck', 'plough', 'arch'].includes(b.kind)) expect(isPaved(MOUNTAIN_BASE, x, z), `${b.kind} ${b.x} ${b.z}`).toBe(false);
      }
      expect(inOutline(MOUNTAIN_BASE.boundary, b.x, b.z) || b.kind === 'cavern' || b.kind === 'watch' || b.kind === 'wall' || b.z > 1700, `${b.kind} ${b.x} ${b.z}`).toBe(true);
    }
  });

  it('has no trees, nor has the snow anywhere round it', () => {
    expect(plantTrees(MOUNTAIN_BASE)).toHaveLength(0);
    for (let x = -9000; x <= 9000; x += 250) for (let z = -9000; z <= 9000; z += 250) if (Math.hypot(x, z) < 9000) expect(isPlain(HOME_BASE, COLD.x + x, COLD.z + z)).toBe(false);
  });

  it('leaves the home base as it was', () => {
    expect(surfaceAt(HOME_BASE, 500, -1500)).toBe(0);
    expect(toOutpost(base, ...fromOutpost(base, 123, -456)).map((v) => Math.round(v * 1000) / 1000)).toEqual([123, -456]);
    expect(SECOND_BASE.x - 2600).toBeGreaterThan(10_000);
  });
});
