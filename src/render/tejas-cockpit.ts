import { BoxGeometry, type BufferGeometry, CylinderGeometry, ExtrudeGeometry, Group, Matrix4, Shape, SphereGeometry, TorusGeometry, Vector2, type Vector3 } from 'three';
import type { Point } from '../sim/aircraft';
import { addBow, addSeat, addTub, type BowSpec, builderOf, fasciaOf, grained, mirrored, patch, streaks, turned } from './cabin';
import { onTejas, TEJAS_PANEL } from './panels';
import { Kit } from './parts';
import type { Steps } from './steps';

/*
 * The Tejas Mk1's cockpit, made here from simple shapes after photographs of the real one at an Indian air show: a pale grey panel with black displays, pale grey
 * walls and floor, black consoles, and a windscreen frame that is nearly a full circle. Shown only from the seat. Measures are from the pilot's eye, m.
 */
const PALE = 0xb4b8b3;
const WALL = 0x8b918f;
const FLOOR = 0x767d80;
const HOOD = 0x1d2123;
const BLACK = 0x121517;
const CASE = 0x1c2022;
const STEEL = 0x9aa3a5;

/** The panel's outline, right half, from the top: shoulders beside the head-up display, then the outer strips, and the middle display between the knees. */
const EDGE: readonly (readonly [number, number])[] = [[0.1, -0.147], [0.245, -0.147], [0.275, -0.17], [0.323, -0.29], [0.323, -0.444], [0.092, -0.452], [0.092, -0.562]];
const BOW: BowSpec = { across: 0.4, foot: -0.38, top: 0.25, z: -0.72, thick: 0.036, depth: 0.05, lean: 0.12 };

export function* buildTejasCockpit(eye: Vector3): Steps<Group> {
  const inside = new Group();
  inside.name = 'cockpit';
  const kit = new Kit();
  const build = builderOf(kit);
  const { add, box, both } = build;

  const screws: [number, number][] = [];
  for (const side of [-1, 1]) screws.push([side * 0.108, -0.155], [side * 0.268, -0.178], [side * 0.215, -0.262], [side * 0.115, -0.262], [side * 0.312, -0.295], [side * 0.266, -0.292], [side * 0.313, -0.435], [side * 0.105, -0.445], [side * 0.084, -0.555]);
  inside.add(fasciaOf({
    edge: EDGE, on: onTejas, paint: PALE, panel: TEJAS_PANEL, skip: ['upfront'], screws, screw: '#7e8583',
    joints: [[[-0.32, -0.268], [-0.09, -0.268]], [[0.09, -0.268], [0.32, -0.268]], [[-0.2565, -0.268], [-0.2565, -0.45]], [[0.2565, -0.268], [0.2565, -0.45]]],
    labels: [['STBY ATT', -0.165, -0.2625], ['STBY NAV', 0.165, -0.2625]],
    extra: (pen, X, Y, scale) => {
      // The hood keeps the light off the top.
      for (const side of [-1, 1]) {
        pen.save();
        pen.filter = 'blur(16px)';
        pen.fillStyle = 'rgba(6, 12, 14, 0.6)';
        pen.fillRect(X(side * 0.185) - 0.1 * scale, Y(-0.14), 0.2 * scale, 0.02 * scale);
        pen.restore();
      }
    },
  }));
  yield;
  // Dark lamps along the left shoulder, as on the real one.
  const onPanel = (color: number, shape: BufferGeometry, x: number, y: number): void => {
    const [a, b, c] = onTejas(x, y, 0);
    add(color, shape.rotateX(-0.17).translate(a, b, c));
  };
  for (let i = 0; i < 5; i++) {
    onPanel(CASE, new BoxGeometry(0.0195, 0.0175, 0.009).translate(0, 0, 0.0045), -0.128 - i * 0.021, -0.162);
    onPanel(0x2a2622, new BoxGeometry(0.0155, 0.0135, 0.001).translate(0, 0, 0.0095), -0.128 - i * 0.021, -0.162);
  }

  // The panel is a box, open below, with a soft black hood along its top.
  const brow = EDGE.slice(0, 5);
  for (const side of [-1, 1]) {
    for (let i = 0; i + 1 < brow.length; i++) {
      const [[x0, y0], [x1, y1]] = [brow[i]!, brow[i + 1]!];
      const [near0, near1, far0, far1] = [onTejas(x0, y0, 0.03), onTejas(x1, y1, i < 2 ? 0.03 : 0.012), onTejas(x0, y0, -0.004), onTejas(x1, y1, -0.004)];
      const out = ([x, y, z]: Point): Point => [x + (i ? 0.007 : 0), y + (i < 3 ? 0.008 : 0), z];
      add(CASE, turned(patch(mirrored(side, [near0, far0, far1, near1]))));
      add(HOOD, turned(patch(mirrored(side, [near0, near1, out(near1), out(near0)]))));
      add(HOOD, turned(patch(mirrored(side, [out(near0), out(near1), out(far1), out(far0)]))));
    }
    // The shelf falls away ahead, to leave the runway in sight.
    const back: Point[] = [onTejas(0, -0.139, -0.004), onTejas(0.1, -0.139, -0.004), onTejas(0.252, -0.139, -0.004), onTejas(0.282, -0.162, -0.004), onTejas(0.33, -0.29, -0.004), onTejas(0.33, -0.44, -0.004)];
    const deck: Point[] = [[0, -0.3, -1.1], [0.1, -0.3, -1.1], [0.24, -0.32, -1.08], [0.3, -0.36, -1.05], [0.4, -0.42, -1], [0.42, -0.5, -0.95]];
    for (let i = 0; i + 1 < deck.length; i++) add(HOOD, turned(patch(mirrored(side, [back[i]!, back[i + 1]!, deck[i + 1]!, deck[i]!]))));
  }
  box(CASE, [-0.092, 0.092], [-0.56, -0.44], [-0.66, -0.592]);

  // The head-up display's box, with its lens under the glass, and the grip below it.
  box(BLACK, [-0.112, 0.112], [-0.275, -0.158], [-0.79, -0.578]);
  box(0x0c0f10, [-0.105, 0.105], [-0.166, -0.153], [-0.78, -0.59]);
  add(0x0d3a24, new CylinderGeometry(0.058, 0.058, 0.003, 36).translate(0, -0.1525, -0.68));
  add(BLACK, new TorusGeometry(0.06, 0.004, 8, 36).rotateX(Math.PI / 2).translate(0, -0.1515, -0.68));
  both(CASE, [0.03, 0.092], [-0.238, -0.186], [-0.578, -0.571]);
  for (const side of [-1, 1]) {
    for (const y of [-0.17, -0.262]) add(STEEL, new CylinderGeometry(0.0028, 0.0028, 0.003, 12).rotateX(Math.PI / 2).translate(side * 0.1, y, -0.5775));
    for (let i = 0; i < 4; i++) box(BLACK, side > 0 ? [0.036, 0.086] : [-0.086, -0.036], [-0.23 + i * 0.011, -0.225 + i * 0.011], [-0.571, -0.5695]);
  }
  add(BLACK, new CylinderGeometry(0.012, 0.015, 0.055, 18).rotateX(0.25).translate(0, -0.218, -0.571));
  add(0x4b5355, new SphereGeometry(0.0125, 16, 10).translate(0, -0.189, -0.565));

  yield;
  addTub(build, {
    console: { x: 0.188, y: -0.678 }, wall: 0.4, sill: { y: -0.37, out: 0.462 }, from: -0.6, to: 0.55,
    colors: { console: 0x3a4042, wall: WALL, sill: 0xa2a7a4, dark: CASE, rivet: 0xc6cbc7, pedal: 0xb9beba },
  });
  // Pale floor between the consoles, and the stick's housing.
  box(FLOOR, [-0.186, 0.186], [-1, -0.985], [-1.15, 0]);
  add(BLACK, new BoxGeometry(0.1, 0.12, 0.12).translate(0, -0.945, -0.32));
  add(CASE, new CylinderGeometry(0.056, 0.064, 0.016, 28).translate(0, -0.89, -0.32));
  // Pipes to the pilot's suit, along the right wall.
  for (const [r, y, color] of [[0.008, -0.6, 0x3a4244], [0.005, -0.58, 0xa8aca2]] as const) add(color, new CylinderGeometry(r, r, 0.75, 10).rotateX(Math.PI / 2 - 0.12).translate(0.386, y, -0.12));
  yield;
  addSeat(build, { pan: -0.8, cloth: 0x4a4f42, frame: CASE, belt: 0x6e7264, loop: 'striped' });

  // Behind the seat: a shelf, and a wall that shuts the hollow hull, just inside its rim.
  box(WALL, [-0.455, 0.455], [-0.5, -0.42], [0.55, 1]);
  const rim: readonly (readonly [number, number])[] = [[0, 0.12], [0.1, 0.1], [0.2, 0.06], [0.3, -0.08], [0.36, -0.28], [0.44, -0.34], [0.455, -0.5]];
  add(WALL, new ExtrudeGeometry(new Shape([...rim, ...rim.slice(1).reverse().map(([x, y]) => [-x, y] as const)].map(([x, y]) => new Vector2(x, y))), { depth: 0.02, bevelEnabled: false }).translate(0, 0, 0.985));
  for (const side of [-1, 1]) box(CASE, side > 0 ? [0.12, 0.3] : [-0.3, -0.12], [-0.42, -0.3], [0.72, 0.92]);

  yield;
  addBow(add, BOW, { frame: 0x9da29f, seal: 0x33383a, rivet: 0xd2d6d2 });
  // A small lamp on the frame at the right.
  const lamp = new Matrix4().makeTranslation(0.352, -0.02, -0.655);
  for (const [color, shape] of [[BLACK, new CylinderGeometry(0.013, 0.013, 0.045, 18).rotateX(Math.PI / 2)], [0xd8dccf, new CylinderGeometry(0.01, 0.01, 0.002, 18).rotateX(Math.PI / 2).translate(0, 0, 0.023)]] as const) add(color, shape.applyMatrix4(lamp));
  yield;
  inside.add(grained(kit), streaks(BOW));
  inside.position.copy(eye);
  return inside;
}
