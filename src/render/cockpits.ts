import {
  Box3, type BufferGeometry, CylinderGeometry, Group, type Material, Mesh, MeshStandardMaterial, type Object3D, SphereGeometry, Vector3,
} from 'three';
import type { Point } from '../sim/aircraft';
import type { JetPose } from './models';
import { addPieces, looseParts, type Piece, split } from './parts';

/** What the pilot sees from the seat. */
export interface Cockpit {
  /** The pilot's eye in the jet's frame, m. */
  eye: Vector3;
  /** Drawn in the cockpit view: the jet itself, or a cockpit from another file, in the jet's frame. */
  view: Object3D;
  /** Canopies seen through from inside, left out so that they do not tint the world. */
  glass: Object3D[];
}

/** A stick or throttle made of loose parts of the jet that lie in a box, in the file's frame. The stick turns about its foot. */
export interface Lever {
  kind: 'stick' | 'throttle';
  box: readonly [Point, Point];
  foot: Point;
}

/** Stick travel, rad, and throttle travel, m. */
const PULL = 0.24;
const LEAN = 0.21;
const SLIDE = 0.09;

export const glassOf = (root: Object3D): Object3D[] => {
  const found: Object3D[] = [];
  root.traverse((object) => {
    if (object instanceof Mesh && object.material instanceof MeshStandardMaterial && object.material.transparent) found.push(object);
  });
  return found;
};

/** Cut the levers out of a jet's fixed pieces and hang them in `frame`. Returns the pieces left, and what moves the levers. */
export function hangLevers(frame: Group, pieces: Piece[], levers: readonly Lever[]): { rest: Piece[]; move: (pose: JetPose) => void } {
  const boxes = levers.map(({ box: [min, max] }) => new Box3(new Vector3(...min), new Vector3(...max)));
  const cut: Piece[][] = levers.map(() => []);
  const rest = pieces.map(({ geometry, material }) => {
    const loose = looseParts(geometry);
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

/** A plain stick and throttle, for a cockpit that has none. */
export function addPlainLevers(frame: Group, levers: readonly Pick<Lever, 'kind' | 'foot'>[]): (pose: JetPose) => void {
  const dark = new MeshStandardMaterial({ color: 0x17191b, roughness: 0.7 });
  const hung = levers.map(({ kind, foot }) => {
    const pivot = leverAt(frame, kind, foot);
    const add = (geometry: BufferGeometry, x: number, y: number, z: number): void => {
      const mesh = new Mesh(geometry, dark);
      mesh.position.set(x, y, z);
      pivot.add(mesh);
    };
    if (kind === 'stick') {
      add(new CylinderGeometry(0.012, 0.018, 0.24, 10), 0, 0.12, 0);
      add(new CylinderGeometry(0.024, 0.02, 0.12, 12), 0, 0.29, 0);
      add(new SphereGeometry(0.03, 12, 8), 0, 0.355, -0.006);
    } else {
      add(new CylinderGeometry(0.01, 0.01, 0.1, 8), 0, 0.05, 0);
      add(new CylinderGeometry(0.026, 0.026, 0.1, 12).rotateZ(Math.PI / 2), 0, 0.11, 0);
    }
    return { kind, pivot, z: foot[2] };
  });
  return (pose) => { for (const lever of hung) moveLever(lever, pose); };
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
export function repaint(pieces: Piece[], paint: Material, eye: Point, box: readonly [Point, Point], keep: readonly [Point, Point]): Piece[] {
  const [inside, screens] = [box, keep].map(([min, max]) => new Box3(new Vector3(...min), new Vector3(...max))) as [Box3, Box3];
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
