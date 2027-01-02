import { Box3, type Group, type Object3D } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import type { JetModel, JetPose } from '../src/render/models';
import { RAFALE_FILE, rigRafale } from '../src/render/rafale';
import { finish } from '../src/render/steps';
import { loadShapes } from './shapes';

const wheels = AIRCRAFT.find((a) => a.id === 'rafale')!.gear.wheels.map((w) => w.position);
const pose = (over: Partial<JetPose> = {}): JetPose => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, afterburner: 0, speedBrake: 0, gear: 1, flaps: 0, compression: [0.05, 0.11, 0.11], steer: 0, rolled: 0, time: 0, ...over,
});

describe('the Rafale model', () => {
  let jet: JetModel;
  let scene: Group;
  beforeAll(async () => {
    scene = (await loadShapes(`public/${RAFALE_FILE}`)).scene;
    jet = finish(rigRafale(scene, wheels));
  });
  const all = (name: string): Object3D[] => {
    const found: Object3D[] = [];
    jet.root.traverse((o) => { if (o.name === name) found.push(o); });
    return found;
  };
  const box = (object: Object3D): Box3 => {
    jet.root.updateMatrixWorld(true);
    return new Box3().setFromObject(object, true);
  };

  it('is a real-size jet facing forward', () => {
    jet.update(pose());
    const bounds = box(jet.root);
    expect(bounds.max.x - bounds.min.x).toBeCloseTo(10.9, 1);
    expect(bounds.min.z).toBeLessThan(-7);
  });

  it('stands with its tyres where the simulation has the ground', () => {
    jet.update(pose());
    all('landing-gear').forEach((leg, i) => {
      const bounds = box(leg);
      const squeeze = i === 0 ? 0.05 : 0.11;
      expect(Math.abs(bounds.min.y - (wheels[i]![1] + squeeze))).toBeLessThan(0.08);
    });
  });

  it('keeps the legs on the jet while they fold, then hides them', () => {
    jet.update(pose());
    const lowest = all('landing-gear').map((leg) => box(leg).min.y);
    for (const gear of [0.75, 0.5, 0.25, 0.05]) {
      jet.update(pose({ gear }));
      all('landing-gear').forEach((leg, i) => {
        expect(box(leg).min.y).toBeGreaterThan(lowest[i]!);
        expect(box(leg).max.y).toBeGreaterThan(-1.1);
      });
    }
    jet.update(pose({ gear: 0 }));
    expect(all('landing-gear')).toHaveLength(3);
    for (const leg of all('landing-gear')) expect(leg.visible).toBe(false);
  });

  it('closes four gear doors in the right order, then shows them shut', () => {
    jet.update(pose());
    const open = all('gear-door').map((d) => box(d).min.y);
    expect(open).toHaveLength(4);
    expect(all('shut-doors')[0]!.visible).toBe(false);
    // The doors of the main wheels are shut with the gear down too, and open only while the wheels go through.
    jet.update(pose({ gear: 0.5 }));
    for (const i of [2, 3]) expect(box(all('gear-door')[i]!).min.y).toBeLessThan(open[i]! - 0.4);
    jet.update(pose({ gear: 0.01 }));
    all('gear-door').forEach((door, i) => (i < 2 ? expect(box(door).min.y).toBeGreaterThan(open[i]!) : expect(box(door).min.y).toBeCloseTo(open[i]!, 1)));
    jet.update(pose({ gear: 0 }));
    for (const door of all('gear-door')) expect(door.visible).toBe(false);
    const shut = all('shut-doors')[0]!;
    expect(shut.visible).toBe(true);
    expect(box(shut).max.x - box(shut).min.x).toBeGreaterThan(2);
  });

  it('moves its surfaces the right way', () => {
    const at = (name: string): Box3 => box(all(name)[0]!);
    jet.update(pose());
    const [elevon, canard, rudder] = [at('Elevon_L_Inner'), at('Canard_L'), at('Rudder')];
    jet.update(pose({ pitch: 1, yaw: 1 }));
    expect(at('Elevon_L_Inner').max.y).toBeGreaterThan(elevon.max.y + 0.1);
    expect(at('Canard_L').min.y).toBeLessThan(canard.min.y - 0.05);
    expect(at('Rudder').max.x).toBeGreaterThan(rudder.max.x + 0.2);
    jet.update(pose({ roll: 1 }));
    expect(at('Elevon_L_Inner').min.y).toBeLessThan(at('Elevon_R_Inner').min.y - 0.1);
    jet.update(pose({ speedBrake: 1 }));
    expect(at('Elevon_L_Inner').max.y).toBeGreaterThan(elevon.max.y + 0.1);
    expect(at('Canard_L').max.y).toBeGreaterThan(canard.max.y + 0.3);
  });

  it('opens its nozzles with the afterburner', () => {
    const width = (): number => {
      jet.root.updateMatrixWorld(true);
      return (all('Nozzle_L')[0] as Object3D & { morphTargetInfluences: number[] }).morphTargetInfluences[0]!;
    };
    jet.update(pose());
    expect(width()).toBe(1);
    jet.update(pose({ afterburner: 1 }));
    expect(width()).toBe(0);
  });

  it('refuses a file with a part missing', () => {
    const broken = scene.clone(true);
    broken.traverse((o) => { if (o.name === 'Gear_L') o.name = 'other'; });
    expect(() => finish(rigRafale(broken, wheels))).toThrow(/Gear_L/);
  });
});
