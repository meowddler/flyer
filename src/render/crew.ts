import { Box3, BufferGeometry, CatmullRomCurve3, CylinderGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, type Object3D, SphereGeometry, TorusGeometry, TubeGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Point } from '../sim/aircraft';
import type { JetPose } from './models';
import { Kit } from './parts';

/*
 * The people in the jets, made here from simple shapes at the size of a real adult: flight suit, vest and harness, gloves, helmet with a dark
 * visor, oxygen mask and hose. They are seen from outside only: from the seat the player is the pilot.
 */

/** How one of them sits, m from the pilot's eye. The seats lean differently, so each jet has its own. */
export interface CrewSpec {
  /** Middle of the helmet. */
  head: Point;
  /** Height and place along the jet of the line through the shoulders, through the hips, and of the feet. */
  shoulders: readonly [y: number, z: number];
  hips: readonly [y: number, z: number];
  feet: readonly [y: number, z: number];
  /** What each hand holds: a lever of the jet by its name, which it follows, or a spot. */
  right: string | Point;
  left: string | Point;
  helmet: number;
  suit: number;
}

const OLIVE = 0x59614a;
export const HORNET_CREW: readonly CrewSpec[] = [{
  head: [0, -0.02, -0.075], shoulders: [-0.27, -0.045], hips: [-0.665, -0.175], feet: [-0.75, -0.95],
  // The stick and throttle that the file has, seen from outside.
  right: [-0.05, -0.51, -0.54], left: [-0.3, -0.54, -0.31], helmet: 0xb9bdbd, suit: OLIVE,
}];
export const RAFALE_CREW: readonly CrewSpec[] = [{
  head: [0, -0.02, -0.03], shoulders: [-0.27, -0.03], hips: [-0.69, -0.27], feet: [-0.74, -1.02], right: 'stick', left: 'throttle', helmet: 0xc4c6c1, suit: 0x565e52,
}];
export const TEJAS_CREW: readonly CrewSpec[] = [{
  head: [0, -0.025, 0.115], shoulders: [-0.29, 0.1], hips: [-0.77, -0.03], feet: [-0.88, -0.8], right: 'stick', left: 'throttle', helmet: 0xd2d2ca, suit: OLIVE,
}];
/** Pilot and weapon systems officer: the real one flies with two. */
export const FLANKER_CREW: readonly CrewSpec[] = [
  { head: [0, 0.03, 0.125], shoulders: [-0.24, 0.13], hips: [-0.625, 0.035], feet: [-0.88, -0.72], right: 'stick', left: 'throttle', helmet: 0xd6d6ce, suit: OLIVE },
  { head: [0, 0.18, 1.53], shoulders: [-0.09, 1.535], hips: [-0.465, 1.435], feet: [-0.74, 0.7], right: [0, -0.24, 1.14], left: [-0.17, -0.3, 1.1], helmet: 0xc9c9c0, suit: OLIVE },
];

/** Lengths, m. A hand's is to the middle of the fist. */
const ARM = { upper: 0.29, fore: 0.35 };
const LEG = { thigh: 0.43, shin: 0.45 };
const SHOULDER = 0.175;
const GLOVE = 0x2f3329;
const VEST = 0x3b4034;
const STRAP = 0x76786a;
const DARK = 0x202325;

interface Ring { at: Vector3; wide: number; deep: number }

/** A smooth skin over rings along a line, closed at both ends. `across` is the way they are `wide`. */
export function skin(rings: readonly Ring[], across = new Vector3(1, 0, 0), sides = 16): BufferGeometry {
  const points: number[] = [];
  const index: number[] = [];
  const [along, side, front, p] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  rings.forEach(({ at, wide, deep }, r) => {
    along.copy(rings[Math.min(r + 1, rings.length - 1)]!.at).sub(rings[Math.max(r - 1, 0)]!.at).normalize();
    side.copy(across).addScaledVector(along, -across.dot(along)).normalize();
    front.crossVectors(side, along);
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * 2 * Math.PI;
      p.copy(at).addScaledVector(side, Math.cos(a) * wide).addScaledVector(front, Math.sin(a) * deep);
      points.push(p.x, p.y, p.z);
      if (r + 1 === rings.length) continue;
      const [b, c] = [r * sides + i, r * sides + ((i + 1) % sides)];
      index.push(b, b + sides, c, c, b + sides, c + sides);
    }
  });
  const foot = rings.length * sides;
  points.push(...rings[0]!.at.toArray(), ...rings.at(-1)!.at.toArray());
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    index.push(foot, i, next, foot + 1, foot - sides + next, foot - sides + i);
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(points, 3));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

/** A limb along +Z from its joint, by half its thickness at places along it. */
const limb = (thick: readonly (readonly [z: number, r: number])[]): BufferGeometry => skin(thick.map(([z, r]) => ({ at: new Vector3(0, 0, z), wide: r, deep: r })));
const ball = (r: number, x = 0, y = 0, z = 0): BufferGeometry => new SphereGeometry(r, 14, 10).translate(x, y, z);

/**
 * Where the joint between two bones is, for a limb from `a` to `b`, bent towards `pole`. A target out of reach is brought nearer.
 */
export function bend(a: Vector3, b: Vector3, first: number, second: number, pole: Vector3, joint: Vector3): Vector3 {
  const way = joint.copy(b).sub(a);
  const far = Math.min(way.length(), (first + second) * 0.999);
  way.normalize();
  b.copy(a).addScaledVector(way, far);
  const along = (first * first - second * second + far * far) / (2 * far);
  const out = scratch.copy(pole).addScaledVector(way, -pole.dot(way)).normalize();
  return way.multiplyScalar(along).add(a).addScaledVector(out, Math.sqrt(Math.max(0, first * first - along * along)));
}
const scratch = new Vector3();

function helmet(color: number): Group {
  const head = new Group();
  const kit = new Kit();
  /** Part of a shell a little outside the helmet's own, about the front. Angles in half turns, from the top down. */
  const shell = (out: number, from: number, to: number, half: number): BufferGeometry =>
    new SphereGeometry(1, 28, 16, 1.5 * Math.PI - half, 2 * half, from * Math.PI, (to - from) * Math.PI).scale(0.126 * out, 0.133 * out, 0.145 * out);
  kit.add(shell(1, 0, 0.74, Math.PI), color);
  // The rail that the visor slides up under, and pads over the ears.
  kit.add(shell(1.05, 0.12, 0.32, 1.05), color);
  for (const s of [-1, 1]) {
    kit.add(new SphereGeometry(0.056, 18, 12).scale(0.3, 1.1, 1).translate(s * 0.109, -0.038, 0.016), color);
    kit.add(new CylinderGeometry(0.012, 0.012, 0.012, 10).rotateZ(Math.PI / 2).translate(s * 0.127, 0.02, -0.03), DARK);
  }
  // The mask, its valve, the straps that hold it, and the hose down to the vest.
  kit.add(new RoundedBoxGeometry(0.1, 0.108, 0.1, 3, 0.036).translate(0, -0.066, -0.118), 0x35393a);
  kit.add(new CylinderGeometry(0.024, 0.028, 0.03, 14).rotateX(Math.PI / 2).translate(0, -0.075, -0.17), DARK);
  for (const s of [-1, 1]) kit.add(new RoundedBoxGeometry(0.07, 0.016, 0.01, 2, 0.004).rotateY(s * 1.05).translate(s * 0.075, -0.05, -0.115), DARK);
  const hose = new CatmullRomCurve3([[0, -0.1, -0.15], [0.012, -0.155, -0.175], [0.045, -0.225, -0.17], [0.09, -0.3, -0.12]].map(([x, y, z]) => new Vector3(x, y, z)));
  kit.add(new TubeGeometry(hose, 14, 0.0165, 8), DARK);
  kit.add(shell(1.03, 0.3, 0.6, 1.12), 0x0b0d10);
  const whole = kit.mesh();
  (whole.material as MeshStandardMaterial).roughness = 0.3;
  head.add(whole);
  return head;
}

/** Torso, legs and seat harness, which never move. */
function body({ shoulders, hips, feet, head, suit }: CrewSpec): Mesh {
  const kit = new Kit();
  const [low, high] = [new Vector3(0, hips[0], hips[1]), new Vector3(0, shoulders[0], shoulders[1])];
  const spine = high.clone().sub(low);
  const up = spine.clone().normalize();
  /** The way the chest faces. */
  const ahead = new Vector3().crossVectors(up, new Vector3(1, 0, 0)).normalize();
  if (ahead.z > 0) ahead.negate();
  const at = (share: number, out = 0, x = 0): Vector3 => low.clone().addScaledVector(spine, share).addScaledVector(ahead, out).setX(x);
  const ring = (share: number, wide: number, deep: number): Ring => ({ at: at(share), wide, deep });
  kit.add(skin([ring(-0.2, 0.13, 0.09), ring(-0.05, 0.175, 0.12), ring(0.2, 0.165, 0.118), ring(0.5, 0.17, 0.118), ring(0.78, 0.195, 0.118), ring(0.92, 0.215, 0.102), ring(1.0, 0.208, 0.086), ring(1.06, 0.165, 0.076), ring(1.12, 0.1, 0.068), ring(1.16, 0.07, 0.062)], undefined, 24), suit);
  kit.add(skin([ring(0.3, 0.168, 0.124), ring(0.36, 0.178, 0.134), ring(0.6, 0.185, 0.136), ring(0.82, 0.182, 0.128), ring(0.95, 0.13, 0.104)], undefined, 24), VEST);
  // The neck, in a high collar.
  const nape = new Vector3(...head).add(new Vector3(0, -0.07, 0.025));
  kit.add(skin([{ at: at(1.02), wide: 0.1, deep: 0.074 }, { at: at(1.02).lerp(nape, 0.45), wide: 0.061, deep: 0.062 }, { at: nape, wide: 0.06, deep: 0.064 }]), 0x4a4f3e);
  // The rolled-up life jacket round it.
  kit.add(new TorusGeometry(0.088, 0.027, 10, 28).applyMatrix4(new Matrix4().makeBasis(new Vector3(1, 0, 0), ahead, new Vector3(1, 0, 0).cross(ahead)).setPosition(at(1.08, 0.022))), VEST);
  const strap = (points: readonly Vector3[], wide: number): void => {
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i]!, points[i + 1]!];
      const along = b.clone().sub(a);
      const long = along.length() + 0.012;
      along.normalize();
      const side = new Vector3().crossVectors(along, ahead).normalize();
      kit.add(new RoundedBoxGeometry(wide, long, 0.012, 1, 0.003).applyMatrix4(new Matrix4().makeBasis(side, along, new Vector3().crossVectors(side, along)).setPosition(a.clone().lerp(b, 0.5))), STRAP);
    }
  };
  for (const s of [-1, 1]) {
    strap([at(1.09, -0.07, s * 0.085), at(1.05, 0.05, s * 0.09), at(0.88, 0.126, s * 0.088), at(0.6, 0.14, s * 0.066), at(0.24, 0.128, s * 0.02)], 0.042);
    strap([at(0.1, 0.02, s * 0.172), at(0.13, 0.095, s * 0.125), at(0.2, 0.128, s * 0.02)], 0.045);
    // Pockets of the vest.
    kit.add(new RoundedBoxGeometry(0.075, 0.1, 0.04, 2, 0.01).applyMatrix4(new Matrix4().makeBasis(new Vector3(1, 0, 0), up, new Vector3(1, 0, 0).cross(up)).setPosition(at(0.47, 0.118, s * 0.122))), VEST);
    kit.add(new SphereGeometry(1, 16, 12).scale(0.066, 0.07, 0.07).translate(s * SHOULDER * 0.95, high.y - 0.045, high.z), suit);

    const [hip, foot] = [at(0, 0.02, s * 0.095), new Vector3(s * 0.13, feet[0], feet[1])];
    const knee = bend(hip, foot, LEG.thigh, LEG.shin, new Vector3(s * 0.35, 1, 0), new Vector3());
    const mix = (a: Vector3, b: Vector3, t: number, r: number): Ring => ({ at: a.clone().lerp(b, t), wide: r, deep: r });
    kit.add(skin([mix(hip, knee, -0.05, 0.075), mix(hip, knee, 0.25, 0.088), mix(hip, knee, 0.7, 0.07), mix(hip, knee, 1, 0.06)]), suit);
    kit.add(ball(0.06, knee.x, knee.y, knee.z), suit);
    kit.add(skin([mix(knee, foot, 0, 0.058), mix(knee, foot, 0.35, 0.062), mix(knee, foot, 0.8, 0.045), mix(knee, foot, 1, 0.045)]), suit);
    // A map on the right knee, and boots.
    if (s > 0) kit.add(new RoundedBoxGeometry(0.11, 0.012, 0.15, 1, 0.003).rotateX(Math.atan2(knee.y - hip.y, hip.z - knee.z)).translate(...hip.clone().lerp(knee, 0.72).add(new Vector3(0, 0.078, 0)).toArray()), 0xb7b5a4);
    kit.add(skin([mix(knee, foot, 0.72, 0.056), mix(knee, foot, 0.98, 0.05)]), DARK);
    kit.add(new RoundedBoxGeometry(0.092, 0.24, 0.085, 2, 0.03).rotateX(-0.35).translate(foot.x, foot.y + 0.05, foot.z - 0.03), DARK);
  }
  kit.add(new CylinderGeometry(0.03, 0.033, 0.02, 18).applyMatrix4(new Matrix4().makeBasis(new Vector3(1, 0, 0), ahead, new Vector3(1, 0, 0).cross(ahead)).setPosition(at(0.21, 0.135))), 0x9ba0a0);
  const mesh = kit.mesh();
  (mesh.material as MeshStandardMaterial).roughness = 0.95;
  return mesh;
}

/** An arm in two halves that reaches for a spot. */
function arm(frame: Group, side: 1 | -1, shoulder: Vector3, suit: number): (hand: Vector3) => void {
  const [upperKit, foreKit] = [new Kit(), new Kit()];
  upperKit.add(limb([[-0.045, 0.045], [-0.015, 0.06], [0.05, 0.066], [0.17, 0.058], [ARM.upper, 0.049]]), suit);
  upperKit.add(ball(0.05, 0, 0, ARM.upper), suit);
  foreKit.add(limb([[0, 0.049], [0.08, 0.051], [0.2, 0.041], [0.25, 0.038]]), suit);
  // A glove closed round a grip, the thumb inboard.
  foreKit.add(limb([[0.215, 0.044], [0.27, 0.04], [0.285, 0.036]]), GLOVE);
  foreKit.add(new RoundedBoxGeometry(0.084, 0.082, 0.1, 3, 0.03).translate(0, 0, ARM.fore - 0.01), GLOVE);
  for (let i = 0; i < 4; i++) foreKit.add(new RoundedBoxGeometry(0.03, 0.02, 0.05, 2, 0.009).translate(-side * 0.03, 0.03 - i * 0.02, ARM.fore + 0.028), GLOVE);
  foreKit.add(new RoundedBoxGeometry(0.022, 0.022, 0.06, 2, 0.01).rotateX(-0.5).translate(-side * 0.04, 0.045, ARM.fore - 0.005), GLOVE);
  const [upper, fore] = [upperKit.mesh(), foreKit.mesh()];
  for (const mesh of [upper, fore]) (mesh.material as MeshStandardMaterial).roughness = 0.95;
  frame.add(upper, fore);
  const [elbow, target, pole] = [new Vector3(), new Vector3(), new Vector3(side * 0.42, -1, 0.25).normalize()];
  const turn = new Matrix4();
  const up = new Vector3(0, 1, 0);
  const aim = (mesh: Mesh, from: Vector3, to: Vector3): void => {
    mesh.position.copy(from);
    // `lookAt` points +Z from its second spot to its first.
    mesh.quaternion.setFromRotationMatrix(turn.lookAt(to, from, up));
  };
  return (hand) => {
    bend(shoulder, target.copy(hand), ARM.upper, ARM.fore, pole, elbow);
    aim(upper, shoulder, elbow);
    aim(fore, elbow, target);
  };
}

/** Seat a crew in a jet. `frame` has the pilot's eye at its origin; levers are looked up in `root`. Returns them, and what moves them. */
export function seatCrew(root: Object3D, frame: Group, crew: readonly CrewSpec[]): { crew: Group; move: (pose: JetPose) => void } {
  const all = new Group();
  all.name = 'crew';
  frame.add(all);
  root.updateMatrixWorld(true);
  const home = frame.matrixWorld.clone().invert();
  /** Where a hand goes: a spot, or the grip of a lever, wherever that is now. */
  const holdOf = (what: string | Point): (() => Vector3) => {
    if (typeof what !== 'string') {
      const spot = new Vector3(...what);
      return () => spot;
    }
    const lever = root.getObjectByName(what);
    if (!lever) throw new Error(`The jet has no ${what} to hold`);
    const box = new Box3().setFromObject(lever, true);
    const grip = box.getCenter(new Vector3());
    // A stick is held near its top, a throttle round its middle.
    if (what === 'stick') grip.y = box.max.y - 0.07;
    grip.applyMatrix4(lever.matrixWorld.clone().invert());
    const place = home.clone().multiply(lever.parent!.matrixWorld);
    const at = new Vector3();
    return () => at.copy(grip).applyQuaternion(lever.quaternion).add(lever.position).applyMatrix4(place);
  };
  const moves = crew.map((spec, i) => {
    const one = new Group();
    one.name = i ? 'second-crew' : 'pilot';
    all.add(one);
    one.add(body(spec));
    const head = helmet(spec.helmet);
    head.position.set(...spec.head);
    one.add(head);
    const [y, z] = spec.shoulders;
    const arms = ([[1, spec.right], [-1, spec.left]] as const).map(([side, what]) => {
      const [reach, hold] = [arm(one, side, new Vector3(side * SHOULDER, y - 0.05, z - 0.01), spec.suit), holdOf(what)];
      return () => reach(hold());
    });
    return ({ pitch, roll }: JetPose): void => {
      for (const move of arms) move();
      // Looking into the turn.
      head.rotation.set(Math.max(0, pitch) * 0.1, -roll * 0.35, 0, 'YXZ');
    };
  });
  return { crew: all, move: (pose) => { for (const move of moves) move(pose); } };
}
