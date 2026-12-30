import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { FLARE, MISSILE } from '../src/data/weapons';
import { defaultBindings, readBindings } from '../src/input/bindings';
import type { Level } from '../src/sim/ace';
import { Combat } from '../src/sim/combat';
import { Flares, foolChance, parseFlare } from '../src/sim/flares';
import type { FlightInputs } from '../src/sim/flight';
import { addScaled, copyVec, integrateBodyRates, rotate, rotateInverse, vec3 } from '../src/sim/math';
import { Simulation, STEP } from '../src/sim/simulation';

const by = (id: string) => AIRCRAFT.find((a) => a.id === id)!;
const straight: FlightInputs = { pitch: 0, roll: 0, yaw: 0, throttle: 0.75, speedBrake: false, gear: false };

/** The player flies straight on with an enemy missile behind. */
const hunted = (seed: number, behind = 1000, level: Level = 'practice') => {
  const player = new Simulation(by('rafale'), { position: vec3(0, 3000, 0), heading: 0, airspeed: 200, throttle: 0.75 }, null);
  const combat = new Combat(player, by('tejas'), level, MISSILE, seed, FLARE);
  const missile = combat.theirs.missiles[0]!;
  Object.assign(missile, { live: true, homing: true, fooled: false, decoy: null, seen: 0, age: 1, position: vec3(0, 3000, behind), velocity: vec3(0, 0, -450) });
  const run = (seconds: number, flaring: (time: number) => boolean = () => false): void => {
    for (let i = 0; i < seconds / STEP; i++) {
      player.step(straight);
      combat.step(false, false, false, flaring(i * STEP));
    }
  };
  return { player, combat, missile, run };
};

describe('flares', () => {
  it('drop one burst for each press, six on a flight, and never on the ground', () => {
    const { combat, player, run } = hunted(1);
    combat.theirs.missiles[0]!.live = false;
    const flares = combat.myFlares!;
    run(1.7, () => true);
    expect([flares.left, flares.flares.filter((f) => f.live).length]).toEqual([FLARE.bursts - 1, FLARE.perBurst]);
    expect(combat.events.filter((e) => e.kind === 'flare').length).toBe(1);
    // Six more presses, one too many.
    for (let n = 0; n < 6; n++) run(1.7, (t) => t > 0.1 && t < 0.3);
    expect(flares.left).toBe(0);
    expect(flares.sinceRefused).toBeLessThan(1.7);
    run(FLARE.life + 1.5);
    expect(flares.flares.some((f) => f.live)).toBe(false);
    player.respawn();
    run(0.1);
    expect(flares.left).toBe(FLARE.bursts);
    player.flight.onGround = true;
    flares.step(player.flight, player.spec.flarePort, false, STEP);
    flares.step(player.flight, player.spec.flarePort, true, STEP);
    expect(flares.left).toBe(FLARE.bursts);
  });

  it('fool a missile for good: it goes for the flare, the warning ends, and the jet is not hurt', () => {
    let fooled = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { combat, missile, run } = hunted(seed);
      run(0.5, (t) => t > 0.2);
      if (missile.fooled) {
        fooled++;
        expect([missile.homing, combat.warning]).toEqual([false, null]);
      }
      const was = missile.fooled;
      run(8);
      expect(combat.me.health).toBe(was ? 100 : 100 - MISSILE.playerDamage);
      expect(missile.live && missile.homing).toBe(false);
    }
    // Flown straight, about one in three.
    expect(fooled / 40).toBeGreaterThan(0.15);
    expect(fooled / 40).toBeLessThan(0.55);
  });

  it('work best in a hard turn, not from too far, and less each time', () => {
    const at = (distance: number, g: number, seen = 0): number => foolChance(FLARE, distance, g, seen);
    expect(at(1000, 1)).toBeCloseTo(0.35);
    expect(at(1000, 7)).toBeCloseTo(0.75);
    expect(at(1000, -7)).toBe(at(1000, 7));
    expect(at(1000, 7, 1)).toBeCloseTo(0.375);
    expect([at(50, 7), at(3000, 7)]).toEqual([0, 0]);
  });

  describe('take their shape from how the jet flies', () => {
    /** Fly with this turning, rad/s in the jet's own axes, for a burst and a moment, and see the flares from the jet as it began: x right, y up, z back. */
    const burst = (rates: { x: number; y: number; z: number }, seconds = 1.2) => {
      const { flight: jet, spec } = new Simulation(by('rafale'), { position: vec3(0, 3000, 0), heading: 0, airspeed: 220, throttle: 0.75 }, null);
      const flares = new Flares(FLARE);
      Object.assign(jet.rates, rates);
      const speed = 220;
      for (let t = 0; t < seconds; t += STEP) {
        integrateBodyRates(jet.orientation, jet.rates, STEP);
        copyVec(jet.velocity, rotate(vec3(), jet.orientation, vec3(0, 0, -speed)));
        addScaled(jet.position, jet.velocity, STEP);
        flares.step(jet, spec.flarePort, true, STEP);
      }
      const seen = flares.flares.filter((f) => f.live).sort((a, b) => b.age - a.age).map((f) => rotateInverse(vec3(), jet.orientation, addScaled(copyVec(vec3(), f.position), jet.position, -1)));
      expect(seen.length).toBe(FLARE.perBurst);
      return seen;
    };

    it('a narrow line below and behind in level flight', () => {
      const line = burst(vec3());
      for (const [i, { x, y, z }] of line.entries()) {
        expect(Math.abs(x)).toBeLessThan(6);
        expect(y).toBeLessThan(0);
        if (i) expect(z).toBeLessThan(line[i - 1]!.z);
      }
      // Longer than it is wide by far, and not out of sight of the jet.
      expect(line[0]!.z).toBeGreaterThan(25);
      expect(line[0]!.z).toBeLessThan(80);
    });

    it('under the belly, so outside the turn, when pulling: up, round or in a loop', () => {
      const [level, pulled] = [burst(vec3()), burst(vec3(0.4, 0, 0))];
      // Seen from the jet, the lift side is up, whichever way it leans.
      expect(pulled[0]!.y).toBeLessThan(level[0]!.y - 25);
      for (const { x } of pulled) expect(Math.abs(x)).toBeLessThan(6);
    });

    it('above the jet when it pushes down', () => {
      expect(burst(vec3(-0.35, 0, 0))[0]!.y).toBeGreaterThan(5);
    });

    it('a corkscrew in a roll', () => {
      const ways = burst(vec3(0, 0, -5)).map(({ x, y }) => Math.atan2(y, x));
      const steps = ways.slice(1).map((way, i) => Math.atan2(Math.sin(way - ways[i]!), Math.cos(way - ways[i]!)));
      // Always round the same way, and more than half a turn in all.
      expect(Math.abs(steps.reduce((sum, step) => sum + step, 0))).toBeGreaterThan(Math.PI);
      expect(new Set(steps.map((step) => Math.sign(Math.round(step * 2)))).size).toBeLessThan(3);
    });
  });

  it('leave a fight the same every time it is fought again', () => {
    const fight = (): string => {
      const { combat, missile, run } = hunted(7, 1500, 'hard');
      run(12, (t) => t % 2 > 1);
      return JSON.stringify([combat.enemy.flight, missile, combat.myFlares!.flares]);
    };
    expect(fight()).toBe(fight());
  });

  it('are dropped by the enemies that fight, and never by the harmless one', () => {
    const used = (level: Level): number => {
      let bursts = 0;
      for (let seed = 1; seed <= 8; seed++) {
        const { combat, run } = hunted(seed, 1000, level);
        combat.theirs.missiles[0]!.live = false;
        const { position, velocity } = combat.enemy.flight;
        const long = Math.hypot(velocity.x, velocity.y, velocity.z);
        const way = vec3(velocity.x / long, velocity.y / long, velocity.z / long);
        Object.assign(combat.mine.missiles[0]!, { live: true, homing: true, position: vec3(position.x - way.x * 2500, position.y, position.z - way.z * 2500), velocity: vec3(way.x * 300, 0, way.z * 300) });
        for (let t = 0; t < 12 && combat.mine.missiles[0]!.live; t += STEP) run(STEP);
        bursts += combat.events.filter((e) => e.kind === 'flare').length;
      }
      return bursts;
    };
    expect(used('practice')).toBe(0);
    for (const level of ['easy', 'normal', 'hard'] as const) expect(used(level), level).toBeGreaterThan(1);
  });

  it('have a key of their own, also for players who saved their keys before', () => {
    expect(defaultBindings().flares).toEqual(['KeyX']);
    const { flares: _, ...before } = defaultBindings();
    expect(readBindings(before).flares).toEqual(['KeyX']);
    expect(readBindings({ ...before, gear: ['KeyX'] })).toMatchObject({ gear: ['KeyX'], flares: ['KeyJ'] });
  });

  it('come from a file that is checked', () => {
    expect(FLARE.perBurst).toBe(12);
    expect(() => parseFlare({ ...FLARE, life: 0, bursts: 1.5 })).toThrow(/life, bursts/);
  });
});
