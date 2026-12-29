import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE } from '../src/data/airfields';
import { Combat } from '../src/sim/combat';
import { DEG, rotate, setFromHeadingPitchRoll, vec3 } from '../src/sim/math';
import { ROCKET, rocketAim, rocketReach, SIGHT } from '../src/sim/rockets';
import { Simulation, STEP } from '../src/sim/simulation';
import { idle } from './pilot';

const by = (id: string) => AIRCRAFT.find((a) => a.id === id)!;
const air = idle({ gear: false, throttle: 0.6 });
const meet = (heading = 0, ahead = 700, aside = 0) => {
  const player = new Simulation(by('fa-18e'), { position: vec3(0, 1500, 0), heading: 0, airspeed: 200, throttle: 0.6 }, HOME_BASE);
  const combat = new Combat(player, by('tejas'));
  combat.enemy.spawn = { ...combat.enemy.spawn, position: vec3(aside, 1500, -ahead), heading };
  combat.enemy.respawn();
  combat.step(false);
  combat.enemy.flight.position.x = aside;
  return { player, combat };
};
const aim = (player: Simulation, combat: Combat, off = 0): void => {
  const p = player.flight.position;
  const { point } = rocketAim(player.flight, combat.enemy.flight, combat.sight.pull) ?? { point: combat.enemy.flight.position };
  const [x, y, z] = [point.x - p.x, point.y - p.y, point.z - p.z];
  setFromHeadingPitchRoll(player.flight.orientation, Math.atan2(x, -z) + off, Math.atan2(y, Math.hypot(x, z)), 0);
};
const run = (player: Simulation, combat: Combat, seconds: number, launching: (c: Combat) => boolean, off = 0): string[] => {
  const kinds: string[] = [];
  for (let i = 0; i < seconds / STEP && combat.kills === 0; i++) {
    player.step(air);
    aim(player, combat, off);
    combat.step(false, launching(combat));
    kinds.push(...combat.events.splice(0).map((e) => e.kind));
  }
  return kinds;
};

describe('the rocket sight', () => {
  it('tracks the jet near the nose, locks on after a second, and lets go when it is far off', () => {
    const { player, combat } = meet();
    run(player, combat, 0.5, () => false);
    expect(combat.sight.hold).toBeGreaterThan(0.4);
    expect(combat.sight.locked).toBe(false);
    run(player, combat, 0.7, () => false);
    expect(combat.sight.locked).toBe(true);
    expect(combat.sight.release).toBe(true);
    // Still locked a little to the side, but not the moment to let go.
    run(player, combat, 0.3, () => false, 0.1);
    expect([combat.sight.locked, combat.sight.release]).toEqual([true, false]);
    run(player, combat, 0.6, () => false, 0.6);
    expect(combat.sight.hold).toBe(0);
  });

  it('does nothing out of reach', () => {
    const { player, combat } = meet(0, SIGHT.farthest + 400);
    run(player, combat, 1.5, () => false);
    expect(combat.sight.hold).toBe(0);
  });
});

describe('rockets', () => {
  it('bring the jet down when let go at the word, whichever way it flies', () => {
    for (const [heading, ahead] of [[0, 500], [0, 900], [60, 600], [180, 1300], [-90, 500]] as const) {
      const { player, combat } = meet(heading * DEG, ahead);
      let sent = 0;
      const kinds = run(player, combat, 6, (c) => { const go = sent === 0 && c.sight.release; if (go) sent++; return go; });
      expect(combat.kills, `${heading} ${ahead}`).toBe(1);
      expect(kinds).toContain('blast');
      expect(kinds.at(-1)).toBe('down');
      expect(combat.rocketsLeft).toBe(ROCKET.count);
    }
  });

  it('fly straight on from the nose and never turn after the jet', () => {
    const { player, combat } = meet(0, 900);
    const nose = rotate(vec3(), player.flight.orientation, vec3(0, 0, -1));
    combat.step(false, true);
    const rocket = combat.rockets.find((r) => r.live)!;
    // The jet leaps aside. The rocket keeps its way.
    for (let i = 0; i < 1.5 / STEP; i++) {
      combat.enemy.flight.position.x = 400;
      player.step(air);
      combat.step(false);
    }
    expect(Math.hypot(rocket.way.x - nose.x, rocket.way.y - nose.y)).toBeLessThan(ROCKET.spread * 1.01);
    expect(rocket.velocity.x / -rocket.velocity.z).toBeLessThan(ROCKET.spread);
    expect(combat.kills).toBe(0);
    expect(combat.foe.health).toBe(100);
  });

  it('go as far as the sight reckons, and burst by themselves at the end', () => {
    const { player, combat } = meet(0, 900, 3000);
    combat.step(false, true);
    const rocket = combat.rockets.find((r) => r.live)!;
    const [start, own] = [{ ...rocket.position }, player.flight.velocity.z];
    const kinds: string[] = [];
    let t = STEP;
    for (; rocket.live; t += STEP) {
      combat.step(false);
      if (Math.abs(t - 2) < STEP / 2) expect(Math.abs(start.z - rocket.position.z + own * t - rocketReach(t))).toBeLessThan(12);
      kinds.push(...combat.events.splice(0).map((e) => e.kind));
    }
    expect(t).toBeCloseTo(ROCKET.life, 1);
    expect(new Set(kinds)).toEqual(new Set(['blast']));
  });

  it('hurt a jet they only just miss', () => {
    const { player, combat } = meet(0, 500);
    const enemy = combat.enemy.flight;
    setFromHeadingPitchRoll(player.flight.orientation, 0, 0, 0);
    // The last one left: four near misses together would bring it down.
    combat.rocketsLeft = 1;
    combat.step(false, true);
    for (let i = 0; i < 2 / STEP; i++) {
      Object.assign(enemy.position, { x: 27, y: player.flight.position.y - 3 });
      Object.assign(combat.enemy.previousPosition, enemy.position);
      combat.step(false);
    }
    expect(combat.foe.health).toBeLessThan(90);
    expect(combat.foe.health).toBeGreaterThan(20);
  });

  it('leave four at a press, last eight presses, and are all back on a new flight', () => {
    const { player, combat } = meet(0, 900, 5000);
    combat.step(false, true);
    for (let i = 0; i < 1 / STEP; i++) combat.step(false);
    expect(combat.rocketsLeft).toBe(ROCKET.count - ROCKET.salvo);
    for (let i = 0; i < 14 / STEP; i++) combat.step(false, true);
    expect(combat.rocketsLeft).toBe(0);
    player.respawn();
    combat.step(false);
    expect(combat.rocketsLeft).toBe(ROCKET.count);
    expect(combat.rockets.some((r) => r.live)).toBe(false);
  });
});
