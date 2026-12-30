import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE } from '../src/data/airfields';
import { canyonName, toLand, toMap } from '../src/hud/map';
import { onEscape } from '../src/hud/pages';
import { placeOf, readSettings } from '../src/input/settings';
import { MAP_SIZE, MAP_SPAN, paintMap } from '../src/render/map-picture';
import { surfaceAt, timeToLand } from '../src/sim/airfield';
import { CANYONS, nearestCanyon } from '../src/sim/canyons';
import { dropAt } from '../src/sim/drop';
import { seeded, vec3 } from '../src/sim/math';
import { Simulation, STEP } from '../src/sim/simulation';
import { MAP, SEA, shapeOf } from '../src/sim/terrain';
import { idle } from './pilot';

describe('starting from the map', () => {
  it('puts a low start by a canyon into it, along it, the way the player points', () => {
    CANYONS.forEach(({ pieces }, run) => {
      const p = pieces[Math.floor(pieces.length * 0.6)]!;
      const along = Math.atan2(p.dx, -p.dz);
      for (const [asked, way] of [[along + 0.5, along], [along + Math.PI - 0.6, along + Math.PI]] as const) {
        const { spawn, canyon } = dropAt(HOME_BASE, p.x - p.dz * 200, p.z + p.dx * 200, asked, 'low');
        expect(canyonName(canyon!)).toBe(canyonName(run));
        expect(Math.cos(spawn.heading - way)).toBeGreaterThan(0.9);
        expect(nearestCanyon(spawn.position.x, spawn.position.z, 100)).not.toBeNull();
        // Below the rim, with time to look round.
        expect(spawn.position.y - surfaceAt(HOME_BASE, spawn.position.x, spawn.position.z)).toBeLessThan(180);
        const v = vec3(Math.sin(spawn.heading) * spawn.airspeed, 0, -Math.cos(spawn.heading) * spawn.airspeed);
        expect(timeToLand(HOME_BASE, spawn.position, v, 4)).toBeGreaterThan(1.5);
      }
    });
  });

  it('never starts anybody in the ground or just before it, anywhere on the map', () => {
    const chance = seeded(5);
    for (let i = 0; i < 400; i++) {
      const height = (['low', 'medium', 'high'] as const)[i % 3]!;
      const { spawn, canyon } = dropAt(HOME_BASE, MAP.x + (chance() - 0.5) * MAP_SPAN, MAP.z + (chance() - 0.5) * MAP_SPAN, chance() < 0.3 ? null : chance() * 6.28, height);
      if (canyon !== null) continue;
      const sim = new Simulation(AIRCRAFT[i % AIRCRAFT.length]!, spawn, HOME_BASE);
      for (let t = 0; t < 5; t += STEP) sim.step(idle({ gear: false, throttle: spawn.throttle }));
      expect(sim.flight.crashed).toBe(false);
    }
  });

  it('turns a click into the spot on the land and back', () => {
    const { px, py } = toMap(-3400, 1234, 700);
    const back = toLand(px, py, 700);
    expect(back.x).toBeCloseTo(-3400, 6);
    expect(back.z).toBeCloseTo(1234, 6);
    expect(toMap(0, -3048, 700).py).toBeLessThan(toMap(0, 0, 700).py);
  });

  it('paints sea blue and land not', () => {
    const row = Math.round(toMap(0, -8000, MAP_SIZE).py);
    const strip = paintMap(shapeOf, row, row + 1);
    expect(strip.length).toBe(MAP_SIZE * 4);
    for (const x of [-26_000, -3000, 12_000, 20_000]) {
      const i = Math.round(toMap(x, 0, MAP_SIZE).px);
      const at = toLand(i, row, MAP_SIZE);
      expect(strip[i * 4 + 2]! > strip[i * 4]!).toBe(shapeOf(at.x, at.z) < SEA);
    }
  });

  it('is left with Esc, counts as a start in the air, and is not remembered', () => {
    expect(onEscape({ opening: false, choosing: false, map: true, page: null, started: true })).toBe('leave-map');
    expect(placeOf({ mode: 'free', start: 'map' })).toBe('air');
    expect(readSettings('{"start":"map"}').start).toBe('air');
    expect(readSettings(null).keys.map).toEqual(['KeyL']);
  });
});
