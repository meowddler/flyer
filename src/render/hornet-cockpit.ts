import { Group, type Material, Mesh, type Object3D, Quaternion, Vector3 } from 'three';
import type { Point } from '../sim/aircraft';
import { type Cockpit, glassOf } from './cockpits';
import type { JetPose } from './models';

/*
 * The F/A-18E's cockpit view: "F/A-18C Hornet Cockpit Photogrammetry" by VTX, CC BY-NC-SA 4.0, with moving parts made by the user.
 * See CREDITS.md. Not for commercial use. The scan sits in a whole F/A-18C, which gives the nose and wings seen from the seat.
 */
export const HORNET_COCKPIT_FILE = 'models/fa18c_animated.glb';

/** Tyre bottoms and main axles in the file, m. */
const TYRES = -2.51;
const MAIN_AXLE = 1.95;
/** Throttle travel in the file's units, closed to open. */
const THROTTLE = [-1.8, 1] as const;

const SURFACES: readonly { name: string; move: (pose: JetPose, side: number) => number }[] = [
  { name: 'Flap_*', move: ({ flaps }) => flaps * 0.55 },
  { name: 'Aileron_*', move: ({ flaps, roll }, side) => flaps * 0.35 - side * roll * 0.35 },
  { name: 'LEFlap_*_Inner', move: ({ flaps }) => -flaps * 0.35 },
  { name: 'LEFlap_*_Outer', move: ({ flaps }) => -flaps * 0.35 },
  { name: 'Stabilator_*', move: ({ pitch, roll }, side) => -pitch * 0.3 - side * roll * 0.12 },
  { name: 'Rudder_*', move: ({ yaw }) => yaw * 0.4 },
];

export function rigHornetCockpit(scene: Object3D, wheels: readonly Point[]): Cockpit & { update: (pose: JetPose) => void } {
  scene.updateMatrixWorld(true);
  const part = (name: string): Object3D => {
    const found = scene.getObjectByName(name);
    if (!found) throw new Error(`The F/A-18C file has no part "${name}"`);
    return found;
  };
  const eye = part('PilotEye').getWorldPosition(new Vector3());
  const surfaces = SURFACES.flatMap(({ name, move }) => ([['L', -1], ['R', 1]] as const).map(([letter, side]) => {
    const node = part(name.replace('*', letter));
    // Each part turns about its own x axis, which may point either way along the hinge.
    const axis = new Vector3(1, 0, 0).applyQuaternion(node.getWorldQuaternion(new Quaternion()));
    const sign = (Math.abs(axis.x) > Math.abs(axis.y) ? axis.x : axis.y) < 0 ? -1 : 1;
    return { node, rest: node.quaternion.clone(), sign, side, move };
  }));
  const [pitching, rolling, throttle] = [part('Stick_Pitch'), part('Stick_Roll'), part('Throttle')];
  scene.traverse((object) => {
    if (object instanceof Mesh && (object.material as Material).transparent) (object.material as Material).depthWrite = false;
  });
  const shift = new Vector3(0, wheels[1]![1] - TYRES, wheels[1]![2] - MAIN_AXLE);
  scene.position.add(shift);
  // The game places the outer group.
  const view = new Group().add(scene);
  const turn = new Quaternion();
  const x = new Vector3(1, 0, 0);
  return {
    eye: eye.add(shift),
    view,
    glass: glassOf(view),
    update(pose) {
      for (const { node, rest, sign, side, move } of surfaces) {
        node.quaternion.copy(rest).multiply(turn.setFromAxisAngle(x, sign * move(pose, side)));
      }
      // The file has the nose along +Z inside a turned group, so both angles are the other way round.
      pitching.rotation.x = -pose.pitch * 0.24;
      rolling.rotation.z = pose.roll * 0.21;
      throttle.position.z = THROTTLE[0] + (THROTTLE[1] - THROTTLE[0]) * pose.throttle;
    },
  };
}
