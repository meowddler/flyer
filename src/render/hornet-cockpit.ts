import { BoxGeometry, type BufferGeometry, CircleGeometry, ExtrudeGeometry, Group, Matrix4, Path, Shape, SphereGeometry, TorusGeometry, Vector2, type Vector3 } from 'three';
import { addQuadrants } from './cockpits';
import { addHands } from './hands';
import type { JetPose } from './models';
import { HORNET_PANEL } from './panels';
import { Kit } from './parts';

/*
 * The F/A-18E's cockpit, made here from simple shapes: a riveted canopy bow, a hooded panel, side consoles and a seat.
 * It is shown only from the seat; from outside, the jet's own shows. Measures are from the pilot's eye, m.
 */
const BLACK = 0x111416;
const PANEL = 0x24292c;
const FRAME = 0x2c3135;
const SILL = 0x454c52;
const WALL = 0x333a3e;
const CLOTH = 0x3c4034;

/** Lean of the panel's face, rad. `panels.ts` sets the screens on it. */
const LEAN = 0.15;
/** Top edge of the panel, left to right. */
const BROW: readonly [number, number][] = [[-0.4, -0.4], [-0.3, -0.2], [-0.12, -0.165], [0.12, -0.165], [0.3, -0.2], [0.4, -0.4]];
/** The canopy bow: a half ellipse standing on the sills. */
const BOW = { foot: -0.4, across: 0.46, up: 0.62, thick: 0.034, z: -0.8 };

export function buildHornetCockpit(eye: Vector3): { inside: Group; move: (pose: JetPose) => void } {
  const inside = new Group();
  inside.name = 'cockpit';
  const kit = new Kit();
  const box = (color: number, x: readonly [number, number], y: readonly [number, number], z: readonly [number, number]): void => {
    kit.add(new BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]).translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2), color);
  };
  const both = (color: number, x: readonly [number, number], y: readonly [number, number], z: readonly [number, number]): void => {
    box(color, x, y, z);
    box(color, [-x[1], -x[0]], y, z);
  };
  const cut = (points: readonly (readonly [number, number])[], depth: number): BufferGeometry =>
    new ExtrudeGeometry(new Shape(points.map(([x, y]) => new Vector2(x, y))), { depth, bevelEnabled: false });

  // The panel, with a pedestal between the knees.
  const face = cut([
    ...BROW, [0.4, -0.53], [0.11, -0.53], [0.11, -0.95], [-0.11, -0.95], [-0.11, -0.53], [-0.4, -0.53],
  ], 0.03);
  kit.add(face.translate(0, 0.3, -0.03).rotateX(-LEAN).translate(0, -0.3, -0.64), PANEL);
  // The hood over it, and the shelf in front.
  const hood = BROW.map(([x, y]): [number, number] => [x * 1.075, y + (Math.abs(x) > 0.35 ? -0.01 : 0.022)]);
  kit.add(cut([...hood, ...[...BROW].reverse()], 0.09).translate(0, 0, -0.68), BLACK);
  // It falls away ahead, to leave the runway in sight.
  const fall = new Matrix4().makeShear(0, 0, 0, 0, 0, 0.24);
  kit.add(cut(hood, 0.5).translate(0, 0, -0.5).applyMatrix4(fall).translate(0, 0, -0.67), BLACK);
  box(BLACK, [-0.37, 0.37], [-0.44, -0.4], [-1.95, -1.1]);
  // Foot of the head-up display.
  box(BLACK, [-0.09, 0.09], [-0.24, -0.155], [-0.76, -0.66]);

  const bow = new Shape();
  bow.absellipse(0, BOW.foot, BOW.across, BOW.up, 0, Math.PI, false);
  bow.lineTo(-BOW.across + BOW.thick, BOW.foot);
  const hole = new Path().absellipse(0, BOW.foot, BOW.across - BOW.thick, BOW.up - BOW.thick, Math.PI, 0, true);
  for (const point of hole.getPoints(40)) bow.lineTo(point.x, point.y);
  kit.add(new ExtrudeGeometry(bow, { depth: 0.05, bevelEnabled: false, curveSegments: 40 }).translate(0, 0, BOW.z), FRAME);
  for (let i = 1; i < 28; i++) {
    const angle = (i / 28) * Math.PI;
    const [across, up] = [BOW.across - BOW.thick / 2, BOW.up - BOW.thick / 2];
    kit.add(new SphereGeometry(0.0055, 8, 6).translate(across * Math.cos(angle), BOW.foot + up * Math.sin(angle), BOW.z + 0.051), 0x59626a);
  }

  both(SILL, [0.4, 0.49], [-0.47, -0.39], [-0.82, 1.15]);
  both(BLACK, [0.392, 0.41], [-0.43, -0.4], [-0.78, 0.4]);
  both(WALL, [0.405, 0.42], [-1, -0.4], [-1.2, 0.5]);
  both(PANEL, [0.2, 0.405], [-1, -0.62], [-0.6, 0.5]);
  box(BLACK, [-0.42, 0.42], [-1.02, -1], [-1.2, 0.5]);
  box(BLACK, [-0.42, 0.42], [-1, -0.38], [-1.2, -1.18]);
  // Rudder pedals.
  both(0x596067, [0.12, 0.2], [-0.95, -0.82], [-0.99, -0.97]);
  // Behind the seat.
  box(WALL, [-0.49, 0.49], [-0.5, -0.4], [0.4, 1.7]);
  box(BLACK, [-0.42, 0.42], [-1, -0.42], [0.4, 0.42]);
  // The jet's spine is hollow; this closes it.
  kit.add(new CircleGeometry(1, 32, 0, Math.PI).scale(0.47, 0.44, 1).rotateY(Math.PI).translate(0, -0.45, 1.62), WALL);

  // The seat, its cushions and its headrest.
  box(CLOTH, [-0.19, 0.19], [-0.86, -0.76], [-0.22, 0.26]);
  box(BLACK, [-0.2, 0.2], [-1, -0.86], [-0.24, 0.36]);
  box(CLOTH, [-0.17, 0.17], [-0.76, -0.16], [0.24, 0.3]);
  box(BLACK, [-0.2, 0.2], [-0.86, -0.1], [0.3, 0.38]);
  box(0x4b3a2a, [-0.11, 0.11], [-0.1, 0.05], [0.24, 0.3]);
  box(BLACK, [-0.13, 0.13], [-0.12, 0.08], [0.3, 0.4]);
  // The striped ejection handle.
  for (let i = 0; i < 12; i++) {
    kit.add(new TorusGeometry(0.045, 0.007, 8, 4, Math.PI / 6).rotateZ((i * Math.PI) / 6).rotateX(-1).translate(0, -0.74, -0.24), i % 2 ? 0xe0b020 : BLACK);
  }
  inside.add(kit.mesh());
  inside.position.copy(eye);
  const moves = [
    addHands(inside, HORNET_PANEL.hands!),
    addQuadrants(inside, HORNET_PANEL.quadrants),
  ];
  return { inside, move: (pose) => { for (const move of moves) move(pose); } };
}
