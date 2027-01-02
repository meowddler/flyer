import {
  Box3, BufferAttribute, BufferGeometry, CatmullRomCurve3, CylinderGeometry, DynamicDrawUsage, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, type Object3D, Quaternion,
  SphereGeometry, TubeGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Point } from '../sim/aircraft';
import type { JetPose } from './models';
import { Kit } from './parts';
import { each, eachOf, type Steps } from './steps';

/*
 * The people in the jets, made here at the size of a real adult: flight suit, anti-G trousers, survival vest with a life jacket and harness, gloves,
 * and a helmet with visor, oxygen mask and hose. Each air arm wears its own. They look about, lean against the turn and hold the levers.
 * They are seen from outside only: from the seat the player is the pilot.
 */

/** What an air arm's crews wear. */
interface Outfit {
  suit: number; trousers: number; vest: number; collar: number; glove: number; helmet: number; cover: number; mask: number; skin: number;
  /** What sits over the forehead: a sight in the visor's own housing, a plain cover with a rail, or a sight in front of a white helmet. */
  sight: 'housing' | 'rail' | 'monocle';
  /** The patch on the shoulder: three stripes, lying or standing. The Navy's crews wear their squadron's. */
  flag: readonly [number, number, number]; standing: boolean;
}
const INDIA = [0xe07b28, 0xe6e4dc, 0x1c6b34] as const;
const NAVY: Outfit = { suit: 0x5b6348, trousers: 0x4a5138, vest: 0x3d4232, collar: 0x2b2f28, glove: 0x59604a, helmet: 0xa9aeae, cover: 0x868c8d, mask: 0x3c4240, skin: 0xb98a6a, sight: 'housing', flag: [0x26345c, 0xc39a3a, 0x26345c], standing: false };
const FRENCH: Outfit = { suit: 0x5d6650, trousers: 0x434a3c, vest: 0x4a5244, collar: 0x33382f, glove: 0x34382f, helmet: 0xc6c9c6, cover: 0xb2b6b4, mask: 0x2b2e30, skin: 0xbd8f70, sight: 'rail', flag: [0x26407c, 0xe6e4de, 0xb23036], standing: true };
const TEJAS: Outfit = { suit: 0x5f6748, trousers: 0x474e38, vest: 0x3b4031, collar: 0x2c3029, glove: 0x4d5340, helmet: 0xc9cac4, cover: 0x9a9e9b, mask: 0x42473f, skin: 0x8d5f42, sight: 'housing', flag: INDIA, standing: false };
const SUKHOI: Outfit = { suit: 0x5a6247, trousers: 0x3f4634, vest: 0x454b38, collar: 0x6a3f22, glove: 0x3b3329, helmet: 0xdcdcd5, cover: 0xc6c7c0, mask: 0x4a4f4a, skin: 0x8d5f42, sight: 'monocle', flag: INDIA, standing: false };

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
  outfit: Outfit;
}

export const HORNET_CREW: readonly CrewSpec[] = [{
  head: [0, -0.02, -0.075], shoulders: [-0.25, -0.045], hips: [-0.665, -0.175], feet: [-0.75, -0.95],
  // The stick and throttle that the file has, seen from outside.
  right: [-0.05, -0.51, -0.54], left: [-0.3, -0.54, -0.31], outfit: NAVY,
}];
export const RAFALE_CREW: readonly CrewSpec[] = [{
  head: [0, -0.02, -0.03], shoulders: [-0.25, -0.03], hips: [-0.69, -0.27], feet: [-0.74, -1.02], right: 'stick', left: 'throttle', outfit: FRENCH,
}];
export const TEJAS_CREW: readonly CrewSpec[] = [{
  head: [0, -0.025, 0.115], shoulders: [-0.265, 0.1], hips: [-0.77, -0.03], feet: [-0.88, -0.8], right: 'stick', left: 'throttle', outfit: TEJAS,
}];
/** Pilot and weapon systems officer: the real one flies with two. */
export const FLANKER_CREW: readonly CrewSpec[] = [
  { head: [0, 0.03, 0.125], shoulders: [-0.215, 0.13], hips: [-0.625, 0.035], feet: [-0.88, -0.72], right: 'stick', left: 'throttle', outfit: SUKHOI },
  { head: [0, 0.18, 1.53], shoulders: [-0.065, 1.535], hips: [-0.465, 1.435], feet: [-0.74, 0.7], right: [0, -0.24, 1.14], left: [-0.17, -0.3, 1.1], outfit: SUKHOI },
];

/** Where the player or an enemy looks, and what the flight does to them. */
export interface CrewMotion {
  /** Where the pilot looks, rad to the right and up, or null: about, as pilots do. */
  look: { yaw: number; pitch: number } | null;
  g: number;
  /** How fast the jet rolls, rad/s, positive to the right. */
  roll: number;
  dt: number;
}

/** Which way a spot lies from somebody who sits like this, or null when it is too far behind to look at. */
export function lookAt(from: Vector3, facing: Quaternion, spot: Vector3): { yaw: number; pitch: number } | null {
  const way = spot.clone().sub(from).applyQuaternion(facing.clone().invert()).normalize();
  const yaw = Math.atan2(way.x, -way.z);
  return Math.abs(yaw) > 2.4 ? null : { yaw, pitch: Math.asin(clamp(way.y, -1, 1)) };
}

/** Lengths, m. A hand's is to the middle of the fist. */
const ARM = { upper: 0.29, fore: 0.35 };
const LEG = { thigh: 0.43, shin: 0.45 };
const SHOULDER = 0.18;
const STRAP = 0x7b7c6b;
const DARK = 0x1d2022;
const METAL = 0x8f9595;
/** A neck turns this far, and the shoulders help beyond. Rad. */
const TURN = { yaw: 1.2, up: 0.6, down: 0.5, shoulders: 0.28 };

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


/** A line of rings of one thickness each, round. */
const limb = (thick: readonly (readonly [z: number, r: number])[], sides = 14): BufferGeometry => skin(thick.map(([z, r]) => ({ at: new Vector3(0, 0, z), wide: r, deep: r })), undefined, sides);
const between = (a: Vector3, b: Vector3, r: number, sides = 7): BufferGeometry => {
  const along = b.clone().sub(a);
  const across = Math.abs(along.y) > Math.abs(along.x) ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  return skin([[-0.35, 0.7], [0, 1], [1, 1], [1.35, 0.7]].map(([t, k]) => ({ at: t! < 0 ? a.clone().addScaledVector(along, (t! * r) / along.length()) : t! > 1 ? b.clone().addScaledVector(along, ((t! - 1) * r) / along.length()) : a.clone().lerp(b, t!), wide: r * k!, deep: r * k! })), across, sides);
};
const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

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

const GRAIN_GLSL = /* glsl */ `
        float grain3(vec3 p) {
          vec3 c = floor(p);
          vec3 f = fract(p);
          f *= f * (3.0 - 2.0 * f);
          vec4 n = vec4(0.0);
          vec4 o = vec4(0.0);
          #define CREW_HASH(q) fract(sin(dot(q, vec3(12.989, 78.233, 37.719))) * 43758.547)
          n = vec4(CREW_HASH(c), CREW_HASH(c + vec3(1, 0, 0)), CREW_HASH(c + vec3(0, 1, 0)), CREW_HASH(c + vec3(1, 1, 0)));
          o = vec4(CREW_HASH(c + vec3(0, 0, 1)), CREW_HASH(c + vec3(1, 0, 1)), CREW_HASH(c + vec3(0, 1, 1)), CREW_HASH(c + vec3(1, 1, 1)));
          vec4 m = mix(n, o, f.z);
          return mix(mix(m.x, m.y, f.x), mix(m.z, m.w, f.x), f.y);
        }`;
/** Creased cloth with a weave: the light plays over folds that no triangle has to be spent on. Only from close by. */
function cloth(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.94 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOwn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOwn = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vOwn;
        uniform mat3 normalMatrix;
        ${GRAIN_GLSL}
        // Folds run across a limb, and bunch up in places.
        float folds(vec3 p) { return grain3(p * vec3(15.0, 34.0, 26.0)) + 0.45 * grain3(p.yzx * vec3(70.0, 38.0, 58.0) + 9.0); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float crease = 0.7;
        float nearly = 1.0 - smoothstep(0.004, 0.014, length(fwidth(vOwn)));
        if (nearly > 0.0) {
          float here = folds(vOwn);
          crease = mix(0.7, here, nearly);
          vec3 slope = vec3(folds(vOwn + vec3(0.004, 0.0, 0.0)), folds(vOwn + vec3(0.0, 0.004, 0.0)), folds(vOwn + vec3(0.0, 0.0, 0.004))) - here;
          normal = normalize(normal - (normalMatrix * slope) * 2.6 * nearly);
        }
        diffuseColor.rgb *= 0.72 + 0.4 * crease;`);
  };
  material.customProgramCacheKey = () => 'crew cloth';
  return material;
}

/** Paint, or the coated glass of a visor, with the sky in it. */
function shiny(roughness: number, sky: number, options: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness, ...options });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        #if NUM_HEMI_LIGHTS > 0
        {
          vec3 seen = normalize(vViewPosition);
          vec3 back = reflect(-seen, normal);
          float up = smoothstep(-0.12, 0.2, dot(back, hemisphereLights[0].direction));
          float share = ${sky.toFixed(3)} + (1.0 - ${sky.toFixed(3)}) * 0.6 * pow(1.0 - max(dot(seen, normal), 0.0), 5.0);
          totalEmissiveRadiance += mix(hemisphereLights[0].groundColor * 0.18, hemisphereLights[0].skyColor * 0.5, up) * share;
        }
        #endif`);
  };
  material.customProgramCacheKey = () => `crew shiny ${sky}`;
  return material;
}

/** Half the size of a helmet, m: wide, high and deep. */
const SHELL = v(0.124, 0.133, 0.147);
/** A spot on the helmet's outside, `out` times as far from its middle. `round` is 0 in front and grows to the right, `down` runs from the top, rad. */
const onShell = (round: number, down: number, out = 1): Vector3 => {
  const [s, c] = [Math.sin(down), Math.cos(down)];
  const ears = 1 + 0.07 * Math.exp(-(((c * SHELL.y + 0.045) / 0.05) ** 2)) * Math.sin(round) ** 2;
  // Longer behind, and a little square across the top.
  return v(Math.sin(round) * s ** 0.92 * SHELL.x * ears * out, c * SHELL.y * out, -Math.cos(round) * s * SHELL.z * (Math.cos(round) < 0 ? 1.05 : 1) * out);
};
/** A part of a shell between two lines round it. */
function dome(out: number, from: (round: number) => number, to: (round: number) => number, half = Math.PI, columns = 40, rows = 9): BufferGeometry {
  const points: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= columns; i++) {
    const round = -half + (2 * half * i) / columns;
    for (let j = 0; j <= rows; j++) {
      points.push(...onShell(round, from(round) + ((to(round) - from(round)) * j) / rows, out).toArray());
      if (i === columns || j === rows) continue;
      const a = i * (rows + 1) + j;
      const b = a + rows + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(points, 3));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}
const step = (from: number, to: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
/** The helmet's edge: over the brow, down before the ears and round the neck. */
const brim = (round: number): number => { const a = Math.abs(round); return 1.28 + (2.36 - 1.28) * step(0.98, 1.3, a) - 0.12 * step(1.9, 2.7, a); };
const line = (points: readonly Vector3[], r: number, closed = false, sides = 6, along = points.length * 2): BufferGeometry => new TubeGeometry(new CatmullRomCurve3([...points], closed), along, r, sides, closed);
/** Where the neck bends, from the middle of the helmet, and where the hose leaves the mask. */
const NAPE = v(0, -0.1, 0.03);
const MOUTH = v(0.004, -0.118, -0.128);

/** Head, helmet, visor and mask, about the nape. */
function helmet({ helmet: color, cover, mask, skin: face, sight }: Outfit, paint: MeshStandardMaterial, glass: MeshStandardMaterial): Group {
  const head = new Group();
  const kit = new Kit();
  kit.add(dome(1, () => 0.001, brim), color);
  kit.add(dome(0.9, () => 1.0, (r) => brim(r) - 0.02, Math.PI, 28, 3), DARK);
  // A rubber edge all round, and the face in it.
  kit.add(line(Array.from({ length: 36 }, (_, i) => { const r = -Math.PI + (i * Math.PI) / 18; return onShell(r, brim(r), 0.985); }), 0.0062, true, 6, 72), DARK);
  kit.add(new SphereGeometry(1, 20, 14).scale(0.081, 0.106, 0.098).translate(0, -0.03, -0.022), face);
  for (const s of [-1, 1]) {
    // Ear cups under the shell, the pivot of the visor, and the catch of the mask.
    kit.add(new SphereGeometry(1, 16, 10).scale(0.019, 0.05, 0.043).translate(s * 0.121, -0.048, 0.012), color);
    kit.add(new CylinderGeometry(0.013, 0.015, 0.011, 14).rotateZ(Math.PI / 2).translate(s * 0.133, 0.012, -0.022), DARK);
    kit.add(new RoundedBoxGeometry(0.012, 0.022, 0.034, 1, 0.004).rotateY(s * 0.55).translate(s * 0.113, -0.058, -0.052), METAL);
    // The straps, two on each side.
    for (const y of [0, 0.02]) kit.add(between(v(s * 0.112, -0.064 + y, -0.058), v(s * 0.046, -0.078 + y * 1.6, -0.125), 0.0048, 6), DARK);
  }
  // The mask: soft over the nose, a hard shell, its valves, and the cable of the microphone.
  kit.add(skin([[-0.066, -0.066, 0.06, 0.062], [-0.092, -0.068, 0.056, 0.06], [-0.118, -0.073, 0.048, 0.052], [-0.142, -0.08, 0.037, 0.039], [-0.158, -0.085, 0.026, 0.027]].map(([z, y, wide, deep]) => ({ at: v(0, y!, z!), wide: wide!, deep: deep! })), undefined, 18), mask);
  kit.add(new SphereGeometry(1, 12, 10).scale(0.02, 0.034, 0.026).rotateX(0.35).translate(0, -0.03, -0.118), mask);
  kit.add(new CylinderGeometry(0.021, 0.024, 0.016, 16).rotateX(Math.PI / 2 - 0.12).translate(0, -0.087, -0.163), DARK);
  kit.add(new CylinderGeometry(0.013, 0.013, 0.004, 12).rotateX(Math.PI / 2 - 0.12).translate(0, -0.088, -0.173), METAL);
  for (const s of [-1, 1]) kit.add(new CylinderGeometry(0.0125, 0.0145, 0.014, 12).rotateX(Math.PI / 2).rotateY(-s * 0.75).translate(s * 0.036, -0.092, -0.138), DARK);
  kit.add(between(v(0, -0.1, -0.142), MOUTH, 0.018, 10), DARK);
  kit.add(line([v(-0.03, -0.085, -0.135), v(-0.07, -0.115, -0.1), v(-0.1, -0.11, -0.03)], 0.0035), DARK);

  // What the visor slides up under, on top of the shell.
  const deep = sight === 'housing' ? 1.115 : 1.062;
  const low = sight === 'housing' ? 1.12 : 0.98;
  const front = (r: number): number => low + 0.12 * step(0.5, 1.2, Math.abs(r));
  const back = (r: number): number => (sight === 'housing' ? 0.42 : 0.5) + 0.35 * step(0.55, 1.2, Math.abs(r));
  kit.add(dome(deep, back, front, 1.22, 26, 5), cover);
  // Its edges, down to the helmet.
  const rim = [...Array.from({ length: 14 }, (_, i) => -1.22 + (i * 2.44) / 13).map((r) => onShell(r, front(r), deep - 0.02)), ...Array.from({ length: 14 }, (_, i) => 1.22 - (i * 2.44) / 13).map((r) => onShell(r, back(r), deep - 0.03))];
  kit.add(line(rim, sight === 'housing' ? 0.0085 : 0.005, true, 6, 56), cover);
  if (sight === 'housing') {
    // The electronics of the sight, and its cable down the back.
    kit.add(new RoundedBoxGeometry(0.062, 0.026, 0.05, 1, 0.01).rotateX(-0.35).translate(0, 0.139, -0.055), cover);
    kit.add(line([v(0.02, 0.137, 0.03), v(0.05, 0.1, 0.115), v(0.055, 0.0, 0.158), v(0.05, -0.09, 0.14)], 0.0055), DARK);
  } else if (sight === 'rail') {
    kit.add(line([onShell(0, 0.35, 1.07), onShell(0, 0.62, 1.085), onShell(0, 0.95, 1.08)], 0.006), DARK);
    kit.add(new RoundedBoxGeometry(0.022, 0.016, 0.02, 1, 0.005).translate(...onShell(0, 0.93, 1.1).toArray()), DARK);
  } else {
    // The sight that shows a pilot's missiles where to look, on an arm before the right eye.
    kit.add(new RoundedBoxGeometry(0.05, 0.034, 0.042, 1, 0.009).rotateX(0.45).translate(0.03, 0.105, -0.122), DARK);
    kit.add(new CylinderGeometry(0.013, 0.015, 0.034, 14).rotateX(0.35).translate(0.034, 0.072, -0.152), DARK);
  }
  const shell = new Mesh(kit.mesh().geometry, paint);
  shell.name = 'helmet';
  const visor = new Kit();
  const cheek = (r: number): number => 1.92 - 0.24 * Math.exp(-((r / 0.24) ** 2)) - 0.12 * step(0.8, 1.2, Math.abs(r));
  visor.add(dome(sight === 'housing' ? 1.095 : 1.045, (r) => front(r) - 0.12, cheek, 1.2, 26, 8), 0x0c1014);
  const pane = new Mesh(visor.mesh().geometry, glass);
  pane.name = 'visor';
  for (const part of [shell, pane]) part.position.copy(NAPE).negate();
  head.add(shell, pane);
  return head;
}

/** A pilot's own directions: up the back, and the way the chest faces. */
function frameOf({ shoulders, hips }: CrewSpec): { low: Vector3; spine: Vector3; up: Vector3; ahead: Vector3 } {
  const low = v(0, hips[0], hips[1]);
  const spine = v(0, shoulders[0], shoulders[1]).sub(low);
  const up = spine.clone().normalize();
  const ahead = new Vector3().crossVectors(up, v(1, 0, 0)).normalize();
  if (ahead.z > 0) ahead.negate();
  return { low, spine, up, ahead };
}

/** A box that lies on the chest or a limb. */
const plate = (at: Vector3, across: Vector3, up: Vector3, w: number, h: number, d: number, round = 0.004): BufferGeometry =>
  new RoundedBoxGeometry(w, h, d, 1, Math.min(round, Math.min(w, h, d) * 0.45)).applyMatrix4(new Matrix4().makeBasis(across, up, new Vector3().crossVectors(across, up)).setPosition(at));

/** Chest, vest, collar and harness, about the hips. */
function torso(spec: CrewSpec, material: MeshStandardMaterial): Mesh {
  const { suit, vest, collar, skin: neck } = spec.outfit;
  const kit = new Kit();
  const { spine, up, ahead } = frameOf(spec);
  const right = v(1, 0, 0);
  const at = (share: number, out = 0, x = 0): Vector3 => new Vector3().addScaledVector(spine, share).addScaledVector(ahead, out).setX(x);
  const rings = (list: readonly (readonly number[])[], out = 0): BufferGeometry => skin(list.map(([share, wide, deep]) => ({ at: at(share!, out), wide: wide!, deep: deep! })), undefined, 26);
  kit.add(rings([[-0.16, 0.135, 0.095], [-0.05, 0.168, 0.117], [0.12, 0.163, 0.112], [0.3, 0.158, 0.111], [0.55, 0.176, 0.12], [0.76, 0.196, 0.121], [0.9, 0.203, 0.11], [1.0, 0.18, 0.095], [1.07, 0.128, 0.081], [1.13, 0.085, 0.071]]), suit);
  // The survival vest, laced at the sides.
  kit.add(rings([[0.26, 0.163, 0.119], [0.29, 0.172, 0.13], [0.55, 0.19, 0.137], [0.76, 0.205, 0.136], [0.9, 0.192, 0.122], [0.98, 0.14, 0.101]]), vest);
  // The neck in the collar of the suit.
  const nape = v(...spec.head).add(NAPE).sub(v(0, spec.hips[0], spec.hips[1]));
  const throat = at(1.1, 0.006);
  kit.add(skin([{ at: at(1.03), wide: 0.088, deep: 0.075 }, { at: throat, wide: 0.071, deep: 0.069 }, { at: throat.clone().lerp(nape, 0.42), wide: 0.067, deep: 0.068 }, { at: throat.clone().lerp(nape, 0.5), wide: 0.06, deep: 0.061 }], undefined, 18), suit);
  kit.add(skin([{ at: throat, wide: 0.058, deep: 0.06 }, { at: nape.clone().add(v(0, 0.03, 0)), wide: 0.057, deep: 0.061 }], undefined, 16), neck);
  // The life jacket, folded up in a horseshoe round the neck and down the chest.
  const shoe = [at(0.6, 0.142, -0.088), at(0.76, 0.155, -0.098), at(0.92, 0.134, -0.108), at(1.05, 0.064, -0.112), at(1.11, -0.018, -0.1), at(1.135, -0.076, -0.052), at(1.14, -0.092, 0)];
  kit.add(line([...shoe, ...shoe.slice(0, -1).reverse().map((p) => p.clone().setX(-p.x))], 0.029, false, 10, 44), collar);
  for (const s of [-1, 1]) kit.add(new SphereGeometry(0.029, 10, 8).translate(...at(0.6, 0.142, s * 0.088).toArray()), collar);
  const strap = (points: readonly Vector3[], wide: number): void => {
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i]!, points[i + 1]!];
      const along = b.clone().sub(a);
      const long = along.length() + 0.01;
      along.normalize();
      kit.add(plate(a.clone().lerp(b, 0.5), new Vector3().crossVectors(along, ahead).normalize(), along, wide, long, 0.007), STRAP);
    }
  };
  for (const s of [-1, 1]) {
    // From the seat over the shoulders to the buckles, and on down to the lap.
    strap([at(1.12, -0.1, s * 0.058), at(1.12, -0.03, s * 0.07), at(1.06, 0.075, s * 0.074), at(0.95, 0.14, s * 0.07), at(0.86, 0.163, s * 0.062)], 0.042);
    strap([at(0.86, 0.163, s * 0.062), at(0.62, 0.149, s * 0.048), at(0.36, 0.14, s * 0.03), at(0.16, 0.127, s * 0.012)], 0.036);
    kit.add(plate(at(0.86, 0.169, s * 0.062), right, up, 0.05, 0.034, 0.014), METAL);
    kit.add(plate(at(0.86, 0.177, s * 0.062), right, up, 0.024, 0.016, 0.01), DARK);
    // Pockets with flaps.
    kit.add(plate(at(0.42, 0.132, s * 0.112), v(1, 0, 0).applyAxisAngle(up, -s * 0.5), up, 0.074, 0.092, 0.036, 0.01), vest);
    kit.add(plate(at(0.51, 0.146, s * 0.114), v(1, 0, 0).applyAxisAngle(up, -s * 0.5), up, 0.078, 0.03, 0.014, 0.005), collar);
    // The muscle from the neck to the shoulder, and the shoulder.
    kit.add(between(at(1.07, -0.005, s * 0.06), at(0.985, -0.004, s * 0.17), 0.05, 12), suit);
    kit.add(new SphereGeometry(1, 16, 12).scale(0.068, 0.066, 0.072).translate(...at(0.93, 0, s * (SHOULDER - 0.004)).toArray()), suit);
  }
  strap([at(0.7, 0.152, -0.075), at(0.7, 0.158, 0), at(0.7, 0.152, 0.075)], 0.024);
  kit.add(plate(at(0.7, 0.163, 0), right, up, 0.036, 0.03, 0.012), METAL);
  // A radio with its aerial, and a name over the heart.
  kit.add(plate(at(0.47, 0.157, 0.112), right, up, 0.04, 0.07, 0.026, 0.006), DARK);
  kit.add(between(at(0.56, 0.158, 0.124), at(0.74, 0.164, 0.13), 0.0035, 6), DARK);
  kit.add(plate(at(0.63, 0.146, -0.128), v(1, 0, 0).applyAxisAngle(up, 0.35), up, 0.052, 0.022, 0.006), 0x23261f);
  kit.add(plate(at(0.63, 0.1495, -0.129), v(1, 0, 0).applyAxisAngle(up, 0.35), up, 0.04, 0.005, 0.004), 0xb59a4c);
  const mesh = new Mesh(kit.mesh().geometry, material);
  mesh.name = 'chest';
  return mesh;
}

/** Hips, legs in anti-G trousers, boots, and the belt over the lap, which never move. */
function legs(spec: CrewSpec, material: MeshStandardMaterial): Mesh {
  const { suit, trousers } = spec.outfit;
  const kit = new Kit();
  const { low, spine, ahead } = frameOf(spec);
  /** Darker down in the footwell. */
  const dim = (_: number, y: number): number => 0.5 + 0.5 * step(low.y - 0.25, low.y + 0.12, y);
  const at = (share: number, out = 0, x = 0): Vector3 => low.clone().addScaledVector(spine, share).addScaledVector(ahead, out).setX(x);
  kit.add(skin([{ at: at(-0.2), wide: 0.13, deep: 0.1 }, { at: at(-0.08, 0.01), wide: 0.178, deep: 0.128 }, { at: at(0.08), wide: 0.172, deep: 0.122 }, { at: at(0.2), wide: 0.155, deep: 0.106 }], undefined, 24), suit, dim);
  for (const s of [-1, 1]) {
    const [hip, foot] = [at(0, 0.02, s * 0.095), v(s * 0.13, spec.feet[0], spec.feet[1])];
    const knee = bend(hip, foot, LEG.thigh, LEG.shin, v(s * 0.35, 1, 0), new Vector3());
    const rings = (a: Vector3, b: Vector3, list: readonly (readonly [number, number])[]): BufferGeometry => skin(list.map(([t, r]) => ({ at: a.clone().lerp(b, t), wide: r, deep: r })), undefined, 16);
    kit.add(rings(hip, knee, [[-0.08, 0.07], [0.06, 0.088], [0.3, 0.09], [0.62, 0.078], [0.84, 0.068], [0.95, 0.069], [1.05, 0.055]]), suit, dim);
    kit.add(rings(knee, foot, [[-0.06, 0.055], [0.06, 0.067], [0.16, 0.063], [0.36, 0.066], [0.6, 0.056], [0.85, 0.05]]), suit, dim);
    // The bladders squeeze thigh and calf in a hard turn; the knee is free.
    kit.add(rings(hip, knee, [[0.2, 0.088], [0.22, 0.1], [0.4, 0.099], [0.62, 0.09], [0.78, 0.082], [0.8, 0.07]]), trousers, dim);
    kit.add(rings(knee, foot, [[0.18, 0.062], [0.2, 0.074], [0.38, 0.076], [0.62, 0.066], [0.7, 0.064], [0.72, 0.054]]), trousers, dim);
    const [long, side] = [knee.clone().sub(hip).normalize(), v(1, 0, 0)];
    const over = new Vector3().crossVectors(side, long).normalize();
    if (over.y < 0) over.negate();
    // Its zip, a pocket for the shin, and a board with the flight's notes on the right thigh.
    kit.add(between(hip.clone().lerp(knee, 0.26).add(v(-s * 0.06, 0.077, 0)), hip.clone().lerp(knee, 0.76).add(v(-s * 0.05, 0.062, 0)), 0.004, 5), METAL, dim);
    kit.add(plate(knee.clone().lerp(foot, 0.42).add(v(s * 0.058, 0, -0.045)), side, foot.clone().sub(knee).normalize().negate(), 0.05, 0.13, 0.02, 0.006), trousers, dim);
    if (s > 0) {
      const spot = hip.clone().lerp(knee, 0.62);
      kit.add(plate(spot.clone().addScaledVector(over, 0.099), side, long, 0.125, 0.19, 0.012), DARK);
      kit.add(plate(spot.clone().addScaledVector(over, 0.1065), side, long, 0.108, 0.165, 0.005, 0.002), 0xcfccba);
      for (const t of [-0.05, -0.02, 0.01, 0.04]) kit.add(plate(spot.clone().addScaledVector(over, 0.1095).addScaledVector(long, t), side, long, 0.08, 0.004, 0.002, 0.0008), 0x55574f);
    }
    // Boots with soles and laces.
    kit.add(rings(knee, foot, [[0.74, 0.058], [0.76, 0.062], [0.9, 0.057], [1.0, 0.052]]), DARK, dim);
    const toe = new Matrix4().makeRotationX(-0.35).setPosition(foot.x, foot.y + 0.05, foot.z - 0.03);
    kit.add(skin([[-0.09, 0.034, 0.03], [-0.06, 0.046, 0.043], [0.02, 0.045, 0.045], [0.09, 0.05, 0.036], [0.135, 0.044, 0.028], [0.155, 0.028, 0.018]].map(([y, wide, deep]) => ({ at: v(0, y!, -(0.045 - deep!) * 0.4), wide: wide!, deep: deep! })), undefined, 14).applyMatrix4(toe), 0x231d19, dim);
    kit.add(new RoundedBoxGeometry(0.09, 0.25, 0.018, 1, 0.007).translate(0, 0.03, -0.042).applyMatrix4(toe), 0x0f1011, dim);
  }
  const strap = (points: readonly Vector3[]): void => points.slice(1).forEach((b, i) => {
    const a = points[i]!;
    const along = b.clone().sub(a).normalize();
    kit.add(plate(a.clone().lerp(b, 0.5), new Vector3().crossVectors(along, ahead).normalize(), along, 0.045, a.distanceTo(b) + 0.01, 0.007), STRAP);
  });
  for (const s of [-1, 1]) strap([at(0.02, 0, s * 0.19), at(0.08, 0.1, s * 0.15), at(0.14, 0.135, s * 0.07), at(0.15, 0.14, s * 0.012)]);
  kit.add(new CylinderGeometry(0.03, 0.033, 0.02, 18).applyMatrix4(new Matrix4().makeBasis(v(1, 0, 0), ahead, v(1, 0, 0).cross(ahead)).setPosition(at(0.15, 0.146))), METAL);
  const mesh = new Mesh(kit.mesh().geometry, material);
  mesh.name = 'legs';
  return mesh;
}

/** An arm in two halves that reaches for a spot. */
function arm(frame: Group, side: 1 | -1, { suit, glove, vest, flag, standing }: Outfit, material: MeshStandardMaterial): (shoulder: Vector3, hand: Vector3) => void {
  const [upperKit, foreKit] = [new Kit(), new Kit()];
  upperKit.add(limb([[-0.05, 0.04], [-0.02, 0.062], [0.04, 0.069], [0.13, 0.062], [0.2, 0.056], [0.25, 0.058], [ARM.upper, 0.052], [ARM.upper + 0.035, 0.036]]), suit);
  // The flag on the outside of the shoulder, and a pocket for pens.
  // The arm hangs down, so stripes that lie are stacked along it.
  flag.forEach((color, i) => {
    const k = (i - 1) * 0.0165;
    upperKit.add(new RoundedBoxGeometry(0.004, standing ? 0.0165 : 0.05, standing ? 0.036 : 0.0165, 1, 0.001).translate(side * 0.0655, standing ? k : 0, 0.095 + (standing ? 0 : k)), color);
  });
  if (side < 0) upperKit.add(new RoundedBoxGeometry(0.014, 0.05, 0.08, 1, 0.005).translate(side * 0.058, 0, 0.19), vest);
  foreKit.add(limb([[-0.02, 0.036], [0.01, 0.052], [0.06, 0.055], [0.13, 0.05], [0.2, 0.043], [0.235, 0.043], [0.25, 0.036]]), suit);
  // The glove over the cuff, closed round a grip: the back of the hand, the fingers in two joints, and the thumb inboard.
  foreKit.add(limb([[0.205, 0.04], [0.215, 0.047], [0.25, 0.044], [0.285, 0.034], [0.3, 0.033]]), glove);
  foreKit.add(new RoundedBoxGeometry(0.012, 0.05, 0.022, 1, 0.004).translate(side * 0.038, 0, 0.268), DARK);
  foreKit.add(skin([[0.28, 0.026, 0.032], [0.305, 0.024, 0.039], [0.345, 0.022, 0.043], [0.375, 0.018, 0.041], [0.387, 0.011, 0.035]].map(([z, wide, deep]) => ({ at: v(side * 0.017, 0.002, z!), wide: wide!, deep: deep! })), undefined, 14), glove);
  for (let i = 0; i < 4; i++) {
    const [y, r] = [0.031 - i * 0.0205, i === 3 ? 0.0085 : 0.0098];
    const [a, b, c] = [v(side * 0.018, y, 0.378), v(-side * 0.021, y - 0.002, 0.391 - (i === 3 ? 0.006 : 0)), v(-side * 0.034, y - 0.004, 0.36)];
    foreKit.add(between(a, b, r), glove);
    foreKit.add(between(b, c, r * 0.93), glove);
    foreKit.add(new SphereGeometry(r * 1.06, 8, 6).translate(b.x, b.y, b.z), glove);
  }
  foreKit.add(between(v(0, 0.03, 0.31), v(-side * 0.028, 0.049, 0.335), 0.0125), glove);
  foreKit.add(between(v(-side * 0.028, 0.049, 0.335), v(-side * 0.03, 0.053, 0.366), 0.0105), glove);
  const [upper, fore] = [new Mesh(upperKit.mesh().geometry, material), new Mesh(foreKit.mesh().geometry, material)];
  const name = side > 0 ? 'right' : 'left';
  [upper.name, fore.name] = [`${name}-arm`, `${name}-hand`];
  frame.add(upper, fore);
  const [elbow, target, pole] = [new Vector3(), new Vector3(), v(side * 0.42, -1, 0.25).normalize()];
  const turn = new Matrix4();
  const sky = v(0, 1, 0);
  const aim = (mesh: Mesh, from: Vector3, to: Vector3): void => {
    mesh.position.copy(from);
    // `lookAt` points +Z from its second spot to its first.
    mesh.quaternion.setFromRotationMatrix(turn.lookAt(to, from, sky));
  };
  return (shoulder, hand) => {
    bend(shoulder, target.copy(hand), ARM.upper, ARM.fore, pole, elbow);
    aim(upper, shoulder, elbow);
    aim(fore, elbow, target);
  };
}

/** The ribbed hose from the mask to the vest: it bends as the head turns. */
class Hose {
  readonly mesh: Mesh;
  private readonly at: BufferAttribute;
  private readonly out: BufferAttribute;
  private readonly curve = new CatmullRomCurve3([v(0, 0, 0), v(0, 0, 0), v(0, 0, 0), v(0, 0, 0)]);

  constructor(material: MeshStandardMaterial) {
    const shape = new BufferGeometry();
    const count = (Hose.RINGS + 1) * Hose.SIDES;
    this.at = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
    this.out = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
    shape.setAttribute('position', this.at).setAttribute('normal', this.out);
    // The ribs, light and dark.
    shape.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, (_, i) => { const k = Math.floor(i / Hose.SIDES) % 2 ? 0.035 : 0.012; return [k, k, k]; }).flat(), 3));
    const index: number[] = [];
    for (let r = 0; r < Hose.RINGS; r++) for (let i = 0; i < Hose.SIDES; i++) {
      const [a, b] = [r * Hose.SIDES + i, r * Hose.SIDES + ((i + 1) % Hose.SIDES)];
      index.push(a, b, a + Hose.SIDES, b, b + Hose.SIDES, a + Hose.SIDES);
    }
    this.mesh = new Mesh(shape.setIndex(index), material);
    this.mesh.name = 'hose';
    this.mesh.frustumCulled = false;
  }

  /** `down` is the way it leaves the mask. */
  lay(from: Vector3, down: Vector3, to: Vector3, ahead: Vector3): void {
    const [a, b, c, d] = this.curve.points as [Vector3, Vector3, Vector3, Vector3];
    a.copy(from);
    b.copy(from).addScaledVector(down, 0.07);
    c.copy(to).addScaledVector(ahead, 0.045).add(this.lift);
    d.copy(to);
    for (let r = 0; r <= Hose.RINGS; r++) {
      const t = r / Hose.RINGS;
      this.curve.getPoint(t, this.p);
      this.curve.getTangent(t, this.way);
      this.side.set(0, 0, 1).cross(this.way).normalize();
      this.other.crossVectors(this.way, this.side);
      const wide = r % 2 ? 0.0165 : 0.0138;
      for (let i = 0; i < Hose.SIDES; i++) {
        const angle = (i * 2 * Math.PI) / Hose.SIDES;
        const [s, k] = [Math.sin(angle), Math.cos(angle)];
        const [x, y, z] = [this.side.x * k + this.other.x * s, this.side.y * k + this.other.y * s, this.side.z * k + this.other.z * s];
        const n = r * Hose.SIDES + i;
        this.out.setXYZ(n, x, y, z);
        this.at.setXYZ(n, this.p.x + x * wide, this.p.y + y * wide, this.p.z + z * wide);
      }
    }
    this.at.needsUpdate = this.out.needsUpdate = true;
  }

  private static readonly RINGS = 26;
  private static readonly SIDES = 8;
  private readonly lift = v(0, 0.05, 0);
  private readonly p = new Vector3();
  private readonly way = new Vector3();
  private readonly side = new Vector3();
  private readonly other = new Vector3();
}

const clamp = (x: number, low: number, high: number): number => Math.max(low, Math.min(high, x));
const chance = (n: number): number => { const s = Math.sin(n * 91.7 + 11.3) * 43758.5; return s - Math.floor(s); };
/** Where somebody looks who has nothing special to look at: ahead for a while, then a glance to a side or at the instruments. */
export function glance(time: number, seed: number): { yaw: number; pitch: number } {
  const n = Math.floor(time / 3.2 + seed * 0.37) + seed * 57;
  if (chance(n) < 0.45) return { yaw: 0, pitch: 0 };
  return chance(n + 0.5) < 0.3 ? { yaw: 0.05, pitch: -0.3 } : { yaw: (chance(n + 0.2) - 0.5) * 1.3, pitch: (chance(n + 0.7) - 0.3) * 0.25 };
}

/** How a person's head and shoulders are held, moving softly to where they should be. */
export class Posture {
  yaw = 0;
  pitch = 0;
  /** Leaning of the head to the right, rad. */
  tilt = 0;
  /** How far the G has pressed them down, -0.3 to 1. */
  sink = 0;

  constructor(private readonly seed: number) {}

  /** Without a motion they hold still, but for looking into a turn. */
  update({ pitch, roll, time, crew }: JetPose, own: boolean): void {
    const dt = crew ? Math.min(crew.dt, 0.1) : 1e9;
    const { g, roll: spin, look } = crew ?? { g: 1, roll: 0, look: null };
    const free = crew && Math.abs(g - 1) < 1.5 ? glance(time, this.seed) : { yaw: 0, pitch: 0 };
    // Into the turn and up along the path when pulling.
    const to = (own && look) || { yaw: free.yaw + roll * 0.3, pitch: free.pitch + Math.max(0, pitch) * 0.22 };
    const sink = clamp((g - 1) / 8, -0.3, 1);
    // A heavy head turns slowly.
    const quick = 1 - Math.exp(-dt * (look && own ? 11 : 5) * (1 - 0.45 * Math.max(0, sink)));
    this.yaw += (clamp(to.yaw, -TURN.yaw - TURN.shoulders, TURN.yaw + TURN.shoulders) - this.yaw) * quick;
    this.pitch += (clamp(to.pitch, -TURN.down, TURN.up) - this.pitch) * quick;
    this.sink += (sink - this.sink) * (1 - Math.exp(-dt * 6));
    // The head stays behind as the jet rolls away under it.
    this.tilt += (clamp(-spin * 0.035, -0.12, 0.12) - this.tilt) * (1 - Math.exp(-dt * 7));
  }
}

/** Seat a crew in a jet. `frame` has the pilot's eye at its origin; levers are looked up in `root`. Returns them, and what moves them. */
export function* seatCrew(root: Object3D, frame: Group, crew: readonly CrewSpec[]): Steps<{ crew: Group; move: (pose: JetPose) => void }> {
  const all = new Group();
  all.name = 'crew';
  frame.add(all);
  root.updateMatrixWorld(true);
  const home = frame.matrixWorld.clone().invert();
  /** Where a hand goes: a spot, or the grip of a lever, wherever that is now. */
  const holdOf = (what: string | Point): (() => Vector3) => {
    if (typeof what !== 'string') {
      const spot = v(...what);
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
  const [fabric, paint, glass] = [cloth(), shiny(0.38, 0.035), shiny(0.07, 0.16, { metalness: 0.2 })];
  const moves = yield* eachOf(crew, function* (spec, i) {
    const one = new Group();
    one.name = i ? 'second-crew' : 'pilot';
    all.add(one);
    const chest = new Group();
    chest.add(torso(spec, fabric));
    yield;
    const { low, ahead, up } = frameOf(spec);
    chest.position.copy(low);
    const head = helmet(spec.outfit, paint, glass);
    head.name = 'head';
    yield;
    const hose = new Hose(fabric);
    one.add(legs(spec, fabric), chest, head, hose.mesh);
    yield;
    /** From the hips, in the chest's own directions. */
    const nape = v(...spec.head).add(NAPE).sub(low);
    const plug = v(0, 0, 0).copy(up).multiplyScalar(frameOf(spec).spine.length() * 0.5).addScaledVector(ahead, 0.15).setX(0.062);
    const hold = { posture: new Posture(i + 1), lean: new Quaternion(), axis: v(1, 0, 0) };
    const arms = yield* each([[1, spec.right], [-1, spec.left]] as const, ([side, what]) => {
      const [reach, grip] = [arm(one, side, spec.outfit, fabric), holdOf(what)];
      const joint = frameOf(spec).spine.clone().multiplyScalar(0.93).setX(side * SHOULDER);
      const at = new Vector3();
      return () => reach(at.copy(joint).applyQuaternion(chest.quaternion).add(chest.position), grip());
    });
    const [mouth, down, end] = [new Vector3(), new Vector3(), new Vector3()];
    return (pose: JetPose): void => {
      const { posture, lean } = hold;
      posture.update(pose, i === 0);
      const { yaw, pitch, tilt, sink } = posture;
      // The neck does most of a turn, and the shoulders the rest.
      const twist = clamp(yaw * 0.12, -0.09, 0.09) + Math.sign(yaw) * Math.max(0, Math.abs(yaw) - TURN.yaw) * 0.6;
      chest.quaternion.setFromAxisAngle(up, -twist).multiply(lean.setFromAxisAngle(hold.axis, -sink * 0.035));
      chest.position.copy(low).addScaledVector(up, -Math.max(0, sink) * 0.012);
      head.position.copy(nape).applyQuaternion(chest.quaternion).add(chest.position);
      head.position.y -= sink * 0.008;
      head.rotation.set(pitch - Math.max(0, sink) * 0.1, -yaw, -tilt, 'YXZ');
      for (const move of arms) move();
      mouth.copy(MOUTH).sub(NAPE).applyQuaternion(head.quaternion).add(head.position);
      down.set(0, -1, -0.12).applyQuaternion(head.quaternion);
      end.copy(plug).applyQuaternion(chest.quaternion).add(chest.position);
      hose.lay(mouth, down, end, ahead);
    };
  });
  return { crew: all, move: (pose) => { for (const move of moves) move(pose); } };
}
