import { type Group, type Material, Mesh, type Object3D, Quaternion, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { type Cockpit, takeSeat } from '../src/render/cockpits';
import { bend, glance, lookAt, Posture, skin } from '../src/render/crew';
import { FLANKER_FILE, rigFlanker } from '../src/render/flanker';
import type { JetPose } from '../src/render/models';
import { RAFALE_FILE, rigRafale } from '../src/render/rafale';
import { rigSuperHornet, SUPER_HORNET_FILE } from '../src/render/super-hornet';
import { rigTejas, TEJAS_FILE } from '../src/render/tejas';
import { finish, type Steps } from '../src/render/steps';
import type { Point } from '../src/sim/aircraft';
import { loadShapes } from './shapes';

const pose = (over: Partial<JetPose> = {}): JetPose => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0.5, afterburner: 0, speedBrake: 0, gear: 0, flaps: 0, compression: [0, 0, 0], steer: 0, rolled: 0, time: 0, ...over,
});
type Rig = (scene: Group, wheels: readonly Point[]) => Steps<{ root: Object3D; cockpit: Cockpit; update: (pose: JetPose) => void }>;
const JETS: [id: string, file: string, rig: Rig, people: number][] = [
  ['fa-18e', SUPER_HORNET_FILE, rigSuperHornet, 1], ['rafale', RAFALE_FILE, rigRafale, 1], ['tejas', TEJAS_FILE, rigTejas, 1], ['su-30mki', FLANKER_FILE, rigFlanker, 2],
];
const cornersOf = (root: Object3D, frame: Object3D): Vector3[] => {
  const spots: Vector3[] = [];
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const p = (o as Mesh).geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) spots.push(frame.worldToLocal(new Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)));
  });
  return spots;
};

describe.each(JETS)('the crew of the %s', (id, file, rig, people) => {
  it('sits under the glass, between the walls, at the size of a person, and is not there for the player in the seat', async () => {
    const { root, cockpit, update } = finish(rig((await loadShapes(`public/${file}`)).scene, AIRCRAFT.find((a) => a.id === id)!.gear.wheels.map((w) => w.position)));
    const crew = cockpit.crew!;
    expect(crew.children.length).toBe(people);
    takeSeat(cockpit, true);
    expect(crew.visible).toBe(false);
    takeSeat(cockpit, false);
    expect(crew.visible).toBe(true);
    const glass: Mesh[] = [];
    root.traverse((o) => { if (o instanceof Mesh && (o.material as Material).transparent) { glass.push(o); (o.material as Material).side = 2; } });
    for (const at of [pose(), pose({ roll: 1, pitch: 1, throttle: 1 }), pose({ roll: -1, pitch: -1, throttle: 0 })]) {
      update(at);
      root.updateMatrixWorld(true);
      for (const one of crew.children) {
        const spots = cornersOf(one, crew);
        const [top, low] = [Math.max(...spots.map((p) => p.y)), Math.min(...spots.map((p) => p.y))];
        // Sitting with the legs out, an adult is 0.9 to 1.2 m from boots to helmet.
        expect(top - low).toBeGreaterThan(0.9);
        expect(top - low).toBeLessThan(1.25);
        expect(Math.max(...spots.map((p) => Math.abs(p.x)))).toBeLessThan(0.42);
        // Everything above the sills has glass over it: nothing sticks out of the canopy.
        const high = spots.filter((p) => p.y > top - 0.3);
        for (let i = 0; i < high.length; i += 7) {
          const from = crew.localToWorld(high[i]!.clone());
          expect(new Raycaster(from, new Vector3(0, 1, 0), 0, 1.5).intersectObjects(glass, false).length, `at ${high[i]!.toArray().map((v) => v.toFixed(2)).join(' ')}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('looks about without the helmet touching the glass or the hose coming loose, and costs little to draw', async () => {
    const { root, cockpit, update } = finish(rig((await loadShapes(`public/${file}`)).scene, AIRCRAFT.find((a) => a.id === id)!.gear.wheels.map((w) => w.position)));
    const glass: Mesh[] = [];
    root.traverse((o) => { if (o instanceof Mesh && (o.material as Material).transparent) { glass.push(o); (o.material as Material).side = 2; } });
    for (const pilot of cockpit.crew!.children) {
      let triangles = 0;
      pilot.traverse((o) => { if (o instanceof Mesh) triangles += ((o as Mesh).geometry.index?.count ?? (o as Mesh).geometry.getAttribute('position').count) / 3; });
      expect(triangles).toBeLessThan(26_000);
    }
    const pilot = cockpit.crew!.children[0]!;
    for (const [yaw, pitch, g] of [[1.5, 0.4, 1], [-1.5, 0.4, 9], [0, -0.4, -2], [2.6, 0.6, 1]] as const) {
      update(pose({ crew: { look: { yaw, pitch }, g, roll: 4, dt: 1e6 } }));
      for (let i = 0; i < 90; i++) update(pose({ crew: { look: { yaw, pitch }, g, roll: 4, dt: 0.05 } }));
      root.updateMatrixWorld(true);
      const head = pilot.getObjectByName('head')!;
      const nose = new Vector3(0, 0, -1).applyQuaternion(head.quaternion);
      if (yaw) expect(Math.sign(nose.x)).toBe(Math.sign(yaw));
      const spots = cornersOf(head, cockpit.crew!);
      for (let i = 0; i < spots.length; i += 23) {
        if (spots[i]!.y < pilot.getObjectByName('head')!.position.y + 0.1) continue;
        expect(new Raycaster(cockpit.crew!.localToWorld(spots[i]!.clone()), new Vector3(0, 1, 0), 0, 1.5).intersectObjects(glass, false).length).toBeGreaterThan(0);
      }
      const hose = pilot.getObjectByName('hose')!;
      const ends = cornersOf(hose, cockpit.crew!);
      expect(ends.every((p) => Number.isFinite(p.x + p.y + p.z))).toBe(true);
      expect(Math.min(...spots.map((p) => p.distanceTo(ends[0]!)))).toBeLessThan(0.02);
    }
  });

  it('keeps the hands on the stick and the throttle', async () => {
    const { root, cockpit, update } = finish(rig((await loadShapes(`public/${file}`)).scene, AIRCRAFT.find((a) => a.id === id)!.gear.wheels.map((w) => w.position)));
    if (id === 'fa-18e') return; // The levers seen from outside are part of the file and do not move.
    const pilot = cockpit.crew!.children[0]!;
    const [right, left] = [pilot.getObjectByName('right-hand')!, pilot.getObjectByName('left-hand')!];
    const fist = (o: Object3D): Vector3 => o.localToWorld(new Vector3(0, 0, 0.35));
    const move = (hand: Object3D, a: Partial<JetPose>, b: Partial<JetPose>): Vector3 => {
      const at = [a, b].map((p) => { update(pose(p)); root.updateMatrixWorld(true); return fist(hand); });
      return at[1]!.sub(at[0]!);
    };
    expect(move(right, { roll: -1 }, { roll: 1 }).x).toBeGreaterThan(0.03);
    expect(move(right, { pitch: -1 }, { pitch: 1 }).z).toBeGreaterThan(0.03);
    expect(move(left, { throttle: 0 }, { throttle: 1 }).z).toBeLessThan(-0.05);
  });
});

it('bends a limb without changing the length of its bones', () => {
  const [a, joint] = [new Vector3(0.2, 0, 0), new Vector3()];
  for (const b of [new Vector3(0, -0.3, -0.4), new Vector3(0.3, -0.2, -0.1), new Vector3(0, 0, -5)]) {
    bend(a, b, 0.29, 0.35, new Vector3(0.4, -1, 0), joint);
    expect(joint.distanceTo(a)).toBeCloseTo(0.29, 4);
    expect(joint.distanceTo(b)).toBeCloseTo(0.35, 4);
  }
});

it('makes skins that face outwards, whichever way they run', () => {
  for (const way of [new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(0, -0.4, -1)]) {
    const shape = skin([0, 0.1, 0.2].map((d) => ({ at: way.clone().multiplyScalar(d), wide: 0.05, deep: 0.04 })));
    const [p, n] = [shape.getAttribute('position'), shape.getAttribute('normal')];
    for (let i = 16; i < 32; i++) expect(new Vector3().fromBufferAttribute(p, i).addScaledVector(way, -0.1).dot(new Vector3().fromBufferAttribute(n, i))).toBeGreaterThan(0.03);
  }
});

describe('how a pilot holds the head', () => {
  const motion = (look: { yaw: number; pitch: number } | null, g = 1, dt = 1 / 60): JetPose => pose({ crew: { look, g, roll: 0, dt } });
  it('turns it smoothly to where the player looks, no further than a neck goes, and back', () => {
    const posture = new Posture(1);
    let last = 0;
    for (let i = 0; i < 120; i++) {
      posture.update(motion({ yaw: 3, pitch: 0 }), true);
      expect(posture.yaw - last).toBeLessThan(0.35);
      last = posture.yaw;
    }
    expect(posture.yaw).toBeGreaterThan(1.3);
    expect(posture.yaw).toBeLessThan(1.6);
    for (let i = 0; i < 200; i++) posture.update(motion({ yaw: 0, pitch: 0 }), true);
    expect(Math.abs(posture.yaw)).toBeLessThan(0.01);
  });
  it('is pressed down by the G, turns slower then, and holds still while the game does', () => {
    const [light, heavy] = [new Posture(1), new Posture(1)];
    for (let i = 0; i < 120; i++) { light.update(motion(null, 1), true); heavy.update(motion(null, 9), true); }
    expect(heavy.sink).toBeGreaterThan(0.9);
    expect(light.sink).toBeCloseTo(0);
    for (let i = 0; i < 6; i++) { light.update(motion({ yaw: 1, pitch: 0 }, 1), true); heavy.update(motion({ yaw: 1, pitch: 0 }, 9), true); }
    expect(heavy.yaw).toBeLessThan(light.yaw);
    const { yaw } = light;
    light.update(motion({ yaw: -1, pitch: 0 }, 1, 0), true);
    expect(light.yaw).toBe(yaw);
  });
  it('glances about a little by itself, and mostly looks ahead', () => {
    const all = Array.from({ length: 400 }, (_, i) => glance(i * 1.6, 1));
    expect(all.every(({ yaw, pitch }) => Math.abs(yaw) < 0.7 && Math.abs(pitch) < 0.35)).toBe(true);
    expect(all.filter(({ yaw }) => yaw === 0).length).toBeGreaterThan(130);
    expect(all.some(({ yaw }) => yaw > 0.3) && all.some(({ yaw }) => yaw < -0.3)).toBe(true);
  });
  it('finds a thing to look at, but not right behind', () => {
    const facing = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    expect(lookAt(new Vector3(), facing, new Vector3(0, 0, -100))!.yaw).toBeCloseTo(Math.PI / 2);
    expect(lookAt(new Vector3(), facing, new Vector3(100, 0, 0))).toBeNull();
  });
});
