import { Box3, type BufferGeometry, type Group, Mesh, type Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import type { JetModel, JetPose } from '../src/render/models';
import { rigTejas, TEJAS_FILE } from '../src/render/tejas';
import { finish } from '../src/render/steps';
import { loadShapes } from './shapes';

const wheels = AIRCRAFT.find((a) => a.id === 'tejas')!.gear.wheels.map((w) => w.position);
const pose = (over: Partial<JetPose> = {}): JetPose => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, afterburner: 0, speedBrake: 0, gear: 1, flaps: 0, compression: [0.05, 0.11, 0.11], steer: 0, rolled: 0, time: 0, ...over,
});

describe('the Tejas model', () => {
  let jet: JetModel;
  let scene: Group;
  beforeAll(async () => {
    scene = (await loadShapes(`public/${TEJAS_FILE}`)).scene;
    jet = finish(rigTejas(scene, wheels));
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
    expect(bounds.max.x - bounds.min.x).toBeCloseTo(8.2, 1);
    expect(bounds.min.z).toBeLessThan(-6);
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
        // The main legs lean back, so they dip a little as they swing forward.
        expect(box(leg).min.y).toBeGreaterThan(lowest[i]! - 0.1);
        expect(box(leg).max.y).toBeGreaterThan(-1.1);
      });
    }
    jet.update(pose({ gear: 0 }));
    expect(all('landing-gear')).toHaveLength(3);
    for (const leg of all('landing-gear')) expect(leg.visible).toBe(false);
  });

  it('closes four gear doors, then shows them shut', () => {
    jet.update(pose());
    const open = all('gear-door').map((d) => box(d).min.y);
    expect(open).toHaveLength(4);
    expect(all('shut-doors')[0]!.visible).toBe(false);
    jet.update(pose({ gear: 0.01 }));
    all('gear-door').forEach((door, i) => expect(box(door).min.y).toBeGreaterThan(open[i]!));
    jet.update(pose({ gear: 0 }));
    // The file covers only the main bays, so the nose doors stay.
    expect(all('gear-door').map((door) => door.visible)).toEqual([true, true, false, false]);
    const shut = all('shut-doors')[0]!;
    expect(shut.visible).toBe(true);
    expect(box(shut).max.x - box(shut).min.x).toBeGreaterThan(1.5);
  });

  it('moves its surfaces the right way', () => {
    const at = (name: string): Box3 => box(all(name)[0]!);
    /** Height of the rearmost corner: fairings underneath hide it in the bounds. */
    const backEdge = (name: string): number => {
      jet.root.updateMatrixWorld(true);
      const back = new Vector3(0, 0, -Infinity);
      all(name)[0]!.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const position = (o.geometry as BufferGeometry).getAttribute('position');
        for (let i = 0; i < position.count; i++) {
          const corner = new Vector3().fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld);
          if (corner.z > back.z) back.copy(corner);
        }
      });
      return back.y;
    };
    jet.update(pose());
    const [elevon, rudder] = [at('Elevon_L_Inner'), at('Rudder')];
    jet.update(pose({ pitch: 1, yaw: 1 }));
    expect(at('Elevon_L_Inner').max.y).toBeGreaterThan(elevon.max.y + 0.05);
    expect(at('Rudder').max.x).toBeGreaterThan(rudder.max.x + 0.1);
    jet.update(pose({ roll: 1 }));
    expect(backEdge('Elevon_L_Inner')).toBeLessThan(backEdge('Elevon_R_Inner') - 0.3);
    const brakes = ['AirBrake_L', 'AirBrake_R'];
    const shut = brakes.map((name) => at(name).max.y);
    expect(all('AirBrakeRod_L')[0]!.visible).toBe(false);
    jet.update(pose({ speedBrake: 1 }));
    brakes.forEach((name, i) => expect(at(name).max.y).toBeGreaterThan(shut[i]! + 0.3));
    expect(all('AirBrakeRod_L')[0]!.visible).toBe(true);
  });

  it('opens its nozzles with the afterburner', () => {
    const width = (): number => {
      jet.root.updateMatrixWorld(true);
      return (all('Nozzle')[0] as Object3D & { morphTargetInfluences: number[] }).morphTargetInfluences[0]!;
    };
    jet.update(pose());
    expect(width()).toBe(1);
    jet.update(pose({ afterburner: 1 }));
    expect(width()).toBe(0);
  });

  it('refuses a file with a part missing', () => {
    const broken = scene.clone(true);
    broken.traverse((o) => { if (o.name === 'Gear_L') o.name = 'other'; });
    expect(() => finish(rigTejas(broken, wheels))).toThrow(/Gear_L/);
  });
});
