import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { MISSILE } from '../src/data/weapons';
import { readSettings } from '../src/input/settings';
import { Ace } from '../src/sim/ace';
import { Body, BODY, timeToBlack } from '../src/sim/body';
import { aimPoint, Combat } from '../src/sim/combat';
import type { FlightInputs } from '../src/sim/flight';
import { vec3 } from '../src/sim/math';
import { Simulation, STEP } from '../src/sim/simulation';

const hold = (body: Body, g: number, seconds: number): Body => {
  for (let i = 0; i < seconds / STEP; i++) body.step(g, STEP);
  return body;
};
/** Seconds at a steady G until something is so. */
const until = (g: number, done: (body: Body) => boolean, body = new Body()): number => {
  let t = 0;
  while (!done(body) && t < 400) {
    body.step(g, STEP);
    t += STEP;
  }
  return t;
};
const inputs: FlightInputs = { pitch: 1, roll: 0, yaw: 0, throttle: 1, speedBrake: false, gear: false };
const jet = (id: string, airspeed = 300): Simulation => new Simulation(AIRCRAFT.find((a) => a.id === id)!, { position: vec3(0, 4000, 0), heading: 0, airspeed, throttle: 1 }, null);

describe('the pilot under G', () => {
  it('follows the NASA line: 10 s at 9 g and 300 s at 5 g', () => {
    expect(timeToBlack(9)).toBeCloseTo(10);
    expect(timeToBlack(5)).toBeCloseTo(300);
    expect(until(9, (b) => b.load >= 1)).toBeCloseTo(10, 1);
  });

  it('loses colour first, then the edges, then everything', () => {
    const [grey, tunnel, black] = [until(9, (b) => b.grey > 0.05), until(9, (b) => b.tunnel > 0.05), until(9, (b) => b.black > 0.05)];
    expect(grey).toBeGreaterThan(3.5);
    expect(tunnel).toBeGreaterThan(grey);
    expect(black).toBeGreaterThan(tunnel);
    const quick = hold(new Body(), 9, 3);
    expect([quick.grey, quick.tunnel, quick.black, quick.red]).toEqual([0, 0, 0, 0]);
  });

  it('fades slowly, never suddenly: colour, the edges and all of it take seconds each, and red too', () => {
    const took = (g: number, what: 'grey' | 'tunnel' | 'black' | 'red'): number => until(g, (b) => b[what] >= 1) - until(g, (b) => b[what] > 0);
    expect([took(9, 'grey'), took(9, 'tunnel'), took(9, 'black')].every((s) => s > 5)).toBe(true);
    expect(took(-3, 'red')).toBeGreaterThan(5);
    expect(until(9, (b) => b.black >= 1)).toBeCloseTo(14, 0);
  });

  it('sees again a few seconds after easing off', () => {
    const body = hold(new Body(), 9, 13);
    expect(body.black).toBeGreaterThan(0.5);
    expect(until(1, (b) => b.black === 0, body)).toBeLessThan(3);
    expect(until(1, (b) => b.grey === 0, body)).toBeLessThan(4);
  });

  it('passes out when pulling on in the black, lets go of the stick, and wakes with weak hands', () => {
    const body = new Body();
    expect(until(9, (b) => b.out > 0, body)).toBeCloseTo(16, 0);
    expect(body.hands(inputs)).toMatchObject({ pitch: 0, throttle: 1 });
    expect(until(1, (b) => b.out === 0, body)).toBeCloseTo(BODY.out, 1);
    expect(body.hands(inputs).pitch).toBeCloseTo(BODY.weakest, 1);
    hold(body, 1, BODY.dazed + 0.1);
    expect(body.hands(inputs)).toBe(inputs);
    expect([body.grey, body.black]).toEqual([0, 0]);
  });

  it('sees red when pushing, at far less G, and never from an ordinary flight', () => {
    expect(until(-3, (b) => b.red >= 1)).toBeCloseTo(BODY.redAt3, 1);
    expect(until(-3, (b) => b.red > 0.05)).toBeLessThan(2);
    expect(until(-2, (b) => b.red >= 1)).toBeGreaterThan(12);
    const calm = hold(hold(new Body(), -1, 60), 4.9, 60);
    expect([calm.red, calm.grey]).toEqual([0, 0]);
  });

  it('feels nothing when switched off', () => {
    const body = new Body();
    body.on = false;
    expect(hold(body, 9, 30).load).toBe(0);
  });
});

describe('G in the jets', () => {
  it('every jet can black its pilot out in one long hard turn, and a crash or a new start clears it', () => {
    for (const { id } of AIRCRAFT) {
      const sim = jet(id);
      let out = false;
      for (let i = 0; i < 25 / STEP && !out; i++) {
        const t = i * STEP;
        sim.step({ ...inputs, pitch: t < 0.9 ? 0 : 1, roll: t < 0.55 ? 1 : 0 });
        out = sim.body.out > 0;
      }
      expect(out, id).toBe(true);
      sim.respawn();
      expect([sim.body.out, sim.body.load]).toEqual([0, 0]);
    }
  });

  it('an unconscious player neither flies nor fires, and the enemy follows the same switch', () => {
    const player = jet('rafale');
    const combat = new Combat(player, AIRCRAFT[0]!, 'hard', MISSILE);
    player.body.out = 2;
    for (let i = 0; i < 60; i++) {
      player.step(inputs);
      combat.step(true, false, true);
    }
    expect([combat.me.ammo, combat.missilesLeft, player.hands!.pitch]).toEqual([1500, MISSILE.count, 0]);
    player.body.on = false;
    combat.step(false);
    expect(combat.enemy.body.on).toBe(false);
  });

  it('is on unless switched off', () => {
    expect([null, '{"gEffects":false}', '{"gEffects":3}'].map((json) => readSettings(json).gEffects)).toEqual([true, false, true]);
  });
});

describe('the enemy under G', () => {
  it('eases off in time: it never passes out in a long fight, on any level', () => {
    for (const level of ['easy', 'normal', 'hard'] as const) for (const { id } of AIRCRAFT) {
      const player = jet('rafale', 220);
      const combat = new Combat(player, AIRCRAFT.find((a) => a.id === id)!, level, MISSILE);
      const me = new Ace('hard', player.spec, aimPoint);
      for (let i = 0; i < 60 / STEP; i++) {
        player.step(me.next(player.flight, combat.enemy.flight, STEP, null, null, player.body.load));
        combat.step(false);
        expect(combat.enemy.body.out + player.body.out, `${level} ${id}`).toBe(0);
      }
    }
  }, 30000);
});
