import {
  Box3, BoxGeometry, CylinderGeometry, Group, type Material, Matrix4, Mesh, MeshStandardMaterial, type Object3D, Vector3,
} from 'three';
import type { Point } from '../sim/aircraft';
import { LEAN, PULL } from './hands';
import { createInstruments, type Instruments, placeOf, type QuadrantSpec } from './instruments';
import type { JetPose } from './models';
import type { Panel } from './panels';
import { addPieces, Kit, looseParts, type Piece, split } from './parts';
import { LEVER_TRAVEL, type LeverKind } from './screens';
import { eachOf, type Steps } from './steps';

/** What the pilot sees from the seat. */
export interface Cockpit {
  /** The pilot's eye in the jet's frame, m. */
  eye: Vector3;
  /** Drawn in the cockpit view, in the jet's frame. */
  view: Object3D;
  /** Canopies seen through from inside, left out so that they do not tint the world. */
  glass: Object3D[];
  /** The people in the jet, seen from outside only. */
  crew?: Object3D;
  /** Moves only them, for a jet that stands or flies by itself. */
  moveCrew?: (pose: JetPose) => void;
  /** A cockpit shown only from the seat, about the eye. */
  inside?: Object3D;
  /** The working screens, in place when the game loads the jet. */
  panel?: Panel;
  instruments?: Instruments;
}

/** Show a jet as it is seen from the pilot's seat, or from anywhere else. */
export function takeSeat({ glass, crew, inside }: Cockpit, seated: boolean): void {
  for (const pane of glass) pane.visible = !seated;
  if (crew) crew.visible = !seated;
  if (inside) inside.visible = seated;
}

/**
 * Take the front arch of a canopy, and what else lies in `also`, out of a jet's fixed pieces, so that a round frame can stand there in the pilot's view.
 * All of a triangle must lie in one of `also`, and only a corner of it in one of `stubs`, for what is left of the arch's feet. Boxes are about the eye. The sills and what is under the curve of the instrument panel stay.
 */
export function* takeArch(pieces: readonly Piece[], eye: Point, also: readonly (readonly [Point, Point])[] = [], stubs: readonly (readonly [Point, Point])[] = []): Steps<{ rest: Piece[]; arch: Piece[] }> {
  const boxesOf = (list: typeof also): Box3[] => list.map(([min, max]) => new Box3(new Vector3(...min), new Vector3(...max)));
  const [boxes, feet] = [boxesOf(also), boxesOf(stubs)];
  const [middle, at] = [new Vector3(...eye), new Vector3()];
  // Nothing outside this can be taken, so most of the jet needs no closer look.
  const near = new Box3(new Vector3(-0.6, -0.6, -0.95), new Vector3(0.6, Infinity, 0.1));
  for (const box of [...boxes, ...feet]) near.union(box);
  near.min.add(middle);
  near.max.add(middle);
  const [arch, rest]: Piece[][] = [[], []];
  for (const { geometry, material } of pieces) {
    yield;
    const [index, position] = [geometry.getIndex()!, geometry.getAttribute('position')];
    const inBox = (corner: number): boolean => {
      at.fromBufferAttribute(position, corner).sub(middle);
      return boxes.some((box) => box.containsPoint(at));
    };
    const above = (corner: number): boolean => {
      at.fromBufferAttribute(position, corner).sub(middle);
      return !material.transparent && (at.z > -0.95 && at.z < 0.1 && Math.abs(at.x) < 0.6 && at.y > -0.06 - 1.4 * at.x ** 2 || feet.some((box) => box.containsPoint(at)));
    };
    const [taken, others] = split(geometry, (bounds, i) => {
      if (!near.intersectsBox(bounds)) return false;
      const corners = [0, 1, 2].map((k) => index.getX(i * 3 + k));
      return corners.every(inBox) || corners.some(above);
    });
    if (taken.getAttribute('position').count) arch.push({ geometry: taken, material });
    if (others.getAttribute('position').count) rest.push({ geometry: others, material });
  }
  return { rest, arch };
}

/** Build a cockpit's screens and put them in. Needs a browser. */
export function* fitInstruments(cockpit: Cockpit, hudGlass: readonly Point[] | null): Steps<void> {
  if (!cockpit.panel) return;
  cockpit.instruments = yield* createInstruments(cockpit.panel, hudGlass);
  if (!cockpit.inside) cockpit.instruments.root.position.copy(cockpit.eye);
  (cockpit.inside ?? cockpit.view).add(cockpit.instruments.root);
}

/** A stick or throttle made of loose parts of the jet that lie in a box, in the file's frame. The stick turns about its foot. */
export interface Lever {
  kind: 'stick' | 'throttle';
  box: readonly [Point, Point];
  foot: Point;
}

const DARK = 0x17191b;
/** Throttle travel, m. */
const SLIDE = 0.09;

export const glassOf = (root: Object3D): Object3D[] => {
  const found: Object3D[] = [];
  root.traverse((object) => {
    if (object instanceof Mesh && object.material instanceof MeshStandardMaterial && object.material.transparent) found.push(object);
  });
  return found;
};

/** Cut the levers out of a jet's fixed pieces and hang them in `frame`. Returns the pieces left, and what moves the levers. */
export function* hangLevers(frame: Group, pieces: Piece[], levers: readonly Lever[]): Steps<{ rest: Piece[]; move: (pose: JetPose) => void }> {
  if (!levers.length) return { rest: pieces, move: () => undefined };
  const boxes = levers.map(({ box: [min, max] }) => new Box3(new Vector3(...min), new Vector3(...max)));
  const cut: Piece[][] = levers.map(() => []);
  const rest = yield* eachOf(pieces, function* ({ geometry, material }) {
    const loose = looseParts(geometry);
    yield;
    let owner = loose.map((bounds) => boxes.findIndex((box) => box.containsBox(bounds)));
    for (let lever = 0; lever < levers.length; lever++) {
      if (!owner.includes(lever)) continue;
      const [part, others] = split(geometry, (_, i) => owner[i] === lever);
      cut[lever]!.push({ geometry: part, material });
      geometry = others;
      owner = owner.filter((o) => o !== lever);
    }
    return { geometry, material };
  });
  const hung = levers.map(({ kind, foot }, i) => {
    if (cut[i]!.length === 0) throw new Error(`The file has no ${kind} where it should be`);
    const pivot = leverAt(frame, kind, foot);
    addPieces(pivot, cut[i]!, pivot.position);
    return { kind, pivot, z: foot[2] };
  });
  return { rest, move: (pose) => { for (const lever of hung) moveLever(lever, pose); } };
}

/** Where a lever stands in its slot, 0 at the pilot's end to 1 at the far end. */
const LEVER_AT: Record<LeverKind, (pose: JetPose) => number> = {
  gear: ({ gear }) => 1 - gear,
  flaps: ({ flaps }) => 1 - flaps,
};

/** Boxes of levers, about the pilot's eye at the origin of `frame`. */
export function addQuadrants(frame: Group, quadrants: readonly QuadrantSpec[]): (pose: JetPose) => void {
  const moves = quadrants.flatMap((spec) => {
    const { levers, size: [width, height], depth } = spec;
    const plate = new Group();
    plate.applyMatrix4(placeOf(spec));
    frame.add(plate);
    const kit = new Kit();
    kit.add(new BoxGeometry(width + 0.006, height + 0.006, depth).translate(0, 0, -depth / 2 - 0.001), 0x1d2124);
    plate.add(kit.mesh());
    return levers.map((kind, i) => {
      const lane = width / levers.length;
      const lever = new Group();
      lever.name = kind;
      lever.position.x = (i + 0.5) * lane - width / 2;
      lever.add(handle(kind, lane));
      plate.add(lever);
      return (pose: JetPose): void => { lever.position.y = (LEVER_AT[kind](pose) - 0.5) * LEVER_TRAVEL * height; };
    });
  });
  return (pose) => { for (const move of moves) move(pose); };
}

/** A pilot's harness lying on the seat: straps from point to point, with the way each one faces, and the buckle they meet at. */
export interface HarnessSpec {
  buckle: Point;
  straps: readonly { from: Point; to: Point; faces: Point; width: number }[];
}

export function addHarness(frame: Group, { buckle, straps }: HarnessSpec): void {
  const kit = new Kit();
  for (const { from, to, faces, width } of straps) {
    const [a, b] = [new Vector3(...from), new Vector3(...to)];
    const along = b.clone().sub(a);
    const long = along.length();
    along.normalize();
    const across = new Vector3(...faces).cross(along).normalize().negate();
    const out = along.clone().cross(across);
    const place = new Matrix4().makeBasis(across, along, out).setPosition(a.add(b).multiplyScalar(0.5));
    kit.add(new BoxGeometry(width, long, 0.004).applyMatrix4(place), 0x4e524f);
    // Stitching along both edges, and a steel adjuster.
    for (const side of [-1, 1]) kit.add(new BoxGeometry(0.0025, long, 0.001).translate(side * width * 0.38, 0, 0.0025).applyMatrix4(place), 0x8b8c80);
    kit.add(new BoxGeometry(width * 1.3, 0.014, 0.007).translate(0, long * 0.18, 0.001).applyMatrix4(place), 0x9aa1a4);
  }
  const [x, y, z] = buckle;
  kit.add(new CylinderGeometry(0.036, 0.04, 0.018, 28).translate(x, y, z), DARK);
  kit.add(new CylinderGeometry(0.03, 0.03, 0.006, 28).translate(x, y + 0.011, z), 0x7a1f22);
  kit.add(new CylinderGeometry(0.014, 0.014, 0.004, 20).translate(x, y + 0.015, z), DARK);
  frame.add(kit.mesh());
}

function handle(kind: LeverKind, lane: number): Mesh {
  const kit = new Kit();
  const stalk = (x: number, long: number): void => kit.add(new BoxGeometry(0.005, 0.009, long).translate(x, 0, long / 2), 0x8d9599);
  if (kind === 'gear') {
    // A wheel, as on the real handle.
    stalk(0, 0.028);
    kit.add(new CylinderGeometry(0.012, 0.012, 0.012, 18).rotateZ(Math.PI / 2).translate(0, 0, 0.034), 0xb3261c);
    kit.add(new CylinderGeometry(0.005, 0.005, 0.014, 10).rotateZ(Math.PI / 2).translate(0, 0, 0.034), 0xd8dcda);
  } else {
    stalk(0, 0.022);
    kit.add(new BoxGeometry(Math.min(0.022, lane * 0.7), 0.012, 0.012).translate(0, 0, 0.026), 0xc9cecb);
    kit.add(new BoxGeometry(Math.min(0.022, lane * 0.7) + 0.001, 0.003, 0.0125).translate(0, 0, 0.0263), DARK);
  }
  return kit.mesh();
}

function leverAt(frame: Group, kind: Lever['kind'], foot: Point): Group {
  const pivot = new Group();
  pivot.name = kind;
  pivot.position.set(...foot);
  frame.add(pivot);
  return pivot;
}

function moveLever({ kind, pivot, z }: { kind: Lever['kind']; pivot: Group; z: number }, { pitch, roll, throttle }: JetPose): void {
  if (kind === 'stick') pivot.rotation.set(pitch * PULL, 0, -roll * LEAN);
  else pivot.position.z = z + (0.5 - throttle) * SLIDE;
}

/** Give one paint to the triangles inside `box` that face the pilot, except those in `keep`. */
export function repaint(pieces: Piece[], paint: Material, eye: Point, box: readonly [Point, Point], keep?: readonly [Point, Point]): Piece[] {
  const [inside, screens] = [box, keep ?? [[0, 0, 0], [0, 0, 0]] as const].map(([min, max]) => new Box3(new Vector3(...min), new Vector3(...max))) as [Box3, Box3];
  const seat = new Vector3(...eye);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  return pieces.flatMap((piece) => {
    if ((piece.material as Material).transparent) return [piece];
    const index = piece.geometry.getIndex()!;
    const position = piece.geometry.getAttribute('position');
    const [painted, rest] = split(piece.geometry, (bounds, i) => {
      if (!inside.containsBox(bounds) || screens.containsBox(bounds)) return false;
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(position, index.getX(i * 3 + k)));
      b.sub(a);
      c.sub(a);
      return b.cross(c).dot(a.sub(seat)) < 0;
    });
    return painted.getAttribute('position').count ? [{ geometry: rest, material: piece.material }, { geometry: painted, material: paint }] : [piece];
  });
}
