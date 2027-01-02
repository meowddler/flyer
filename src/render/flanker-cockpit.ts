import { BoxGeometry, type BufferGeometry, CylinderGeometry, Group, MathUtils, Matrix4, SphereGeometry, TorusGeometry, type Vector3 } from 'three';
import type { Point } from '../sim/aircraft';
import { addBow, type BowSpec, builderOf, fasciaOf, grained, mirrored, patch, streaks, turned } from './cabin';
import { FLANKER_PANEL, onFlanker } from './panels';
import { Kit } from './parts';
import type { Steps } from './steps';

/*
 * The front cockpit of the Su-30MKI, made here from simple shapes after a photograph of the real one and the maker's own drawing of its panel (Aero India 2001):
 * turquoise paint, two displays side by side on the left and one on the right, six dials between them, a white line down the middle, a keypad unit under the
 * head-up display and a hood over both shoulders. It is shown only from the seat; from outside, the jet's own shows. Measures are from the pilot's eye, m.
 */
export const PAINT = 0x56999b;
const DEEP = 0x437b7e;
const HOOD = 0x23302f;
const BLACK = 0x14181a;
const CASE = 0x23292b;
const STEEL = 0x9aa3a5;
const CLOTH = 0x4a4c3b;

/** The panel's outline, right half, from the top. */
const EDGE: readonly [number, number][] = [[0.115, -0.185], [0.2, -0.195], [0.3, -0.238], [0.435, -0.345], [0.435, -0.55], [0.378, -0.565], [0.378, -0.622], [0.1, -0.622], [0.1, -0.745]];
/** Height of the sill along the cockpit, and of the consoles' middle line. The hull rises towards the back. */
const sill = (z: number): number => -0.255 + 0.21 * z;
const console_ = (z: number): number => -0.671 + 0.195 * (z + 0.37);
/** The walls stand further apart beside the panel. */
const wall = (z: number): number => 0.4 + 0.045 * MathUtils.clamp((-0.48 - z) / 0.12, 0, 1);
const STATIONS = [-0.74, -0.6, -0.54, -0.48, -0.3, -0.1, 0.1, 0.3, 0.62];

/** The round air vent on the right shoulder. */
const VENT = { x: 0.215, y: -0.279, r: 0.031 };

/** The windscreen's frame: a true circle on the sills that leans back. */
const BOW: BowSpec = { across: 0.468, foot: -0.4, top: 0.375, z: -0.68, thick: 0.034, depth: 0.045, lean: 0.17 };

/** The painted face: joints, screws, the white line down the middle, and labels. */
function face(): ReturnType<typeof fasciaOf> {
  const screws: [number, number][] = [];
  for (const side of [-1, 1]) {
    for (const x of [0.045, 0.16, 0.28, 0.36]) screws.push([side * x, -0.612]);
    for (const x of [0.155, 0.25, 0.355, 0.425]) screws.push([side * x, -0.341]);
    for (const y of [-0.37, -0.44]) screws.push([side * 0.366, y]);
    screws.push([side * 0.15, -0.21], [side * 0.29, -0.252], [side * 0.36, -0.31], [side * 0.427, -0.36], [side * 0.427, -0.54], [side * 0.092, -0.632], [side * 0.092, -0.737]);
  }
  for (const y of [-0.42, -0.5]) screws.push([0.156, y], [-0.0325, y]);
  return fasciaOf({
    edge: EDGE, on: onFlanker, paint: PAINT, panel: FLANKER_PANEL, skip: ['upfront', 'warning'], holes: [VENT], screws, screw: '#7d9c99',
    joints: [
      [[-0.435, -0.348], [0.435, -0.348]], [[-0.374, -0.348], [-0.374, -0.622]], [[0.374, -0.348], [0.374, -0.622]], [[-0.375, -0.551], [-0.03, -0.551]], [[-0.1, -0.6205], [0.1, -0.6205]],
    ],
    labels: [['α / G', -0.2, -0.3165], ['AIR', VENT.x, -0.3165], ['G', 0.405, -0.4985]],
    extra: (pen, X, Y, scale) => {
      // The hood keeps the light off the shoulders.
      for (const side of [-1, 1]) {
        pen.save();
        pen.beginPath();
        for (const [x, y] of [[0.05, -0.17], [0.2, -0.17], [0.3, -0.21], [0.46, -0.335], [0.46, -0.39], [0.3, -0.283], [0.2, -0.24], [0.05, -0.225]] as const) pen.lineTo(X(side * x), Y(y));
        pen.closePath();
        pen.filter = 'blur(22px)';
        pen.fillStyle = 'rgba(4, 14, 15, 0.75)';
        pen.fill();
        pen.restore();
      }
      // The line down the middle, for finding the way out of a spin: push the stick at it.
      pen.fillStyle = '#d9dfd9';
      pen.fillRect(X(-0.0235), Y(-0.35), 0.007 * scale, 0.27 * scale);
    },
  });
}

export function* buildFlankerCockpit(eye: Vector3): Steps<Group> {
  const inside = new Group();
  inside.name = 'cockpit';
  const kit = new Kit();
  const { add, box, both } = builderOf(kit);
  inside.add(face());
  yield;

  // The hood that stands out over it, and its soft black top, falling away to the windscreen.
  const brow = EDGE.slice(0, 4);
  for (const side of [-1, 1]) {
    for (let i = 0; i + 1 < brow.length; i++) {
      const [[x0, y0], [x1, y1]] = [brow[i]!, brow[i + 1]!];
      const [near0, near1] = [onFlanker(x0, y0, 0.05), onFlanker(x1, y1, 0.062)];
      const [far0, far1] = [onFlanker(x0, y0, -0.002), onFlanker(x1, y1, -0.002)];
      const up = (p: Point, d: number): Point => [p[0], p[1] + d, p[2]];
      add(DEEP, turned(patch(mirrored(side, [near0, far0, far1, near1]))));
      add(HOOD, turned(patch(mirrored(side, [near0, near1, up(near1, 0.011), up(near0, 0.011)]))));
      add(HOOD, turned(patch(mirrored(side, [up(near0, 0.011), up(near1, 0.011), up(far1, 0.013), up(far0, 0.013)]))));
    }
    const deck: Point[] = [[0, -0.42, -1.22], [0.115, -0.425, -1.22], [0.2, -0.445, -1.2], [0.3, -0.485, -1.17], [0.45, -0.59, -1.1]];
    const back = [[0, -0.19] as const, ...brow].map(([x, y]): Point => { const [a, b, c] = onFlanker(x, y, -0.002); return [a, b + 0.013, c]; });
    for (let i = 0; i + 1 < deck.length; i++) add(HOOD, turned(patch(mirrored(side, [back[i]!, back[i + 1]!, deck[i + 1]!, deck[i]!]))));
  }

  // The head-up display's box, with its lens under the glass, and the keypad unit below it.
  box(BLACK, [-0.13, 0.13], [-0.33, -0.205], [-0.87, -0.645]);
  box(0x0c0f10, [-0.123, 0.123], [-0.213, -0.2], [-0.86, -0.66]);
  add(0x0d3a2c, new CylinderGeometry(0.068, 0.068, 0.003, 36).translate(0, -0.1995, -0.75));
  add(BLACK, new TorusGeometry(0.07, 0.004, 8, 36).rotateX(Math.PI / 2).translate(0, -0.1985, -0.75));
  const unit = new Matrix4().makeRotationX(-0.12).setPosition(0, -0.268, -0.632);
  const onUnit = (color: number, shape: BufferGeometry, x: number, y: number, z: number): void => add(color, shape.translate(x, y, z).applyMatrix4(unit));
  onUnit(CASE, new BoxGeometry(0.236, 0.13, 0.05), 0, 0, -0.026);
  for (const side of [-1, 1]) {
    // Thumb wheels in its cheeks, and the boxes beside it.
    onUnit(BLACK, new BoxGeometry(0.03, 0.1, 0.045), side * 0.134, 0.004, -0.032);
    for (const y of [-0.03, 0.012]) onUnit(0x5b6668, new CylinderGeometry(0.011, 0.011, 0.007, 20).rotateZ(Math.PI / 2), side * 0.121, y, -0.001);
    for (const y of [-0.057, 0.057]) onUnit(STEEL, new CylinderGeometry(0.0025, 0.0025, 0.002, 10).rotateX(Math.PI / 2), side * 0.11, y, 0);
  }

  // Air vent with its slats.
  const onPanel = (color: number, shape: BufferGeometry, x: number, y: number): void => {
    const [a, b, c] = onFlanker(x, y, 0);
    add(color, shape.rotateX(-0.17).translate(a, b, c));
  };
  onPanel(BLACK, new CylinderGeometry(VENT.r, VENT.r, 0.004, 32).rotateX(Math.PI / 2).translate(0, 0, 0.002), VENT.x, VENT.y);
  onPanel(0x7f9391, new TorusGeometry(VENT.r - 0.002, 0.0045, 10, 36).translate(0, 0, 0.004), VENT.x, VENT.y);
  for (const i of [-2, -1, 0, 1, 2]) onPanel(0x465252, new BoxGeometry(2 * Math.sqrt(0.026 ** 2 - (i * 0.0095) ** 2), 0.0028, 0.009).rotateX(0.5).translate(0, i * 0.0095, 0.006), VENT.x, VENT.y);
  // Small lamps that stay dark, as on the left of the real one.
  for (const [x, y] of [[-0.172, -0.222], [-0.172, -0.2355]] as const) onPanel(0x1a1512, new BoxGeometry(0.026, 0.0115, 0.006).translate(0, 0, 0.003), x, y);
  // The red pull handle on the left shoulder.
  onPanel(0xa61f22, new CylinderGeometry(0.0065, 0.0065, 0.052, 14).rotateZ(Math.PI / 2).translate(0, 0, 0.014), -0.3, -0.325);
  onPanel(STEEL, new CylinderGeometry(0.0035, 0.0035, 0.014, 10).rotateX(Math.PI / 2).translate(0, 0, 0.007), -0.3, -0.325);

  // Consoles, walls and sills in one skin along the cockpit.
  for (const side of [-1, 1]) {
    const at = (z: number): { points: Point[]; colors: number[] } => ({
      points: [
        [0.252, -1, z], [0.252, console_(z) - 0.095, z], [0.262, console_(z) - 0.075, z], [wall(z) - 0.006, console_(z) + (wall(z) - 0.337) * 1.09, z], [wall(z), sill(z) - 0.03, z],
        [wall(z) - 0.012, sill(z) - 0.022, z], [wall(z) - 0.01, sill(z), z], [0.474, sill(z) + 0.002, z], [0.506, sill(z) - 0.1, z],
      ],
      colors: [DEEP, 0x82b2b2, PAINT, DEEP, BLACK, BLACK, PAINT, PAINT],
    });
    for (let s = 0; s + 1 < STATIONS.length; s++) {
      const [a, b] = [at(STATIONS[s]!), at(STATIONS[s + 1]!)];
      for (let i = 0; i + 1 < a.points.length; i++) add(a.colors[i]!, patch(mirrored(side, [b.points[i]!, a.points[i]!, a.points[i + 1]!, b.points[i + 1]!])));
    }
    // Ribs and a line of rivets on the wall, and the catches of the canopy on the sill.
    for (const z of [-0.44, -0.02, 0.24]) {
      const [low, high] = [console_(z) + 0.09, sill(z) - 0.035];
      box(DEEP, side > 0 ? [0.39, 0.402] : [-0.402, -0.39], [low, high], [z - 0.008, z + 0.008]);
    }
    for (let z = -0.56; z < 0.5; z += 0.055) add(0x9dbfbb, new SphereGeometry(0.0028, 6, 4).translate(side * 0.462, sill(z) + 0.003, z));
    for (const z of [-0.42, 0.06]) box(CASE, side > 0 ? [0.4, 0.44] : [-0.44, -0.4], [sill(z), sill(z) + 0.013], [z - 0.022, z + 0.022]);
  }
  // The throttle's rail stands on a box on the left wall.
  box(DEEP, [-0.402, -0.3835], [-0.515, -0.408], [-0.475, -0.125]);
  // Pipes to the pilot's suit, along the right wall.
  for (const [r, y, color] of [[0.007, 0.13, 0xa8aca2], [0.005, 0.112, 0x3a4244]] as const) {
    add(color, new CylinderGeometry(r, r, 0.66, 10).rotateX(Math.PI / 2 - 0.2).translate(0.389, console_(-0.1) + y, -0.1));
  }

  // The floor, what is ahead of it, and the ribbed pedals.
  box(BLACK, [-0.46, 0.46], [-1.02, -1], [-1.25, 0.62]);
  box(BLACK, [-0.46, 0.46], [-1, -0.4], [-1.27, -1.25]);
  both(BLACK, [0.445, 0.46], [-1, -0.45], [-1.25, -0.6]);
  both(DEEP, [0.05, 0.06], [-1, -0.86], [-0.95, -0.42]);
  for (const side of [-1, 1]) {
    const pedal = (color: number, shape: BufferGeometry): void => add(color, shape.rotateX(-0.35).translate(side * 0.15, -0.86, -0.83));
    pedal(0x858f8e, new BoxGeometry(0.1, 0.19, 0.012));
    for (let i = -5; i <= 5; i++) pedal(0x4b5555, new BoxGeometry(0.096, 0.005, 0.006).translate(0, i * 0.016, 0.009));
    pedal(BLACK, new BoxGeometry(0.018, 0.26, 0.018).translate(-side * 0.066, 0.02, -0.01));
  }

  // The K-36 seat: pan, cushions, belts, the double red handle and the headrest between its two tubes.
  box(CASE, [-0.235, 0.235], [-1, -0.8], [-0.2, 0.3]);
  both(PAINT, [0.212, 0.232], [-0.86, -0.7], [-0.22, 0.3]);
  for (const [z0, z1, y] of [[-0.215, -0.05, -0.752], [-0.045, 0.11, -0.757], [0.115, 0.24, -0.76]] as const) box(CLOTH, [-0.2, 0.2], [-0.81, y], [z0, z1]);
  for (const [y0, y1] of [[-0.75, -0.56], [-0.555, -0.38], [-0.375, -0.2]] as const) box(CLOTH, [-0.185, 0.185], [y0, y1], [0.235, 0.3]);
  box(CASE, [-0.215, 0.215], [-0.95, -0.1], [0.3, 0.4]);
  box(0x4a3c2e, [-0.095, 0.095], [-0.13, 0.02], [0.27, 0.33]);
  box(CASE, [-0.115, 0.115], [-0.16, 0.04], [0.33, 0.43]);
  both(STEEL, [0.125, 0.15], [-0.3, 0.07], [0.36, 0.4]);
  for (const side of [-1, 1]) {
    add(0xb02a20, new TorusGeometry(0.033, 0.0068, 10, 28).scale(1, 1.25, 1).rotateX(-0.5).translate(side * 0.036, -0.722, -0.232));
    add(0x767a68, new BoxGeometry(0.043, 0.004, 0.2).rotateY(side * 0.5).translate(side * 0.11, -0.751, -0.03));
    add(STEEL, new BoxGeometry(0.052, 0.008, 0.016).rotateY(side * 0.5).translate(side * 0.095, -0.75, -0.055));
    add(0x767a68, new BoxGeometry(0.045, 0.5, 0.004).translate(side * 0.09, -0.46, 0.232));
  }
  add(CASE, new CylinderGeometry(0.03, 0.034, 0.016, 26).translate(0, -0.745, -0.07));
  add(STEEL, new CylinderGeometry(0.018, 0.018, 0.005, 20).translate(0, -0.735, -0.07));

  yield;
  addBow(add, BOW, { frame: 0x3d5454, seal: BLACK, rivet: 0x7f9896 });
  yield;
  inside.add(grained(kit), streaks(BOW));
  inside.position.copy(eye);
  return inside;
}
