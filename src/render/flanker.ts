import {
  Box3, BufferGeometry, CircleGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, type Material, Mesh, MeshStandardMaterial, type Object3D, Vector3,
} from 'three';
import type { Point } from '../sim/aircraft';
import { addQuadrants, glassOf, hangLevers } from './cockpits';
import { buildFlankerCockpit } from './flanker-cockpit';
import { createFlame } from './flames';
import { FLANKER_CREW, seatCrew } from './crew';
import { addHands } from './hands';
import type { JetModel, JetPose } from './models';
import { FLANKER_PANEL } from './panels';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addPieces, addPiecesSlowly, frameRound, hingeOf, looseParts, type Piece, plain, slitCover, split } from './parts';
import { ease, gearStages, type Moving, movingOf } from './surfaces';
import { each, eachOf, type Steps } from './steps';

/*
 * Su-30 for the Su-30MKI, combined by the user from models by Immersive3D and HappyMexicano7, both CC BY 4.0. See CREDITS.md.
 *
 * The file is already in metres with the nose along -Z, and its moving parts have their origins on their hinges.
 * The nose gear's door is cut free here, the main gear's are made new, and the engine nozzles are replaced.
 */
export const FLANKER_FILE = 'models/su30_animated.glb';

/** Tyre bottoms and main axles in the file. */
const TYRES = -2.36;
const MAIN_AXLE = 3.23;
/** How far the struts are squeezed with the jet parked, m. The file shows the jet standing. */
const PARKED = 0.11;

/** Fold is about the span; twist lays the main wheels flat as they fold forward. */
const LEGS = [
  { name: 'Gear_Nose', side: 0, fold: 1.56, twist: 0 },
  { name: 'Gear_L', side: -1, fold: 1.48, twist: -1.5 },
  { name: 'Gear_R', side: 1, fold: 1.48, twist: 1.5 },
] as const;

const both = (name: string): { name: string; side: number }[] => [{ name: `${name}_L`, side: -1 }, { name: `${name}_R`, side: 1 }];

/** Angle about the hinge, rad. Positive lowers the back edge, or swings a rudder's back edge right. */
const SURFACES: readonly { parts: { name: string; side: number }[]; axis: 'x' | 'y'; move: (pose: JetPose, side: number, moving: Moving) => number }[] = [
  { parts: both('Elevator'), axis: 'x', move: (_, side, { pitch, roll }) => -pitch * 0.3 - side * roll * 0.12 },
  { parts: both('Canard'), axis: 'x', move: (_, __, { pitch }) => pitch * 0.25 },
  { parts: both('Rudder'), axis: 'y', move: (_, __, { yaw }) => yaw * 0.35 },
  { parts: [{ name: 'AirBrake', side: 0 }], axis: 'x', move: ({ speedBrake }) => -speedBrake * 0.95 },
];

/**
 * The Su-27 family has no separate flaps and ailerons: one flaperon on each wing is both. The file cuts it in two, and hangs the wing's fixed end, which
 * holds a pylon, on the outer one. It turns about its own slanted front edge, given here on the right side, and ends at `end`.
 * `flaps` and `roll` are how far it goes, rad; positive lowers the back edge.
 */
const FLAPERON = { hinge: [[2.24, 0.11, 4.925], [5.26, 0.13, 5.692]] as [Point, Point], end: 5.28, flaps: 0.33, roll: 0.3 } as const;

/** The front edge of each wing: two panels that the file has loose on the body, by the box they lie in on the right side. How far they go down for the flaps and for a turn, rad. */
const LEADING: { panels: readonly [Point, Point][]; flaps: number; lead: number } = {
  panels: [[[1.9, -0.1, -0.35], [5.25, 0.3, 3.1]], [[4.9, 0, 2.75], [6.7, 0.2, 4.45]]], flaps: 0.3, lead: 0.45,
};

/**
 * The canopy over both seats is one piece, hinged behind the rear one. The arches in it are cut from the body: all that lies between `from` and `to` along the jet, and above `over`.
 * The windscreen, whose glass ends before `glass`, stays.
 */
const CANOPY = { hinge: [0, 1.12, -2.4] as Point, open: 0.42, glass: -5.7, from: -4.57, to: -2.68, over: 0.98, wide: 0.6, rim: 0.03 } as const;

/** Halves of small fittings that the file leaves on the body, by the box they lie in on the right side. */
const STRAYS: Record<string, [Point, Point]> = {
  Rudder: [[1.9, 2.3, 7.3], [2.35, 2.8, 8.4]],
  Elevator: [[3.6, -0.6, 9.2], [4.6, -0.3, 10.1]],
};

/**
 * The nose gear's door, cut from the body by the box it hangs in. `hinge` is the front and back of the hinge line. Only what reaches down past
 * `below` is door: its top edge lies against the body.
 */
const NOSE_DOOR = { box: box([0.2, -1.2, -5.25], [0.47, -0.36, -2.4]), below: -0.56, hinge: [[0.298, -0.546, -5.202], [0.372, -0.37, -2.535]] as [Point, Point], shut: -1.55 };

/** The file hangs two shells of different sizes, one behind the other, over each main wheel's bay. Shut, they left it half open. They go, down to the wing's skin. */
const OLD_DOORS: readonly [Point, Point][] = [[[2.15, -1, 0.42], [2.76, 0, 1.92]], [[1.98, -0.9, 1.86], [2.6, 0, 4.5]]];
const WING_SKIN = -0.15;
/**
 * One door for each main wheel instead, our own: a smooth shell from the engine's side, under the wheel, up to the wing. Its outline shut, from front to back:
 * z, where it meets the engine (`inner`) and the wing (`outer`), how low it hangs, and how square its corner is. The front runs into the body's own
 * swelling there, and the back into the block behind the bay. The rounded front, up to `DOOR.from`, is fixed; from there on it is door.
 */
const BAY: readonly { z: number; inner: number; outer: number; low: number; square: number }[] = [
  { z: 0.44, inner: 1.47, outer: 1.93, low: -0.38, square: 2 },
  { z: 0.75, inner: 1.46, outer: 2.1, low: -0.43, square: 2.3 },
  { z: 1.05, inner: 1.46, outer: 2.24, low: -0.47, square: 2.7 },
  { z: 1.4, inner: 1.47, outer: 2.36, low: -0.49, square: 3 },
  { z: 1.8, inner: 1.48, outer: 2.4, low: -0.5, square: 3.2 },
  { z: 2.6, inner: 1.53, outer: 2.34, low: -0.5, square: 3.6 },
  { z: 3.5, inner: 1.61, outer: 2.25, low: -0.49, square: 4.5 },
  { z: 4.45, inner: 1.67, outer: 2.18, low: -0.48, square: 6 },
];
/** Its edge at the wing, just inside the skin, its thickness, and how far it swings down, rad. */
const DOOR = { from: 0.98, top: -0.035, thick: 0.03, open: 1.35, hinge: [[2.415, -0.035, 1.8], [2.18, -0.035, 4.45]] as [Point, Point] } as const;

/**
 * The ram that pushes the speed brake up, which the file does not have. Modelled after photographs of the real one: a sleeve that leans
 * forward out of the bay, and a bright piston. `foot` is where it stands in the bay, `tip` where it holds the panel, from the panel's hinge.
 */
const RAM = { foot: [0, 0.1, 1.3], tip: [0, -0.09, 0.56], sleeve: 1.45, thick: 0.06, thin: 0.036 } as const;

/** Braces of the nose leg that the file leaves on the body. They fold with the leg. */
const NOSE_BRACES = box([-0.32, -1.15, -2.95], [0.29, -0.1, -1.5]);

/** Of those, the rod behind the leg, which slides in a tube on the body. The leg pulls it out as it folds forward. */
const STRUT = {
  rod: box([-0.05, -1.01, -2.6], [0.02, -0.5, -1.5]), rodLength: 1.12,
  tube: box([-0.1, -0.98, -2.47], [0.07, -0.45, -1.37]), tubeLength: 1.1,
  /** Where it hangs from the body, where it holds the leg, and how far it rises into the belly once the wheel is in, rad. */
  foot: [-0.016, -0.515, -1.384], hold: [-0.016, -0.983, -2.569], rise: 0.16,
} as const;
/** A bracket on the nose door that would stick out through it once it is shut. */
const DOOR_BRACKET = box([0.2, -0.72, -3.93], [0.38, -0.56, -3.87]);

/** The front pilot's eye, and the front stick. */
const EYE: Point = [-0.02, 1.04, -5.08];
const STICK = { kind: 'stick', box: [[-0.11, 0.05, -5.44], [0.04, 0.73, -5.32]], foot: [-0.02, 0.07, -5.36] } as const;

/** The front cockpit in the file, about as far back as the seat. */
const FILE_COCKPIT = box([-0.49, -0.1, -6.28], [0.45, 2, -4.46]);

/** Plate and hood of the head-up display. */
const HUD_PLATE = box([-0.13, 0.79, -5.9], [0.1, 1.06, -5.64]);

/** Engine pipe ends in the file, and the nozzles fitted there. */
const NOZZLES: readonly Point[] = [[-1.095, -0.395, 8.6], [1.065, -0.395, 8.6]];
/** The nozzles of the Su-30MKI swivel up to 15 degrees, each in a plane of its own that leans outwards by 32: both up or down for pitch, one up and one down for roll and yaw. */
const SWIVEL = { most: 0.26, lean: 0.56 } as const;
const NOZZLE = { base: 0.57, shut: 0.4, open: 0.53, length: 0.95 };

/** Turn the loaded file into a jet that moves. Throws if a part it needs is missing. */
export function* rigFlanker(scene: Object3D, wheels: readonly Point[]): Steps<JetModel> {
  const pieces = readPieces(scene);
  const take = (name: string): Piece & { origin: Vector3 } => {
    const found = pieces.get(name);
    if (!found) throw new Error(`The Su-30 file has no part "${name}"`);
    pieces.delete(name);
    return found;
  };
  yield;
  const root = new Group();
  const frame = new Group();
  frame.position.set(0, wheels[1]![1] + PARKED - TYRES, wheels[1]![2] - MAIN_AXLE);
  root.add(frame);
  const fixed: Piece[] = [];

  const legs = yield* each(LEGS, ({ name, side, fold, twist }) => {
    const { geometry, material, origin } = take(name);
    // Pylons and pipes on the engine side came along with the main legs, but belong to the body.
    let parts = looseParts(geometry);
    const [stray, leg] = split(geometry, (_, i) => side !== 0 && (parts[i]!.min.x + parts[i]!.max.x) / 2 * -side > 0.08);
    fixed.push({ geometry: stray.translate(origin.x, origin.y, origin.z), material });
    parts = looseParts(leg);
    const isTyre = (b: Box3): boolean => b.max.y - b.min.y > 0.55 && b.min.y < -2.1;
    const [tyre, strut] = split(leg, (_, i) => isTyre(parts[i]!));
    tyre.computeBoundingBox();
    const axle = tyre.boundingBox!.getCenter(new Vector3());
    const pivot = new Group();
    pivot.name = 'landing-gear';
    pivot.position.copy(origin);
    const slide = new Group();
    const wheel = new Group();
    wheel.position.copy(axle);
    addPieces(wheel, [{ geometry: tyre, material }], axle);
    addPieces(slide, [{ geometry: strut, material }], new Vector3());
    slide.add(wheel);
    pivot.add(slide);
    frame.add(pivot);
    return { pivot, slide, wheel, fold, twist, radius: (tyre.boundingBox!.max.y - tyre.boundingBox!.min.y) / 2 };
  });

  const body = take('Body');
  const loose = looseParts(body.geometry);
  yield;
  const [braces, shell] = split(body.geometry, (_, i) => NOSE_BRACES.containsBox(loose[i]!));
  body.geometry = shell;
  yield;
  const strut = createStrut(legs[0]!.pivot);
  const bits = looseParts(braces);
  const [rod, arms] = split(braces, (_, i) => STRUT.rod.containsBox(bits[i]!));
  const [tube, hull] = split(body.geometry, (triangle) => STRUT.tube.containsBox(triangle));
  yield;
  [, body.geometry] = split(hull, (triangle) => DOOR_BRACKET.containsBox(triangle));
  strut.add(tube, rod, body.material);
  frame.add(strut.root);
  addPieces(legs[0]!.pivot, [{ geometry: arms, material: body.material }], legs[0]!.pivot.position);
  yield;
  const [noseDoor, others] = split(body.geometry, (triangle) => NOSE_DOOR.box.containsBox(triangle) && triangle.min.y < NOSE_DOOR.below);
  yield;
  [, body.geometry] = split(others, (triangle) => triangle.min.y < WING_SKIN && [-1, 1].some((side) => OLD_DOORS.some((old) => sided(side, ...old).containsBox(triangle))));
  /** `shut` is how far it turns from the way its shape is given to closed, `open` to open. */
  const hang = (door: BufferGeometry, hinge: readonly Point[], shut: number, open: number) => {
    const [front, back] = hinge.map((p) => new Vector3(...p)) as [Vector3, Vector3];
    const pivot = new Group();
    pivot.name = 'gear-door';
    pivot.position.copy(front);
    addPieces(pivot, [{ geometry: door, material: body.material }], front);
    frame.add(pivot);
    return { pivot, axis: back.clone().sub(front).normalize(), shut, open };
  };
  for (const side of [-1, 1]) {
    yield;
    fixed.push({ geometry: bayCover(side, body.geometry, BAY[0]!.z, DOOR.from), material: body.material });
  }
  yield;
  const doors = [
    hang(noseDoor, NOSE_DOOR.hinge, NOSE_DOOR.shut, 0),
    ...yield* each([-1, 1], (side) => hang(bayCover(side, body.geometry, DOOR.from + 0.012, BAY[BAY.length - 1]!.z), DOOR.hinge.map(([x, y, z]): Point => [side * x, y, z]), 0, side * DOOR.open)),
  ];
  const surfaces = (yield* eachOf(SURFACES, ({ parts, axis, move }) => eachOf(parts, function* ({ name, side }) {
    const piece = take(name);
    const kind = name.slice(0, -2);
    if (kind === 'Elevator') {
      // Panels of the body beside the tailplane, taller than it is thick, came along with it.
      const loose = looseParts(piece.geometry);
      const [panels, tail] = split(piece.geometry, (_, i) => loose[i]!.max.y > 0.3);
      fixed.push({ geometry: panels.translate(piece.origin.x, piece.origin.y, piece.origin.z), material: piece.material });
      piece.geometry = tail;
    }
    const pivot = new Group();
    pivot.name = name;
    pivot.position.copy(piece.origin);
    addPieces(pivot, [piece], new Vector3());
    const strays = STRAYS[kind];
    if (strays) {
      const loose = looseParts(body.geometry);
      yield;
      const [bits, rest] = split(body.geometry, (_, i) => sided(side, ...strays).containsBox(loose[i]!));
      body.geometry = rest;
      addPieces(pivot, [{ geometry: bits, material: body.material }], piece.origin);
    }
    frame.add(pivot);
    return { pivot, axis, side, move };
  }))).flat();

  const canopyArches = box([-CANOPY.wide, CANOPY.over, CANOPY.from], [CANOPY.wide, 2, CANOPY.to]);
  const edges = [-1, 1].flatMap((side) => LEADING.panels.map((panel) => sided(side, ...panel)));
  // Whose each triangle of the body is: a panel of the front edge, the canopy's arches (last), or nobody's (-1). The bolts of the pylons lie by the front edge too, but not along all of it.
  const whole = looseParts(body.geometry);
  yield;
  const owner: number[] = [];
  const [taken, hullLeft] = split(body.geometry, (triangle, i) => {
    const part = whole[i]!;
    let own = part.max.x - part.min.x > 1 ? edges.findIndex((edge) => edge.containsBox(part)) : -1;
    if (own < 0 && part.max.z - part.min.z > 1 && canopyArches.containsBox(triangle)) own = edges.length;
    if (own >= 0) owner.push(own);
    return own >= 0;
  });
  body.geometry = hullLeft;
  yield;
  const leading = yield* each(edges, (_, n) => {
    const [front] = split(taken, (__, i) => owner[i] === n);
    if (!front.getAttribute('position').count) throw new Error('The Su-30 file has no front edge on its wing');
    const { point, axis } = hingeOf([{ geometry: front, material: body.material }], 'x', 1);
    const pivot = new Group();
    pivot.name = 'leading-edge';
    pivot.position.copy(point);
    const panels = { geometry: front, material: body.material };
    addPieces(pivot, [panels, slitCover(panels, point, axis, 1, 0.7)], point);
    frame.add(pivot);
    return { pivot, axis };
  });

  const canopy = new Group();
  canopy.name = 'canopy';
  canopy.position.set(...CANOPY.hinge);
  const glass = take('Canopy');
  glass.geometry.translate(glass.origin.x, glass.origin.y, glass.origin.z);
  const panes = looseParts(glass.geometry);
  yield;
  const [windscreen, bubble] = split(glass.geometry, (_, i) => panes[i]!.max.z < CANOPY.glass);
  fixed.push({ geometry: windscreen, material: glass.material });
  const [arch] = split(taken, (_, i) => owner[i] === edges.length);
  // The file's glass has no frame of its own. Shut, this one lies in the sill. It shows from outside only: from the seat our own frame stands there.
  const rim = new Group();
  addPieces(rim, [{ geometry: frameRound(bubble, CANOPY.rim), material: new MeshStandardMaterial({ color: 0x3b4146, roughness: 0.7 }) }], canopy.position);
  canopy.add(rim);
  addPieces(canopy, [{ geometry: bubble, material: glass.material }, { geometry: arch, material: body.material }], canopy.position);
  frame.add(canopy);

  yield;
  const flaperons = yield* each([-1, 1], (side) => {
    const letter = side < 0 ? 'L' : 'R';
    const [inner, outer] = [`Flap_${letter}`, `Aileron_${letter}`].map((name) => {
      const { geometry, material, origin } = take(name);
      return { geometry: geometry.translate(origin.x, origin.y, origin.z), material };
    }) as [Piece, Piece];
    const loose = looseParts(outer.geometry);
    const reach = (b: Box3): number => Math.max(side * b.min.x, side * b.max.x);
    const [rest, tip] = split(outer.geometry, (_, i) => reach(loose[i]!) < FLAPERON.end);
    fixed.push({ geometry: tip, material: outer.material });
    const [root, end] = FLAPERON.hinge.map(([x, y, z]) => new Vector3(side * x, y, z)) as [Vector3, Vector3];
    const pivot = new Group();
    pivot.name = `Flap_${letter}`;
    pivot.position.copy(root);
    const panel = mergeGeometries([inner.geometry, rest]);
    addPieces(pivot, [{ geometry: panel, material: inner.material }, { geometry: flaperonNose(panel, root, end), material: inner.material }], root);
    frame.add(pivot);
    // From left to right on both sides, so that the same turn lowers both.
    return { pivot, side, axis: end.clone().sub(root).multiplyScalar(side).normalize() };
  });

  const brake = surfaces.find(({ pivot }) => pivot.name === 'AirBrake')!.pivot;
  const ram = createRam(brake);
  frame.add(ram.root);

  // The file closes the head-up display with a solid plate. The game has a glass one there.
  [, body.geometry] = split(body.geometry, (triangle) => HUD_PLATE.containsBox(triangle));
  fixed.push(body);

  // The file's nozzles are 64 separate petals that sit off-centre. One clean nozzle each replaces them.
  for (const name of [...pieces.keys()]) if (name.startsWith('Nozzle')) pieces.delete(name);
  for (const { geometry, material, origin } of pieces.values()) {
    fixed.push({ geometry: geometry.translate(origin.x, origin.y, origin.z), material });
  }
  // The file's stick is a rough one, so it is taken out for a better.
  yield;
  const { rest } = yield* hangLevers(new Group(), fixed, [STICK]);
  // The file's own front cockpit and windscreen frame are only good enough from outside, so another takes their place from the seat.
  const [outer, old]: Piece[][] = [[], []];
  for (const { geometry, material } of rest) {
    yield;
    if (material.transparent) {
      outer.push({ geometry, material });
      continue;
    }
    const [cut, skin] = split(geometry, (triangle) => FILE_COCKPIT.containsBox(triangle));
    outer.push({ geometry: skin, material });
    if (cut.getAttribute('position').count) old.push({ geometry: cut, material });
  }
  yield* addPiecesSlowly(frame, outer, new Vector3());
  const shown = new Group();
  shown.name = 'file-cockpit';
  addPieces(shown, old, new Vector3());
  frame.add(shown);

  const seat = new Group();
  seat.position.set(...EYE).add(frame.position);
  root.add(seat);
  yield;
  const inside = yield* buildFlankerCockpit(seat.position);
  inside.visible = false;
  root.add(inside);
  const moveQuadrants = addQuadrants(inside, FLANKER_PANEL.quadrants);
  yield;
  const moveHands = yield* addHands(seat, FLANKER_PANEL.hands!);
  yield;
  const { crew, move: moveCrew } = yield* seatCrew(root, seat, FLANKER_CREW);

  const metal = new MeshStandardMaterial({ color: 0x5f5349, roughness: 0.5, metalness: 0.35, flatShading: true, side: DoubleSide });
  const hot = new MeshStandardMaterial({ color: 0x15181a, roughness: 0.9, emissive: 0xff7a2e, emissiveIntensity: 0 });
  const engines = NOZZLES.map(([x, y, z]) => {
    const nozzle = new Mesh(nozzleGeometry(), metal);
    nozzle.name = 'nozzle';
    nozzle.position.set(x, y, z);
    const face = new Mesh(new CircleGeometry(NOZZLE.base * 0.97, 24), hot);
    face.position.set(x, y, z + 0.08);
    const flame = createFlame(0.42, 7);
    flame.root.position.set(x, y, z + NOZZLE.length * 0.75);
    // It turns in its own leaning plane, about where it meets the pipe.
    const swivel = new Group();
    swivel.name = 'nozzle-swivel';
    swivel.position.set(x, y, z);
    for (const thing of [nozzle, flame.root]) thing.position.z -= z;
    for (const thing of [nozzle, flame.root]) thing.position.x = thing.position.y = 0;
    swivel.add(nozzle, flame.root);
    frame.add(swivel, face);
    const side = Math.sign(x);
    return { nozzle, flame, swivel, side, axis: new Vector3(Math.cos(SWIVEL.lean), side * Math.sin(SWIVEL.lean), 0) };
  });

  return {
    root,
    cockpit: { eye: seat.position.clone(), view: root, glass: [...glassOf(root), shown, rim], crew, moveCrew, inside, panel: FLANKER_PANEL },
    update(pose) {
      moveHands(pose);
      moveCrew(pose);
      moveQuadrants(pose);
      const { gear, compression, steer, rolled, afterburner, time } = pose;
      const moving = movingOf(pose);
      for (const { pivot, axis, side, move } of surfaces) pivot.rotation[axis] = move(pose, side, moving);
      const front = -Math.max(pose.flaps * LEADING.flaps, moving.lead * LEADING.lead);
      for (const { pivot, axis } of leading) pivot.quaternion.setFromAxisAngle(axis, front);
      canopy.rotation.x = CANOPY.open * ease(moving.canopy);
      for (const { pivot, side, axis } of flaperons) pivot.quaternion.setFromAxisAngle(axis, pose.flaps * FLAPERON.flaps - side * moving.roll * FLAPERON.roll);
      ram.update(pose.speedBrake);
      const { up, shut: closed } = gearStages(gear);
      legs.forEach(({ pivot, slide, wheel, fold, twist, radius }, i) => {
        pivot.visible = gear > 0;
        pivot.rotation.x = up * fold;
        slide.rotation.y = up * twist - (i === 0 ? steer * (1 - up) : 0);
        slide.position.y = (compression[i]! - PARKED + (i === 0 ? wheels[0]![1] - wheels[1]![1] : 0)) * (1 - up);
        wheel.rotation.x = -(rolled / radius) % (2 * Math.PI);
      });
      // The doors wait until the wheels are in.
      strut.update(closed);
      for (const { pivot, axis, shut, open } of doors) pivot.quaternion.setFromAxisAngle(axis, open + (shut - open) * closed);
      hot.emissiveIntensity = 0.08 + afterburner * 2.6;
      for (const { nozzle, flame, swivel, side, axis } of engines) {
        const { pitch, roll, yaw } = moving.vector;
        swivel.quaternion.setFromAxisAngle(axis, SWIVEL.most * Math.max(-1, Math.min(1, -pitch - side * (roll * 0.5 + yaw * 0.5))));
        nozzle.morphTargetInfluences![0] = afterburner;
        flame.update(afterburner, time);
      }
    },
  };
}

/**
 * The flaperon's round front, inside the wing, which the file does not have: without it there is a slot open to the sky once the flaperon is down.
 * It is round about the hinge, from the panel's upper front edge to its lower one, and wears the plain paint of the skins.
 */
function flaperonNose(panel: BufferGeometry, root: Vector3, end: Vector3): BufferGeometry {
  const [ALONG, ROUND] = [24, 8];
  const [position, uv] = [panel.getAttribute('position'), panel.getAttribute('uv')];
  const way = end.x - root.x;
  // The corners on the front edge: how far along, and how high over the hinge.
  const edges: { t: number; high: number }[][] = [[], []];
  for (let i = 0; i < position.count; i++) {
    const t = (position.getX(i) - root.x) / way;
    const high = position.getY(i) - root.y - t * (end.y - root.y);
    if (position.getZ(i) - root.z - t * (end.z - root.z) < 0.03 && Math.abs(high) > 0.02) edges[high > 0 ? 0 : 1]!.push({ t, high: Math.abs(high) });
  }
  if (edges.some((edge) => edge.length < 2)) throw new Error('The Su-30 file has no front edge on its flap');
  // The middle of the largest triangle above and below: next to the edge the picture is full of seams.
  const paints = [1, -1].map((up): [number, number] => {
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    const corners = panel.getIndex()!;
    let [best, found]: [number, [number, number]] = [0, [0, 0]];
    for (let i = 0; i < corners.count; i += 3) {
      const at = [0, 1, 2].map((k) => corners.getX(i + k)) as [number, number, number];
      [a, b, c].forEach((p, k) => p.fromBufferAttribute(position, at[k]!));
      const size = up * b.sub(a).cross(c.sub(a)).y;
      if (size > best) [best, found] = [size, [at.reduce((sum, n) => sum + uv.getX(n) / 3, 0), at.reduce((sum, n) => sum + uv.getY(n) / 3, 0)]];
    }
    return found;
  });
  const nearest = (edge: typeof edges[number], t: number) => edge.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best));
  /** The skin's height there, straight between the highest corners on both sides of the place. */
  const height = (edge: typeof edges[number], t: number): number => {
    const side = (from: typeof edge): typeof edge[number] | undefined => {
      if (!from.length) return undefined;
      const close = nearest(from, t);
      return from.filter((p) => Math.abs(p.t - close.t) < 0.01).reduce((a, b) => (b.high > a.high ? b : a));
    };
    const [a, b] = [side(edge.filter((p) => p.t <= t)), side(edge.filter((p) => p.t > t))];
    if (!a || !b) return (a ?? b)!.high;
    return a.high + ((b.high - a.high) * (t - a.t)) / Math.max(1e-6, b.t - a.t);
  };
  const [place, paint, index]: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i <= ALONG; i++) {
    const t = i / ALONG;
    // A hair inside the skins, so that nothing shows while it is up.
    const [top, low] = edges.map((edge) => height(edge, t) - 0.004) as [number, number];
    for (let k = 0; k <= ROUND; k++) {
      const angle = (k / ROUND) * Math.PI;
      const far = top + (low - top) * (k / ROUND);
      place.push(root.x + t * way, root.y + t * (end.y - root.y) + far * Math.cos(angle), root.z + t * (end.z - root.z) - far * Math.sin(angle));
      paint.push(...paints[k * 2 <= ROUND ? 0 : 1]!);
      if (i === ALONG || k === ROUND) continue;
      const a = i * (ROUND + 1) + k;
      const b = a + ROUND + 1;
      index.push(...(way > 0 ? [a, b, a + 1, b, b + 1, a + 1] : [a, a + 1, b, b, a + 1, b + 1]));
    }
  }
  const nose = new BufferGeometry();
  nose.setAttribute('position', new Float32BufferAttribute(place, 3));
  nose.setAttribute('uv', new Float32BufferAttribute(paint, 2));
  nose.setIndex(index);
  nose.computeVertexNormals();
  return plain(nose);
}

/** The shell over one main wheel's bay between two places along the jet, shut. It wears the paint of the engine's side next to it. */
function bayCover(side: number, body: BufferGeometry, first: number, last: number): BufferGeometry {
  const [LONG, ROUND] = [40, 20];
  const paint = paintBeside(side, body);
  const outline = (z: number): (typeof BAY)[number] => {
    const next = BAY.findIndex((b) => b.z > z);
    const i = next < 0 ? BAY.length - 2 : Math.max(0, next - 1);
    const [a, b, c, d] = [BAY[Math.max(0, i - 1)]!, BAY[i]!, BAY[i + 1]!, BAY[Math.min(BAY.length - 1, i + 2)]!];
    const t = (z - b.z) / (c.z - b.z);
    // A smooth curve through all of them, with their own spacing.
    const between = (key: 'inner' | 'outer' | 'low' | 'square'): number => {
      const slope = (p: typeof a, q: typeof a): number => (p === q ? 0 : (q[key] - p[key]) / (q.z - p.z));
      const [from, to] = [a === b ? slope(b, c) : (slope(a, b) + slope(b, c)) / 2, c === d ? slope(b, c) : (slope(b, c) + slope(c, d)) / 2].map((s) => s * (c.z - b.z)) as [number, number];
      return (2 * t ** 3 - 3 * t ** 2 + 1) * b[key] + (t ** 3 - 2 * t ** 2 + t) * from + (3 * t ** 2 - 2 * t ** 3) * c[key] + (t ** 3 - t ** 2) * to;
    };
    return { z, inner: between('inner'), outer: between('outer'), low: between('low'), square: between('square') };
  };
  const sheet = (thick: number): { place: number[]; uv: number[] } => {
    const [place, uv]: [number[], number[]] = [[], []];
    for (let i = 0; i <= LONG; i++) {
      const { z, inner, outer, low, square } = outline(first + ((last - first) * i) / LONG);
      let way = 0;
      let before: [number, number] | null = null;
      for (let k = 0; k <= ROUND; k++) {
        const angle = (k / ROUND) * (Math.PI / 2);
        const x = inner + (outer - thick - inner) * Math.sin(angle) ** (2 / square);
        const y = DOOR.top + (low + thick - DOOR.top) * Math.cos(angle) ** (2 / square);
        if (before) way += Math.hypot(x - before[0], y - before[1]);
        before = [x, y];
        place.push(side * x, y, z);
        uv.push(...paint(z, way));
      }
    }
    return { place, uv };
  };
  const [outside, inside] = [sheet(0), sheet(DOOR.thick)];
  const row = ROUND + 1;
  const count = (LONG + 1) * row;
  const face = (a: number, b: number, c: number, d: number): number[] => (side > 0 ? [a, b, c, b, d, c] : [a, c, b, b, c, d]);
  const skins: number[] = [];
  for (let i = 0; i < LONG; i++) for (let k = 0; k < ROUND; k++) {
    const a = i * row + k;
    skins.push(...face(a, a + row, a + 1, a + row + 1).reverse(), ...face(a, a + row, a + 1, a + row + 1).map((n) => n + count));
  }
  const shell = new BufferGeometry();
  shell.setAttribute('position', new Float32BufferAttribute([...outside.place, ...inside.place], 3));
  shell.setAttribute('uv', new Float32BufferAttribute([...outside.uv, ...inside.uv], 2));
  shell.setIndex(skins);
  shell.computeVertexNormals();
  // The rim has corners of its own, so that its edge is sharp.
  const round = [
    ...Array.from({ length: LONG }, (_, i) => i * row), ...Array.from({ length: ROUND }, (_, k) => LONG * row + k),
    ...Array.from({ length: LONG }, (_, i) => (LONG - i) * row + ROUND), ...Array.from({ length: ROUND }, (_, k) => ROUND - k),
  ];
  const [place, uv] = [shell.getAttribute('position'), shell.getAttribute('uv')];
  const rim = round.flatMap((a, i) => {
    const b = round[(i + 1) % round.length]!;
    return side > 0 ? [a, b, a + count, b, b + count, a + count] : [a, a + count, b, b, a + count, b + count];
  });
  const edge = new BufferGeometry();
  edge.setAttribute('position', new Float32BufferAttribute(rim.flatMap((i) => [place.getX(i), place.getY(i), place.getZ(i)]), 3));
  edge.setAttribute('uv', new Float32BufferAttribute(rim.flatMap((i) => [uv.getX(i), uv.getY(i)]), 2));
  edge.computeVertexNormals();
  return mergeGeometries([plain(shell), plain(edge)]);
}

/** Where the paint of the engine's side is in the body's picture, for a place along the jet and a way round from the door's edge at the engine, m. */
function paintBeside(side: number, body: BufferGeometry): (z: number, way: number) => [number, number] {
  const [position, uv, index] = [body.getAttribute('position'), body.getAttribute('uv'), body.getIndex()!];
  // The large upright triangles there share one flat piece of the picture: the largest says how it lies.
  let best = 0;
  let found: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const at = [0, 1, 2].map((c) => index.getX(i + c));
    if (!at.every((n) => side * position.getX(n) > 1.3 && side * position.getX(n) < 1.8 && position.getY(n) < -0.4 && position.getY(n) > -1.25 && position.getZ(n) > 0 && position.getZ(n) < 5)) continue;
    const [a, b, c] = at as [number, number, number];
    const size = Math.abs((position.getZ(b) - position.getZ(a)) * (position.getY(c) - position.getY(a)) - (position.getZ(c) - position.getZ(a)) * (position.getY(b) - position.getY(a)));
    if (size > best) [best, found] = [size, at];
  }
  if (!found.length) throw new Error('The Su-30 file has no engine side by the gear');
  const [a, b, c] = found as [number, number, number];
  const [z1, y1, z2, y2] = [position.getZ(b) - position.getZ(a), position.getY(b) - position.getY(a), position.getZ(c) - position.getZ(a), position.getY(c) - position.getY(a)];
  const all = z1 * y2 - z2 * y1;
  return (z, way) => {
    const [dz, dy] = [z - position.getZ(a), -0.5 - 0.45 * way - position.getY(a)];
    const [s, t] = [(dz * y2 - z2 * dy) / all, (z1 * dy - dz * y1) / all];
    return [uv.getX(a) + s * (uv.getX(b) - uv.getX(a)) + t * (uv.getX(c) - uv.getX(a)), uv.getY(a) + s * (uv.getY(b) - uv.getY(a)) + t * (uv.getY(c) - uv.getY(a))];
  };
}

/** The nose leg's strut. The tube points at the leg, and the rod slides out of it and grows, as a real one does in stages. */
function createStrut(leg: Object3D): { root: Group; add: (tube: BufferGeometry, rod: BufferGeometry, material: Material) => void; update: (closed: number) => void } {
  const root = new Group();
  root.name = 'nose-strut';
  const foot = new Vector3(...STRUT.foot);
  root.position.copy(foot);
  // Both lie along -Z in here, and the rod's end is its origin.
  const slider = new Group();
  root.add(slider);
  const hold = new Vector3(...STRUT.hold);
  const lean = Math.atan2(hold.y - foot.y, foot.z - hold.z);
  const start = hold.clone().sub(leg.position);
  const tip = new Vector3();
  return {
    root,
    add(tube, rod, material) {
      const straight = (part: BufferGeometry, from: Vector3): BufferGeometry => part.translate(-from.x, -from.y, -from.z).rotateX(-lean);
      addPieces(root, [{ geometry: straight(tube, foot), material }], new Vector3());
      addPieces(slider, [{ geometry: straight(rod, hold), material }], new Vector3());
    },
    update(closed) {
      tip.copy(start).applyQuaternion(leg.quaternion).add(leg.position).sub(foot);
      const reach = Math.hypot(tip.y, tip.z);
      root.rotation.x = Math.atan2(tip.y, -tip.z) + closed * STRUT.rise;
      slider.position.z = -reach;
      slider.scale.z = Math.max(1, (reach - STRUT.tubeLength + 0.1) / STRUT.rodLength);
      slider.visible = closed < 1;
    },
  };
}

/** The speed brake's ram. It leans and grows to follow the panel, and is not drawn while the panel hides it. */
function createRam(panel: Object3D): { root: Group; update: (open: number) => void } {
  const root = new Group();
  root.name = 'brake-ram';
  root.position.set(...RAM.foot);
  const sleeve = new Mesh(
    new CylinderGeometry(RAM.thick, RAM.thick, RAM.sleeve, 14).translate(0, RAM.sleeve / 2, 0),
    new MeshStandardMaterial({ color: 0x8b9298, roughness: 0.55, metalness: 0.3 }),
  );
  // One metre long, hanging from the tip.
  const piston = new Mesh(
    new CylinderGeometry(RAM.thin, RAM.thin, 1, 12).translate(0, -0.5, 0),
    new MeshStandardMaterial({ color: 0xd5d9dc, roughness: 0.25, metalness: 0.6 }),
  );
  const pin = new Mesh(new CylinderGeometry(0.045, 0.045, 0.2, 12).rotateZ(Math.PI / 2), sleeve.material);
  root.add(sleeve, piston, pin);
  const tip = new Vector3();
  return {
    root,
    update(open) {
      root.visible = open > 0;
      tip.set(...RAM.tip).applyQuaternion(panel.quaternion).add(panel.position).sub(root.position);
      root.rotation.x = Math.atan2(tip.z, tip.y);
      piston.position.y = pin.position.y = tip.length();
    },
  };
}

/** Every mesh by name, about its own origin. */
function readPieces(scene: Object3D): Map<string, Piece & { origin: Vector3 }> {
  const pieces = new Map<string, Piece & { origin: Vector3 }>();
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    pieces.set(object.name, { geometry: plain(object.geometry as BufferGeometry), material: object.material as MeshStandardMaterial, origin: object.position.clone() });
  });
  return pieces;
}

/** A ring of 24 petals, thin at the lip. The shape is the nozzle shut; its morph target is the nozzle open. */
function nozzleGeometry(): BufferGeometry {
  const PETALS = 24;
  const shape = (lip: number): number[] => {
    // Down the outside, round the lip, and back up the inside.
    const middle = (NOZZLE.base + lip) / 2 + 0.035;
    const line: [number, number][] = [
      [NOZZLE.base, 0], [middle, NOZZLE.length * 0.5], [lip, NOZZLE.length], [lip - 0.03, NOZZLE.length],
      [middle - 0.05, NOZZLE.length * 0.5], [NOZZLE.base - 0.05, 0],
    ];
    const at = ([r, z]: [number, number], petal: number): number[] => {
      const angle = (petal / PETALS) * 2 * Math.PI;
      return [r * Math.cos(angle), r * Math.sin(angle), z];
    };
    return Array.from({ length: PETALS }, (_, p) => line.slice(1).flatMap((to, i) => {
      const from = line[i]!;
      return [at(from, p), at(from, p + 1), at(to, p + 1), at(from, p), at(to, p + 1), at(to, p)].flat();
    })).flat();
  };
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(shape(NOZZLE.shut), 3));
  geometry.morphAttributes['position'] = [new Float32BufferAttribute(shape(NOZZLE.open), 3)];
  geometry.computeVertexNormals();
  return geometry;
}

function box(min: Point, max: Point): Box3 {
  return new Box3(new Vector3(...min), new Vector3(...max));
}

/** A box given for the right side, mirrored for the left. */
function sided(side: number, min: Point, max: Point): Box3 {
  return side > 0 ? box(min, max) : box([-max[0], min[1], min[2]], [-min[0], max[1], max[2]]);
}
