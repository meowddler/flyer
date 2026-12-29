import { readFileSync, statSync } from 'node:fs';
import { Box3, type Group, Mesh, type Object3D, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import type { JetModel, JetPose } from '../src/render/models';
import { rigSuperHornet, SUPER_HORNET_FILE } from '../src/render/super-hornet';

const FILE = `public/${SUPER_HORNET_FILE}`;
const wheels = AIRCRAFT[0]!.gear.wheels.map((w) => w.position);
const pose = (over: Partial<JetPose> = {}): JetPose => ({
  pitch: 0, roll: 0, yaw: 0, afterburner: 0, speedBrake: 0, gear: 1, flaps: 0, compression: [0.05, 0.11, 0.11], steer: 0, rolled: 0, time: 0, ...over,
});

interface Json {
  images?: { bufferView: number }[];
  bufferViews: { byteOffset?: number }[];
  textures?: unknown;
  materials: { pbrMetallicRoughness: { baseColorTexture?: unknown } }[];
}

/** Read the model's shapes. Node cannot decode pictures, so they are left out, and their sizes are returned instead. */
async function load(): Promise<{ scene: Group; pictures: [number, number][] }> {
  const file = readFileSync(FILE);
  const length = file.readUInt32LE(12);
  const json = JSON.parse(file.toString('utf8', 20, 20 + length)) as Json;
  const start = 20 + length + 8;
  const pictures = (json.images ?? []).map(({ bufferView }): [number, number] => {
    const at = start + (json.bufferViews[bufferView]!.byteOffset ?? 0);
    expect(file.toString('latin1', at + 1, at + 4)).toBe('PNG');
    return [file.readUInt32BE(at + 16), file.readUInt32BE(at + 20)];
  });
  delete json.images;
  delete json.textures;
  for (const material of json.materials) delete material.pbrMetallicRoughness.baseColorTexture;
  const text = Buffer.from(JSON.stringify(json));
  const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const head = Buffer.alloc(20);
  file.copy(head, 0, 0, 20);
  head.writeUInt32LE(padded.length, 12);
  const glb = Buffer.concat([head, padded, file.subarray(start - 8)]);
  glb.writeUInt32LE(glb.length, 8);
  vi.stubGlobal('self', globalThis);
  const { scene } = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '');
  return { scene, pictures };
}

describe('the F/A-18E model', () => {
  let jet: JetModel;
  let scene: Group;
  let pictures: [number, number][];
  beforeAll(async () => {
    ({ scene, pictures } = await load());
    jet = rigSuperHornet(scene, wheels);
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
    jet.root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      meshes++;
      triangles += (o.geometry.index?.count ?? 0) / 3;
    });
    expect(meshes).toBeLessThan(50);
    expect(triangles).toBeGreaterThan(77840 - 473);
  });

  it('refuses a file with a part missing, so the placeholder is used', () => {
    const broken = scene.clone();
    broken.getObjectByName('Meshpart172')!.removeFromParent();
    expect(() => rigSuperHornet(broken, wheels)).toThrow('Meshpart172');
  });
});
