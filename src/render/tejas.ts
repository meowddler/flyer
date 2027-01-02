import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, type Object3D, SphereGeometry } from 'three';
import type { Point } from '../sim/aircraft';
import { both, type JetSpec, rigAnimated } from './animated';
import type { JetModel } from './models';
import { TEJAS_CREW } from './crew';
import { TEJAS_PANEL } from './panels';
import { buildTejasCockpit } from './tejas-cockpit';
import type { Steps } from './steps';

/* HAL Tejas by DG2BOSS, CC BY 4.0, taken apart and animated by the user. See CREDITS.md. The legs fold as in the file. */
export const TEJAS_FILE = 'models/tejas_animated.glb';

const TEJAS: JetSpec = {
  label: 'Tejas',
  legs: [
    { name: 'Gear_Nose', hinge: [-0.02, -0.5, -1.78], axis: [1, 0, 0], fold: 1.61, move: [0, 0.08, 0] },
    { name: 'Gear_L', hinge: [-0.56, -0.48, 1.68], axis: [0.881, -0.467, -0.08], fold: 2.301, move: [0.01, 0.04, 0], with: ['Brace_L'] },
    { name: 'Gear_R', hinge: [0.56, -0.48, 1.68], axis: [0.881, 0.467, 0.08], fold: 2.301, move: [-0.01, 0.04, 0], with: ['Brace_R'] },
  ],
  doors: [
    { name: 'Door_Nose_L', shut: 1.7, leg: 0, stays: true }, { name: 'Door_Nose_R', shut: -1.67, leg: 0, stays: true },
    { name: 'Door_Main_L', shut: 1.96, leg: 1 }, { name: 'Door_Main_R', shut: -1.87, leg: 2 },
  ],
  // A blade aerial under the belly came along with the nose leg.
  bodyBehind: -1.1,
  shutDoors: 'BayCovers',
  brace: { name: 'Brace_Nose', hinge: [0, -0.55, -1], fold: 0.6 },
  surfaces: [
    {
      parts: [...both('Elevon_*_Inner'), ...both('Elevon_*_Outer')],
      move: ({ flaps }, side, { pitch, roll }) => flaps * 0.15 - pitch * 0.3 - side * roll * 0.25,
    },
    { parts: [...both('Slat_*_Inner'), ...both('Slat_*_Mid'), ...both('Slat_*_Outer')], move: ({ flaps }, _, { lead }) => -Math.max(flaps, lead) * 0.3 },
    { parts: [{ name: 'Rudder', side: 0 }], move: (_, __, { yaw }) => yaw * 0.35 },
    { parts: both('AirBrake_*'), move: ({ speedBrake }) => -speedBrake * 0.98 },
  ],
  // The file's own panels stand proud of the body over the main bays, and leave a slot behind the nose doors.
  bays: [
    // The paint changes sides along the belly, 16 mm left of the middle.
    { from: -1.64, to: -0.88, like: [-0.88, -0.72], angles: [-0.24, -0.027], reach: 1 },
    { from: -1.64, to: -0.88, like: [-0.88, -0.72], angles: [-0.025, 0.14], reach: 1 },
    { from: 1.44, to: 2.95, like: [1.44, 2.95], angles: [-0.3, -1.43], reach: 1.1 },
    { from: 1.44, to: 2.95, like: [1.44, 2.95], angles: [0.3, 1.43], reach: 1.1 },
  ],
  // The file leaves the canopy slightly open. This sets it between the windscreen and the frame behind the seat.
  settle: [{ name: 'Canopy', turn: -0.16, stretch: 1.075, shift: [0, 0.033, 0.145] }],
  canopy: { name: 'Canopy', hinge: [0.43, 0.4, -2.3], open: 1.15 },
  brakeRods: ['AirBrakeRod_L', 'AirBrakeRod_R'],
  // The file paints the inside like the outside, and has no stick, so from the seat another takes its place.
  cockpit: {
    panel: TEJAS_PANEL,
    crew: TEJAS_CREW,
    eye: [-0.015, 0.77, -2.4],
    own: { box: [[-0.48, -1.1, -1.04], [0.48, 0.6, 1]], build: buildTejasCockpit },
  },
  nozzles: { names: ['Nozzle'], face: 0.38, flame: 0.3, length: 5 },
};

/** The twin-barrelled gun under the right air intake, in its bulge. The file has none. Its mouth is `gunPort` in the aircraft's file. */
function createGun(): Group {
  const gun = new Group();
  const bulge = new Mesh(new SphereGeometry(1, 20, 12), new MeshStandardMaterial({ color: 0x4b4a35, roughness: 0.75 }));
  bulge.scale.set(0.15, 0.15, 0.95);
  bulge.position.set(0.5, -0.86, -1.3);
  gun.add(bulge);
  const steel = new MeshStandardMaterial({ color: 0x24262a, roughness: 0.5, metalness: 0.4 });
  for (const side of [-1, 1]) {
    const barrel = new Mesh(new CylinderGeometry(0.024, 0.024, 0.7, 10), steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0.5 + side * 0.032, -0.95, -2);
    gun.add(barrel);
  }
  return gun;
}

export function* rigTejas(scene: Object3D, wheels: readonly Point[]): Steps<JetModel> {
  const jet = yield* rigAnimated(TEJAS, scene, wheels);
  jet.root.add(createGun());
  return jet;
}
