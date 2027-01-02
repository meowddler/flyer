import { Mesh, type Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { FLANKER_FILE, rigFlanker } from '../src/render/flanker';
import type { JetModel, JetPose } from '../src/render/models';
import { RAFALE_FILE, rigRafale } from '../src/render/rafale';
import { rigSuperHornet, SUPER_HORNET_FILE } from '../src/render/super-hornet';
import { gearStages, Jacks, type Moving, passing } from '../src/render/surfaces';
import { rigTejas, TEJAS_FILE } from '../src/render/tejas';
import { finish } from '../src/render/steps';
import { bellyOf, hangsOut } from './belly';
import { loadShapes } from './shapes';

const pose = (over: Partial<JetPose> = {}): JetPose => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, afterburner: 0, speedBrake: 0, gear: 0, flaps: 0, compression: [0, 0, 0], steer: 0, rolled: 0, time: 0, ...over,
});
const moving = (over: Partial<Moving> = {}): Moving => ({ pitch: 0, roll: 0, yaw: 0, lead: 0, vector: { pitch: 0, roll: 0, yaw: 0 }, canopy: 0, ...over });
const air = (over = {}) => ({ airspeed: 150, mach: 0.45, alpha: 0.05, onGround: false, gear: 0, position: { x: 0, y: 500, z: 0 }, ...over });
const stick = (over = {}) => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0.8, ...over });
const run = (jacks: Jacks, seconds: number, s = stick(), a = air()): Moving => {
  for (let i = 0; i < seconds * 60; i++) jacks.step(s, a, 1 / 60);
  return jacks.moving;
};

describe('the jacks between the stick and the surfaces', () => {
  it('give less surface the faster the jet is, but always some', () => {
    const at = (airspeed: number): number => run(new Jacks(), 2, stick({ pitch: 1, roll: 1 }), air({ airspeed, mach: airspeed / 335 })).pitch;
    expect(at(120)).toBeCloseTo(1, 2);
    expect(at(230)).toBeLessThan(0.7);
    expect(at(400)).toBeGreaterThan(0.3);
    expect(at(400)).toBeLessThan(at(230));
  });

  it('move fast but never jump, and come back to the middle', () => {
    const jacks = new Jacks();
    let before = 0;
    for (let i = 0; i < 60; i++) {
      const { roll } = jacks.step(stick({ roll: 1 }), air(), 1 / 60);
      expect(roll - before).toBeLessThan(0.07);
      expect(roll).toBeGreaterThanOrEqual(before);
      before = roll;
    }
    expect(before).toBeCloseTo(1, 2);
    expect(run(jacks, 1).roll).toBe(0);
  });

  it('lower the front edges in a hard turn, not near the speed of sound or on the ground', () => {
    expect(run(new Jacks(), 3, stick({ pitch: 1 }), air({ alpha: 0.35 })).lead).toBeCloseTo(1, 1);
    expect(run(new Jacks(), 3, stick(), air({ alpha: 0.04 })).lead).toBe(0);
    expect(run(new Jacks(), 3, stick(), air({ alpha: 0.35, mach: 1.1 })).lead).toBe(0);
    expect(run(new Jacks(), 3, stick(), air({ alpha: 0.35, onGround: true })).lead).toBe(0);
  });

  it('open the canopy only once a flight is over and the jet stands still', () => {
    const [idle, parked] = [stick({ throttle: 0 }), air({ airspeed: 0, mach: 0, onGround: true })];
    // Waiting on the runway to take off.
    const jacks = new Jacks();
    jacks.reset();
    expect(run(jacks, 20, idle, parked).canopy).toBe(0);
    run(jacks, 5, stick(), air({ airspeed: 60, onGround: true }));
    expect(run(jacks, 1.5, idle, parked).canopy).toBe(0);
    const half = run(jacks, 3.5, idle, parked).canopy;
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.8);
    expect(run(jacks, 6, idle, parked).canopy).toBe(1);
    expect(run(jacks, 7, stick(), parked).canopy).toBe(0);
    // In its shelter it waits open.
    jacks.reset(true);
    expect(run(jacks, 3, idle, parked).canopy).toBe(1);
  });

  it('let the wheels run on after lift-off, slower and slower', () => {
    const jacks = new Jacks();
    run(jacks, 1, stick(), air({ airspeed: 80, onGround: true }));
    const left = jacks.rolled;
    run(jacks, 1);
    const first = jacks.rolled - left;
    expect(first).toBeGreaterThan(30);
    run(jacks, 6);
    const late = jacks.rolled;
    run(jacks, 1);
    expect(jacks.rolled - late).toBeLessThan(1);
  });

  it('hold everything while the game is paused', () => {
    const jacks = new Jacks();
    run(jacks, 1, stick({ roll: 1 }));
    const { roll } = jacks.moving;
    jacks.step(stick(), air(), 0);
    expect(jacks.moving.roll).toBe(roll);
  });

  it('shut the gear doors only when the legs are in', () => {
    for (let gear = 1; gear >= 0; gear -= 0.01) {
      const { up, shut } = gearStages(gear);
      if (shut > 0.001) expect(up).toBeCloseTo(1, 6);
      if (up > 0.2 && up < 1) expect(passing(gear)).toBe(1);
    }
    expect([gearStages(1), gearStages(0)]).toEqual([{ up: 0, shut: 0 }, { up: 1, shut: 1 }]);
    expect([passing(1), passing(0)]).toEqual([0, 0]);
  });
});

describe.each([
  ['fa-18e', SUPER_HORNET_FILE, rigSuperHornet], ['rafale', RAFALE_FILE, rigRafale], ['tejas', TEJAS_FILE, rigTejas], ['su-30mki', FLANKER_FILE, rigFlanker],
] as const)('the moving parts of the %s', async (id, file, rig) => {
  const jet: JetModel = finish(rig((await loadShapes(`public/${file}`)).scene, AIRCRAFT.find((a) => a.id === id)!.gear.wheels.map((w) => w.position)));
  const all = (name: string): Object3D[] => {
    const found: Object3D[] = [];
    jet.root.traverse((o) => { if (o.name === name) found.push(o); });
    return found;
  };
  const corners = (part: Object3D): Vector3[] => {
    jet.root.updateMatrixWorld(true);
    const list: Vector3[] = [];
    part.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const position = o.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) list.push(new Vector3().fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld));
    });
    return list;
  };

  it('has its wheels wholly inside before a door shuts, so that nothing vanishes in sight', () => {
    jet.update(pose());
    const belly = bellyOf(jet.root, (name) => /landing-gear|crew|flame|gear-brace|nose-strut/.test(name), 3);
    for (const gear of [0.3, 0.15, 0.001]) {
      jet.update(pose({ gear }));
      for (const leg of all('landing-gear')) {
        const { depth, share, at } = hangsOut(leg, belly);
        expect(share, `${gear}: ${depth.toFixed(2)} m at ${at.toArray().map((v) => v.toFixed(2)).join()}`).toBeLessThan(0.02);
      }
    }
  });

  it('opens its canopy clear of the pilots, and shuts it where it was', () => {
    const [canopy] = all('canopy');
    jet.update(pose({ moving: moving() }));
    const shut = corners(canopy!);
    jet.update(pose({ moving: moving({ canopy: 1 }) }));
    const open = corners(canopy!);
    const moved = open.map((p, i) => p.distanceTo(shut[i]!));
    expect(Math.max(...moved)).toBeGreaterThan(0.6);
    if (id === 'rafale' || id === 'tejas') {
      // Hinged on the right: the left side goes up, and no part goes forward or back.
      expect(Math.max(...open.map((p, i) => Math.abs(p.z - shut[i]!.z)))).toBeLessThan(1e-3);
      const left = shut.reduce((best, p, i) => (p.x < shut[best]!.x ? i : best), 0);
      expect(open[left]!.y).toBeGreaterThan(shut[left]!.y + 0.6);
    } else {
      // Hinged behind the seats: the front goes up.
      const front = shut.reduce((best, p, i) => (p.z < shut[best]!.z ? i : best), 0);
      expect(open[front]!.y).toBeGreaterThan(shut[front]!.y + 0.9);
    }
    jet.update(pose({ moving: moving() }));
    corners(canopy!).forEach((p, i) => expect(p.distanceTo(shut[i]!)).toBeLessThan(1e-6));
  });

  it('puts every part back when the controls are let go', () => {
    const places = (): string[] => {
      const list: string[] = [];
      jet.root.traverse((o) => { list.push([...o.position.toArray(), ...o.quaternion.toArray()].map((v) => (Math.abs(v) < 1e-9 ? 0 : v).toFixed(6)).join()); });
      return list;
    };
    jet.update(pose({ gear: 1, moving: moving() }));
    const before = places();
    jet.update(pose({ gear: 0.4, pitch: 1, roll: -1, yaw: 1, flaps: 1, speedBrake: 1, moving: moving({ pitch: 1, roll: -1, yaw: 1, lead: 1, canopy: 1, vector: { pitch: 1, roll: 1, yaw: 1 } }) }));
    jet.update(pose({ gear: 1, moving: moving() }));
    expect(places()).toEqual(before);
  });
});
