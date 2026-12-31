import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE } from '../src/data/airfields';
import { ARENA, middleOf } from '../src/sim/airfield';
import { aimPoint, Combat, GUN } from '../src/sim/combat';
import { copyVec, DEG, rotate, setFromHeadingPitchRoll, vec3 } from '../src/sim/math';
import { Simulation, STEP } from '../src/sim/simulation';
import { idle } from './pilot';

const by = (id: string) => AIRCRAFT.find((a) => a.id === id)!;
const spawn = { position: vec3(0, 1500, 0), heading: 0, airspeed: 200, throttle: 0.6 };
const air = idle({ gear: false, throttle: 0.6 });
const meet = (enemy = 'tejas', field: typeof HOME_BASE | null = HOME_BASE) => {
  const player = new Simulation(by('fa-18e'), { ...spawn }, field);
  return { player, combat: new Combat(player, by(enemy)) };
};
/** Point the player's nose straight at the aiming circle, whatever the jet itself could do. */
const aim = (player: Simulation, combat: Combat): void => {
  const { point } = aimPoint(player.flight, combat.enemy.flight);
  const p = player.flight.position;
  const [x, y, z] = [point.x - p.x, point.y - p.y, point.z - p.z];
  setFromHeadingPitchRoll(player.flight.orientation, Math.atan2(x, -z), Math.atan2(y, Math.hypot(x, z)), 0);
};

describe('the practice jet', () => {
  for (const { id } of AIRCRAFT) {
    it(`flies its routine safely for five minutes in the ${id}`, () => {
      // Over level ground: above mountains it goes higher (`terrain.test.ts`).
      const { player, combat } = meet(id, null);
      const { enemy } = combat;
      const start = enemy.flight.position.y;
      let [low, high, slow, bank] = [Infinity, 0, Infinity, 0];
      for (let i = 0; i < 300 / STEP; i++) {
        // The player stays where it is, so that nothing is brought back.
        copyVec(player.flight.position, enemy.flight.position).z += 3000;
        combat.step(false);
        const f = enemy.flight;
        expect(f.crashed).toBe(false);
        low = Math.min(low, f.position.y);
        high = Math.max(high, f.position.y);
        slow = Math.min(slow, f.airspeed);
        bank = Math.max(bank, Math.abs(f.velocity.x));
      }
      expect(enemy.spawnCount).toBe(1);
      expect(low).toBeGreaterThan(start - 300);
      expect(high).toBeLessThan(start + 300);
      expect(slow).toBeGreaterThan(130);
      expect(bank).toBeGreaterThan(100);
    });
  }
});

describe('the gun', () => {
  it('counts every round that hits, at 75 a second when none miss', () => {
    const { player, combat } = meet();
    let from = 0;
    for (let i = 0; i < 2 / STEP; i++) {
      const { position, velocity } = combat.enemy.flight;
      Object.assign(player.flight.position, { x: position.x, y: position.y, z: position.z + 150 });
      copyVec(player.flight.velocity, velocity);
      aim(player, combat);
      combat.foe.health = 100;
      if (i === 1 / STEP) from = combat.foe.struck;
      combat.step(true);
    }
    expect(combat.foe.struck - from).toBeGreaterThanOrEqual(GUN.rate - 3);
    expect(combat.foe.struck - from).toBeLessThanOrEqual(GUN.rate + 3);
  });

  it('fires at its rate and runs dry', () => {
    const { player, combat } = meet();
    for (let i = 0; i < 2 / STEP; i++) { player.step(air); combat.step(true); }
    expect(GUN.rounds - combat.me.ammo).toBeGreaterThanOrEqual(2 * GUN.rate - 1);
    expect(GUN.rounds - combat.me.ammo).toBeLessThanOrEqual(2 * GUN.rate + 1);
    combat.me.ammo = 1;
    for (let i = 0; i < 3 / STEP; i++) { player.step(air); combat.step(true); }
    expect(combat.me.ammo).toBe(0);
    expect(combat.rounds.some((r) => r.live)).toBe(false);
    player.respawn();
    combat.step(false);
    expect(combat.me.ammo).toBe(GUN.rounds);
  });

  it('fires out of its own opening, on the right side of the jet, however the jet flies', () => {
    const place = Object.fromEntries(AIRCRAFT.map(({ id, gunPort }) => [id, gunPort]));
    // On top of the nose; beside the cockpit; beside the right intake; under the right intake.
    expect(place['fa-18e']![0]).toBe(0);
    for (const id of ['su-30mki', 'rafale', 'tejas']) expect(place[id]![0]).toBeGreaterThan(0.4);
    for (const spec of AIRCRAFT) {
      const player = new Simulation(spec, { position: vec3(0, 1500, 0), heading: 1, airspeed: 200, throttle: 0.7 }, HOME_BASE);
      const combat = new Combat(player, spec);
      setFromHeadingPitchRoll(player.flight.orientation, 1, 0.3, 0.8);
      combat.step(true);
      const { position, velocity, way, age } = combat.rounds.find((r) => r.live)!;
      const { flight } = player;
      // Back along its way, as the jet sees it.
      const from = vec3();
      for (const k of ['x', 'y', 'z'] as const) from[k] = position[k] - flight.position[k] - way[k] * GUN.speed * age;
      const port = rotate(vec3(), flight.orientation, vec3(...spec.gunPort));
      expect(Math.hypot(from.x - port.x, from.y - port.y, from.z - port.z)).toBeLessThan(0.05);
      expect(Math.hypot(velocity.x, velocity.y, velocity.z)).toBeGreaterThan(GUN.speed);
    }
  });

  it('brings the jet down in half a second of hits when the nose is on the circle', () => {
    for (const heading of [0, 60 * DEG, 180 * DEG]) {
      const { player, combat } = meet();
      const { enemy } = combat;
      enemy.spawn = { ...enemy.spawn, position: vec3(100, 1600, -900), heading };
      enemy.respawn();
      const kinds: string[] = [];
      for (let i = 0; i < 3 / STEP && combat.kills === 0; i++) {
        player.step(air);
        aim(player, combat);
        combat.step(true);
        kinds.push(...combat.events.splice(0).map((e) => e.kind));
      }
      expect(combat.kills).toBe(1);
      expect(combat.me.ammo).toBe(GUN.rounds);
      expect(kinds.filter((k) => k === 'hit')).toHaveLength(100 / GUN.damage - 1);
      expect(kinds.at(-1)).toBe('down');
      expect(enemy.flight.crashReason).toBe('SHOT DOWN');
    }
  });

  it('misses with the nose off the jet, and is stopped by the ground and hangars', () => {
    const { player, combat } = meet();
    setFromHeadingPitchRoll(player.flight.orientation, 90 * DEG, 0, 0);
    combat.step(true);
    for (let i = 0; i < 2 / STEP; i++) combat.step(false);
    expect(combat.foe.health).toBe(100);
    expect(combat.events).toHaveLength(0);
    const { x, z } = HOME_BASE.buildings.find((b) => b.kind === 'hangar' && b.facing === 270 && b.z === -1370)!;
    copyVec(player.flight.position, vec3(x - 300, 8, z));
    combat.step(true);
    for (let i = 0; i < 1 / STEP; i++) combat.step(false);
    expect(combat.events.map((e) => e.kind)).toEqual(['ground']);
    expect(Math.abs(combat.events[0]!.position.x - x)).toBeLessThan(23);
  });
});

describe('after a fight', () => {
  it('a new jet comes in somewhere near, with full health', () => {
    const { player, combat } = meet();
    combat.enemy.flight.crashed = true;
    combat.foe.health = 0;
    for (let i = 0; i < 3.2 / STEP; i++) { player.step(air); combat.step(false); }
    const { position } = combat.enemy.flight;
    expect(combat.enemy.flight.crashed).toBe(false);
    expect(combat.foe.health).toBe(100);
    expect(Math.hypot(player.flight.position.x - position.x, player.flight.position.z - position.z)).toBeGreaterThan(2000);
    expect(position.y).toBeGreaterThanOrEqual(ARENA.low - 1);
  });

  it('looks for a place for the next one only once, when it comes in, and not all the while: that made the picture stutter', () => {
    const { player, combat } = meet();
    const { enemy } = combat;
    for (const lap of [0, 1]) {
      const [before, count] = [enemy.spawn, enemy.spawnCount];
      enemy.flight.crashed = true;
      let steps = 0;
      const places = new Set<unknown>();
      for (; enemy.spawnCount === count && steps < 4 / STEP; steps++) { places.add(enemy.spawn); player.step(air); combat.step(false); }
      expect([...places], `${lap}`).toEqual([before]);
      expect(steps * STEP).toBeCloseTo(3, 1);
      expect(enemy.spawn).not.toBe(before);
      expect(enemy.flight.position).toEqual(enemy.spawn.position);
    }
  });

  it('enemies come in anywhere in the circle round the runway, pointing anywhere, never on top of the player', () => {
    const middle = middleOf(HOME_BASE.runways[0]);
    const sides = new Set<number>();
    const ways = new Set<number>();
    const start = (seed: number, x: number, z: number) => {
      const player = new Simulation(by('fa-18e'), { ...spawn, position: vec3(x, 1500, z) }, HOME_BASE);
      return new Combat(player, by('tejas'), 'hard', null, seed).enemy.spawn;
    };
    for (let seed = 0; seed < 60; seed++) {
      const { position: p, heading } = start(seed, 2000, -1000);
      const far = Math.hypot(p.x - 2000, p.z + 1000);
      expect(far).toBeGreaterThan(2999);
      expect(far).toBeLessThan(7001);
      expect(Math.hypot(p.x - middle.x, p.z - middle.z)).toBeLessThan(ARENA.radius + 1);
      sides.add(Math.floor((Math.atan2(p.x - 2000, -1000 - p.z) / Math.PI + 1) * 2) % 4);
      ways.add(Math.floor(heading / (Math.PI / 2)));
      expect(start(seed, 2000, -1000)).toEqual(start(seed, 2000, -1000));
    }
    expect([sides.size, ways.size]).toEqual([4, 4]);
    // Far from the airbase the circle comes along, or the enemy would be out of reach for ever.
    const { position: p } = start(3, 60_000, 0);
    expect(Math.hypot(p.x - 60_000, p.z)).toBeLessThan(7001);
  });

  it('the next enemy comes in the jet that was chosen, and stays in it until another is', () => {
    const { player, combat } = meet('tejas');
    const down = (): void => {
      const { spawnCount } = combat.enemy;
      combat.enemy.flight.crashed = true;
      const was = combat.enemy;
      for (let i = 0; i < 4 / STEP && combat.enemy === was && was.spawnCount === spawnCount; i++) {
        player.step(air);
        combat.step(false);
      }
    };
    combat.next = by('su-30mki');
    expect(combat.enemy.spec.id).toBe('tejas');
    down();
    expect(combat.enemy.spec.id).toBe('su-30mki');
    expect([combat.foe.health, combat.enemy.flight.crashed, combat.next]).toEqual([100, false, null]);
    down();
    expect(combat.enemy.spec.id).toBe('su-30mki');
    // The player's own type, and also after the player starts again.
    combat.next = by('fa-18e');
    player.respawn();
    combat.step(false);
    expect(combat.enemy.spec.id).toBe('fa-18e');
    expect(Math.hypot(combat.enemy.flight.position.x - player.flight.position.x, combat.enemy.flight.position.z - player.flight.position.z)).toBeGreaterThan(1000);
  });

  it('running into the other jet ends both', () => {
    const { player, combat } = meet();
    copyVec(player.flight.position, combat.enemy.flight.position);
    combat.step(false);
    expect(player.flight.crashReason).toBe('HIT THE OTHER JET');
    expect(combat.enemy.flight.crashed).toBe(true);
  });

  it('gives the same result every time', () => {
    const play = () => {
      const { player, combat } = meet();
      for (let i = 0; i < 20 / STEP; i++) { player.step(air); combat.step(i % 300 < 150); }
      return JSON.stringify([combat.enemy.flight.position, combat.me.ammo, combat.rounds]);
    };
    expect(play()).toBe(play());
  });
});
