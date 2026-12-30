import { Box3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE } from '../src/data/airfields';
import { build } from '../src/render/buildings';
import { type Airfield, type Building, inBuilding, inOutline, inside, isPaved, middleOf, pavementOf, roadsOf, runwayNames, startOf } from '../src/sim/airfield';
import { Simulation, STEP_RATE } from '../src/sim/simulation';
import { idle } from './pilot';

const isHome = (b: Building): boolean => b.kind === 'bungalow' || b.kind === 'duplex';

/** Every spot, on a 5 m grid, that wheels can roll to from the start without leaving the pavement or meeting a building. */
const reached = ((): Set<string> => {
  const free = (i: number, j: number): boolean => isPaved(HOME_BASE, i * 5, j * 5) && !inBuilding(HOME_BASE, i * 5, 2, j * 5);
  const { x, z } = HOME_BASE.starts.runway.position;
  const queue: [number, number][] = [[Math.round(x / 5), Math.round(z / 5)]];
  const seen = new Set([queue[0]!.join()]);
  for (let next = queue.pop(); next; next = queue.pop()) {
    for (const [i, j] of [[next[0] + 1, next[1]], [next[0] - 1, next[1]], [next[0], next[1] + 1], [next[0], next[1] - 1]] as const) {
      if (seen.has(`${i},${j}`) || !free(i, j)) continue;
      seen.add(`${i},${j}`);
      queue.push([i, j]);
    }
  }
  return seen;
})();
const canReach = (x: number, z: number): boolean => {
  const [i, j] = [Math.round(x / 5), Math.round(z / 5)];
  return [-1, 0, 1].some((a) => [-1, 0, 1].some((b) => reached.has(`${i + a},${j + b}`)));
};

describe('the airbase', () => {
  it('has two parallel runways, far enough apart for a taxiway between them', () => {
    expect(HOME_BASE.runways).toHaveLength(2);
    const [a, b] = HOME_BASE.runways.map((r) => middleOf(r).x) as [number, number];
    expect(Math.abs(a - b)).toBeGreaterThan(632);
  });

  it('joins every runway, taxiway, apron and shelter by pavement', () => {
    for (const area of HOME_BASE.runways) expect(canReach(middleOf(area).x, middleOf(area).z), JSON.stringify(area)).toBe(true);
    for (const apron of HOME_BASE.aprons) {
      const [x, z] = [0, 1].map((k) => apron.reduce((sum, p) => sum + p[k]!, 0) / apron.length) as [number, number];
      expect(canReach(x, z), `apron ${x} ${z}`).toBe(true);
    }
    for (const { points } of HOME_BASE.taxiways) for (const [x, z] of points) expect(canReach(x, z), `${x} ${z}`).toBe(true);
    for (const b of HOME_BASE.buildings.filter((s) => s.kind === 'shelter' || s.kind === 'hangar')) {
      const angle = (b.facing * Math.PI) / 180;
      const out = b.depth / 2 + 6;
      expect(canReach(b.x + Math.sin(angle) * out, b.z - Math.cos(angle) * out), `${b.kind} ${b.x} ${b.z}`).toBe(true);
    }
  });

  it('paves the slanted turn-offs and leaves the grass between them', () => {
    expect(isPaved(HOME_BASE, 80.75, -2020)).toBe(true);
    expect(isPaved(HOME_BASE, 80.75, -2250)).toBe(false);
    expect(isPaved(HOME_BASE, 300, -600)).toBe(false);
  });

  it('draws every building where the simulation has it', () => {
    for (const b of HOME_BASE.buildings) {
      const drawn = build({ ...b, facing: 0 });
      drawn.updateMatrixWorld(true);
      const box = new Box3().setFromObject(drawn);
      expect(box.min.y, b.kind).toBeGreaterThan(-0.1);
      expect(Math.abs(box.max.y - b.height - (b.kind === 'tower' ? 5.6 : 0)), b.kind).toBeLessThan(0.2);
      expect(Math.abs(box.max.x - box.min.x - b.width * (b.kind === 'tower' ? 1.3 : 1)), b.kind).toBeLessThan(2.6);
      // A front that looks north has its door on the north side, and turns clockwise as a compass does.
      expect(build(b).rotation.y).toBeCloseTo((-b.facing * Math.PI) / 180, 6);
    }
  });

  it('has barriers 12 to 15 feet high, and turned shelters that are solid only under their arch', () => {
    const walls = HOME_BASE.buildings.filter((b) => b.kind === 'wall');
    expect(walls.length).toBeGreaterThan(20);
    for (const { height } of walls) {
      expect(height * 3.28084).toBeGreaterThan(12);
      expect(height * 3.28084).toBeLessThan(15);
    }
    for (const b of HOME_BASE.buildings.filter((s) => s.kind === 'shelter')) {
      const angle = (b.facing * Math.PI) / 180;
      const [x, z] = [b.x + Math.cos(angle) * 11, b.z + Math.sin(angle) * 11];
      expect(inBuilding(HOME_BASE, x, 2, z)).toBe(true);
      expect(inBuilding(HOME_BASE, x, 7, z)).toBe(false);
      expect(inBuilding(HOME_BASE, b.x, 7, b.z)).toBe(true);
    }
  });

  /** Spots all over a building's floor, in from its walls. */
  const floor = ({ x, z, width, depth, facing }: Building): [number, number][] => {
    const angle = (facing * Math.PI) / 180;
    const spots: [number, number][] = [];
    for (let u = -width / 2 + 0.5; u <= width / 2; u += 3) for (let v = -depth / 2 + 0.5; v <= depth / 2; v += 3) {
      spots.push([x + u * Math.cos(angle) - v * Math.sin(angle), z + u * Math.sin(angle) + v * Math.cos(angle)]);
    }
    return spots;
  };

  it('keeps buildings out of each other, and off the roads and taxiways', () => {
    const plain = HOME_BASE.buildings.filter((b) => isHome(b) || b.kind === 'block' || b.kind === 'watch' || b.kind === 'tower');
    expect(plain.length).toBeGreaterThan(150);
    for (const b of plain) {
      const others = { ...HOME_BASE, buildings: HOME_BASE.buildings.filter((o) => o !== b && Math.hypot(o.x - b.x, o.z - b.z) < o.width + o.depth + b.width + b.depth) };
      for (const [x, z] of floor(b)) {
        expect(isPaved(HOME_BASE, x, z), `${b.kind} ${b.x} ${b.z}`).toBe(false);
        expect(inBuilding(others, x, 1, z), `${b.kind} ${b.x} ${b.z}`).toBe(false);
      }
    }
  });

  it('is walled in: nobody drives out but through the gate, and the homes have a wall and a gate of their own', () => {
    const free = (x: number, z: number): boolean => !inBuilding(HOME_BASE, x, 1, z);
    /** Everywhere a car could get to from a spot, on a 4 m grid, with what counts as shut. */
    const roam = (from: [number, number], shut: (x: number, z: number) => boolean): ((x: number, z: number) => boolean) => {
      const seen = new Set<number>();
      const key = (i: number, j: number): number => (i + 2000) * 8000 + j + 4000;
      const queue: [number, number][] = [[Math.round(from[0] / 4), Math.round(from[1] / 4)]];
      for (let at = queue.pop(); at; at = queue.pop()) {
        const [i, j] = at;
        if (seen.has(key(i, j)) || Math.abs(i * 4 - 1300) > 2100 || Math.abs(j * 4 + 1450) > 2900) continue;
        // Walls are thin, so the way from one spot to the next is tried in small steps.
        seen.add(key(i, j));
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          let open = true;
          for (let k = 0.4; k <= 4 && open; k += 0.4) open = free(i * 4 + a * k, j * 4 + b * k) && !shut(i * 4 + a * k, j * 4 + b * k);
          if (open) queue.push([i + a, j + b]);
        }
      }
      return (x, z) => seen.has(key(Math.round(x / 4), Math.round(z / 4)));
    };
    const mainGate = (x: number, z: number): boolean => Math.hypot(x - 2770, z + 1720) < 14;
    const innerGate = (x: number, z: number): boolean => Math.hypot(x - 1270, z + 1560) < 13;
    const home = roam([1400, -1592], (x, z) => mainGate(x, z) || innerGate(x, z));
    expect(home(1850, -1690)).toBe(true);
    expect(home(1216, -1000)).toBe(false);
    expect(home(3000, -1735)).toBe(false);
    for (const b of HOME_BASE.buildings.filter(isHome)) expect([0, 1, 2, 3].some((k) => {
      const [dx, dz] = [Math.sin((k * Math.PI) / 2) * 16, Math.cos((k * Math.PI) / 2) * 16];
      return home(b.x + dx, b.z + dz);
    }), `house ${b.x} ${b.z}`).toBe(true);
  }, 30_000);

  it('keeps homes to the right of both runways, never before or behind one', () => {
    for (const b of HOME_BASE.buildings.filter(isHome)) {
      for (const r of HOME_BASE.runways) expect(b.x - middleOf(r).x).toBeGreaterThan(190);
      expect(inOutline(HOME_BASE.homes, b.x, b.z)).toBe(true);
    }
  });

  it('has quarters on both sides of the main road, about as big as the technical side, with a school', () => {
    const road = HOME_BASE.roads.find((r) => r.width >= 12)!;
    for (const [x, z] of [[1270, -1560], [2770, -1720]] as const) expect(road.points.some((p) => p[0] === x && p[1] === z)).toBe(true);
    // Coming in by the main gate: officers on the right, which is north, and duplexes on the left, none above two floors.
    const [officers, duplexes] = (['bungalow', 'duplex'] as const).map((kind) => HOME_BASE.buildings.filter((b) => b.kind === kind)) as [Building[], Building[]];
    expect(officers.length).toBeGreaterThan(200);
    expect(duplexes.length).toBeGreaterThan(200);
    const roadAt = (x: number): number => {
      const i = Math.max(1, road.points.findIndex((p) => p[0] >= x));
      const [a, b] = [road.points[i - 1]!, road.points[i]!];
      return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    };
    for (const b of officers) expect(b.z).toBeLessThan(roadAt(b.x));
    for (const b of duplexes) expect(b.z).toBeGreaterThan(roadAt(b.x));
    for (const b of [...officers, ...duplexes]) expect(b.height).toBeLessThan(9);
    // In the same order: one big park on the right, two on the left.
    const parks = HOME_BASE.parks.filter((p) => Math.max(...p.shape.map(([x]) => x)) - Math.min(...p.shape.map(([x]) => x)) > 150);
    expect(parks.filter((p) => p.shape.every(([x, z]) => z < roadAt(x)))).toHaveLength(1);
    expect(parks.filter((p) => p.shape.every(([x, z]) => z > roadAt(x)))).toHaveLength(2);
    const named = (name: string): Building => HOME_BASE.buildings.find((b) => b.name === name)!;
    for (const b of [named('OFFICERS MESS'), named('AIR FORCE SCHOOL')]) expect(b.z).toBeLessThan(roadAt(b.x));
    const gate = named('TECHNICAL AREA');
    expect([gate.x, gate.z]).toEqual([1270, -1560]);
    // Lorries fit under it; a wing does not fit through its pillars.
    expect([0, 3, 6, 8].some((off) => inBuilding(HOME_BASE, gate.x, 5, gate.z + off))).toBe(false);
    expect(inBuilding(HOME_BASE, gate.x, 8, gate.z)).toBe(true);
    expect(inBuilding(HOME_BASE, gate.x - 0.62, 3, gate.z + 9.9)).toBe(true);
    const size = (shape: Airfield['homes']): number => Math.abs(shape.reduce((sum, [x, z], i) => {
      const next = shape[(i + 1) % shape.length]!;
      return sum + x * next[1] - next[0] * z;
    }, 0)) / 2;
    expect(size(HOME_BASE.homes) / (size(HOME_BASE.boundary) - size(HOME_BASE.homes))).toBeGreaterThan(0.45);
  });

  it('numbers each end for the way it leads: 36 is north, 18 is south, left and right as the pilot sees them', () => {
    expect(HOME_BASE.runways.map((_, i) => runwayNames(HOME_BASE, i))).toEqual([{ south: '36L', north: '18R' }, { south: '36R', north: '18L' }]);
  });

  it('has hangars a jet can roll into, with a back wall that stops it', () => {
    const open = HOME_BASE.buildings.filter((b) => b.open);
    expect(open.length).toBeGreaterThan(4);
    for (const b of open) {
      const angle = (b.facing * Math.PI) / 180;
      const at = (ahead: number, side = 0): [number, number] =>
        [b.x + Math.sin(angle) * ahead + Math.cos(angle) * side, b.z - Math.cos(angle) * ahead + Math.sin(angle) * side];
      for (const ahead of [b.depth / 2 + 5, 0, -b.depth / 2 + 4]) for (const side of [-8, 0, 8]) {
        const [x, z] = at(ahead, side);
        expect(inBuilding(HOME_BASE, x, 5, z), `${b.x} ${b.z}`).toBe(false);
        expect(isPaved(HOME_BASE, x, z)).toBe(true);
      }
      expect(inBuilding(HOME_BASE, ...([at(-b.depth / 2 + 1)[0], 2, at(-b.depth / 2 + 1)[1]] as const))).toBe(true);
      expect(inBuilding(HOME_BASE, b.x, b.height - 1, b.z)).toBe(true);
    }
  });

  it('gives every parked jet room on the concrete', () => {
    for (const s of HOME_BASE.stands) for (const [dx, dz] of [[-8, -8], [8, -8], [8, 8], [-8, 8], [0, 0]] as const) {
      expect(isPaved(HOME_BASE, s.x + dx, s.z + dz), `stand ${s.number}`).toBe(true);
      expect(inBuilding(HOME_BASE, s.x + dx, 2, s.z + dz), `stand ${s.number}`).toBe(false);
    }
  });

  it('paints roads and taxiways as convex shapes', () => {
    for (const shape of [...pavementOf(HOME_BASE), ...roadsOf(HOME_BASE)]) {
      const turns = shape.map((a, i) => {
        const [b, c] = [shape[(i + 1) % shape.length]!, shape[(i + 2) % shape.length]!];
        return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      });
      expect(turns.every((t) => t > -1e-6) || turns.every((t) => t < 1e-6)).toBe(true);
    }
  });
});

describe('the squadrons', () => {
  it('give every jet a home of its own, at its own end of a runway', () => {
    expect(HOME_BASE.squadrons.flatMap((s) => s.jets).sort()).toEqual(AIRCRAFT.map((a) => a.id).sort());
    const ends = HOME_BASE.squadrons.map(({ runway: { position: p, heading } }) => {
      const strip = HOME_BASE.runways.findIndex((r) => inside(r, p.x, p.z));
      const { minZ, maxZ } = HOME_BASE.runways[strip]!;
      // It looks down the runway, with nearly all of it ahead.
      expect(heading === 0 ? p.z - minZ : maxZ - p.z).toBeGreaterThan((maxZ - minZ) * 0.95);
      return `${strip} ${heading === 0 ? 'south' : 'north'}`;
    });
    expect(new Set(ends).size).toBe(4);
    for (const s of HOME_BASE.squadrons) expect(HOME_BASE.buildings.some((b) => b.kind === 'hangar' && b.x === s.hangar.x && b.z === s.hangar.z), s.name).toBe(true);
    expect(startOf(HOME_BASE, 'unknown', 'shelter')).toBe(HOME_BASE.starts.runway);
  });

  it.each(AIRCRAFT.map((a) => [a.name, a] as const))('%s takes off from its own end and clears the wall, or rolls out of its shelter', (_, spec) => {
    const sim = new Simulation(spec, startOf(HOME_BASE, spec.id, 'runway'), HOME_BASE);
    for (let i = 0; i < 40 * STEP_RATE && !sim.flight.crashed; i++) sim.step(idle({ throttle: 1 }));
    expect(sim.flight.crashReason).toBe('');
    expect(sim.flight.position.y).toBeGreaterThan(60);

    const start = startOf(HOME_BASE, spec.id, 'shelter');
    expect(canReach(start.position.x, start.position.z)).toBe(true);
    const parked = new Simulation(spec, start, HOME_BASE);
    for (let i = 0; i < 8 * STEP_RATE; i++) parked.step(idle({ throttle: i < 3 * STEP_RATE ? 0.4 : 0, speedBrake: i > 4 * STEP_RATE }));
    const { position: p, crashReason } = parked.flight;
    expect(crashReason).toBe('');
    const rolled = (p.x - start.position.x) * Math.sin(start.heading) - (p.z - start.position.z) * Math.cos(start.heading);
    expect(rolled).toBeGreaterThan(3);
    expect(isPaved(HOME_BASE, p.x, p.z), `rolled ${rolled} m`).toBe(true);
  });
});
