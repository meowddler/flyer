import {
  Box3, BoxGeometry, type BufferGeometry, CircleGeometry, DoubleSide, Group, type Material, Mesh, MeshStandardMaterial, type Object3D, Quaternion, Vector3,
} from 'three';
import type { Point } from '../sim/aircraft';
import { addHarness, addQuadrants, glassOf, hangLevers, type Lever, repaint, takeArch } from './cockpits';
import { createFlame } from './flames';
import { type CrewSpec, seatCrew } from './crew';
import { type BowSpec, frameOnly } from './cabin';
import { addHands } from './hands';
import type { JetModel, JetPose } from './models';
import type { Panel } from './panels';
import { ease, gearStages, type Moving, movingOf, passing } from './surfaces';
import { addPieces, addPiecesSlowly, type Bay, boundsOf, bridge, looseParts, type Piece, plain, plainOwn, split } from './parts';
import { each, eachOf, type Steps } from './steps';

/*
 * One rig for the user's animated jets. In the scene such a file is in metres with the nose along -Z, its moving parts have names
 * and their origins on their hinges, and surfaces turn about their own x axis. A `JetSpec` says what each part does.
 */
export interface JetSpec {
  label: string;
  /**
   * Nose, left and right legs. `axis` and `fold` turn each one about its top as it goes up, while `move` carries the top.
   * `with` names more parts that belong to the leg.
   */
  legs: readonly { name: string; hinge: Point; axis: Point; fold: number; move: Point; with?: string[] }[];
  /**
   * Angle that shuts each open door about the jet's length, rad. A door that `stays` has nothing to replace it once shut.
   * One with `passing` is shut in the file, with the gear down: it opens about this hinge, by `shut`, only while its leg goes through.
   */
  doors: readonly { name: string; shut: number; leg: number; stays?: boolean; passing?: Point }[];
  /** Loose parts of the nose leg behind this belong to the body. */
  bodyBehind?: number;
  /** Loose parts of a door this low belong to its leg. */
  coversBelow?: number;
  /** Loose parts of the nose doors ahead of this are already shut with the gear down. */
  shutAhead?: number;
  /** Shown in place of the other doors once the gear is up. */
  shutDoors: string;
  /** Hangs from its own hinge and swings up. Its loose parts ahead of `leg` belong to the nose leg. */
  brace: { name: string; hinge: Point; fold: number; leg?: number };
  /** Angle about the hinge, rad. Positive lowers the back edge, or swings a rudder's back edge right. */
  surfaces: readonly { parts: readonly { name: string; side: number }[]; move: (pose: JetPose, side: number, moving: Moving) => number }[];
  /** Bays closed by a panel made from the body nearby, in place of any of `shutDoors` there. */
  bays?: readonly Bay[];
  /** Parts that sit askew in the file: how far to turn each about its hinge, rad, stretch it backwards, and shift it, m. */
  settle?: readonly { name: string; turn: number; stretch: number; shift: Point }[];
  /** Hinged along the jet's length on the right, as on the real ones: where, and how far it opens, rad. */
  canopy: { name: string; hinge: Point; open: number };
  /** What lies in this box on the nose leg is left out. */
  without?: readonly [Point, Point];
  /** Rods that grow out with the speed brake. */
  brakeRods?: readonly string[];
  cockpit: {
    panel: Panel;
    crew: readonly CrewSpec[];
    /** The pilot's eye in the file's frame. */
    eye: Point;
    levers?: readonly Lever[];
    /** Our own cockpit, shown from the seat in place of what the file has in `box`, about the eye. */
    own?: { box: readonly [Point, Point]; build: (eye: Vector3) => Steps<Group> };
    /** Or only a round frame in place of the file's arch, which goes together with what lies in `also`, about the eye. */
    bow?: { spec: BowSpec; also: readonly (readonly [Point, Point])[]; stubs: readonly (readonly [Point, Point])[] };
    /** Levers of the file that others take the place of. */
    drop?: readonly Lever[];
    /** Paint what faces the pilot in `box` dark, except in `keep`, and add plain side consoles. */
    dark?: { box: readonly [Point, Point]; keep?: readonly [Point, Point]; consoles: readonly (readonly [Point, Point])[]; color?: number };
  };
  /** Nozzles whose second shape is narrower, with the radius of the hot face, and of the flame. */
  nozzles: { names: readonly string[]; face: number; flame: number; length: number };
}

const block = ([x, y, z]: Point, [right, top, back]: Point): BufferGeometry =>
  plain(new BoxGeometry(right - x, top - y, back - z).translate((x + right) / 2, (y + top) / 2, (z + back) / 2));

/** The pieces with and without what lies wholly in a box. */
function cutOut(pieces: readonly Piece[], box: Box3): { rest: Piece[]; arch: Piece[] } {
  const [arch, rest]: Piece[][] = [[], []];
  for (const { geometry, material } of pieces) {
    const [cut, skin] = material.transparent ? [null, geometry] : split(geometry, (triangle) => box.containsBox(triangle));
    if (cut?.getAttribute('position').count) arch.push({ geometry: cut, material });
    if (skin.getAttribute('position').count) rest.push({ geometry: skin, material });
  }
  return { rest, arch };
}

/** How far the struts are squeezed with the jet parked, m. The files show the jet standing. */
const PARKED = 0.11;

/** The same part on both sides: `*` stands for L or R. */
export const both = (name: string): { name: string; side: number }[] => [
  { name: name.replace('*', 'L'), side: -1 }, { name: name.replace('*', 'R'), side: 1 },
];

/** Turn a loaded file into a jet that moves. Throws if a part it needs is missing. */
export function* rigAnimated(spec: JetSpec, source: Object3D, wheels: readonly Point[]): Steps<JetModel> {
  const scene = source.clone(true);
  const root = new Group();
  const frame = new Group();
  root.add(frame);

  // The files hide parts by shrinking them to nothing.
  scene.traverse(({ scale }) => { if (Math.abs(scale.x) < 0.01) scale.setScalar(1); });
  scene.updateMatrixWorld(true);

  const take = function* (from: Object3D): Steps<Piece[]> {
    const found: Piece[] = [];
    const meshes: Mesh[] = [];
    from.traverse((object) => { if (object instanceof Mesh) meshes.push(object); });
    for (const object of meshes) {
      const material = object.material as MeshStandardMaterial;
      // The files have several copies of one texture layout; pieces keep only the first.
      for (const map of [material.map, material.normalMap, material.metalnessMap, material.roughnessMap]) if (map) map.channel = 0;
      const geometry = plainOwn(object.geometry as BufferGeometry).applyMatrix4(object.matrixWorld);
      found.push({ geometry, material });
      yield;
    }
    from.removeFromParent();
    return found;
  };
  const part = (name: string): Object3D => {
    const found = scene.getObjectByName(name);
    if (!found) throw new Error(`The ${spec.label} file has no part "${name}"`);
    return found;
  };
  const originOf = (node: Object3D): Vector3 => node.getWorldPosition(new Vector3());
  const hang = function* (name: string, pieces: Piece[], at: Vector3): Steps<Group> {
    const pivot = new Group();
    pivot.name = name;
    pivot.position.copy(at);
    yield* addPiecesSlowly(pivot, pieces, at);
    frame.add(pivot);
    return pivot;
  };
  /** Take the loose parts that `is` picks out of some pieces. */
  const sort = function* (pieces: Piece[], is: (bounds: Box3) => boolean): Steps<[Piece[], Piece[]]> {
    const halves = yield* each(pieces, ({ geometry, material }) => {
      const loose = looseParts(geometry);
      return split(geometry, (_, i) => is(loose[i]!)).map((half) => ({ geometry: half, material }));
    });
    const some = ({ geometry }: Piece): boolean => geometry.getAttribute('position').count > 0;
    return [halves.map((h) => h[0]!).filter(some), halves.map((h) => h[1]!).filter(some)];
  };

  const surfaces = (yield* eachOf(spec.surfaces, ({ parts, move }) => eachOf(parts, function* ({ name, side }) {
    const node = part(name);
    const origin = originOf(node);
    const axis = new Vector3(1, 0, 0).applyQuaternion(node.getWorldQuaternion(new Quaternion()));
    // Point it right, or up for a rudder. A brake panel's hinge can lean steeply either way.
    if ((Math.abs(axis.x) > 0.3 ? axis.x : axis.y) < 0) axis.negate();
    return { pivot: yield* hang(name, yield* take(node), origin), axis, side, move };
  }))).flat();
  const rods = yield* eachOf(spec.brakeRods ?? [], function* (name) {
    const node = part(name);
    const origin = originOf(node);
    return yield* hang(name, yield* take(node), origin);
  });

  // Covers and fittings of the legs may come with the doors and the brace.
  const covers = yield* eachOf(spec.legs, function* (leg) { return (yield* eachOf(leg.with ?? [], (name) => take(part(name)))).flat(); });
  const still: Piece[] = [];
  const doors = yield* eachOf(spec.doors, function* ({ name, shut, leg, stays, passing: hinge }) {
    const node = part(name);
    const origin = originOf(node);
    const [cover, panels] = yield* sort(yield* take(node), ({ min }) => min.y < (spec.coversBelow ?? -Infinity));
    covers[leg]!.push(...cover);
    const [front, door] = yield* sort(panels, ({ max }) => leg === 0 && max.z < (spec.shutAhead ?? -Infinity));
    still.push(...front);
    return { pivot: yield* hang('gear-door', door, hinge ? new Vector3(...hinge) : origin), shut, stays, through: !!hinge };
  });
  const stillDoors = yield* hang('front-door', still, new Vector3());
  const [fittings, arms] = yield* sort(yield* take(part(spec.brace.name)), ({ max }) => max.z < (spec.brace.leg ?? -Infinity));
  covers[0]!.push(...fittings);
  const brace = yield* hang('gear-brace', arms, new Vector3(...spec.brace.hinge));

  const fixed: Piece[] = [];
  const legs = yield* eachOf(spec.legs, function* ({ name, hinge, axis, fold, move }, i) {
    const [body, pieces] = yield* sort(yield* take(part(name)), ({ min }) => i === 0 && min.z > (spec.bodyBehind ?? Infinity));
    fixed.push(...body);
    const lowest = boundsOf(pieces).min.y;
    const [tyres, struts] = yield* sort(pieces, ({ min }) => min.y < lowest + 0.03);
    struts.push(...covers[i]!);
    const bounds = boundsOf(tyres);
    const axle = bounds.getCenter(new Vector3());
    const top = new Vector3(...hinge);
    const pivot = yield* hang('landing-gear', [], top);
    const slide = new Group();
    const wheel = new Group();
    wheel.position.copy(axle).sub(top);
    addPieces(wheel, tyres, axle);
    if (i === 0 && spec.without) {
      const reach = new Box3(new Vector3(...spec.without[0]), new Vector3(...spec.without[1]));
      struts.splice(0, struts.length, ...(yield* sort(struts, (bounds) => reach.containsBox(bounds)))[1]);
    }
    addPieces(slide, struts, top);
    slide.add(wheel);
    pivot.add(slide);
    return {
      pivot, slide, wheel, top, axis: new Vector3(...axis).normalize(), fold, move: new Vector3(...move), axle,
      bottom: bounds.min.y, radius: (bounds.max.y - bounds.min.y) / 2,
    };
  });
  // Stand the jet on the simulation's main wheels.
  const main = legs[1]!;
  frame.position.set(0, wheels[1]![1] + PARKED - main.bottom, wheels[1]![2] - main.axle.z);

  const hot = new MeshStandardMaterial({ color: 0x15181a, roughness: 0.9, emissive: 0xff7a2e, emissiveIntensity: 0 });
  const engines = spec.nozzles.names.map((name) => {
    const nozzle = part(name) as Mesh;
    if (!nozzle.morphTargetInfluences) throw new Error(`The ${spec.label} file's "${name}" does not open`);
    const { x, y, z } = originOf(nozzle);
    nozzle.matrixWorld.decompose(nozzle.position, nozzle.quaternion, nozzle.scale);
    const face = new Mesh(new CircleGeometry(spec.nozzles.face, 24), hot);
    face.position.set(x, y, z - 0.05);
    const flame = createFlame(spec.nozzles.flame, spec.nozzles.length);
    flame.root.position.set(x, y, z + 0.3);
    frame.add(nozzle, face, flame.root);
    return { nozzle, flame };
  });

  const lid: Piece[] = [];
  for (const { name, turn, stretch, shift } of spec.settle ?? []) {
    const node = part(name);
    const { x, y, z } = originOf(node);
    const pieces = yield* take(node);
    for (const { geometry } of pieces) geometry.translate(-x, -y, -z).rotateX(turn).scale(1, 1, stretch).translate(x + shift[0], y + shift[1], z + shift[2]);
    (name === spec.canopy.name ? lid : fixed).push(...pieces);
  }
  if (!lid.length) lid.push(...yield* take(part(spec.canopy.name)));
  const canopy = yield* hang('canopy', lid, new Vector3(...spec.canopy.hinge));
  const covering = yield* take(part(spec.shutDoors));
  const body = yield* take(scene);
  if (spec.bays) {
    const { bays } = spec;
    const [, kept] = yield* sort(covering, ({ min, max }) => bays.some(({ from, to }) => max.z > from && min.z < to));
    const shell = body.reduce((a, b) => (b.geometry.getIndex()!.count > a.geometry.getIndex()!.count ? b : a));
    const panels = yield* each(bays, (bay) => ({ geometry: bridge(shell.geometry, bay), material: shell.material }));
    covering.splice(0, covering.length, ...kept, ...panels);
  }
  const shutDoors = yield* hang('shut-doors', covering, new Vector3());
  fixed.push(...body);
  const { eye, levers = [], drop = [], dark, own, bow } = spec.cockpit;
  // The levers first, so that they keep their own paint.
  const { rest: bare, move: moveLevers } = yield* hangLevers(frame, (yield* hangLevers(new Group(), fixed, drop)).rest, levers);
  let lined = bare;
  yield;
  if (dark) {
    const paint = new MeshStandardMaterial({ color: dark.color ?? 0x4b5053, roughness: 0.9, side: DoubleSide });
    lined = [...repaint(bare, paint, eye, dark.box, dark.keep), ...dark.consoles.map((box) => ({ geometry: block(...box), material: paint }))];
  }
  // What the file has round the pilot shows from outside only, where another takes its place from the seat.
  let kept = lined;
  yield;
  const hidden = new Group();
  hidden.name = 'file-cockpit';
  if (own || bow) {
    const at = new Vector3(...eye);
    const boxes = own && [new Box3(new Vector3(...own.box[0]).add(at), new Vector3(...own.box[1]).add(at))];
    const { rest, arch } = boxes ? cutOut(lined, boxes[0]!) : yield* takeArch(lined, eye, bow!.also, bow!.stubs);
    kept = rest;
    yield;
    yield* addPiecesSlowly(hidden, arch, new Vector3());
    frame.add(hidden);
  }
  yield* addPiecesSlowly(frame, kept, new Vector3());
  const seat = new Group();
  seat.position.set(...eye).add(frame.position);
  root.add(seat);
  const inside = own ? yield* own.build(seat.position) : bow ? frameOnly(bow.spec, seat.position) : undefined;
  if (inside) {
    inside.visible = false;
    root.add(inside);
  }
  const moveQuadrants = addQuadrants(own ? inside! : seat, spec.cockpit.panel.quadrants);
  yield;
  const moveHands = spec.cockpit.panel.hands && (yield* addHands(seat, spec.cockpit.panel.hands));
  yield;
  if (spec.cockpit.panel.harness) addHarness(seat, spec.cockpit.panel.harness);
  const { crew, move: moveCrew } = yield* seatCrew(root, seat, spec.cockpit.crew);
  // With a cockpit of our own, the frame of the canopy goes too: it is drawn from outside only.
  const frames = own ? canopy.children.filter((o) => o instanceof Mesh && !(o.material as Material).transparent) : [];
  // Glass is drawn without hiding what is behind it.
  frame.traverse((object) => {
    if (object instanceof Mesh && (object.material as Material).transparent) (object.material as Material).depthWrite = false;
  });

  return {
    root,
    cockpit: { eye: seat.position.clone(), view: root, glass: [...glassOf(root).filter((pane) => pane.name !== 'glass-light'), hidden, ...frames], crew, moveCrew, inside, panel: spec.cockpit.panel },
    update(pose) {
      moveLevers(pose);
      moveHands?.(pose);
      moveCrew(pose);
      moveQuadrants(pose);
      const { gear, compression, steer, rolled, afterburner, time } = pose;
      const { up, shut: closed } = gearStages(gear);
      const down = 1 - up;
      const moving = movingOf(pose);
      legs.forEach(({ pivot, slide, wheel, top, axis, fold, move, bottom, radius }, i) => {
        pivot.visible = gear > 0;
        pivot.quaternion.setFromAxisAngle(axis, up * fold);
        pivot.position.copy(top).addScaledVector(move, up);
        slide.rotation.y = i === 0 ? -steer * down : 0;
        // Put each tyre on its wheel in the simulation, whatever the file's stance.
        slide.position.y = (wheels[i]![1] + compression[i]! - frame.position.y - bottom) * down;
        wheel.rotation.x = -(rolled / radius) % (2 * Math.PI);
      });
      brace.visible = stillDoors.visible = gear > 0;
      brace.rotation.x = up * spec.brace.fold;
      // The doors wait until the wheels are in.
      for (const { pivot, shut, stays, through } of doors) {
        pivot.visible = gear > 0 || stays === true;
        pivot.rotation.z = shut * (through ? passing(gear) : closed);
      }
      shutDoors.visible = gear === 0;
      canopy.rotation.z = -spec.canopy.open * ease(moving.canopy);
      for (const { pivot, axis, side, move } of surfaces) pivot.quaternion.setFromAxisAngle(axis, move(pose, side, moving));
      for (const rod of rods) {
        rod.visible = pose.speedBrake > 0;
        rod.scale.setScalar(Math.max(pose.speedBrake, 0.001));
      }
      hot.emissiveIntensity = 0.08 + afterburner * 1.6;
      for (const { nozzle, flame } of engines) {
        nozzle.morphTargetInfluences![0] = 1 - afterburner;
        flame.update(afterburner, time);
      }
    },
  };
}
