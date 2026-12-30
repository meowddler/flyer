import { Box3, type Group, type Object3D, Quaternion, Vector3 , type Material, Mesh, Raycaster } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { halfWidth, outlineOf } from '../src/hud/glass';
import { CameraRig, PLAIN_VIEW } from '../src/render/cameras';
import { type Cockpit, takeSeat } from '../src/render/cockpits';
import { FLANKER_FILE, rigFlanker } from '../src/render/flanker';
import type { JetPose } from '../src/render/models';
import { RAFALE_FILE, rigRafale } from '../src/render/rafale';
import { rigSuperHornet, SUPER_HORNET_FILE } from '../src/render/super-hornet';
import { rigTejas, TEJAS_FILE } from '../src/render/tejas';
import type { Point } from '../src/sim/aircraft';
import { loadShapes } from './shapes';

const pose = (over: Partial<JetPose> = {}): JetPose => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, afterburner: 0, speedBrake: 0, gear: 0, flaps: 0, compression: [0, 0, 0], steer: 0, rolled: 0, time: 0, ...over,
});
type Rig = (scene: Group, wheels: readonly Point[]) => { root: Object3D; cockpit: Cockpit; update: (pose: JetPose) => void };
const JETS: { id: string; file: string; rig: Rig; stick: string; throttle: string }[] = [
  { id: 'fa-18e', file: SUPER_HORNET_FILE, rig: rigSuperHornet, stick: 'stick', throttle: 'throttle' },
  { id: 'rafale', file: RAFALE_FILE, rig: rigRafale, stick: 'stick', throttle: 'throttle' },
  { id: 'tejas', file: TEJAS_FILE, rig: rigTejas, stick: 'stick', throttle: 'throttle' },
  { id: 'su-30mki', file: FLANKER_FILE, rig: rigFlanker, stick: 'stick', throttle: 'throttle' },
];

describe.each(JETS)('the cockpit of the $id', ({ id, file, rig, stick, throttle }) => {
  it('has a stick and throttle that follow the controls, in front of the pilot', async () => {
    const wheels = AIRCRAFT.find((a) => a.id === id)!.gear.wheels.map((w) => w.position);
    const { cockpit, update } = rig((await loadShapes(`public/${file}`)).scene, wheels);
    const box = (name: string, at: JetPose): Box3 => {
      update(at);
      cockpit.view.updateMatrixWorld(true);
      return new Box3().setFromObject(cockpit.view.getObjectByName(name) as Object3D, true);
    };
    const middle = (name: string, over: Partial<JetPose> = {}): Vector3 => box(name, pose(over)).getCenter(new Vector3());
    const rest = middle(stick);
    const { eye } = cockpit;
    expect(Math.abs(eye.x)).toBeLessThan(0.05);
    // Within reach, ahead and below.
    expect(eye.distanceTo(rest)).toBeLessThan(1.1);
    expect(rest.z).toBeLessThan(eye.z);
    expect(rest.y).toBeLessThan(eye.y);
    expect(middle(stick, { pitch: 1 }).z).toBeGreaterThan(rest.z + 0.01);
    expect(middle(stick, { pitch: -1 }).z).toBeLessThan(rest.z - 0.005);
    expect(middle(stick, { roll: 1 }).x).toBeGreaterThan(rest.x + 0.01);
    expect(middle(stick, { roll: -1 }).x).toBeLessThan(rest.x - 0.01);
    const closed = middle(throttle);
    expect(closed.x).toBeLessThan(eye.x - 0.2);
    expect(middle(throttle, { throttle: 1 }).z).toBeLessThan(closed.z - 0.05);
    // On the side, by the pilot's left hand: well below the canopy.
    expect(closed.y).toBeLessThan(eye.y - 0.35);
    expect(closed.distanceTo(eye)).toBeLessThan(0.9);
    // The gear and flap levers come down as each one goes out.
    for (const [name, over] of [['gear', { gear: 1 }], ['flaps', { flaps: 1 }]] as const) {
      expect(middle(name, over).y).toBeLessThan(middle(name).y - 0.03);
    }
  });
});

it.each(JETS)('nothing stands before the head-up display of the $id, and its real canopy shows from outside', async ({ id, file, rig }) => {
  const wheels = AIRCRAFT.find((a) => a.id === id)!.gear.wheels.map((w) => w.position);
  const { root, cockpit, update } = rig((await loadShapes(`public/${file}`)).scene, wheels);
  update(pose());
  const { eye, panel } = cockpit;
  const corners = AIRCRAFT.find((a) => a.id === id)!.hudGlass!;
  const glass = outlineOf(corners);
  const [foot, top] = [Math.min(...glass.map(({ y }) => y)), Math.max(...glass.map(({ y }) => y))];
  const blocked = (): string[] => {
    root.updateMatrixWorld(true);
    // A ray meets hidden things too, so take only what is on show.
    const solid: Mesh[] = [];
    root.traverseVisible((o) => {
      if (o instanceof Mesh && !(o.material as Material).transparent) solid.push(o);
    });
    const found: string[] = [];
    for (let up = 0.2; up <= 1; up += 0.05) {
      for (let across = -0.9; across <= 0.91; across += 0.1) {
        const y = foot + Math.min(up, 0.98) * (top - foot);
        const ray = new Raycaster(eye, new Vector3((across / 0.9) * 0.98 * halfWidth(glass, y), y, -1000).normalize(), 0.05, 1.8);
        if (ray.intersectObjects(solid, false).length) found.push(`${across.toFixed(1)} ${up.toFixed(2)}`);
      }
    }
    return found;
  };
  takeSeat(cockpit, true);
  expect(blocked()).toEqual([]);
  // Glass that the game adds stands on the dashboard, not in the air.
  const { own, legs = 0 } = panel!.pane!;
  if (!own) {
    const [lower, , , upper] = corners.map((p) => new Vector3(...p));
    const down = lower!.clone().sub(upper!).normalize();
    for (const corner of corners.slice(0, 2)) {
      const at = new Vector3(...corner).addScaledVector(down, -0.01).add(eye);
      const [under] = new Raycaster(at, new Vector3(0, -1, 0)).intersectObject(root, true)
        .filter(({ object }) => object.visible && !((object as Mesh).material as Material).transparent);
      expect(corner[1] + down.y * legs - (under!.point.y - eye.y)).toBeLessThan(0.012);
    }
  }
  if (!cockpit.raised) return;
  takeSeat(cockpit, false);
  // The file's own arch, back in its place.
  expect(cockpit.raised.visible).toBe(false);
  expect(blocked().length).toBeGreaterThan(10);
}, 30_000);

it('the F/A-18E shows its own cockpit only from the seat, and keeps its wings there', async () => {
  const wheels = AIRCRAFT[0]!.gear.wheels.map((w) => w.position);
  const { root, cockpit } = rigSuperHornet((await loadShapes(`public/${SUPER_HORNET_FILE}`)).scene, wheels);
  expect(cockpit.view).toBe(root);
  expect(cockpit.inside!.visible).toBe(false);
  const file = root.getObjectByName('file-cockpit')!;
  expect(cockpit.glass).toContain(file);
  // Only the cockpit and canopy go, so that the wings and nose still show from the seat.
  const size = new Box3().setFromObject(file, true).getSize(new Vector3());
  expect(size.x).toBeLessThan(1.05);
  expect(size.z).toBeLessThan(4);
});

it('the pilot sits at the eye point and leans to look back past the seat', () => {
  const rig = new CameraRig();
  rig.toggle();
  rig.eye.set(0, 1, -4);
  const subject = {
    position: new Vector3(0, 1000, 0), orientation: new Quaternion(), velocity: { x: 0, y: 0, z: -150 }, airspeed: 150, alpha: 0, gear: 0, buffet: 0,
  };
  rig.update(subject, PLAIN_VIEW, 1 / 60);
  expect(rig.camera.position.toArray()).toEqual([0, 1001, -4]);
  rig.update(subject, { ...PLAIN_VIEW, yaw: 2.5 }, 1 / 60);
  expect(rig.camera.position.x).toBeGreaterThan(0.15);
  rig.update(subject, { ...PLAIN_VIEW, yaw: -2.5 }, 1 / 60);
  expect(rig.camera.position.x).toBeLessThan(-0.15);
});
