import {
  BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, Euler, ExtrudeGeometry, Float32BufferAttribute, Group, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  Path, PlaneGeometry, Quaternion, Shape, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Point } from '../sim/aircraft';
import type { Reading } from './readings';
import type { Panel } from './panels';
import { Kit } from './parts';
import { drawBoard, drawCard, drawPage, drawQuadrant, drawThrottleTrack, fittingsOf, type LeverKind, type Look, type Page } from './screens';
import { HORNET_PAGES } from './hornet-screens';
import { glaze } from './page-parts';
import { RAFALE_PAGES } from './rafale-screens';
import { SUKHOI_PAGES } from './sukhoi-screens';
import { TEJAS_FONT, TEJAS_PAGES } from './tejas-screens';
import { each, type Steps } from './steps';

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
  /** Dark, among panels painted another colour. */
  dark?: boolean;
  /** In place of switches: the slots of a throttle, one or two, its marks along the left wall, or a card on that wall. */
  track?: 'one' | 'two' | 'wall' | 'card';
}

/** From a plate's own frame, facing +Z, to the pilot's. */
export const placeOf = ({ at, tilt, cant = 0 }: { at: Point; tilt: number; cant?: number }): Matrix4 => new Matrix4().compose(
  new Vector3(...at), new Quaternion().setFromEuler(new Euler(0, 0, cant)).multiply(new Quaternion().setFromEuler(new Euler(-tilt, 0, 0))), new Vector3(1, 1, 1),
);

/** What holds the glass that the pilot looks through, for the head-up display. Its corners are `hudGlass` in the aircraft's file: the two feet first, then round. */
export interface PaneSpec {
  /** How far the glass goes on below its foot, to stand on the dashboard, m. */
  legs?: number;
  /** The black arm at each side goes this far up the first edge of the glass, 0 to 1. Past it there is only a thin wire along the edge, or nothing. */
  arm: number;
  /** Width of the arm at its foot, m. */
  wide: number;
  wire?: boolean;
  /** A second glass behind the first, as the F/A-18 and the Tejas have. */
  second?: boolean;
  /** The colour that its coating gives it. */
  tint: readonly [number, number, number];
}

export type LookName = 'sukhoi' | 'hornet' | 'tejas' | 'rafale';
/** How one jet's displays are built. */
interface Style extends Look {
  /** Paint of the switch plates, and their edge. */
  paint: string;
  edge: number;
  bezel: number;
  rim: number;
  /** Which keys stand round a display: six long ones with lugs, five square ones with knobs, round ones at the sides, or none on a touch screen. */
  keys: 'long' | 'square' | 'round' | 'touch';
  key: number;
}
export const STYLES: Record<LookName, Style> = {
  sukhoi: { pages: SUKHOI_PAGES, glaze, paint: '#4b888b', edge: 0x3d7073, bezel: 0x2a3234, rim: 0x3a4547, keys: 'long', key: 0x4b5759 },
  hornet: { pages: HORNET_PAGES, glaze, paint: '#24292b', edge: 0x15191b, bezel: 0x1c2022, rim: 0x33393c, keys: 'square', key: 0xaeb4b0 },
  tejas: { pages: TEJAS_PAGES, glaze, font: TEJAS_FONT, paint: '#2a2e30', edge: 0x1a1d1f, bezel: 0x191c1e, rim: 0x2e3335, keys: 'round', key: 0xc3c7c2 },
  rafale: { pages: RAFALE_PAGES, glaze, font: TEJAS_FONT, paint: '#26292a', edge: 0x141718, bezel: 0x17191a, rim: 0x3b3a30, keys: 'touch', key: 0x55595a },
};

const DEPTH = 0.012;
const CASE = 0x1d2023;
/** Pixels to a metre of printed panel. */
const PRINT_SCALE = 2200;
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

/** Small lamps light a real panel and its lettering, so that both can be read in shade and in the evening. */
export function floodlit(material: MeshStandardMaterial): void {
  material.emissiveMap = material.map;
  material.emissive.set(0xffffff);
  material.emissiveIntensity = 0.16;
}

/** Build a cockpit's screens. `root` belongs at the pilot's eye. */
export function* createInstruments({ screens, pane, quadrants, boards, look }: Panel, hudGlass: readonly Point[] | null): Steps<Instruments> {
  const root = new Group();
  root.name = 'instruments';
  const kit = new Kit();
  const style = STYLES[look];
  const live = yield* each(screens, ({ page, at, size, tilt, frame = 0, depth = DEPTH }) => {
    const round = typeof size === 'number';
    const [width, height] = round ? [size * 2, size * 2] : size;
    const canvas = document.createElement('canvas');
    const lines = round ? 192 : Math.min(384, Math.round(height * 3000));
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
    if (frame > 0) caseOf(put, round ? size : [width, height], frame, depth, style);
    return { page, pen: canvas.getContext('2d')!, canvas, texture, every: 1 / (SMOOTH.includes(page) ? FAST : SLOW), drawn: -Infinity };
  });
  if (pane && hudGlass) holdGlass(kit, root, pane, hudGlass);
  const print = (spec: QuadrantSpec | BoardSpec, draw: (pen: CanvasRenderingContext2D, w: number, h: number) => void): MeshStandardMaterial => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [Math.round(spec.size[0] * PRINT_SCALE), Math.round(spec.size[1] * PRINT_SCALE)];
    draw(canvas.getContext('2d')!, canvas.width, canvas.height);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const face = new Mesh(new PlaneGeometry(...spec.size), new MeshStandardMaterial({ map: texture, roughness: 0.8 }));
    face.applyMatrix4(placeOf(spec));
    root.add(face);
    floodlit(face.material);
    return face.material;
  };
  yield;
  for (const quadrant of quadrants) print(quadrant, (pen, w, h) => drawQuadrant(pen, w, h, quadrant.levers, style.paint));
  for (const board of boards) {
    yield;
    const { track } = board;
    const face = print(board, (pen, w, h) => {
      if (track === 'card') drawCard(pen, w, h);
      else if (track) drawThrottleTrack(pen, w, h, track);
      else drawBoard(pen, w, h, board.rows, board.title, board.dark ? '#22282a' : style.paint);
      if (!track) drawKeys(pen, w, h, board);
    });
    const caps = addSwitches(kit, board, style);
    if (caps) root.add(new Mesh(caps, face));
  }
  yield;
  root.add(kit.mesh());

  return {
    root,
    draw(reading, now) {
      const due = live.filter((s) => now - s.drawn >= s.every).sort((a, b) => (now - b.drawn) / b.every - (now - a.drawn) / a.every);
      // The first time, draw them all: a blank screen would show.
      const first = due.some((s) => s.drawn === -Infinity);
      for (const screen of first ? due : due.slice(0, PER_FRAME)) {
        drawPage(screen.page, screen.pen, screen.canvas.width, screen.canvas.height, reading, style);
        screen.texture.needsUpdate = true;
        screen.drawn = now;
      }
    },
  };
}

type Put = (color: number, shape: BufferGeometry, x: number, y: number, z: number) => void;

const outlineOf = (points: readonly (readonly number[])[]): Shape => new Shape(points.map(([x, y]) => new Vector2(x, y)));

/**
 * The case of a screen. A display has a thick frame with bevelled edges and keys along its sides. A dial sits behind a raised rim, in a square plate if it is a
 * large one. The glass lies deeper than the frame.
 */
function caseOf(put: Put, size: number | readonly [number, number], frame: number, depth: number, { bezel: BEZEL, rim: RIM, keys, key: KEY }: Style): void {
  if (typeof size === 'number') {
    put(BEZEL, new CylinderGeometry(size + frame, size + frame, depth, 36).rotateX(Math.PI / 2), 0, 0, -depth / 2 - 0.0005);
    if (size > 0.034) {
      const half = size + frame * 0.8;
      const cut = half * 0.62;
      const plate = outlineOf([[cut, half], [half, cut], [half, -cut], [cut, -half], [-cut, -half], [-half, -cut], [-half, cut], [-cut, half]]);
      put(BEZEL, new ExtrudeGeometry(plate, { depth: depth * 0.7, bevelEnabled: false }), 0, 0, -depth * 0.7 - 0.001);
    }
    put(RIM, new TorusGeometry(size + frame * 0.45, frame * 0.62, 10, 44), 0, 0, 0.0012);
    for (let i = 0; i < 4; i++) {
      const [x, y] = [Math.cos(Math.PI / 4 + (i * Math.PI) / 2), Math.sin(Math.PI / 4 + (i * Math.PI) / 2)];
      put(0x8f9b9b, new CylinderGeometry(0.0021, 0.0021, 0.004, 10).rotateX(Math.PI / 2), x * (size + frame * 1.25), y * (size + frame * 1.25), -0.004);
    }
    return;
  }
  const [width, height] = size;
  const [a, b] = [width / 2 + frame - 0.002, height / 2 + frame - 0.002];
  const wide = frame > 0.01;
  const ring = outlineOf([[-a, -b], [a, -b], [a, b], [-a, b]]);
  const [w, h] = [width / 2 + (wide ? 0.0025 : 0), height / 2 + (wide ? 0.0025 : 0)];
  ring.holes.push(new Path().setFromPoints([[-w, -h], [-w, h], [w, h], [w, -h]].map(([x, y]) => new Vector2(x, y))));
  put(BEZEL, new ExtrudeGeometry(ring, { depth: wide ? 0.006 : 0.002, bevelEnabled: true, bevelSize: 0.0018, bevelThickness: 0.0018, bevelSegments: 2 }), 0, 0, 0);
  put(CASE, new BoxGeometry(width + frame * 2 - 0.004, height + frame * 2 - 0.004, depth), 0, 0, -depth / 2 - 0.0008);
  if (!wide) return;
  const [side, over] = [width / 2 + frame * 0.56, height / 2 + frame * 0.56];
  const front = 0.0085;
  const screw = (x: number, y: number): void => put(0x8f9b9b, new CylinderGeometry(0.0026, 0.0026, 0.002, 12).rotateX(Math.PI / 2), x, y, front);
  const knob = (x: number, y: number, r: number): void => {
    put(0x0d1112, new CylinderGeometry(r, r * 1.07, 0.009, 20).rotateX(Math.PI / 2), x, y, front + 0.002);
    put(0xb9c4c2, new BoxGeometry(0.001, r * 0.8, 0.0006), x, y + r * 0.35, front + 0.0067);
  };
  if (keys === 'touch') {
    // Touched, not pressed: a bright chamfer round black glass, and a screw in each corner.
    const lip = outlineOf([[-w - 0.004, -h - 0.004], [w + 0.004, -h - 0.004], [w + 0.004, h + 0.004], [-w - 0.004, h + 0.004]]);
    lip.holes.push(new Path().setFromPoints([[-w, -h], [-w, h], [w, h], [w, -h]].map(([x, y]) => new Vector2(x, y))));
    put(RIM, new ExtrudeGeometry(lip, { depth: 0.0095, bevelEnabled: false }), 0, 0, 0);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) screw(x * side, y * over);
    return;
  }
  if (keys !== 'long') {
    const square = (x: number, y: number): void => {
      put(0x0a0d0e, new BoxGeometry(0.0112, 0.0112, 0.0012), x, y, front - 0.0004);
      put(KEY, new BoxGeometry(0.0085, 0.0085, 0.0042), x, y, front + 0.0014);
    };
    for (let i = -2; i <= 2; i++) {
      for (const s of [-1, 1]) {
        square(i * width * 0.185, s * over);
        if (keys === 'square') square(s * side, i * height * 0.185);
        else if (i > -2) {
          // Four round ones at each side, with a dished face.
          const y = (i - 0.5) * height * 0.21;
          put(0x0a0d0e, new CylinderGeometry(0.0064, 0.0064, 0.0014, 18).rotateX(Math.PI / 2), s * side, y, front - 0.0003);
          put(0x9da3a0, new TorusGeometry(0.0044, 0.0012, 8, 20), s * side, y, front + 0.002);
          put(0x3a4042, new CylinderGeometry(0.0042, 0.0042, 0.003, 18).rotateX(Math.PI / 2), s * side, y, front + 0.0008);
        }
      }
    }
    for (const s of [-1, 1]) {
      if (keys === 'square') {
        // Brightness and contrast at the lower corners, and one more knob above.
        knob(s * side, -over, 0.0068);
        screw(s * side, over);
      } else for (const y of [-1, 1]) {
        // Rocker switches in the corners.
        put(0x0a0d0e, new BoxGeometry(0.0085, 0.0165, 0.0012), s * side, y * over, front - 0.0004);
        put(KEY, new BoxGeometry(0.0062, 0.0135, 0.0036).rotateX(y * 0.16), s * side, y * over, front + 0.0012);
      }
    }
    return;
  }
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    put(BEZEL, new BoxGeometry(0.03, 0.022, 0.008).rotateZ((x * y * -Math.PI) / 4), x * (a - 0.003), y * (b - 0.002), 0.0035);
    if (y > 0) {
      put(0x0d1112, new CylinderGeometry(0.0062, 0.0066, 0.008, 18).rotateX(Math.PI / 2), x * side, y * over, front + 0.002);
      put(0xb9c4c2, new BoxGeometry(0.001, 0.005, 0.0006), x * side, y * over + 0.002, front + 0.0062);
    } else put(0x8f9b9b, new CylinderGeometry(0.0028, 0.0028, 0.002, 12).rotateX(Math.PI / 2), x * side, y * over, front);
  }
  for (let i = 0; i < 6; i++) {
    const at = (i - 2.5) * 0.168;
    const key = (x: number, y: number, long: boolean): void => {
      const [w1, h1] = long ? [0.0125, 0.0085] : [0.0085, 0.0125];
      put(0x0c1011, new BoxGeometry(w1 + 0.0022, h1 + 0.0022, 0.0012), x, y, front - 0.0004);
      put(KEY, new BoxGeometry(w1, h1, 0.0034), x, y, front + 0.0012);
      put(0xcfd8d4, new BoxGeometry(long ? 0.005 : 0.0011, long ? 0.0011 : 0.005, 0.0004), x, y, front + 0.003);
    };
    for (const s of [-1, 1]) {
      key(s * side, at * height, false);
      key(at * width, s * over, true);
    }
  }
}

/**
 * The head-up display's glass, and what holds it: a black arm at each side, broad where it stands on its box and thin above, and a wire round the rest, or nothing.
 * All of it stays outside the glass as the pilot sees it.
 */
function holdGlass(kit: Kit, root: Group, { legs = 0, arm, wide, wire = false, second = false, tint }: PaneSpec, hudGlass: readonly Point[]): void {
  const corners = hudGlass.map((p) => new Vector3(...p));
  const [left, right] = [corners[0]!, corners[1]!];
  const across = right.clone().sub(left).normalize();
  const facing = across.clone().cross(corners[2]!.clone().sub(right)).normalize();
  const up = facing.clone().cross(across).normalize();
  const foot = left.clone().add(right).multiplyScalar(0.5).addScaledVector(up, -legs);
  const place = new Matrix4().makeBasis(across, up, facing).setPosition(foot);
  /** The outline in the plane of the glass, from the middle of its foot. */
  const flat = corners.map((p) => { const d = p.clone().sub(foot); return new Vector2(d.dot(across), d.dot(up)); });
  if (legs) flat.splice(0, 2, new Vector2(flat[0]!.x, 0), new Vector2(flat[1]!.x, 0), flat[1]!);
  if (legs) flat.push(new Vector2(flat[0]!.x, legs));
  const high = Math.max(...flat.map(({ y }) => y));
  // From the foot up to the first corner that is a real one.
  const half = flat.length / 2;
  const edge = flat.slice(1, 1 + half);
  const shoulder = legs ? edge[2]! : edge[1]!;
  const base = edge[0]!;
  const reach = shoulder.y * arm;
  const at = (y: number): number => (legs && y < legs ? base.x : MathUtils.mapLinear(y, legs, shoulder.y, legs ? edge[1]!.x : base.x, shoulder.x));
  for (const side of [-1, 1]) {
    const line = [[0.001, 0], [wide, 0], [wide * 0.9, 0.15], [wide * 0.5, 0.52], [wide * 0.34, 0.97], [wide * 0.2, 1], [0.001, 1]] as const;
    const shape = new ExtrudeGeometry(outlineOf(line.map(([out, y]) => [side * (at(y * reach) + out), y ? y * reach : -0.012])), { depth: 0.014, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 1 });
    kit.add(shape.translate(0, 0, -0.007).applyMatrix4(place), 0x15191b);
    for (const y of [0.004, 0.034]) kit.add(new CylinderGeometry(0.0032, 0.0032, 0.003, 12).rotateX(Math.PI / 2).translate(side * (at(y) + wide * 0.55), y, 0.0095).applyMatrix4(place), 0x7f8b8b);
  }
  /** Thin bars along the edges of the glass above the arms. `grow` puts them further out. */
  const wires = (thick: number, color: number, z: number, grow: number, lowest: number): void => {
    const out = flat.map(({ x, y }) => new Vector2(x * grow, y * grow));
    for (let i = 1; i < out.length; i++) {
      const [from, to] = [out[i]!.clone(), out[(i + 1) % out.length]!.clone()];
      const top = from.y > shoulder.y * grow - 1e-6 && to.y > shoulder.y * grow - 1e-6;
      if (!top) {
        if (!wire || lowest >= shoulder.y) continue;
        // The part of the side above the arm.
        const [low, up1] = from.y < to.y ? [from, to] : [to, from];
        if (up1.y <= lowest) continue;
        if (low.y < lowest) low.set(at(lowest) * Math.sign(low.x) * grow, lowest);
      }
      const along = to.clone().sub(from);
      const bar = new BoxGeometry(along.length() + thick * 0.6, thick, 0.0045).rotateZ(Math.atan2(along.y, along.x));
      const normal = new Vector2(along.y, -along.x).normalize().multiplyScalar(thick / 2 + 0.0006);
      kit.add(bar.translate((from.x + to.x) / 2 + normal.x, (from.y + to.y) / 2 + normal.y, z).applyMatrix4(place), color);
    }
  };
  // The cut edge of the glass catches the light. Without a wire it is all there is at the top.
  wires(wire ? 0.0026 : 0.0014, wire ? 0x565d5c : 0xa9d8c8, 0, 1, reach);
  // The rear one runs down behind the arms, which hold it too.
  if (second) wires(0.0018, 0x6b7371, -0.05, 1.105, reach * 0.4);
  kit.add(new BoxGeometry(base.x * 2, 0.012, 0.012).translate(0, -0.006, 0).applyMatrix4(place), 0x15191b);
  // Thicker to look through at the foot, with a band of light near the top.
  const sheet = new BufferGeometry().setFromPoints(flat.map(({ x, y }) => new Vector3(x, y, 0).applyMatrix4(place))).setIndex(flat.slice(2).flatMap((_, i) => [0, i + 1, i + 2]));
  sheet.setAttribute('color', new Float32BufferAttribute(flat.flatMap(({ x, y }) => [...tint, 0.09 + 0.1 * (1 - y / high) + (x < 0 ? 0.025 : 0)]), 4));
  root.add(new Mesh(sheet, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false })));
}

/** How large the switches of a board are, and where. */
function switchesOf({ size: [width, height], rows, title }: BoardSpec): { r: number; all: { kind: string; label: string; x: number; y: number }[] } {
  const columns = Math.max(...rows.map((row) => row.split('|').length));
  const r = Math.min(0.0095, (height / rows.length) * 0.24, (width / columns) * 0.3);
  return { r, all: fittingsOf(rows, title !== undefined).map(({ kind, label, x, y }) => ({ kind, label, x: (x - 0.5) * width, y: (0.5 - y) * height })) };
}

/** A key's cap, as a multiple of the board's measure `r`. */
const CAP = { width: 2.5, height: 1.9, high: 0.55 } as const;

/** Letters on the keys, printed on the plate where the caps take them from. */
function drawKeys(pen: CanvasRenderingContext2D, w: number, h: number, board: BoardSpec): void {
  const { r, all } = switchesOf(board);
  const scale = w / board.size[0];
  for (const { kind, label, x, y } of all) {
    if (kind !== 'b') continue;
    const [a, b, c, d] = [w / 2 + (x - (r * CAP.width) / 2) * scale, h / 2 - (y + (r * CAP.height) / 2) * scale, r * CAP.width * scale, r * CAP.height * scale];
    const green = /^(ENT|CLR)$/.test(label);
    const face = pen.createLinearGradient(0, b, 0, b + d);
    face.addColorStop(0, green ? '#3f8a6c' : '#8b9896');
    face.addColorStop(1, green ? '#25614a' : '#5c6967');
    pen.fillStyle = face;
    pen.fillRect(a, b, c, d);
    pen.fillStyle = '#f4f8f5';
    pen.font = `600 ${Math.min(d * 0.78, (c / label.length) * 1.35)}px Bahnschrift, Arial, sans-serif`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(label, a + c / 2, b + d * 0.55);
  }
}

/** Switches: levers with pale tips in steel collars, ribbed knobs, red covers on hinges, striped pulls, and keys. Returns the caps of the keys, which wear the board's print. */
function addSwitches(kit: Kit, board: BoardSpec, { edge }: Style): BufferGeometry | null {
  const { size: [width, height], depth = 0.006, dark, track } = board;
  const place = placeOf(board);
  const put: Put = (color, shape, x, y, z) => { kit.add(shape.translate(x, y, z).applyMatrix4(place), color); };
  put(dark ? CASE : edge, new BoxGeometry(width + 0.002, height + 0.002, depth), 0, 0, -depth / 2 - 0.0008);
  if (track) return null;
  const { r, all } = switchesOf(board);
  const upright = (top: number, foot: number, high: number, sides = 16): BufferGeometry => new CylinderGeometry(top, foot, high, sides).rotateX(Math.PI / 2);
  const caps: BufferGeometry[] = [];
  for (const { kind, x, y } of all) {
    if (kind === 'k') {
      put(0x101415, upright(r * 1.25, r * 1.35, r * 0.25, 24), x, y, r * 0.12);
      put(0x1d2325, upright(r * 0.92, r, r * 1.35, 24), x, y, r * 0.8);
      for (let i = 0; i < 12; i++) put(0x30393b, new BoxGeometry(r * 0.12, r * 0.16, r * 1.1).translate(0, r * 0.97, 0).rotateZ((i * Math.PI) / 6), x, y, r * 0.78);
      put(0xe8ece8, new BoxGeometry(r * 0.16, r * 0.85, 0.0005), x, y + r * 0.42, r * 1.49);
    } else if (kind === 't') {
      put(0x26302f, upright(r * 0.95, r * 0.95, r * 0.16, 20), x, y, r * 0.08);
      put(0x9aa5a5, upright(r * 0.62, r * 0.7, r * 0.45, 6), x, y, r * 0.3);
      const lever = (shape: BufferGeometry): BufferGeometry => shape.rotateX(-0.42);
      put(0xc6cecc, lever(upright(r * 0.27, r * 0.17, r * 1.7).translate(0, 0, r * 0.85)), x, y, r * 0.3);
      put(0xe6dfa6, lever(new SphereGeometry(r * 0.4, 12, 9).scale(1, 1, 1.35).translate(0, 0, r * 1.85)), x, y, r * 0.3);
    } else if (kind === 'g') {
      put(0x1a1f20, new BoxGeometry(r * 1.9, r * 2.7, r * 0.3), x, y, r * 0.15);
      put(0xb3281f, new BoxGeometry(r * 1.35, r * 2.1, r * 0.95), x, y, r * 0.75);
      put(0x8c1d17, new BoxGeometry(r * 1.38, r * 0.35, r * 0.3), x, y - r * 0.85, r * 1.25);
      put(0x9aa5a5, new CylinderGeometry(r * 0.2, r * 0.2, r * 1.8, 10).rotateZ(Math.PI / 2), x, y + r * 1.1, r * 0.6);
    } else if (kind === 'b') {
      const [w, h, high] = [r * CAP.width, r * CAP.height, r * CAP.high];
      put(0x0e1213, new BoxGeometry(w + r * 0.35, h + r * 0.35, r * 0.12), x, y, r * 0.06);
      put(0x5a6664, new BoxGeometry(w, h, high), x, y, high / 2);
      const cap = new PlaneGeometry(w, h);
      const uv = cap.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (x + (uv.getX(i) - 0.5) * w) / width, 0.5 + (y + (uv.getY(i) - 0.5) * h) / height);
      caps.push(cap.translate(x, y, high + 0.0002).applyMatrix4(place));
    } else if (kind === 's') {
      put(0xe0b020, upright(r * 1.5, r * 1.6, r, 24), x, y, r * 0.5);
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
    } else if (kind === 'p') {
      // Black and yellow stripes along a bar.
      const stripes = 9;
      const long = (width * 0.8) / stripes;
      for (let i = 0; i < stripes; i++) put(i % 2 ? 0x14171a : 0xe0b020, new BoxGeometry(long, height * 0.45, 0.012), (i - (stripes - 1) / 2) * long, 0, 0.01);
    }
  }
  return caps.length ? mergeGeometries(caps) : null;
}
