import { Box3, type Group, type Mesh, type Object3D, Raycaster, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { FLANKER_FILE, rigFlanker } from '../src/render/flanker';
import type { JetModel, JetPose } from '../src/render/models';
import { loadShapes } from './shapes';

const wheels = AIRCRAFT.find((a) => a.id === 'su-30mki')!.gear.wheels.map((w) => w.position);
const pose = (over: Partial<JetPose> = {}): JetPose => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, afterburner: 0, speedBrake: 0, gear: 1, flaps: 0, compression: [0.05, 0.11, 0.11], steer: 0, rolled: 0, time: 0, ...over,
});

describe('the Su-30 model', () => {
  let jet: JetModel;
  let scene: Group;
  beforeAll(async () => {
    scene = (await loadShapes(`public/${FLANKER_FILE}`)).scene;
    jet = rigFlanker(scene, wheels);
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
    expect(bounds.max.x - bounds.min.x).toBeCloseTo(14.7, 1);
    expect(bounds.min.z).toBeLessThan(-12);
  });

  it('stands with its tyres where the simulation has the ground', () => {
    jet.update(pose());
    all('landing-gear').forEach((leg, i) => {
      const bounds = box(leg);
      const squeeze = i === 0 ? 0.05 : 0.11;
      expect(Math.abs(bounds.min.y - (wheels[i]![1] + squeeze))).toBeLessThan(0.08);
    });
  });

  it('folds the gear away and closes the doors', () => {
    jet.update(pose());
    const open = all('gear-door').map((d) => box(d).min.y);
    jet.update(pose({ gear: 0 }));
    expect(all('landing-gear')).toHaveLength(3);
    for (const leg of all('landing-gear')) expect(leg.visible).toBe(false);
    all('gear-door').forEach((door, i) => expect(box(door).min.y).toBeGreaterThan(open[i]!));
  });

  it('closes its nose door flush over the bay, with nothing left hanging', () => {
    jet.update(pose({ gear: 0 }));
    jet.root.updateMatrixWorld(true);
    const { x, y, z } = jet.root.children[0]!.position;
    const ray = new Raycaster();
    const solid: Object3D[] = [];
    jet.root.traverse((o) => {
      let shown = true;
      for (let up: Object3D | null = o; up; up = up.parent) shown &&= up.visible;
      if (shown && (o as Mesh).isMesh) solid.push(o);
    });
    for (let back = -5.1; back < -2.6; back += 0.25) {
      for (const side of [-0.2, -0.1, 0, 0.1, 0.2]) {
        ray.set(new Vector3(x + side, y - 3, z + back), new Vector3(0, 1, 0));
        const skin = ray.intersectObjects(solid)[0]!.point.y - y;
        expect(skin, `${side} ${back}`).toBeLessThan(-0.36);
        expect(skin, `${side} ${back}`).toBeGreaterThan(-0.7);
      }
    }
    // The strut lies against the belly.
    expect(box(all('nose-strut')[0]!).min.y - y).toBeGreaterThan(-0.62);
  });

  it('moves its surfaces the right way', () => {
    const back = (name: string): Box3 => box(all(name)[0]!);
    jet.update(pose({ gear: 0 }));
    const tail = back('Elevator_L').max.y;
    const rudder = back('Rudder_L').max.x;
    const brake = back('AirBrake').max.y;
    const flap = back('Flap_L').min.y;
    jet.update(pose({ gear: 0, pitch: 1, yaw: 1, speedBrake: 1, flaps: 1 }));
    expect(back('Elevator_L').max.y).toBeGreaterThan(tail);
    expect(back('Rudder_L').max.x).toBeGreaterThan(rudder);
    expect(back('AirBrake').max.y).toBeGreaterThan(brake + 1);
    expect(back('Flap_L').min.y).toBeLessThan(flap - 0.2);
  });

  it('pushes the speed brake up with a ram that stays on the panel', () => {
    const [ram] = all('brake-ram');
    const [panel] = all('AirBrake');
    jet.update(pose());
    expect(ram!.visible).toBe(false);
    let before = 0;
    let held: Vector3 | undefined;
    for (const speedBrake of [0.01, 0.25, 0.5, 0.75, 1]) {
      jet.update(pose({ speedBrake }));
      jet.root.updateMatrixWorld(true);
      expect(ram!.visible).toBe(true);
      const [sleeve, piston, pin] = ram!.children as [Mesh, Mesh, Mesh];
      const grip = panel!.worldToLocal(pin.getWorldPosition(new Vector3()));
      expect(grip.distanceTo(held ??= grip.clone())).toBeLessThan(1e-6);
      // It grows all the way, and the piston never leaves the sleeve or shows below its foot.
      sleeve.geometry.computeBoundingBox();
      expect(piston.position.y).toBeGreaterThan(before);
      expect(piston.position.y).toBeGreaterThan(sleeve.geometry.boundingBox!.max.y);
      expect(piston.position.y - 1).toBeLessThan(sleeve.geometry.boundingBox!.max.y);
      expect(piston.position.y - 1).toBeGreaterThan(0);
      before = piston.position.y;
    }
  });

  it('has two nozzles that open with the afterburner', () => {
    expect(all('nozzle')).toHaveLength(2);
    jet.update(pose({ afterburner: 1 }));
    for (const n of all('nozzle')) expect((n as Object3D & { morphTargetInfluences: number[] }).morphTargetInfluences[0]).toBe(1);
  });

  it('refuses a file with a part missing', () => {
    const broken = scene.clone(true);
    broken.traverse((o) => { if (o.name === 'Gear_L') o.name = 'other'; });
    expect(() => rigFlanker(broken, wheels)).toThrow(/Gear_L/);
  });
});
