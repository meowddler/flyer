import type { Object3D } from 'three';
import type { Point } from '../sim/aircraft';
import { both, type JetSpec, rigAnimated } from './animated';
import type { JetModel, JetPose } from './models';
import { RAFALE_CREW } from './crew';
import { RAFALE_PANEL } from './panels';

/*
 * Dassault Rafale by DG2BOSS, with gear motion from a model by SIpriv, combined by the user. Both CC BY 4.0. See CREDITS.md.
 * Its gear animation slides the legs off the jet as they fold, so the legs fold about their tops here instead.
 */
export const RAFALE_FILE = 'models/rafale_animated.glb';

const elevon = ({ pitch, roll, flaps }: JetPose, side: number): number => flaps * 0.15 - pitch * 0.3 - side * roll * 0.25;

const RAFALE: JetSpec = {
  label: 'Rafale',
  // The nose leg folds back, the main legs forward, drawing in and up.
  legs: [
    { name: 'Gear_Nose', hinge: [0, -0.8, -3.6], axis: [1, 0, 0], fold: -1.5, move: [0, 0.1, 0] },
    { name: 'Gear_L', hinge: [-0.8, -0.8, 2], axis: [1, 0, 0], fold: 1.45, move: [0.35, 0.3, 0] },
    { name: 'Gear_R', hinge: [0.8, -0.8, 2], axis: [1, 0, 0], fold: 1.45, move: [-0.35, 0.3, 0] },
  ],
  doors: [
    { name: 'Door_Nose_L', shut: 1.36, leg: 0 }, { name: 'Door_Nose_R', shut: -1.41, leg: 0 },
    { name: 'Door_Main_L', shut: 1.68, leg: 1 }, { name: 'Door_Main_R', shut: -1.7, leg: 2 },
  ],
  coversBelow: -1.1,
  shutAhead: -3.84,
  shutDoors: 'Doors_Closed',
  brace: { name: 'Brace_Nose', hinge: [0, -0.8, -2], fold: 0.6, leg: -3.2 },
  // The Rafale has no brake panel: the inner elevons go up, the outer ones down, and the canards tip nose-down.
  surfaces: [
    { parts: both('Elevon_*_Inner'), move: (pose, side) => elevon(pose, side) - pose.speedBrake * 0.4 },
    { parts: both('Elevon_*_Outer'), move: (pose, side) => elevon(pose, side) + pose.speedBrake * 0.35 },
    { parts: both('Canard_*'), move: ({ pitch, speedBrake }) => pitch * 0.3 * (1 - speedBrake) - speedBrake * 0.52 },
    { parts: [...both('Slat_*_Inner'), ...both('Slat_*_Outer')], move: ({ flaps }) => -flaps * 0.3 },
    { parts: [{ name: 'Rudder', side: 0 }], move: ({ yaw }) => yaw * 0.35 },
  ],
  cockpit: {
    // The real one is nearly black and matt. The seat and what lies between the knees keep the file's paint.
    dark: { box: [[-0.46, -0.5, -4.6], [0.46, 0.72, -3.25]], keep: [[-0.255, -1, -5], [0.255, 2, -2]], consoles: [], color: 0x2b2f32 },
    panel: RAFALE_PANEL,
    crew: RAFALE_CREW,
    eye: [0, 0.88, -3.64],
    // The frame of the glass reaches up between the feet of the arch.
    arch: { lift: 0.12, keep: [[[-0.16, -0.3, -0.8], [0.16, 0.015, -0.65]], [[-0.16, 0.08, -0.8], [0.16, 0.11, -0.636]]] },
    glass: { box: [[-0.13, 0.64, -4.37], [0.13, 0.87, -4.26]], wide: 1.13, tall: 1.58 },
    levers: [
      { kind: 'stick', box: [[0.275, 0.2, -4.21], [0.36, 0.37, -4.08]], foot: [0.315, 0.21, -4.14] },
      { kind: 'throttle', box: [[-0.43, 0.21, -4.18], [-0.3, 0.41, -3.99]], foot: [-0.36, 0.22, -4.08] },
    ],
  },
  nozzles: { names: ['Nozzle_L', 'Nozzle_R'], face: 0.4, flame: 0.34, length: 5 },
};

export const rigRafale = (scene: Object3D, wheels: readonly Point[]): JetModel => rigAnimated(RAFALE, scene, wheels);
