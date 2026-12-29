import {
  Box3, type BufferAttribute, BufferGeometry, CircleGeometry, Float32BufferAttribute, Group, type InterleavedBufferAttribute, Material, Matrix4,
  Mesh, MeshStandardMaterial, type Object3D, Uint32BufferAttribute, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Point } from '../sim/aircraft';
import { createFlame } from './flames';
import type { JetModel, JetPose } from './models';

/*
 * Boeing F/A-18E "Super Hornet" by KOG_THORNS, CC Attribution, via Sketchfab. See CREDITS.md.
 *
 * The file is used as downloaded. Everything we change happens here when it loads: real size, nose along -Z, wheels on the
 * physics contact points, moving parts put on hinges, and fixed parts merged so the jet takes few draw calls.
 */
export const SUPER_HORNET_FILE = 'models/fa18e.glb';

/** Metres per unit in the file, for a jet 18.31 m long. The file has the nose along -X and the right wing along -Z. */
const SCALE = 0.2005;
/** How far the struts are squeezed with the jet parked, m. The file shows the jet standing. */
const PARKED = 0.11;

/** How far the legs draw up into the body as they fold, m. */
const FOLD_LIFT = 0.13;

const LEGS = [
  { wheels: ['Meshpart192'], strut: ['Meshpart191', 'Meshpart193', 'Meshpart194', 'Meshpart195'], fold: 1.5, tuck: 0 },
  // The main legs fold back and draw in, to fit in the belly.
  { wheels: ['Meshpart189'], strut: ['Meshpart186', 'Meshpart187', 'Meshpart188', 'Meshpart190'], fold: -1.25, tuck: 0.6 },
  { wheels: ['Meshpart184'], strut: ['Meshpart181', 'Meshpart182', 'Meshpart183', 'Meshpart185'], fold: -1.25, tuck: -0.6 },
] as const;
/** A second copy of the right leg's lower arm, left over on the left leg. */
const STRAY = ['Meshpart182001'];

/** Hinged along the span unless it says otherwise. `edge` is the side the hinge is on: -1 front, 1 back, 0 the middle. */
const SURFACES = [
  { names: ['Meshpart172'], edge: -1, side: -1, kind: 'flap' },
  { names: ['Meshpart173'], edge: -1, side: 1, kind: 'flap' },
  { names: ['La1'], edge: -1, side: -1, kind: 'aileron' },
  { names: ['Meshpart175'], edge: -1, side: 1, kind: 'aileron' },
  { names: ['Meshpart156', 'Meshpart122'], edge: 1, side: -1, kind: 'slat' },
  { names: ['Meshpart164', 'Meshpart180'], edge: 1, side: 1, kind: 'slat' },
  { names: ['Meshpart126'], edge: 0, side: -1, kind: 'stabilator' },
  { names: ['Meshpart176'], edge: 0, side: 1, kind: 'stabilator' },
  { names: ['Meshpart174'], edge: -1, side: -1, kind: 'rudder' },
  { names: ['Meshpart125'], edge: -1, side: 1, kind: 'rudder' },
  { names: ['Meshpart179'], edge: -1, side: 0, kind: 'speed-brake' },
] as const;
type Kind = (typeof SURFACES)[number]['kind'];

/** Angle about the hinge, rad. Positive lowers the back edge, or swings a rudder's back edge right. */
const DEFLECTION: Record<Kind, (pose: JetPose, side: number) => number> = {
  flap: ({ flaps }) => flaps * 0.55,
  aileron: ({ flaps, roll }, side) => flaps * 0.35 - side * roll * 0.35,
  slat: ({ flaps }) => -flaps * 0.35,
  stabilator: ({ pitch, roll }, side) => -pitch * 0.3 - side * roll * 0.12,
  rudder: ({ yaw }) => yaw * 0.4,
  'speed-brake': ({ speedBrake }) => -speedBrake * 0.9,
};

/** Nozzle exits, [right, up, back] in the file's units. */
const NOZZLES: readonly Point[] = [[-2.37, 2.14, 33.4], [2.37, 2.12, 33.4]];

interface Piece {
  geometry: BufferGeometry;
  material: Material;
}

/** Turn the loaded file into a jet that moves. Throws if a part it needs is missing. */
export function rigSuperHornet(scene: Object3D, wheels: readonly Point[]): JetModel {
  const pieces = readPieces(scene, wheels);
  const take = (names: readonly string[]): Piece[] => names.flatMap((name) => {
    const found = pieces.get(name);
    if (!found) throw new Error(`The F/A-18E file has no part "${name}"`);
    pieces.delete(name);
    return found;
  });
  const root = new Group();
  take(STRAY);

  const legs = LEGS.map(({ wheels: wheelNames, strut, fold, tuck }, i) => {
    const wheelPieces = take(wheelNames);
    const strutPieces = take(strut);
    const box = boundsOf(wheelPieces);
    const strutBox = boundsOf(strutPieces);
    const axle = box.getCenter(new Vector3());
    const contact = wheels[i]!;
    const pivot = new Group();
    pivot.name = 'landing-gear';
    // Top of the leg: over the nose wheel, or where a main leg meets the body.
    const inner = Math.abs(strutBox.min.x) < Math.abs(strutBox.max.x) ? strutBox.min.x : strutBox.max.x;
    pivot.position.set(i === 0 ? axle.x : inner, strutBox.max.y, i === 0 ? axle.z : (strutBox.min.z + strutBox.max.z) / 2);
    const slide = new Group();
    const turning = new Group();
    turning.position.set(axle.x, axle.y, axle.z).sub(pivot.position);
    const wheel = new Group();
    addPieces(wheel, wheelPieces, axle);
    turning.add(wheel);
    addPieces(turning, strutPieces, axle);
    slide.add(turning);
    pivot.add(slide);
    root.add(pivot);
    return {
      pivot, slide, turning, wheel, fold, tuck, x: pivot.position.x, y: pivot.position.y,
      radius: (box.max.y - box.min.y) / 2,
      /** Raises the tyre from where the file has it to the contact point, before the strut is squeezed. */
      drop: contact[1] - box.min.y,
      // The two main legs are not quite level with each other in the file. The nose leg stays where it belongs.
      shift: i === 0 ? 0 : contact[2] - axle.z,
      z: axle.z,
    };
  });

  const surfaces = SURFACES.map(({ names, edge, side, kind }) => {
    const parts = take(names);
    const { point, axis } = hingeOf(parts, kind === 'rudder' ? 'y' : 'x', edge);
    const pivot = new Group();
    pivot.name = kind;
    pivot.position.copy(point);
    addPieces(pivot, parts, point);
    root.add(pivot);
    return { pivot, axis, side, move: DEFLECTION[kind] };
  });

  addPieces(root, [...pieces.values()].flat(), new Vector3());

  const frame = placement(wheels);
  const hot = new MeshStandardMaterial({ color: 0x15181a, roughness: 0.9, emissive: 0xff7a2e, emissiveIntensity: 0 });
  const flames = NOZZLES.map(([x, y, z]) => {
    const at = new Vector3(z, y, -x).applyMatrix4(frame);
    const flame = createFlame(0.24, 4.5);
    flame.root.position.copy(at);
    // A turbine face that glows, a little way up the pipe.
    const face = new Mesh(new CircleGeometry(0.3, 20), hot);
    face.position.copy(at).add(new Vector3(0, 0, -0.3));
    root.add(flame.root, face);
    return flame;
  });

  return {
    root,
    update(pose) {
      const { gear, compression, steer, rolled, afterburner, time } = pose;
      for (const { pivot, axis, side, move } of surfaces) pivot.quaternion.setFromAxisAngle(axis, move(pose, side));
      // The nose wheel stands ahead of its contact point, so carry the ground's slope on to it while it is down.
      const [nose, left, right] = compression;
      const noseGround = wheels[0]![1] + nose;
      const mainGround = (wheels[1]![1] + left + wheels[2]![1] + right) / 2;
      const mainZ = wheels[1]![2];
      const noseZ = wheels[0]![2];
      const beyond = (noseZ - legs[0]!.z) / (mainZ - noseZ);
      const carried = (noseGround - mainGround) * beyond * Math.min(1, nose / 0.02);
      legs.forEach((leg, i) => {
        const up = 1 - gear;
        leg.pivot.visible = gear > 0;
        leg.pivot.rotation.x = up * leg.fold;
        leg.pivot.position.x = leg.x + up * leg.tuck;
        leg.pivot.position.y = leg.y + up * FOLD_LIFT;
        // Fold from where the file has the leg, so it always meets the body.
        leg.slide.position.set(0, (leg.drop + compression[i]! + (i === 0 ? carried : 0)) * gear, leg.shift * gear);
        leg.turning.rotation.y = i === 0 ? -steer * gear : 0;
        leg.wheel.rotation.x = -(rolled / leg.radius) % (2 * Math.PI);
      });
      hot.emissiveIntensity = 0.08 + afterburner * 1.6;
      for (const flame of flames) flame.update(afterburner, time);
    },
  };
}

/** From the file's units to metres in the jet's frame, with the main wheels over their contact points. */
function placement(wheels: readonly Point[]): Matrix4 {
  const [, y, z] = wheels[1]!;
  // Main wheels in the file: 3.72 back from its origin, tyres 8.275 below it.
  return new Matrix4().makeTranslation(0, y + PARKED + 8.275 * SCALE, z - 3.72 * SCALE)
    .multiply(new Matrix4().makeRotationY(-Math.PI / 2)).multiply(new Matrix4().makeScale(SCALE, SCALE, SCALE));
}

/** Every mesh by the name of its part, in metres in the jet's frame. */
function readPieces(scene: Object3D, wheels: readonly Point[]): Map<string, Piece[]> {
  const frame = placement(wheels);
  const pieces = new Map<string, Piece[]>();
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const name = object.parent?.name ?? '';
    const material = object.material as Material;
    // Several paints leave out how metallic they are, which the format reads as solid metal. Paint is not.
    if (material instanceof MeshStandardMaterial) material.metalness = 0;
    const geometry = plain(object.geometry as BufferGeometry).applyMatrix4(new Matrix4().multiplyMatrices(frame, object.matrixWorld));
    const list = pieces.get(name) ?? [];
    list.push({ geometry, material });
    pieces.set(name, list);
  });
  return pieces;
}

/** Only what every piece has, in one layout, so that pieces can be merged. */
function plain(source: BufferGeometry): BufferGeometry {
  const result = new BufferGeometry();
  const count = source.getAttribute('position').count;
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
    const from = source.getAttribute(name) as BufferAttribute | InterleavedBufferAttribute | undefined;
    const values = new Float32Array(count * size);
    if (from) for (let i = 0; i < count; i++) for (let c = 0; c < size; c++) values[i * size + c] = from.getComponent(i, c);
    result.setAttribute(name, new Float32BufferAttribute(values, size));
  }
  const index = source.getIndex();
  result.setIndex(new Uint32BufferAttribute(index ? Uint32Array.from(index.array) : Uint32Array.from({ length: count }, (_, i) => i), 1));
  return result;
}

/** Add pieces to a group whose origin is at `origin`, as one mesh for each material. */
function addPieces(group: Group, pieces: readonly Piece[], origin: Vector3): void {
  const byMaterial = new Map<Material, BufferGeometry[]>();
  for (const { geometry, material } of pieces) byMaterial.set(material, [...(byMaterial.get(material) ?? []), geometry]);
  for (const [material, geometries] of byMaterial) {
    group.add(new Mesh(mergeGeometries(geometries).translate(-origin.x, -origin.y, -origin.z), material));
  }
}

function boundsOf(pieces: readonly Piece[]): Box3 {
  const box = new Box3();
  for (const { geometry } of pieces) {
    geometry.computeBoundingBox();
    box.union(geometry.boundingBox!);
  }
  return box;
}

/** Find a surface's hinge line from its two ends. */
function hingeOf(pieces: readonly Piece[], along: 'x' | 'y', edge: -1 | 0 | 1): { point: Vector3; axis: Vector3 } {
  const box = boundsOf(pieces);
  const band = (box.max[along] - box.min[along]) * 0.1;
  const points = pieces.flatMap(({ geometry }) => {
    const position = geometry.getAttribute('position');
    return Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i));
  });
  const end = (inBand: (p: Vector3) => boolean): Vector3 => {
    const near = points.filter(inBand);
    if (edge === 0) return new Box3().setFromPoints(near).getCenter(new Vector3());
    return near.reduce((best, p) => (p.z * edge > best.z * edge ? p : best)).clone();
  };
  const low = end((p) => p[along] < box.min[along] + band);
  const high = end((p) => p[along] > box.max[along] - band);
  if (edge === 0) {
    // A one-piece tailplane turns on a shaft straight out from the body.
    return { point: Math.abs(low.x) < Math.abs(high.x) ? low : high, axis: new Vector3(1, 0, 0) };
  }
  return { point: low, axis: high.sub(low).normalize() };
}
