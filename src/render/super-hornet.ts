import {
  Box3, BufferGeometry, CircleGeometry, CylinderGeometry, Float32BufferAttribute, Group, type Material, Matrix4, Mesh, MeshStandardMaterial, type Object3D, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Point } from '../sim/aircraft';
import { glassOf } from './cockpits';
import { HORNET_CREW, seatCrew } from './crew';
import { createFlame } from './flames';
import { buildHornetCockpit } from './hornet-cockpit';
import type { JetModel, JetPose } from './models';
import { HORNET_PANEL } from './panels';
import { addPieces, addPiecesSlowly, boundsOf, clip, hingeOf, Kit, looseParts, type Piece, plain, roundHinge, split } from './parts';
import { ease, gearStages, type Moving, movingOf } from './surfaces';
import { each, type Steps } from './steps';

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


const LEGS = [
  { wheels: ['Meshpart192'], strut: ['Meshpart191', 'Meshpart193', 'Meshpart194', 'Meshpart195'], fold: 1.59, tuck: 0, lift: 0.48 },
  // The main legs fold back and draw in, to fit in the belly.
  { wheels: ['Meshpart189'], strut: ['Meshpart186', 'Meshpart187', 'Meshpart188', 'Meshpart190'], fold: -1.32, tuck: 0.6, lift: 0.19 },
  { wheels: ['Meshpart184'], strut: ['Meshpart181', 'Meshpart182', 'Meshpart183', 'Meshpart185'], fold: -1.32, tuck: -0.6, lift: 0.19 },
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

/**
 * Angle about the hinge, rad. Positive lowers the back edge, or swings a rudder's back edge right.
 * This jet has no brake panel. To slow down it raises the two spoilers on its wing roots and its ailerons, lowers its flaps and spreads its rudders.
 * For take-off and landing the ailerons droop as far as the flaps, one straight edge, and the rudders toe in.
 */
const DEFLECTION: Record<Kind, (pose: JetPose, side: number, moving: Moving) => number> = {
  flap: ({ flaps, speedBrake }, _, { lead }) => Math.max(flaps * 0.52, lead * 0.16, speedBrake * 0.3),
  aileron: ({ flaps, speedBrake }, side, { roll }) => flaps * 0.52 - speedBrake * 0.35 * (1 - flaps) - side * roll * 0.35,
  slat: ({ flaps }, _, { lead }) => -Math.max(flaps * 0.35, lead * 0.42),
  stabilator: (_, side, { pitch, roll }) => -pitch * 0.3 - side * roll * 0.12,
  rudder: ({ flaps, speedBrake }, side, { yaw }) => yaw * 0.4 - side * flaps * 0.18 * (1 - speedBrake) + side * speedBrake * 0.4,
  'speed-brake': ({ speedBrake }) => -speedBrake * 0.9,
};

/** The file has the main gear's doors as one shut panel, `skin`, with a finished bay behind it. Each side is cut along `middle`: the inner door hangs from the keel, the outer one from the engine's side. */
const MAIN_DOORS = { skin: 'fi18', middle: 0.67, open: 1.5 } as const;
/**
 * The nose gear's bay stands open in the file. Its doors are ours: the belly's outline there, [right, up], and where the doors lie along the jet, with half their width.
 * What the brace behind the leg does not need stays shut. `beside` is where the paint is taken from, out from the bay's edge.
 */
const NOSE_BAY = {
  belly: [[0, -1.042], [0.1, -1.033], [0.195, -1.002]] as readonly (readonly [number, number])[],
  doors: [{ from: -7.36, to: -6.64, half: 0.193 }, { from: -6.625, to: -5.38, half: 0.193 }, { from: -5.36, to: -4.09, half: 0.104 }],
  cover: { from: -4.08, to: -2.85, half: 0.18 }, open: 1.5, beside: 0.245,
} as const;
/** Of the front doors the file has only the right one's side, in the same part as an aerial that has to stand on the body, `ahead` of the doors. */
const NOSE_SKIN = { part: 'Meshpart132', sliver: 'Meshpart178', ahead: -0.76 } as const;
/** Everything that goes up with the canopy, and its hinge behind the seat. */
const CANOPY = { names: ['Meshpart136', 'Meshpart137', 'Meshpart138', 'Main4'], hinge: [0, 0.26, -4.02] as Point, open: 0.75 };

/** The pilot's eye, m, and the box that the file's own cockpit and canopy lie in. */
const EYE: Point = [0, 0.7, -5.65];
/** The mouth of the gun's barrel, well inside the opening on top of the nose. */
const BARREL: Point = [0, -0.14, -9.175];
const FILE_COCKPIT = new Box3(new Vector3(-0.5, -0.3, -7.6), new Vector3(0.5, 1, -3.9));
const FILE_BOW = new Box3(new Vector3(-0.5, 0.3, -6.6), new Vector3(0.5, 1, -6.1));

/** Nozzle exits, [right, up, back] in the file's units. */
const NOZZLES: readonly Point[] = [[-2.37, 2.14, 33.4], [2.37, 2.12, 33.4]];

/** Turn the loaded file into a jet that moves. Throws if a part it needs is missing. */
export function* rigSuperHornet(scene: Object3D, wheels: readonly Point[]): Steps<JetModel> {
  const pieces = yield* readPieces(scene, wheels);
  const take = (names: readonly string[]): Piece[] => names.flatMap((name) => {
    const found = pieces.get(name);
    if (!found) throw new Error(`The F/A-18E file has no part "${name}"`);
    pieces.delete(name);
    return found;
  });
  const root = new Group();
  take(STRAY);

  // The doors. `turn` is how far each one opens, rad.
  const doors: { pivot: Group; turn: number }[] = [];
  const closed: Piece[] = [];
  const hang = (piece: Piece, at: Vector3, turn: number): void => {
    const pivot = new Group();
    pivot.name = 'gear-door';
    pivot.position.copy(at);
    addPieces(pivot, [piece], at);
    root.add(pivot);
    doors.push({ pivot, turn });
    closed.push(piece);
  };
  for (const { geometry, material } of take([MAIN_DOORS.skin])) for (const side of [-1, 1]) {
    const across = new Vector3(side, 0, 0);
    const [outer, inner] = clip(clip(geometry, across, 0)[0], across, MAIN_DOORS.middle);
    for (const [half, way] of [[inner, -1], [outer, 1]] as const) hang({ geometry: half, material }, edgeOf(half, side * way), side * way * MAIN_DOORS.open);
  }
  yield;
  const shell = pieces.get('Meshpart152')![0]!;
  const [aerial, skins] = take([NOSE_SKIN.part]).flatMap(({ geometry }) => {
    const loose = looseParts(geometry);
    return split(geometry, (_, i) => loose[i]!.max.x < 0.05);
  }) as [BufferGeometry, BufferGeometry];
  take([NOSE_SKIN.sliver]);
  yield;
  const paint = paintOf([shell.geometry, skins]);
  yield;
  for (const door of NOSE_BAY.doors) for (const side of [-1, 1]) {
    yield;
    // The front ones reach up the sides: the skin there belongs to them.
    const front = door === NOSE_BAY.doors[0];
    const panels = [bellyPanel(side, door, paint), ...(front ? [side > 0 ? skins : mirrored(skins)] : [])];
    const geometry = front ? mergeGeometries(panels) : panels[0]!;
    hang({ geometry, material: shell.material }, front ? edgeOf(geometry, side) : new Vector3(side * door.half, bellyAt(door.half), 0), side * NOSE_BAY.open);
  }
  pieces.set('nose-skin', [
    aerial.translate(0, 0, NOSE_SKIN.ahead), bellyPanel(-1, NOSE_BAY.cover, paint), bellyPanel(1, NOSE_BAY.cover, paint),
  ].map((geometry) => ({ geometry, material: shell.material })));

  // Shut, all of them are drawn as one: a jet flies most of the time like that.
  const shutDoors = new Group();
  shutDoors.name = 'shut-doors';
  yield* addPiecesSlowly(shutDoors, closed, new Vector3());
  root.add(shutDoors);

  const legs = yield* each(LEGS, ({ wheels: wheelNames, strut, fold, tuck, lift }, i) => {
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
      pivot, slide, turning, wheel, fold, tuck, lift, x: pivot.position.x, y: pivot.position.y,
      radius: (box.max.y - box.min.y) / 2,
      /** Raises the tyre from where the file has it to the contact point, before the strut is squeezed. */
      drop: contact[1] - box.min.y,
      // The two main legs are not quite level with each other in the file. The nose leg stays where it belongs.
      shift: i === 0 ? 0 : contact[2] - axle.z,
      z: axle.z,
    };
  });

  const surfaces = yield* each(SURFACES, ({ names, edge, side, kind }) => {
    const parts = take(names);
    const { point, axis } = kind === 'slat' ? roundHinge(parts, 1, 0.16) : kind === 'flap' || kind === 'aileron' ? roundHinge(parts, -1, 0.04) : hingeOf(parts, kind === 'rudder' ? 'y' : 'x', edge);
    const pivot = new Group();
    pivot.name = kind;
    pivot.position.copy(point);
    if (kind === 'slat' || kind === 'flap' || kind === 'aileron') for (const { geometry } of parts) paintTongue(geometry);
    addPieces(pivot, parts, point);
    root.add(pivot);
    return { pivot, axis, side, move: DEFLECTION[kind] };
  });

  const canopy = new Group();
  canopy.name = 'canopy';
  canopy.position.set(...CANOPY.hinge);
  addPieces(canopy, take(CANOPY.names), canopy.position);

  // The file's own cockpit is only good enough from outside, so another takes its place from the seat.
  const hull: Piece[] = [];
  const old: Piece[] = [];
  for (const piece of [...pieces.values()].flat()) {
    yield;
    if (FILE_COCKPIT.containsBox(boundsOf([piece]))) old.push(piece);
    else {
      // The bow of the windscreen is part of the skin.
      const [bow, skin] = split(piece.geometry, (triangle) => FILE_BOW.containsBox(triangle));
      hull.push({ geometry: skin, material: piece.material });
      if (bow.getAttribute('position').count) old.push({ geometry: bow, material: piece.material });
    }
  }
  yield* addPiecesSlowly(root, hull, new Vector3());
  const shown = new Group();
  shown.name = 'file-cockpit';
  addPieces(shown, old, new Vector3());
  shown.add(canopy);
  root.add(shown);
  const eye = new Vector3(...EYE);
  yield;
  const { inside, move: moveLevers } = yield* buildHornetCockpit(eye);
  inside.visible = false;
  root.add(inside);
  const seat = new Group();
  seat.position.copy(eye);
  root.add(seat);
  const { crew, move: moveCrew } = yield* seatCrew(root, seat, HORNET_CREW);

  // One plain barrel in the opening on the nose, which the file leaves empty. It never sticks out, and only the sound turns.
  const barrel = new Kit();
  barrel.add(new CylinderGeometry(0.021, 0.021, 0.06, 20).rotateX(Math.PI / 2).translate(0, 0, 0.03), 0x34393c);
  barrel.add(new CylinderGeometry(0.013, 0.013, 0.001, 20).rotateX(Math.PI / 2).translate(0, 0, -0.0004), 0x050606);
  const gun = barrel.mesh();
  gun.name = 'gun-barrel';
  gun.position.set(...BARREL);
  root.add(gun);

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
    cockpit: { eye, view: root, glass: [...glassOf(root), shown], crew, moveCrew, inside, panel: HORNET_PANEL },
    update(pose) {
      moveLevers(pose);
      moveCrew(pose);
      const { gear, compression, steer, rolled, afterburner, time } = pose;
      const moving = movingOf(pose);
      for (const { pivot, axis, side, move } of surfaces) pivot.quaternion.setFromAxisAngle(axis, move(pose, side, moving));
      canopy.rotation.x = CANOPY.open * ease(moving.canopy);
      const { up, shut } = gearStages(gear);
      const down = 1 - up;
      shutDoors.visible = shut === 1;
      for (const { pivot, turn } of doors) {
        pivot.visible = shut < 1;
        pivot.rotation.z = turn * (1 - shut);
      }
      // The nose wheel stands ahead of its contact point, so carry the ground's slope on to it while it is down.
      const [nose, left, right] = compression;
      const noseGround = wheels[0]![1] + nose;
      const mainGround = (wheels[1]![1] + left + wheels[2]![1] + right) / 2;
      const mainZ = wheels[1]![2];
      const noseZ = wheels[0]![2];
      const beyond = (noseZ - legs[0]!.z) / (mainZ - noseZ);
      const carried = (noseGround - mainGround) * beyond * Math.min(1, nose / 0.02);
      legs.forEach((leg, i) => {
        leg.pivot.visible = gear > 0;
        leg.pivot.rotation.x = up * leg.fold;
        leg.pivot.position.x = leg.x + up * leg.tuck;
        leg.pivot.position.y = leg.y + up * leg.lift;
        // Fold from where the file has the leg, so it always meets the body.
        leg.slide.position.set(0, (leg.drop + compression[i]! + (i === 0 ? carried : 0)) * down, leg.shift * down);
        leg.turning.rotation.y = i === 0 ? -steer * down : 0;
        leg.wheel.rotation.x = -(rolled / leg.radius) % (2 * Math.PI);
      });
      hot.emissiveIntensity = 0.08 + afterburner * 1.6;
      for (const flame of flames) flame.update(afterburner, time);
    },
  };
}

/**
 * Each flap and slat has a round tongue that reaches into the wing, so that no gap opens. The file paints it black, the lowest strip of its picture,
 * which looked like a slit right through the wing. It gets the paint of the panel's largest piece of upper skin.
 */
function paintTongue(panel: BufferGeometry): void {
  const BLACK = 0.03;
  const [position, uv, index] = [panel.getAttribute('position'), panel.getAttribute('uv'), panel.getIndex()!];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const dark: number[] = [];
  let [best, paint]: [number, [number, number]] = [0, [0, 0]];
  for (let i = 0; i < index.count; i += 3) {
    const at = [0, 1, 2].map((k) => index.getX(i + k)) as [number, number, number];
    const middle = [0, 1].map((k) => at.reduce((sum, n) => sum + uv.getComponent(n, k) / 3, 0)) as [number, number];
    if (middle[1] < BLACK) {
      dark.push(...at);
      continue;
    }
    [a, b, c].forEach((p, k) => p.fromBufferAttribute(position, at[k]!));
    const size = b.sub(a).cross(c.sub(a)).y;
    if (size > best) [best, paint] = [size, middle];
  }
  for (const n of dark) uv.setXY(n, ...paint);
}

/** Middle of the edge on the right (`way` 1) or the left of a panel, m. */
function edgeOf(panel: BufferGeometry, way: number): Vector3 {
  const position = panel.getAttribute('position');
  const points = Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i));
  const far = Math.max(...points.map((p) => p.x * way));
  return new Box3().setFromPoints(points.filter((p) => p.x * way > far - 0.02)).getCenter(new Vector3());
}

/** Height of the belly over the nose gear, m, for a distance from the middle. */
function bellyAt(x: number): number {
  const line = NOSE_BAY.belly;
  const i = Math.max(1, line.findIndex(([at]) => at >= x));
  const [[x0, y0], [x1, y1]] = [line[i - 1]!, line[i]!];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}

type Paint = (x: number, z: number) => [number, number];
/** Where in the body's picture the paint of a place on its underside is. */
function paintOf(skins: readonly BufferGeometry[]): Paint {
  // Only the triangles round the nose gear can count: the whole skin has thousands more.
  const reach = [...NOSE_BAY.doors, NOSE_BAY.cover];
  const [front, back, wide] = [Math.min(...reach.map((d) => d.from)) - 0.1, Math.max(...reach.map((d) => d.to)) + 0.1, NOSE_BAY.beside + Math.max(...reach.map((d) => d.half)) + 0.1];
  const near = skins.map((skin) => {
    const [position, index] = [skin.getAttribute('position'), skin.getIndex()!];
    const found: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const [az, bz, cz, ax, bx, cx] = [position.getZ(a), position.getZ(b), position.getZ(c), position.getX(a), position.getX(b), position.getX(c)];
      if (Math.max(az, bz, cz) > front && Math.min(az, bz, cz) < back && Math.max(ax, bx, cx) > -0.1 && Math.min(ax, bx, cx) < wide) found.push(i);
    }
    return found;
  });
  const at = (x: number, z: number): [number, number] | null => {
    let [low, found]: [number, [number, number] | null] = [Infinity, null];
    for (const [n, skin] of skins.entries()) {
      const [position, uv, index] = [skin.getAttribute('position'), skin.getAttribute('uv'), skin.getIndex()!];
      for (const i of near[n]!) {
        const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        const [ax, az] = [position.getX(a), position.getZ(a)];
        const [bx, bz, cx, cz] = [position.getX(b) - ax, position.getZ(b) - az, position.getX(c) - ax, position.getZ(c) - az];
        const all = bx * cz - cx * bz;
        if (Math.abs(all) < 1e-7) continue;
        const [s, t] = [((x - ax) * cz - cx * (z - az)) / all, (bx * (z - az) - (x - ax) * bz) / all];
        if (s < -1e-4 || t < -1e-4 || s + t > 1.0002) continue;
        const y = position.getY(a) * (1 - s - t) + position.getY(b) * s + position.getY(c) * t;
        if (y < low) [low, found] = [y, [uv.getX(a) * (1 - s - t) + uv.getX(b) * s + uv.getX(c) * t, uv.getY(a) * (1 - s - t) + uv.getY(b) * s + uv.getY(c) * t]];
      }
    }
    return found;
  };
  // Both sides of the jet ask for the same places. Two pieces of skin meet in a hair's gap here and there.
  const known = new Map<string, [number, number]>();
  return (x, z) => {
    const place = `${x.toFixed(4)},${z.toFixed(4)}`;
    const found = known.get(place) ?? at(x, z) ?? at(x, z + 0.03) ?? at(x, z - 0.03) ?? at(x + 0.03, z);
    if (!found) throw new Error(`The F/A-18E file has no skin beside its nose gear at ${x}, ${z}`);
    known.set(place, found);
    return found;
  };
}

/** One half of the belly between two places along the jet, in the paint of the right side next to it. */
function bellyPanel(side: number, { from, to, half }: { from: number; to: number; half: number }, paint: Paint): BufferGeometry {
  const [ACROSS, LONG] = [4, 6];
  const [place, uv, index]: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i <= LONG; i++) for (let k = 0; k <= ACROSS; k++) {
    const [x, z] = [0.003 + ((half - 0.003) * k) / ACROSS, from + ((to - from) * i) / LONG];
    place.push(side * x, bellyAt(x), z);
    uv.push(...paint(NOSE_BAY.beside + half - x, z));
    if (i === LONG || k === ACROSS) continue;
    const a = i * (ACROSS + 1) + k;
    const b = a + ACROSS + 1;
    index.push(...(side > 0 ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1]));
  }
  const panel = new BufferGeometry();
  panel.setAttribute('position', new Float32BufferAttribute(place, 3));
  panel.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  panel.setIndex(index);
  panel.computeVertexNormals();
  return plain(panel);
}

/** The same shape on the other side of the jet. */
function mirrored(source: BufferGeometry): BufferGeometry {
  const twin = plain(source).scale(-1, 1, 1);
  const index = twin.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const [a, b] = [index.getX(i), index.getX(i + 1)];
    index.setX(i, b).setX(i + 1, a);
  }
  return twin;
}

/** From the file's units to metres in the jet's frame, with the main wheels over their contact points. */
function placement(wheels: readonly Point[]): Matrix4 {
  const [, y, z] = wheels[1]!;
  // Main wheels in the file: 3.72 back from its origin, tyres 8.275 below it.
  return new Matrix4().makeTranslation(0, y + PARKED + 8.275 * SCALE, z - 3.72 * SCALE)
    .multiply(new Matrix4().makeRotationY(-Math.PI / 2)).multiply(new Matrix4().makeScale(SCALE, SCALE, SCALE));
}

/** Every mesh by the name of its part, in metres in the jet's frame. */
function* readPieces(scene: Object3D, wheels: readonly Point[]): Steps<Map<string, Piece[]>> {
  const frame = placement(wheels);
  const pieces = new Map<string, Piece[]>();
  scene.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  scene.traverse((object) => { if (object instanceof Mesh) meshes.push(object); });
  for (const object of meshes) {
    const name = object.parent?.name ?? '';
    const material = object.material as Material;
    // Several paints leave out how metallic they are, which the format reads as solid metal. Paint is not.
    if (material instanceof MeshStandardMaterial) material.metalness = 0;
    const geometry = plain(object.geometry as BufferGeometry).applyMatrix4(new Matrix4().multiplyMatrices(frame, object.matrixWorld));
    const list = pieces.get(name) ?? [];
    list.push({ geometry, material });
    pieces.set(name, list);
    yield;
  }
  return pieces;
}
