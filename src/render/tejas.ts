import type { Object3D } from 'three';
import type { Point } from '../sim/aircraft';
import { both, type JetSpec, rigAnimated } from './animated';
import type { JetModel } from './models';

/* HAL Tejas by DG2BOSS, CC BY 4.0, taken apart and animated by the user. See CREDITS.md. The legs fold as in the file. */
export const TEJAS_FILE = 'models/tejas_animated.glb';

const TEJAS: JetSpec = {
  label: 'Tejas',
  legs: [
    { name: 'Gear_Nose', hinge: [-0.02, -0.5, -1.78], axis: [1, 0, 0], fold: 1.61, move: [0, 0, 0] },
    { name: 'Gear_L', hinge: [-0.56, -0.48, 1.68], axis: [0.88, -0.46, -0.1], fold: 2.18, move: [0, 0, 0], with: ['Brace_L'] },
    { name: 'Gear_R', hinge: [0.56, -0.48, 1.68], axis: [0.88, 0.46, 0.1], fold: 2.18, move: [0, 0, 0], with: ['Brace_R'] },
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
      move: ({ pitch, roll, flaps }, side) => flaps * 0.15 - pitch * 0.3 - side * roll * 0.25,
    },
    { parts: [...both('Slat_*_Inner'), ...both('Slat_*_Mid'), ...both('Slat_*_Outer')], move: ({ flaps }) => -flaps * 0.3 },
    { parts: [{ name: 'Rudder', side: 0 }], move: ({ yaw }) => yaw * 0.35 },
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
  brakeRods: ['AirBrakeRod_L', 'AirBrakeRod_R'],
  // The file paints the inside like the outside, and has no stick.
  cockpit: {
    eye: [-0.015, 0.77, -2.4],
    plainLevers: [{ kind: 'stick', foot: [-0.015, -0.12, -2.72] }, { kind: 'throttle', foot: [-0.29, 0.1, -2.68] }],
    dark: {
      box: [[-0.42, -0.6, -3.4], [0.39, 0.75, -1]],
      keep: [[-0.32, 0.295, -2.92], [0.285, 0.64, -2.815]],
      consoles: [[[-0.4, -0.2, -2.82], [-0.2, 0.08, -2]], [[0.17, -0.2, -2.82], [0.37, 0.08, -2]]],
    },
  },
  nozzles: { names: ['Nozzle'], face: 0.38, flame: 0.3, length: 5 },
};

export const rigTejas = (scene: Object3D, wheels: readonly Point[]): JetModel => rigAnimated(TEJAS, scene, wheels);
