import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { readSettings } from '../src/input/settings';
import { Ace, type FightingLevel, type Level } from '../src/sim/ace';
import { aimPoint, Combat, GUN } from '../src/sim/combat';
import { Drone } from '../src/sim/drone';
import type { FlightState } from '../src/sim/flight';
import { copyVec, setFromHeadingPitchRoll, vec3 } from '../src/sim/math';
import { MISSILE } from '../src/data/weapons';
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
      fly = pilot ? (f) => pilot.next(f, combat.enemy.flight, STEP, null, null, player.body.load) : (f) => drone.next(f, STEP);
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

  /** Follow the enemy at this distance until the lock, launch, and see: how many of the shots hit, and in what moods it was. */
  const shots = (level: Level, far: number): { hits: number; moods: Set<string> } => {
    let hits = 0;
    const moods = new Set<string>();
    for (const [foe, wait] of [['tejas', 8], ['su-30mki', 26], ['tejas', 44], ['su-30mki', 62]] as const) {
      const player = new Simulation(by('fa-18e'), { position: vec3(0, 1800, 0), heading: 0, airspeed: 220, throttle: 0.7 }, null);
      const combat = new Combat(player, by(foe), level, MISSILE);
      const { flight } = player;
      const follow = (homing = false): void => {
        const { position: e, velocity: v } = combat.enemy.flight;
        const l = Math.hypot(v.x, v.y, v.z);
        Object.assign(flight.position, { x: e.x - (v.x / l) * far, y: Math.max(300, e.y - (v.y / l) * far), z: e.z - (v.z / l) * far });
        copyVec(flight.velocity, v);
        const [x, y, z] = [e.x - flight.position.x, e.y - flight.position.y, e.z - flight.position.z];
        setFromHeadingPitchRoll(flight.orientation, Math.atan2(x, -z), Math.atan2(y, Math.hypot(x, z)), 0);
        combat.step(false, false, homing);
      };
      // Below a jet that climbs steeply there is not always room for the whole distance.
      const ready = (): boolean => {
        const [e, p] = [combat.enemy.flight.position, flight.position];
        return combat.lock.locked && Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) > far * 0.97;
      };
      for (let i = 0; i < wait / STEP || (!ready() && i < 90 / STEP); i++) follow();
      expect(ready()).toBe(true);
      follow(true);
      while (combat.missiles.some((m) => m.live && m.homing)) {
        follow();
        moods.add(combat.mood);
      }
      hits += combat.kills;
      if (!combat.kills) expect(combat.enemy.flight.crashed).toBe(false);
    }
    return { hits, moods };
  };

  it('dodges missiles: from far off the better pilots get away, from close up nobody does', () => {
    expect(shots('hard', 4800).hits).toBe(0);
    expect(shots('hard', 3500).hits).toBeLessThan(shots('practice', 3500).hits);
    for (const level of ['easy', 'normal', 'hard'] as const) {
      const { hits, moods } = shots(level, 1200);
      expect(hits, level).toBe(4);
      expect(moods, level).toContain('evade');
    }
  }, 30000);

  it('can be locked on to and hit in a real dogfight, by a pilot who slows down to turn', () => {
    let [locks, sent, hits] = [0, 0, 0];
    // Many short fights: one alone depends on luck.
    for (const [i, [jet, foe, height]] of Array.from({ length: 9 }, (_, i) => [i, ([['fa-18e', 'tejas', 1500], ['rafale', 'su-30mki', 2200], ['rafale', 'tejas', 3000]] as const)[i % 3]!] as const)) {
      const player = new Simulation(by(jet), { position: vec3(0, height, 0), heading: 1, airspeed: 220, throttle: 0.7 }, null);
      const combat = new Combat(player, by(foe), 'hard', MISSILE, i + 1);
      let pilot = new Ace('hard', player.spec, aimPoint);
      let [spawns, was, before] = [player.spawnCount, false, 0];
      for (let i = 0; i < 100 / STEP; i++) {
        if (player.spawnCount !== spawns) {
          spawns = player.spawnCount;
          pilot = new Ace('hard', player.spec, aimPoint);
        }
        const { flight } = player;
        const input = pilot.next(flight, combat.enemy.flight, STEP);
        if (flight.g > 3) input.throttle = Math.max(0, Math.min(1, (210 - flight.airspeed) / 30));
        player.step(input);
        const { locked } = combat.lock;
        const left = combat.missilesLeft;
        before = combat.kills;
        combat.step(false, false, locked && i % 2 === 0 && !combat.missiles.some((m) => m.live));
        if (locked && !was) locks++;
        was = locked;
        if (combat.missilesLeft < left) sent++;
        hits += combat.kills - before;
      }
    }
    expect(locks).toBeGreaterThan(3);
    expect(hits / sent).toBeGreaterThan(0.75);
  }, 30000);

  /** A player who flies straight on, with the enemy put behind, until its first missile has hit or gone. */
  const hunted = (level: Level, seed: number) => {
    const player = new Simulation(by('rafale'), { position: vec3(0, 3000, 0), heading: 0, airspeed: 200, throttle: 0.75 }, null);
    const combat = new Combat(player, by('tejas'), level, MISSILE, seed);
    const seen: (string | null)[] = [];
    let shots = 0;
    for (let i = 0; i < 150 / STEP && combat.losses === 0; i++) {
      player.step(idle({ gear: false, throttle: 0.75 }));
      player.flight.position.y = 3000;
      const { left } = combat.theirs;
      combat.step(false);
      if (combat.theirs.left < left) {
        shots++;
        // Never without a lock, and one at a time.
        expect(seen.at(-1)).toBe('locked');
        expect(combat.theirs.missiles.filter((m) => m.live).length).toBe(1);
      }
      if (combat.warning !== seen.at(-1)) seen.push(combat.warning);
    }
    return { combat, seen, shots };
  };

  it('fires missiles too, warning the player first: locking, locked, on its way', () => {
    const fights = [1, 2, 3, 4].map((seed) => hunted('hard', seed));
    expect(fights.some((f) => f.shots > 0)).toBe(true);
    for (const { seen, shots } of fights) if (shots) expect(seen.join()).toContain('locking,locked,missile');
    expect(hunted('practice', 1).shots).toBe(0);
    expect(hunted('practice', 1).seen.filter(Boolean)).toEqual([]);
    expect(JSON.stringify(hunted('hard', 2).combat.enemy.flight)).toBe(JSON.stringify(fights[1]!.combat.enemy.flight));
  }, 30000);

  it('sends missiles when it sits close behind the player, and does not only shoot', () => {
    for (const level of ['easy', 'normal', 'hard'] as const) {
      for (const seed of [1, 2, 3, 4]) {
        const player = new Simulation(by('rafale'), { position: vec3(0, 3000, 0), heading: 0, airspeed: 200, throttle: 0.75 }, null);
        const combat = new Combat(player, by('tejas'), level, MISSILE, seed);
        const pilot = new Drone(3000);
        let [time, shots, sent] = [0, 0, Infinity];
        while (time < 45 && sent === Infinity) {
          player.step(pilot.next(player.flight, STEP));
          combat.me.health = 100;
          // On the player's six, in gun range, as soon as it may fight.
          if (Math.abs(time - 7) < STEP / 2) {
            const { position: p, velocity: v } = player.flight;
            const f = combat.enemy.flight;
            Object.assign(f.position, { x: p.x - v.x * 2, y: p.y, z: p.z - v.z * 2 });
            copyVec(f.velocity, v);
            Object.assign(f.orientation, player.flight.orientation);
          }
          const { ammo } = combat.foe;
          combat.step(false);
          shots += Number(combat.foe.ammo < ammo);
          time += STEP;
          if (combat.theirs.left < MISSILE.count) sent = time;
        }
        expect(sent, `${level} ${seed}, ${shots} rounds`).toBeLessThan(45);
      }
    }
  }, 30000);

  it('its missile takes most of the health of the player, but not all', () => {
    const player = new Simulation(by('rafale'), { position: vec3(0, 3000, 0), heading: 0, airspeed: 200, throttle: 0.75 }, null);
    const combat = new Combat(player, by('tejas'), 'easy', MISSILE);
    const send = (): void => {
      Object.assign(combat.theirs.missiles[0]!, { live: true, homing: true, age: 1, position: vec3(0, 3000, 500), velocity: vec3(0, 0, -500) });
      for (let i = 0; i < 4 / STEP && combat.theirs.missiles[0]!.live; i++) {
        player.step(idle({ gear: false, throttle: 0.75 }));
        combat.step(false);
      }
    };
    send();
    expect([combat.me.health, player.flight.crashed]).toEqual([100 - MISSILE.playerDamage, false]);
    send();
    expect([combat.losses, player.flight.crashReason, combat.warning]).toEqual([1, 'SHOT DOWN', null]);
  });

  it('never dodges when it is harmless', () => {
    const { hits, moods } = shots('practice', 4200);
    expect(hits).toBe(4);
    expect([...moods]).toEqual(['practice']);
  }, 30000);

  it('is chosen in the menu, and remembered', () => {
    expect(readSettings(null).enemy).toBe('easy');
    expect(readSettings('{"enemy":"hard"}').enemy).toBe('hard');
    expect(readSettings('{"enemy":"cheat"}').enemy).toBe('easy');
    expect(readSettings('{"enemy":"hard"}').mode).toBe('practice');
    expect(readSettings('{"mode":"free","enemy":"hard"}')).toMatchObject({ mode: 'free', enemy: 'hard' });
    expect(readSettings('{"mode":"war"}').mode).toBe('practice');
  });
});
