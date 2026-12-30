import {
  BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, Quaternion, SRGBColorSpace, Vector3,
} from 'three';
import type { Point } from '../sim/aircraft';
import type { Reading } from './readings';
import type { Panel } from './panels';
import { Kit } from './parts';
import { drawBoard, drawCard, drawPage, drawQuadrant, drawThrottleTrack, fittingsOf, type LeverKind, type Page } from './screens';

/** A working screen, or a round dial, on a cockpit's panel. */
export interface ScreenSpec {
  page: Page;
  /** Middle of the glass from the pilot's eye: right, up, back, m. */
  at: Point;
  /** Width and height, or for a dial its radius, m. */
  size: readonly [number, number] | number;
  /** How far the face leans back to look up, rad. */
  tilt: number;
  /** Width of the frame round it, m. A wide one has buttons. None if the model has a frame already. */
  frame?: number;
  /** How far the case reaches back, m. */
  depth?: number;
}

/** A box with levers that slide in slots. */
export interface QuadrantSpec {
  levers: readonly LeverKind[];
  at: Point;
  size: readonly [number, number];
  tilt: number;
  depth: number;
}

/** A plate of switches, for show. Each row lists them as "k BRT|t GEN": k knob, t toggle, b button, g guarded switch, p pull handle,
 * s striped knob, h switch in a striped box. */
export interface BoardSpec {
  title?: string;
  rows: readonly string[];
  at: Point;
  size: readonly [number, number];
  tilt: number;
  /** Turn to the pilot's side once it lies flat, rad. */
  cant?: number;
  depth?: number;
  /** In place of switches: the slots of a throttle, one or two, its marks along the left wall, or a card on that wall. */
  track?: 'one' | 'two' | 'wall' | 'card';
}

/** From a plate's own frame, facing +Z, to the pilot's. */
export const placeOf = ({ at, tilt, cant = 0 }: { at: Point; tilt: number; cant?: number }): Matrix4 => new Matrix4().compose(
  new Vector3(...at), new Quaternion().setFromEuler(new Euler(0, 0, cant)).multiply(new Quaternion().setFromEuler(new Euler(-tilt, 0, 0))), new Vector3(1, 1, 1),
);

/** The frame of the glass that the pilot looks through, for the head-up display. Its corners are `hudGlass` in the aircraft's file. */
export interface PaneSpec {
  /** Width of the posts at its sides, m. */
  post?: number;
  /** How far the posts and glass go on below the foot, to stand on the dashboard, m. */
  legs?: number;
  /** The jet's file has the pane already. */
  own?: boolean;
}

const DEPTH = 0.012;
const CASE = 0x1d2023;
const KEY = 0xb9bebb;
/** Pixels to a metre of printed panel. */
const PRINT_SCALE = 2200;
const BUTTON = 0.009;
/** Pictures a second for what must look smooth, and for the rest. */
const FAST = 30;
const SLOW = 10;
const SMOOTH: readonly Page[] = ['flight', 'attitude', 'radar', 'warning'];
/** Most screens drawn in one frame, so the work is spread out. */
const PER_FRAME = 2;

export interface Instruments {
  root: Group;
  /** Redraw the screens that are due. `now` is in seconds. */
  draw(reading: Reading, now: number): void;
}

/** Build a cockpit's screens. `root` belongs at the pilot's eye. */
export function createInstruments({ screens, pane, quadrants, boards }: Panel, hudGlass: readonly Point[] | null): Instruments {
  const root = new Group();
  root.name = 'instruments';
  const kit = new Kit();
  const live = screens.map(({ page, at, size, tilt, frame = 0, depth = DEPTH }) => {
    const round = typeof size === 'number';
    const [width, height] = round ? [size * 2, size * 2] : size;
    const canvas = document.createElement('canvas');
    const lines = round ? 192 : 320;
    canvas.height = lines;
    canvas.width = Math.round((lines * width) / height);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const glass = new Mesh(
      round ? new CircleGeometry(size, 32) : new PlaneGeometry(width, height), new MeshBasicMaterial({ map: texture, fog: false }),
    );
    const place = placeOf({ at, tilt });
    glass.applyMatrix4(place);
    root.add(glass);
    const put = (color: number, shape: BufferGeometry, x: number, y: number, z: number): void => {
      kit.add(shape.translate(x, y, z).applyMatrix4(place), color);
    };
    if (frame > 0 && round) {
      // Open at the front, so that the glass shows inside the rim.
      put(CASE, new CylinderGeometry(size + frame, size + frame, depth, 32).rotateX(Math.PI / 2), 0, 0, -depth / 2 - 0.0005);
    } else if (frame > 0) {
      const [w, h] = [width / 2 + frame / 2, height / 2 + frame / 2];
      put(CASE, new BoxGeometry(width + frame * 2, height + frame * 2, depth), 0, 0, -depth / 2 - 0.0005);
      for (const side of [-1, 1]) {
        put(CASE, new BoxGeometry(frame, height + frame * 2, 0.006), side * w, 0, 0.003);
        put(CASE, new BoxGeometry(width, frame, 0.006), 0, side * h, 0.003);
        if (frame < 0.018) continue;
        for (let i = -2; i <= 2; i++) {
          put(KEY, new BoxGeometry(BUTTON, BUTTON, 0.004), side * w, i * height * 0.19, 0.008);
          put(KEY, new BoxGeometry(BUTTON, BUTTON, 0.004), i * width * 0.19, side * h, 0.008);
        }
      }
    }
    return { page, pen: canvas.getContext('2d')!, canvas, texture, every: 1 / (SMOOTH.includes(page) ? FAST : SLOW), drawn: -Infinity };
  });
  if (pane && !pane.own && hudGlass) {
    const { post = 0.005, legs = 0 } = pane;
    const corners = hudGlass.map((p) => new Vector3(...p));
    const [left, right] = [corners[0]!, corners[1]!];
    const across = right.clone().sub(left).normalize();
    const facing = across.clone().cross(corners[2]!.clone().sub(right)).normalize();
    const down = across.clone().cross(facing).normalize();
    const turn = new Matrix4().makeBasis(across, down.clone().negate(), facing);
    const feet = [left, right].map((p) => p.clone().addScaledVector(down, legs));
    /** A bar along an edge, on the outside of the glass. */
    const bar = (from: Vector3, to: Vector3, wide: number): void => {
      const along = to.clone().sub(from);
      const long = along.length();
      along.normalize();
      const out = along.clone().cross(facing);
      const middle = from.clone().add(to).multiplyScalar(0.5).addScaledVector(out, wide / 2);
      kit.add(new BoxGeometry(long + wide, wide, 0.006).applyMatrix4(new Matrix4().makeBasis(along, out.clone().negate(), facing).setPosition(middle)), CASE);
    };
    const rim = [feet[1]!, ...corners.slice(1), left, feet[0]!];
    for (let i = 0; i + 1 < rim.length; i++) {
      const [from, to] = [rim[i]!, rim[i + 1]!];
      const upright = Math.abs(to.clone().sub(from).dot(down)) > 1e-6;
      if (from.distanceTo(to) > 1e-6) bar(from, to, upright ? post : 0.004);
    }
    if (legs) {
      for (const foot of feet) kit.add(new BoxGeometry(0.022, 0.014, 0.04).applyMatrix4(turn.clone().setPosition(foot.clone().addScaledVector(down, -0.005))), CASE);
      kit.add(new BoxGeometry(left.distanceTo(right), 0.008, 0.006).applyMatrix4(turn.clone().setPosition(feet[0]!.clone().add(feet[1]!).multiplyScalar(0.5).addScaledVector(down, -0.006))), CASE);
    }
    const sheet = [feet[0]!, feet[1]!, ...corners.slice(legs ? 1 : 2), ...(legs ? [left] : [])];
    const shape = new BufferGeometry().setFromPoints(sheet).setIndex(sheet.slice(2).flatMap((_, i) => [0, i + 1, i + 2]));
    root.add(new Mesh(shape, new MeshBasicMaterial({ color: 0x9fe0b8, transparent: true, opacity: 0.07, depthWrite: false, fog: false })));
  }
  const print = (spec: QuadrantSpec | BoardSpec, draw: (pen: CanvasRenderingContext2D, w: number, h: number) => void): void => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [Math.round(spec.size[0] * PRINT_SCALE), Math.round(spec.size[1] * PRINT_SCALE)];
    draw(canvas.getContext('2d')!, canvas.width, canvas.height);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const face = new Mesh(new PlaneGeometry(...spec.size), new MeshStandardMaterial({ map: texture, roughness: 0.8 }));
    face.applyMatrix4(placeOf(spec));
    root.add(face);
  };
  for (const quadrant of quadrants) print(quadrant, (pen, w, h) => drawQuadrant(pen, w, h, quadrant.levers));
  for (const board of boards) {
    const { track } = board;
    print(board, (pen, w, h) => {
      if (track === 'card') drawCard(pen, w, h);
      else if (track) drawThrottleTrack(pen, w, h, track);
      else drawBoard(pen, w, h, board.rows, board.title);
    });
    addFittings(kit, board);
  }
  root.add(kit.mesh());

  return {
    root,
    draw(reading, now) {
      const due = live.filter((s) => now - s.drawn >= s.every).sort((a, b) => (now - b.drawn) / b.every - (now - a.drawn) / a.every);
      // The first time, draw them all: a blank screen would show.
      const first = due.some((s) => s.drawn === -Infinity);
      for (const screen of first ? due : due.slice(0, PER_FRAME)) {
        drawPage(screen.page, screen.pen, screen.canvas.width, screen.canvas.height, reading);
        screen.texture.needsUpdate = true;
        screen.drawn = now;
      }
    },
  };
}

/** The switches of a board, standing on its plate. */
function addFittings(kit: Kit, board: BoardSpec): void {
  const { size: [width, height], rows, title, depth = 0.006 } = board;
  const place = placeOf(board);
  const put = (color: number, shape: BufferGeometry, x: number, y: number, z: number): void => {
    kit.add(shape.translate(x, y, z).applyMatrix4(place), color);
  };
  put(CASE, new BoxGeometry(width + 0.003, height + 0.003, depth), 0, 0, -depth / 2 - 0.0008);
  const gap = height / rows.length;
  const columns = Math.max(...rows.map((row) => row.split('|').length));
  const r = Math.min(0.0095, gap * 0.24, (width / columns) * 0.3);
  const upright = (top: number, foot: number, high: number, sides = 14): BufferGeometry => new CylinderGeometry(top, foot, high, sides).rotateX(Math.PI / 2);
  for (const { kind, x: across, y: down } of fittingsOf(rows, title !== undefined)) {
    const [x, y] = [(across - 0.5) * width, (0.5 - down) * height];
    if (kind === 'k') {
      put(0x14171a, upright(r, r * 1.12, r * 1.3), x, y, r * 0.65);
      put(0xdfe3e0, new BoxGeometry(r * 0.2, r * 0.9, 0.0006), x, y + r * 0.45, r * 1.32);
    } else if (kind === 't') {
      put(0x4c5357, upright(r * 0.75, r * 0.75, r * 0.4, 6), x, y, r * 0.2);
      put(0xcdd2d0, upright(r * 0.34, r * 0.22, r * 2).translate(0, 0, r).rotateX(-0.45), x, y, 0);
    } else if (kind === 'b') {
      put(KEY, new BoxGeometry(r * 1.9, r * 1.7, r * 0.6), x, y, r * 0.3);
    } else if (kind === 'g') {
      put(0xa8261d, new BoxGeometry(r * 1.4, r * 2.2, r * 1.1), x, y, r * 0.55);
    } else if (kind === 's') {
      put(0xe0b020, upright(r * 1.5, r * 1.6, r, 20), x, y, r * 0.5);
      for (const side of [-0.7, 0, 0.7]) put(0x14171a, new BoxGeometry(r * 0.3, r * (side ? 1.9 : 2.5), r * 0.1), x + side * r, y, r * 1.03);
    } else if (kind === 'h') {
      put(0xe0b020, new BoxGeometry(r * 3.4, r * 3.4, r * 0.2), x, y, r * 0.1);
      for (const i of [-2, -1, 0, 1, 2]) {
        // Slanting stripes, each as long as fits in the square.
        const long = (3.3 - Math.abs(i) * 1.15) * 1.25;
        put(0x14171a, new BoxGeometry(r * 0.34, r * long, r * 0.06).rotateZ(-Math.PI / 4), x + i * r * 0.55, y - i * r * 0.55, r * 0.21);
      }
      put(0x14171a, new BoxGeometry(r * 1.9, r * 1.9, r * 0.1), x, y, r * 0.24);
      put(0xcdd2d0, upright(r * 0.34, r * 0.22, r * 1.6), x, y, r * 0.8);
    } else {
      // Black and yellow stripes along a bar.
      const stripes = 9;
      const long = (width * 0.8) / stripes;
      for (let i = 0; i < stripes; i++) put(i % 2 ? 0x14171a : 0xe0b020, new BoxGeometry(long, height * 0.45, 0.012), (i - (stripes - 1) / 2) * long, 0, 0.01);
    }
  }
}
