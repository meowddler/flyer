import { statSync } from 'node:fs';
import { Box3, type Group, Mesh, type Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import type { JetModel, JetPose } from '../src/render/models';
import { rigSuperHornet, SUPER_HORNET_FILE } from '../src/render/super-hornet';
import { finish } from '../src/render/steps';
import { loadShapes } from './shapes';

const FILE = `public/${SUPER_HORNET_FILE}`;
const wheels = AIRCRAFT[0]!.gear.wheels.map((w) => w.position);
const pose = (over: Partial<JetPose> = {}): JetPose => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, afterburner: 0, speedBrake: 0, gear: 1, flaps: 0, compression: [0.05, 0.11, 0.11], steer: 0, rolled: 0, time: 0, ...over,
});

describe('the F/A-18E model', () => {
  let jet: JetModel;
  let scene: Group;
  let pictures: [number, number][];
  beforeAll(async () => {
    ({ scene, pictures } = await loadShapes(FILE));
    jet = finish(rigSuperHornet(scene, wheels));
  });
  const named = (name: string): Object3D[] => jet.root.children.filter((c) => c.name === name);
  const box = (object: Object3D): Box3 => {
    jet.root.updateMatrixWorld(true);
    return new Box3().setFromObject(object, true);
  };

  it('is within the size limits', () => {
    expect(pictures).toHaveLength(12);
    expect(Math.max(...pictures.flat())).toBeLessThanOrEqual(2048);
    expect(statSync(FILE).size).toBeLessThan(15e6);
  });

  it('is a real-size jet facing forward, the right way up', () => {
    jet.update(pose());
    const all = box(jet.root);
    const size = all.getSize(new Vector3());
    // The published length is 18.31 m; the flames add to the back, but are hidden here.
    expect(size.x).toBeGreaterThan(12.5);
    expect(size.x).toBeLessThan(13.7);
    expect(Math.abs(all.min.x + all.max.x)).toBeLessThan(0.05);
    // The nose is long and thin, so it reaches further from the wheels than the tail.
    expect(all.min.z).toBeLessThan(-10);
    expect(all.max.y).toBeGreaterThan(2);
  });

  it('puts the tyres on the ground contact points, squeezed or not', () => {
    for (const compression of [[0, 0, 0], [0.05, 0.11, 0.11], [0.2, 0.28, 0.1]] as const) {
      jet.update(pose({ compression }));
      const [nose, left, right] = named('landing-gear').map(box);
      for (const [i, leg] of [[1, left!], [2, right!]] as const) {
        expect(leg.min.y).toBeCloseTo(wheels[i]![1] + compression[i], 2);
        expect(Math.sign(leg.min.x + leg.max.x)).toBe(Math.sign(wheels[i]![0]));
      }
      // The nose wheel is further forward than its contact point, on the line through the contact points.
      const n = wheels[0]![1] + compression[0];
      const m = (wheels[1]![1] + compression[1] + wheels[2]![1] + compression[2]) / 2;
      const slope = compression[0] > 0 ? (n - m) / (wheels[1]![2] - wheels[0]![2]) : 0;
      expect(nose!.min.y).toBeCloseTo(n + slope * 1.84, 1);
    }
  });

  it('hides the gear when it is up, inside the body just before', () => {
    jet.update(pose({ gear: 0 }));
    expect(named('landing-gear').every((leg) => !leg.visible)).toBe(true);
    jet.update(pose({ gear: 0.001 }));
    for (const leg of named('landing-gear')) {
      const { min, max } = box(leg);
      // The belly is 1.39 m down.
      expect(min.y).toBeGreaterThan(-1.39);
      expect(Math.max(-min.x, max.x)).toBeLessThan(1.3);
    }
  });

  it('opens the doors of all three legs, and shuts them flush with the belly', () => {
    jet.update(pose({ gear: 0 }));
    const shut = named('gear-door').map((door) => box(door).min.y);
    expect(shut).toHaveLength(10);
    expect(Math.min(...shut)).toBeGreaterThan(-1.42);
    expect(named('shut-doors')[0]!.visible).toBe(true);
    jet.update(pose());
    expect(named('shut-doors')[0]!.visible).toBe(false);
    // Each hangs down, by about its own width. Those behind the nose leg are 10 cm wide.
    named('gear-door').forEach((door, i) => expect(box(door).min.y).toBeLessThan(shut[i]! - 0.06));
  });

  it('slows down as the real one does, without a brake panel', () => {
    jet.update(pose({ gear: 0 }));
    const width = (): number => { const [left, right] = named('rudder').map(box); return Math.max(left!.max.x, right!.max.x) - Math.min(left!.min.x, right!.min.x); };
    const [rudders, ailerons, flaps] = [width(), named('aileron').map((a) => box(a).max.y), named('flap').map((f) => box(f).min.y)];
    jet.update(pose({ gear: 0, speedBrake: 1 }));
    expect(width()).toBeGreaterThan(rudders + 0.2);
    named('aileron').forEach((a, i) => expect(box(a).max.y).toBeGreaterThan(ailerons[i]! + 0.1));
    named('flap').forEach((f, i) => expect(box(f).min.y).toBeLessThan(flaps[i]!));
  });

  it('moves each surface the right way', () => {
    /** How far the back edge of each surface moves, [right, up], left surface first. */
    const back = (name: string, over: Partial<JetPose>): [number, number][] => {
      const points = (): Vector3[] => named(name).sort((a, b) => a.position.x - b.position.x).map((s) => {
        jet.root.updateMatrixWorld(true);
        const best = new Vector3(0, 0, -Infinity);
        const p = new Vector3();
        s.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          const position = o.geometry.getAttribute('position');
          for (let i = 0; i < position.count; i++) if (p.fromBufferAttribute(position, i).z > best.z) best.copy(p);
        });
        return s.localToWorld(best);
      });
      jet.update(pose());
      const before = points();
      jet.update(pose(over));
      return points().map((p, i) => [p.x - before[i]!.x, p.y - before[i]!.y]);
    };
    const [flapLeft, flapRight] = back('flap', { flaps: 1 });
    expect(flapLeft![1]).toBeLessThan(-0.3);
    expect(flapRight![1]).toBeLessThan(-0.3);
    // Nose up: both tailplanes tip their back edge up.
    for (const [, y] of back('stabilator', { pitch: 1 })) expect(y).toBeGreaterThan(0.2);
    // Roll right: left aileron down, right aileron up.
    const [left, right] = back('aileron', { roll: 1 });
    expect(left![1]).toBeLessThan(-0.1);
    expect(right![1]).toBeGreaterThan(0.1);
    // Nose right: both rudders swing right.
    for (const [x] of back('rudder', { yaw: 1 })) expect(x).toBeGreaterThan(0.1);
    for (const [, y] of back('speed-brake', { speedBrake: 1 })) expect(y).toBeGreaterThan(0.3);
  });

  it('merges the fixed parts to few draw calls, and drops nothing but the stray copy', () => {
    let meshes = 0;
    let triangles = 0;
    // Only the file's own parts: the cockpit made for the game is not drawn from outside.
    const made = new Set<unknown>();
    jet.cockpit.inside!.traverse((o) => made.add(o));
    jet.root.traverse((o) => {
      if (!(o instanceof Mesh) || made.has(o)) return;
      meshes++;
      triangles += (o.geometry.index?.count ?? 0) / 3;
    });
    // One of them is the gun's barrel, nine are the pilot and four the canopy. Ten doors are drawn as two when shut.
    expect(meshes).toBeLessThanOrEqual(68);
    jet.update(pose({ gear: 0 }));
    let shown = 0;
    jet.root.traverseVisible((o) => { if (o instanceof Mesh && !made.has(o)) shown++; });
    expect(shown).toBeLessThan(50);
    expect(triangles).toBeGreaterThan(77840 - 473);
  });

  it('refuses a file with a part missing, so the placeholder is used', () => {
    const broken = scene.clone();
    broken.getObjectByName('Meshpart172')!.removeFromParent();
    expect(() => finish(rigSuperHornet(broken, wheels))).toThrow('Meshpart172');
  });
});
