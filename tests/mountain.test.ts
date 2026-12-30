import { Box3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE, MOUNTAIN_BASE } from '../src/data/airfields';
import { build } from '../src/render/buildings';
import { firShape, plantTrees } from '../src/render/trees';
import { floorOf, fromOutpost, inBuilding, inOutline, isPaved, middleOf, runwayNames, surfaceAt, toOutpost } from '../src/sim/airfield';
import { CANYONS } from '../src/sim/canyons';
import { vec3 } from '../src/sim/math';
import { Simulation, STEP_RATE } from '../src/sim/simulation';
import { SECOND_BASE } from '../src/sim/terrain';
import { idle } from './pilot';

const base = HOME_BASE.others[0]!;
const { buildings } = MOUNTAIN_BASE;
const caverns = buildings.filter((b) => b.kind === 'cavern');
/** The height of the land at a spot of the base's own axes, over its own ground. */
const over = (x: number, z: number): number => surfaceAt(HOME_BASE, ...fromOutpost(base, x, z)) - base.height;
const heading = (base.turn * Math.PI) / 180;

describe('the mountain base', () => {
  it('has one runway along the valley, on level ground with everything else that is not up on a shelf', () => {
    expect(MOUNTAIN_BASE.runways).toHaveLength(1);
    const [r] = MOUNTAIN_BASE.runways;
    expect(r.maxZ - r.minZ).toBe(2400);
    expect(runwayNames(MOUNTAIN_BASE, 0)).toEqual({ south: '01', north: '19' });
    // Within 12 degrees of the way the valley runs there.
    const valley = CANYONS.find((c) => c.name === 'valley')!.pieces.filter((p) => Math.hypot(p.x - base.x, p.z - base.z) < 1200);
    const [a, b] = [valley[0]!, valley.at(-1)!];
    expect(Math.abs(Math.atan2(a.x - b.x, b.z - a.z) - heading)).toBeLessThan(0.21);
    for (let x = -30; x <= 30; x += 15) for (let z = -1500; z <= 1500; z += 20) expect(over(x, z)).toBeCloseTo(0, 3);
    for (const { points } of [...MOUNTAIN_BASE.taxiways, ...MOUNTAIN_BASE.roads]) for (const [x, z] of points) expect(over(x, z), `${x} ${z}`).toBeCloseTo(0, 3);
    for (const b of buildings) if (b.kind !== 'cavern') for (const [x, z] of [...floorOf(b), [b.x, b.z] as const]) expect(Math.abs(over(x, z) - (b.up ?? 0)), `${b.kind} ${b.x} ${b.z}`).toBeLessThan(0.4);
  });

  it('lies between high peaks, with its missiles up on the slopes and the ways in open', () => {
    let top = 0;
    for (let a = 0; a < 6.28; a += 0.05) for (let r = 1500; r < 3500; r += 100) top = Math.max(top, over(Math.cos(a) * r, Math.sin(a) * r));
    expect(top).toBeGreaterThan(2500);
    for (const z of [-900, 0, 900]) for (const side of [-1, 1]) expect(Math.max(...Array.from({ length: 20 }, (_, i) => over(side * (900 + i * 60), z)))).toBeGreaterThan(350);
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
    const [x, z] = fromOutpost(base, caverns[1]!.x, caverns[1]!.z);
    const parked = new Simulation(spec, { position: vec3(x, base.height, z), heading: heading - Math.PI / 2, airspeed: 0, throttle: 0, onGround: true }, HOME_BASE);
    for (let i = 0; i < 12 * STEP_RATE; i++) parked.step(idle({ throttle: i < 6 * STEP_RATE ? 0.4 : 0, speedBrake: i > 7 * STEP_RATE }));
    expect(parked.flight.crashReason).toBe('');
    expect(isPaved(HOME_BASE, parked.flight.position.x, parked.flight.position.z)).toBe(true);
    expect(toOutpost(base, parked.flight.position.x, parked.flight.position.z)[0]).toBeLessThan(caverns[1]!.x - 25);
    for (const way of [1, -1]) {
      const [sx, sz] = fromOutpost(base, 0, way * 1150);
      const sim = new Simulation(spec, { position: vec3(sx, base.height, sz), heading: heading + (way > 0 ? 0 : Math.PI), airspeed: 0, throttle: 0, onGround: true }, HOME_BASE);
      for (let i = 0; i < 30 * STEP_RATE && !sim.flight.crashed && sim.flight.position.y < base.height + 60; i++) sim.step(idle({ throttle: 1 }));
      expect(sim.flight.crashReason).toBe('');
      expect(sim.flight.position.y).toBeGreaterThan(base.height + 40);
    }
  });

  it('can be bombed, has no homes, and is drawn where it is solid', () => {
    for (const site of ['fuel', 'ammunition', 'helicopters', 'command', 'missiles'] as const) expect(buildings.some((b) => b.site === site), site).toBe(true);
    for (const b of buildings) {
      const box = new Box3().setFromObject(build({ ...b, facing: 0 }));
      expect(Math.abs(box.max.y - (b.up ?? 0) - b.height - (b.kind === 'tower' ? 5.6 : 0)), b.kind).toBeLessThan(0.2);
      if (b.up) continue;
      const others = { ...MOUNTAIN_BASE, buildings: buildings.filter((o) => o !== b) };
      for (const [x, z] of [...floorOf({ ...b, width: b.width - 0.6, depth: b.depth - 0.6 }), [b.x, b.z] as const]) {
        expect(inBuilding(others, x, 1, z), `${b.kind} ${b.x} ${b.z}`).toBe(false);
        if (!b.open && b.kind !== 'helicopter') expect(isPaved(MOUNTAIN_BASE, x, z), `${b.kind} ${b.x} ${b.z}`).toBe(false);
      }
      expect(inOutline(MOUNTAIN_BASE.boundary, b.x, b.z) || b.kind === 'cavern' || b.kind === 'watch', `${b.kind} ${b.x} ${b.z}`).toBe(true);
    }
  });

  it('has firs on the valley floor only, clear of the runway', () => {
    const trees = plantTrees(MOUNTAIN_BASE);
    expect(trees.length).toBeGreaterThan(400);
    expect(trees.length).toBeLessThan(5000);
    for (const { x, z } of trees) {
      // The foot of a slope may cover a root.
      expect(over(x, z)).toBeLessThan(2.5);
      expect(Math.abs(x - middleOf(MOUNTAIN_BASE.runways[0]).x)).toBeGreaterThan(110);
      expect(isPaved(MOUNTAIN_BASE, x, z) || inBuilding(MOUNTAIN_BASE, x, 1, z)).toBe(false);
    }
    expect(firShape(2).getAttribute('position').count).toBeLessThan(firShape(0).getAttribute('position').count / 3);
  });

  it('leaves the home base as it was', () => {
    expect(surfaceAt(HOME_BASE, 500, -1500)).toBe(0);
    expect(toOutpost(base, ...fromOutpost(base, 123, -456)).map((v) => Math.round(v * 1000) / 1000)).toEqual([123, -456]);
    expect(SECOND_BASE.x - 2600).toBeGreaterThan(10_000);
  });
});
