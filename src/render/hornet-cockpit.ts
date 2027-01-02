import { type BufferGeometry, CircleGeometry, CylinderGeometry, ExtrudeGeometry, Group, Matrix4, Shape, TorusGeometry, Vector2, type Vector3 } from 'three';
import { addBow, addSeat, addTub, type BowSpec, builderOf, fasciaOf, grained, streaks } from './cabin';
import { addQuadrants } from './cockpits';
import { addHands } from './hands';
import type { JetPose } from './models';
import { HORNET_PANEL, onHornet } from './panels';
import { Kit } from './parts';
import type { Steps } from './steps';

/*
 * The F/A-18E's cockpit, made here from simple shapes after Navy photographs: a riveted round canopy frame with its two grab handles, a hooded panel, side
 * consoles and a seat. It is shown only from the seat; from outside, the jet's own shows. Measures are from the pilot's eye, m.
 */
const BLACK = 0x111416;
const PANEL = 0x24292c;
const STEEL = 0x9aa3a5;

/** Top edge of the panel, left to right. */
const BROW: readonly (readonly [number, number])[] = [[-0.4, -0.4], [-0.3, -0.2], [-0.12, -0.165], [0.12, -0.165], [0.3, -0.2], [0.4, -0.4]];
/** Its outline, right half, with a pedestal between the knees. */
const EDGE: readonly (readonly [number, number])[] = [[0.12, -0.165], [0.3, -0.2], [0.4, -0.4], [0.4, -0.53], [0.11, -0.53], [0.11, -0.95]];
/** The canopy's frame stands on the sills. */
const BOW: BowSpec = { across: 0.455, foot: -0.4, top: 0.25, z: -0.8, thick: 0.036, depth: 0.05, lean: 0.08 };

export function* buildHornetCockpit(eye: Vector3): Steps<{ inside: Group; move: (pose: JetPose) => void }> {
  const inside = new Group();
  inside.name = 'cockpit';
  const kit = new Kit();
  const build = builderOf(kit);
  const { add, box, both } = build;
  const cut = (points: readonly (readonly [number, number])[], depth: number): BufferGeometry =>
    new ExtrudeGeometry(new Shape(points.map(([x, y]) => new Vector2(x, y))), { depth, bevelEnabled: false });

  const screws: [number, number][] = [];
  for (const side of [-1, 1]) screws.push([side * 0.112, -0.18], [side * 0.285, -0.207], [side * 0.3, -0.29], [side * 0.345, -0.345], [side * 0.382, -0.395], [side * 0.388, -0.52], [side * 0.2, -0.524], [side * 0.098, -0.6], [side * 0.098, -0.72], [side * 0.098, -0.86]);
  inside.add(fasciaOf({
    edge: EDGE, on: (x, y, proud) => onHornet(x, y, proud), paint: PANEL, panel: HORNET_PANEL, skip: ['upfront', 'warning'], screws, screw: '#6d7577',
    joints: [[[-0.4, -0.391], [-0.095, -0.391]], [[0.095, -0.391], [0.4, -0.391]], [[-0.291, -0.391], [-0.291, -0.53]], [[0.0945, -0.391], [0.0945, -0.53]], [[-0.11, -0.56], [0.11, -0.56]], [[-0.11, -0.75], [0.11, -0.75]]],
    labels: [['STANDBY', 0.197, -0.4005], ['IFEI', -0.125, -0.4005]],
    extra: (pen, X, Y, scale) => {
      pen.save();
      pen.filter = 'blur(20px)';
      pen.fillStyle = 'rgba(2, 5, 6, 0.7)';
      pen.beginPath();
      for (const [x, y] of [...BROW, [0.4, -0.45], [0.29, -0.235], [0.12, -0.19], [-0.12, -0.19], [-0.29, -0.235], [-0.4, -0.45]] as const) pen.lineTo(X(x), Y(y));
      pen.closePath();
      pen.fill();
      pen.restore();
      // Slots of the loudspeaker on the pedestal.
      pen.fillStyle = '#0a0d0e';
      for (let i = 0; i < 7; i++) pen.fillRect(X(-0.05), Y(-0.6 - i * 0.016), 0.1 * scale, 0.006 * scale);
    },
  }));
  yield;
  add(PANEL, cut([...BROW, [0.4, -0.53], [0.11, -0.53], [0.11, -0.95], [-0.11, -0.95], [-0.11, -0.53], [-0.4, -0.53]], 0.03).translate(0, 0.3, -0.032).rotateX(-0.15).translate(0, -0.3, -0.64));
  // The hood over it, and the shelf in front.
  const hood = BROW.map(([x, y]): [number, number] => [x * 1.075, y + (Math.abs(x) > 0.35 ? -0.01 : 0.022)]);
  add(BLACK, cut([...hood, ...[...BROW].reverse()], 0.09).translate(0, 0, -0.68));
  // It falls away ahead, to leave the runway in sight.
  const fall = new Matrix4().makeShear(0, 0, 0, 0, 0, 0.24);
  add(BLACK, cut(hood, 0.5).translate(0, 0, -0.5).applyMatrix4(fall).translate(0, 0, -0.67));
  box(BLACK, [-0.37, 0.37], [-0.44, -0.4], [-1.95, -1.1]);
  // Foot of the head-up display, with the lens that throws the picture onto the glass, and the camera behind it.
  box(BLACK, [-0.125, 0.125], [-0.24, -0.157], [-0.82, -0.655]);
  box(0x23282a, [-0.118, 0.118], [-0.19, -0.166], [-0.655, -0.648]);
  add(0x123226, new CylinderGeometry(0.058, 0.058, 0.003, 32).translate(0, -0.1565, -0.745));
  add(0x23282a, new TorusGeometry(0.06, 0.0035, 8, 32).rotateX(Math.PI / 2).translate(0, -0.1555, -0.745));
  for (const x of [-0.104, 0.104]) add(STEEL, new CylinderGeometry(0.0028, 0.0028, 0.002, 12).rotateX(Math.PI / 2).translate(x, -0.178, -0.6475));

  yield;
  addBow(add, BOW, { frame: 0x383e43, seal: BLACK, rivet: 0x6b757c });
  // The grab handles on the frame, one at each side.
  for (const side of [-1, 1]) {
    const bar = new TorusGeometry(0.44, 0.0095, 8, 18, 0.34).rotateZ(side > 0 ? 0.3 : Math.PI - 0.64).translate(0, -0.262, BOW.z + 0.075);
    add(BLACK, bar);
    for (const a of [0.31, 0.63]) add(STEEL, new CylinderGeometry(0.009, 0.011, 0.03, 12).rotateX(Math.PI / 2).translate(side * 0.44 * Math.cos(a), -0.262 + 0.44 * Math.sin(a), BOW.z + 0.062));
  }

  yield;
  addTub(build, {
    console: { x: 0.2, y: -0.62 }, wall: 0.405, sill: { y: -0.39, out: 0.49 }, from: -0.62, to: 0.5,
    colors: { console: PANEL, wall: 0x333a3e, sill: 0x4c545a, dark: BLACK, rivet: 0x6b757c, pedal: 0x6a7379 },
  });
  // Behind the seat. The jet's spine is hollow; the half disc closes it.
  box(0x333a3e, [-0.49, 0.49], [-0.5, -0.4], [0.5, 1.7]);
  add(0x333a3e, new CircleGeometry(1, 32, 0, Math.PI).scale(0.47, 0.44, 1).rotateY(Math.PI).translate(0, -0.45, 1.62));
  // A flexible lamp and the oxygen hose on the right.
  both(BLACK, [0.386, 0.4], [-0.55, -0.44], [-0.36, -0.33]);
  add(0x4a5052, new CylinderGeometry(0.011, 0.011, 0.6, 12).rotateX(Math.PI / 2 - 0.1).translate(0.388, -0.585, 0));
  yield;
  addSeat(build, { pan: -0.76, cloth: 0x4a4e40, frame: 0x16191b, belt: 0x666a5a, loop: 'striped' });
  yield;
  inside.add(grained(kit), streaks(BOW));
  inside.position.copy(eye);
  yield;
  const moves = [yield* addHands(inside, HORNET_PANEL.hands!)];
  yield;
  moves.push(addQuadrants(inside, HORNET_PANEL.quadrants));
  return { inside, move: (pose) => { for (const move of moves) move(pose); } };
}
