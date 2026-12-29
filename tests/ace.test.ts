import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { readSettings } from '../src/input/settings';
import { Ace, type FightingLevel, type Level } from '../src/sim/ace';
import { aimPoint, Combat, GUN } from '../src/sim/combat';
import { Drone } from '../src/sim/drone';
import type { FlightState } from '../src/sim/flight';
import { vec3 } from '../src/sim/math';
import { Simulation, STEP } from '../src/sim/simulation';
import { idle } from './pilot';

const by = (id: string) => AIRCRAFT.find((a) => a.id === id)!;
/** Someone in the player's seat: another ace, or a passive jet that only turns. */
const duel = (seat: FightingLevel | 'passive', level: Level, seconds: number, { jet = 'fa-18e', foe = 'tejas', height = 2000 } = {}, watch: (c: Combat) => void = () => {}) => {
  const player = new Simulation(by(jet), { position: vec3(0, height, 0), heading: 0.4, airspeed: 220, throttle: 0.7 }, null);
  const combat = new Combat(player, by(foe), level);
  let spawns = -1;
  let fly: (f: FlightState) => ReturnType<Ace['next']> = () => idle();
  let ace: Ace | null = null;
  for (let i = 0; i < seconds / STEP; i++) {
    if (player.spawnCount !== spawns) {
      spawns = player.spawnCount;
      const drone = new Drone(height);
      const pilot = seat === 'passive' ? null : new Ace(seat, player.spec, aimPoint);
      ace = pilot;
      fly = pilot ? (f) => pilot.next(f, combat.enemy.flight, STEP) : (f) => drone.next(f, STEP);
    }
    player.step(fly(player.flight));
    combat.step(ace?.firing ?? false);
    watch(combat);
  }
  return combat;
};

describe('the enemy pilot', () => {
  it('never flies into the ground or past its limits, high or low, in either jet', () => {
    for (const [level, foe, height] of [['easy', 'tejas', 700], ['normal', 'su-30mki', 700], ['hard', 'tejas', 700], ['hard', 'su-30mki', 5000]] as const) {
      let g = 0;
      duel('hard', level, 100, { foe, height, jet: 'rafale' }, ({ enemy: { flight } }) => {
        g = Math.max(g, flight.g);
        if (flight.crashed) expect(['SHOT DOWN', 'HIT THE OTHER JET']).toContain(flight.crashReason);
      });
      expect(g).toBeLessThan(9 * 1.08);
    }
  }, 30000);

  it('is more dangerous on each level, and practice is harmless', () => {
    const time = (level: Level): number => {
      let first = Infinity;
      let now = 0;
      duel('passive', level, 200, {}, (c) => {
        now += STEP;
        if (c.losses > 0) first = Math.min(first, now);
      });
      return first;
    };
    const [practice, normal, hard] = [time('practice'), time('normal'), time('hard')];
    expect(practice).toBe(Infinity);
    expect(normal).toBeLessThan(120);
    expect(normal).toBeGreaterThan(30);
    expect(hard).toBeLessThan(normal);
  }, 30000);

  it('attacks, defends itself and lets go again', () => {
    const moods = new Set<string>();
    duel('normal', 'easy', 120, {}, (c) => moods.add(c.mood));
    expect([...moods]).toEqual(expect.arrayContaining(['attack', 'defend']));
    duel('passive', 'easy', 150, {}, (c) => moods.add(c.mood));
    expect(moods).toContain('rest');
  }, 30000);

  it('leaves a jet on the ground alone', () => {
    const player = new Simulation(by('fa-18e'), { position: vec3(0, 0, 0), heading: 0, airspeed: 0, throttle: 0, onGround: true }, null);
    const combat = new Combat(player, by('tejas'), 'hard');
    for (let i = 0; i < 90 / STEP; i++) {
      player.step(idle());
      combat.step(false);
      expect(combat.mood).toBe('practice');
    }
    expect(combat.me.health).toBe(100);
    expect(combat.foe.ammo).toBe(GUN.rounds);
  });

  it('gives the same fight every time', () => {
    const end = () => {
      const { me, foe, kills, losses } = duel('normal', 'hard', 40);
      return JSON.stringify([me.sim.flight.position, foe.sim.flight.position, me.health, foe.health, kills, losses]);
    };
    expect(end()).toBe(end());
  });

  it('is chosen in the menu, and remembered', () => {
    expect(readSettings(null).enemy).toBe('easy');
    expect(readSettings('{"enemy":"hard"}').enemy).toBe('hard');
    expect(readSettings('{"enemy":"cheat"}').enemy).toBe('easy');
    expect(readSettings('{"enemy":"hard"}').mode).toBe('practice');
    expect(readSettings('{"mode":"free","enemy":"hard"}')).toMatchObject({ mode: 'free', enemy: 'hard' });
    expect(readSettings('{"mode":"war"}').mode).toBe('practice');
  });
});
