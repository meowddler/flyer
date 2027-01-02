import type { Object3D } from 'three';
import type { Point } from '../sim/aircraft';
import { both, type JetSpec, rigAnimated } from './animated';
import type { JetModel, JetPose } from './models';
import { RAFALE_CREW } from './crew';
import { RAFALE_PANEL } from './panels';
import type { Moving } from './surfaces';
import type { Steps } from './steps';

/*
 * Dassault Rafale by DG2BOSS, with gear motion from a model by SIpriv, combined by the user. Both CC BY 4.0. See CREDITS.md.
 * Its gear animation slides the legs off the jet as they fold, so the legs fold about their tops here instead.
 */
export const RAFALE_FILE = 'models/rafale_animated.glb';

const elevon = ({ flaps }: JetPose, side: number, { pitch, roll }: Moving): number => flaps * 0.15 - pitch * 0.3 - side * roll * 0.25;

const RAFALE: JetSpec = {
  label: 'Rafale',
  // The nose leg folds back, the main legs forward, drawing in and up.
  legs: [
    { name: 'Gear_Nose', hinge: [0, -0.8, -3.6], axis: [1, 0, 0], fold: -1.57, move: [0, 0.19, 0] },
    { name: 'Gear_L', hinge: [-0.8, -0.8, 2], axis: [0.999, -0.028, 0.022], fold: 1.581, move: [0.36, 0.35, 0] },
    { name: 'Gear_R', hinge: [0.8, -0.8, 2], axis: [0.999, 0.028, -0.022], fold: 1.581, move: [-0.36, 0.35, 0] },
  ],
  doors: [
    { name: 'Door_Nose_L', shut: 1.36, leg: 0 }, { name: 'Door_Nose_R', shut: -1.41, leg: 0 },
    // These hang from the keel, clear of the wheels that swing in from outside.
    { name: 'Door_Main_L', shut: 1.5, leg: 1, passing: [-0.43, -1.02, 0.9] }, { name: 'Door_Main_R', shut: -1.5, leg: 2, passing: [0.43, -1.02, 0.9] },
  ],
  coversBelow: -1.1,
  shutAhead: -3.84,
  shutDoors: 'Doors_Closed',
  brace: { name: 'Brace_Nose', hinge: [0, -0.8, -2], fold: 0.6, leg: -3.2 },
  // The Rafale has no brake panel: the inner elevons go up, the outer ones down, and the canards tip nose-down.
  surfaces: [
    { parts: both('Elevon_*_Inner'), move: (pose, side, moving) => elevon(pose, side, moving) - pose.speedBrake * 0.4 },
    { parts: both('Elevon_*_Outer'), move: (pose, side, moving) => elevon(pose, side, moving) + pose.speedBrake * 0.35 },
    { parts: both('Canard_*'), move: ({ speedBrake }, _, { pitch }) => pitch * 0.3 * (1 - speedBrake) - speedBrake * 0.52 },
    { parts: [...both('Slat_*_Inner'), ...both('Slat_*_Outer')], move: ({ flaps }, _, { lead }) => -Math.max(flaps, lead) * 0.3 },
    { parts: [{ name: 'Rudder', side: 0 }], move: (_, __, { yaw }) => yaw * 0.35 },
  ],
  canopy: { name: 'Canopy', hinge: [0.45, 0.47, -3], open: 0.87 },
  // The file's nose leg has the tow bar for a catapult. Only the naval Rafale M has one, and this is a Rafale C.
  without: [[-0.07, -2.02, -4.5], [0.07, -1.87, -3.6]],
  cockpit: {
    // The real one is nearly black and matt. The seat and what lies between the knees keep the file's paint.
    dark: { box: [[-0.46, -0.5, -4.6], [0.46, 0.72, -3.25]], keep: [[-0.255, -1, -5], [0.255, 2, -2]], consoles: [], color: 0x2b2f32 },
    panel: RAFALE_PANEL,
    crew: RAFALE_CREW,
    eye: [0, 0.88, -3.64],
    // The file's glass and its frame go too: the game has a wider one, as wide as the real one looks from the seat.
    bow: { spec: { across: 0.43, foot: -0.52, top: 0.245, z: -0.63, thick: 0.036, depth: 0.05, lean: 0.2 }, also: [[[-0.16, -0.26, -0.8], [0.16, 0.12, -0.6]]],
      stubs: [[[-0.55, -0.375, -0.7], [-0.34, 0.6, -0.3]], [[0.34, -0.375, -0.7], [0.55, 0.6, -0.3]]] },
    drop: [
      { kind: 'stick', box: [[0.275, 0.2, -4.21], [0.36, 0.37, -4.08]], foot: [0.315, 0.21, -4.14] },
      { kind: 'throttle', box: [[-0.43, 0.21, -4.18], [-0.3, 0.41, -3.99]], foot: [-0.36, 0.22, -4.08] },
    ],
  },
  nozzles: { names: ['Nozzle_L', 'Nozzle_R'], face: 0.4, flame: 0.34, length: 5 },
};

export const rigRafale = (scene: Object3D, wheels: readonly Point[]): Steps<JetModel> => rigAnimated(RAFALE, scene, wheels);
