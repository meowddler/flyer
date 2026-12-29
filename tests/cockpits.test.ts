import { Box3, type Group, type Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { CameraRig, PLAIN_VIEW } from '../src/render/cameras';
import type { Cockpit } from '../src/render/cockpits';
import { FLANKER_FILE, rigFlanker } from '../src/render/flanker';
import { HORNET_COCKPIT_FILE, rigHornetCockpit } from '../src/render/hornet-cockpit';
import type { JetPose } from '../src/render/models';
import { RAFALE_FILE, rigRafale } from '../src/render/rafale';
import { rigTejas, TEJAS_FILE } from '../src/render/tejas';
import type { Point } from '../src/sim/aircraft';
import { loadShapes } from './shapes';

const pose = (over: Partial<JetPose> = {}): JetPose => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, afterburner: 0, speedBrake: 0, gear: 0, flaps: 0, compression: [0, 0, 0], steer: 0, rolled: 0, time: 0, ...over,
});
type Rig = (scene: Group, wheels: readonly Point[]) => { cockpit: Cockpit; update: (pose: JetPose) => void };
const JETS: { id: string; file: string; rig: Rig; stick: string; throttle?: string }[] = [
  {
    id: 'fa-18e', file: HORNET_COCKPIT_FILE, stick: 'Stick_Roll', throttle: 'Throttle',
    rig: (scene, wheels) => {
      const { update, ...cockpit } = rigHornetCockpit(scene, wheels);
      return { cockpit, update };
    },
  },
  { id: 'rafale', file: RAFALE_FILE, rig: rigRafale, stick: 'stick', throttle: 'throttle' },
  { id: 'tejas', file: TEJAS_FILE, rig: rigTejas, stick: 'stick', throttle: 'throttle' },
  { id: 'su-30mki', file: FLANKER_FILE, rig: rigFlanker, stick: 'stick' },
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
    if (!throttle) return;
    const closed = middle(throttle);
    expect(closed.x).toBeLessThan(eye.x - 0.2);
    expect(middle(throttle, { throttle: 1 }).z).toBeLessThan(closed.z - 0.05);
  });
});

it('the F/A-18E cockpit view moves its wings the right way', async () => {
  const wheels = AIRCRAFT[0]!.gear.wheels.map((w) => w.position);
  const { view, update } = rigHornetCockpit((await loadShapes(`public/${HORNET_COCKPIT_FILE}`)).scene, wheels);
  const box = (name: string, over: Partial<JetPose> = {}): Box3 => {
    update(pose(over));
    view.updateMatrixWorld(true);
    return new Box3().setFromObject(view.getObjectByName(name)!, true);
  };
  for (const side of ['L', 'R']) {
    expect(box(`Flap_${side}`, { flaps: 1 }).min.y).toBeLessThan(box(`Flap_${side}`).min.y - 0.1);
    expect(box(`Rudder_${side}`, { yaw: 1 }).max.x).toBeGreaterThan(box(`Rudder_${side}`).max.x + 0.05);
  }
  expect(box('Aileron_R', { roll: 1 }).max.y).toBeGreaterThan(box('Aileron_R').max.y + 0.1);
  expect(box('Aileron_L', { roll: 1 }).min.y).toBeLessThan(box('Aileron_L').min.y - 0.1);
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
