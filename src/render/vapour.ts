import {
  BufferAttribute, BufferGeometry, Data3DTexture, DataTexture, DataUtils, DoubleSide, DynamicDrawUsage, HalfFloatType, LinearFilter, Mesh, type Object3D, Quaternion, RGBAFormat, RGFormat, RepeatWrapping, type Scene, ShaderMaterial, Vector2, Vector3, Vector4,
} from 'three';
import type { AircraftSpec } from '../sim/aircraft';
import type { FlightState } from '../sim/flight';
import { seeded } from '../sim/math';
import { coolingAt, FRONT, FULLEST, JOIN, type Vapour, vapourOf } from '../sim/vapour';
import type { Palette } from './haze';

/** The cloud round a jet is cut into this many slices across the line of sight. */
const SLICES = 56;
/** Shreds in the cloud are at most so much colder than the rest. */
const MOST = 1.2;
/** Each gram of water in a cubic metre of air hides this much of what is behind a metre of it: 1.5 divided by the droplets' radius in thousandths of a millimetre, about 1 so soon after they form. */
const HIDES = 1.5;
/** The trail from a wingtip: points, metres between them, seconds until it is gone, and its width when young and old, m. */
const [POINTS, SPACING, LIFE] = [80, 4, 1.1];
const [THIN, WIDE] = [0.1, 0.5];
/** How quickly the cloud follows the wing, s. */
const EASE = 0.12;

const COLOUR_GLSL = /* glsl */ `
      uniform vec3 uHorizon;
      uniform float uNight;
      vec3 cloud() { return mix(uHorizon, vec3(1.0), 0.8 - 0.45 * uNight); }`;

/** Spots over one wing, across and along, at which it is found out how high and how deep the cloud can reach, and how much is added for what lies between them, m. */
const [ACROSS, ALONG, SPARE] = [7, 8, 1.2];

/**
 * The space the cloud can fill now, as seen from the jet: its middle and half its size, m, and whether there is any. `room` tells it more closely:
 * the lowest and highest cloud round each spot, `step` apart. Most of the box is empty, and nothing needs to be worked out there.
 */
export function cloudBox(shape: AircraftSpec['wing'], v: Vapour): { middle: Vector3; half: Vector3; any: boolean; room: Float32Array; step: Vector2 } {
  const [first, last] = [shape[0]!, shape[shape.length - 1]!];
  const [low, high] = [new Vector3(-0.5, -0.3, first[2] - 0.3), new Vector3(0.5, 0.3, first[2] + 1)];
  let any = false;
  const reach = (x: number, y: number, z: number): void => {
    any = true;
    high.set(Math.max(high.x, x + 1.2), Math.max(high.y, y + 0.6), Math.max(high.z, z + 1.2));
    low.y = Math.min(low.y, y - 0.6);
  };
  if (v.root * MOST > v.need) reach(first[0] + 2.5, first[1] + 1.8, first[3]);
  const wide = Math.max(last[0], v.cone * MOST > v.need ? v.wide * 1.6 : 0);
  const step = new Vector2(wide / (ACROSS - 1), (Math.max(first[3], last[3]) + 0.6 - first[2]) / (ALONG - 1));
  // Close to the wing there may always be some.
  const found = Array.from({ length: ACROSS * ALONG }, (): [number, number] => [0, 0.4]);
  for (let i = 0; i < ACROSS; i++) for (let k = 0; k < ALONG; k++) {
    const [x, z] = [step.x * i, first[2] + step.y * k];
    const spot = found[i * ALONG + k]!;
    if (v.root * MOST > v.need && x < first[0] + 2.5) spot[1] = first[1] + 1.8;
    for (const [side, way] of [[1, 1], [0, -1]] as const) for (let y = 0.4; y < 12 && coolingAt(shape, v, x, way * y, z) * MOST > v.need; y += 0.6) {
      reach(x, way * y, z);
      spot[side] = way * Math.max(way * spot[side], y);
    }
  }
  low.x = -high.x;
  // What the spots round it need counts for each too, because the cloud may be highest between two of them.
  const room = new Float32Array(ACROSS * ALONG * 2);
  for (let i = 0; i < ACROSS; i++) for (let k = 0; k < ALONG; k++) {
    let [least, most] = [0, 0];
    for (let a = Math.max(0, i - 1); a <= Math.min(ACROSS - 1, i + 1); a++) for (let b = Math.max(0, k - 1); b <= Math.min(ALONG - 1, k + 1); b++) {
      const [under, over] = found[a * ALONG + b]!;
      [least, most] = [Math.min(least, under), Math.max(most, over)];
    }
    room.set([least - SPARE, most + SPARE], 2 * (i * ALONG + k));
  }
  return { middle: new Vector3().addVectors(low, high).multiplyScalar(0.5), half: high.sub(low).multiplyScalar(0.5), any, room, step };
}

/** The wing's height, front and back from its root to its tip, evenly spaced, for the shader to look up. */
const PLACES = 128;
function wingLine(shape: AircraftSpec['wing']): DataTexture {
  const tip = shape[shape.length - 1]![0];
  const data = new Uint16Array(PLACES * 4);
  for (let i = 0; i < PLACES; i++) {
    const x = (tip * i) / (PLACES - 1);
    const n = Math.max(1, shape.findIndex((corner) => corner[0] >= x));
    const [a, b] = [shape[n - 1]!, shape[n]!];
    const t = Math.max(0, (x - a[0]) / (b[0] - a[0]));
    data.set([1, 2, 3].map((k) => DataUtils.toHalfFloat(a[k]! + (b[k]! - a[k]!) * t)), 4 * i);
  }
  const line = new DataTexture(data, PLACES, 1, RGBAFormat, HalfFloatType);
  line.minFilter = line.magFilter = LinearFilter;
  line.needsUpdate = true;
  return line;
}

/** Two patterns in a cube that repeats: soft random numbers, and billows (how near the closest of some scattered points is) that eat into the cloud's edges. */
function shreds(): Data3DTexture {
  const chance = seeded(7);
  const [size, cells] = [32, 5];
  const seeds = Array.from({ length: cells ** 3 }, () => [chance(), chance(), chance()] as const);
  const data = new Uint8Array(size ** 3 * 2);
  const wrap = (n: number): number => (n + cells) % cells;
  for (let i = 0; i < size ** 3; i++) {
    const at = [i % size, Math.floor(i / size) % size, Math.floor(i / size ** 2)].map((n) => (n / size) * cells) as [number, number, number];
    const cell = at.map(Math.floor) as [number, number, number];
    let near = 9;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
      const seed = seeds[wrap(cell[0] + a) + cells * (wrap(cell[1] + b) + cells * wrap(cell[2] + c))]!;
      near = Math.min(near, (cell[0] + a + seed[0] - at[0]) ** 2 + (cell[1] + b + seed[1] - at[1]) ** 2 + (cell[2] + c + seed[2] - at[2]) ** 2);
    }
    data[2 * i] = chance() * 255;
    data[2 * i + 1] = Math.min(1, Math.sqrt(near)) * 255;
  }
  const texture = new Data3DTexture(data, size, size, size);
  texture.format = RGFormat;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Squares that always face the camera, one behind the other, the farthest first. */
function slices(): BufferGeometry {
  const place = Array.from({ length: SLICES }, (_, i) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([x, y]) => [x!, y!, (i + 0.5) / SLICES])).flat();
  const index = Array.from({ length: SLICES }, (_, i) => [0, 1, 2, 0, 2, 3].map((k) => 4 * i + k)).flat();
  return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(place), 3)).setIndex(index);
}

/** The line of cloud a wingtip leaves in the air, turned to the camera. */
class Trail {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly points = Array.from({ length: POINTS }, () => ({ at: new Vector3(), age: LIFE, strength: 0 }));
  private readonly place = new Float32Array(POINTS * 6);
  private readonly look = new Float32Array(POINTS * 4);
  private readonly along = new Vector3();
  private readonly side = new Vector3();

  constructor(material: ShaderMaterial) {
    const geometry = new BufferGeometry();
    for (const [name, data, size] of [['position', this.place, 3], ['look', this.look, 2]] as const) geometry.setAttribute(name, new BufferAttribute(data, size).setUsage(DynamicDrawUsage));
    geometry.setIndex(Array.from({ length: POINTS - 1 }, (_, i) => [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2]).flat());
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  clear(): void {
    for (const point of this.points) point.strength = 0;
  }

  update(tip: Vector3, strength: number, dt: number, eye: Vector3): void {
    const { points } = this;
    // A new flight does not draw a line from the last one.
    if (points[0]!.at.distanceTo(tip) > 200) for (const point of points) Object.assign(point, { strength: 0 }).at.copy(tip);
    for (const point of points) point.age += dt;
    if (points[1]!.at.distanceTo(tip) > SPACING) {
      points.unshift(points.pop()!);
      points[0]!.at.copy(tip);
    }
    points[0]!.at.copy(tip);
    Object.assign(points[0]!, { age: 0, strength });
    let most = 0;
    points.forEach(({ at, age, strength: s }, i) => {
      const left = Math.max(0, 1 - age / LIFE);
      const [before, after] = [points[Math.max(0, i - 1)]!.at, points[Math.min(POINTS - 1, i + 1)]!.at];
      this.side.crossVectors(this.along.subVectors(after, before), this.side.subVectors(eye, at)).normalize().multiplyScalar((THIN + (WIDE - THIN) * (1 - left)) / 2);
      const alpha = s * left * (1 - i / POINTS);
      most = Math.max(most, alpha);
      for (const [k, sign] of [[0, -1], [1, 1]] as const) {
        const v = 2 * i + k;
        this.place.set([at.x + sign * this.side.x, at.y + sign * this.side.y, at.z + sign * this.side.z], v * 3);
        this.look.set([sign, alpha], v * 2);
      }
    });
    this.mesh.visible = most > 0.01;
    if (!this.mesh.visible) return;
    this.mesh.geometry.attributes['position']!.needsUpdate = true;
    this.mesh.geometry.attributes['look']!.needsUpdate = true;
  }
}

/** The cloud on one jet: over its wings, and behind their tips. */
export class JetVapour {
  private readonly body: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly trails: readonly [Trail, Trail];
  private spec: AircraftSpec | null = null;
  private readonly now: Vapour = { wing: 0, lift: 0, cone: 0, wide: 5, shock: 0.6, sharp: 0, depth: 4, squeeze: 1, kelvin: 288, moist: 10, grow: 1, tip: 0, root: 0, burst: 9, need: 99, water: 0 };
  private readonly tip = new Vector3();
  private readonly turn = new Quaternion();

  constructor(scene: Scene, private readonly palette: Palette) {
    const shared = { transparent: true, depthWrite: false, side: DoubleSide };
    const light = { uHorizon: palette.uHorizon, uNight: palette.uNight };
    this.body = new Mesh(slices(), new ShaderMaterial({
      ...shared,
      uniforms: {
        ...light, uShreds: { value: shreds() }, uInner: { value: new Vector4() }, uTip: { value: 5 }, uLine: { value: null as DataTexture | null }, uRoom: { value: new Float32Array(ACROSS * ALONG * 2) }, uStep: { value: new Vector2(1, 1) }, uMiddle: { value: new Vector3() }, uHalf: { value: new Vector3() },
        uWing: { value: 0 }, uLift: { value: 0 }, uCone: { value: 0 }, uWide: { value: 5 }, uShock: { value: 0.6 }, uSharp: { value: 0 }, uDepth: { value: 4 }, uSqueeze: { value: 1 }, uKelvin: { value: 288 }, uMoist: { value: 10 }, uGrow: { value: 1 }, uRoot: { value: 0 }, uBurst: { value: 9 }, uNeed: { value: 99 }, uTime: { value: 0 }, uFrame: { value: 0 }, uToSun: { value: new Vector3(0, 1, 0) },
      },
      vertexShader: /* glsl */ `
        uniform vec3 uMiddle;
        uniform vec3 uHalf;
        varying vec3 vAt;
        varying vec3 vWay;
        varying float vStep;
        void main() {
          // The box round the cloud, measured across, up and along the line of sight.
          mat3 turn = mat3(modelViewMatrix);
          vec3 reach = abs(turn[0]) * uHalf.x + abs(turn[1]) * uHalf.y + abs(turn[2]) * uHalf.z;
          vec3 eye = (modelViewMatrix * vec4(uMiddle, 1.0)).xyz + vec3(position.xy, position.z * 2.0 - 1.0) * reach;
          vAt = transpose(turn) * (eye - modelViewMatrix[3].xyz);
          vWay = vec3(turn[0].z, turn[1].z, turn[2].z);
          vStep = 2.0 * reach.z / ${SLICES.toFixed(1)};
          gl_Position = projectionMatrix * vec4(eye, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D uShreds;
        uniform vec4 uInner;
        uniform float uTip;
        uniform sampler2D uLine;
        uniform vec2 uRoom[${ACROSS * ALONG}];
        uniform vec2 uStep;
        uniform float uWing;
        uniform float uLift;
        uniform float uCone;
        uniform float uWide;
        uniform float uShock;
        uniform float uSharp;
        uniform float uDepth;
        uniform float uSqueeze;
        uniform float uKelvin;
        uniform float uMoist;
        uniform float uGrow;
        uniform float uRoot;
        uniform float uBurst;
        uniform float uNeed;
        uniform float uTime;
        uniform float uFrame;
        uniform vec3 uToSun;
        varying vec3 vAt;
        varying vec3 vWay;
        varying float vStep;
        ${COLOUR_GLSL}
        float behind;
        // The sum of atan(c / high) and atan((length - c) / high), in one.
        float angle(float c, float length, float high) { return atan(length * high, high * high - c * (length - c)) / 3.14159; }
        /** How far the air has cooled here, K, and in behind how far it has come since it began to. The same sums as in coolingAt. */
        float cooled(vec3 p) {
          float x = abs(p.x);
          float tip = uTip;
          vec3 wing = textureLod(uLine, vec2((min(1.0, x / tip) * ${(PLACES - 1).toFixed(1)} + 0.5) / ${PLACES.toFixed(1)}, 0.5), 0.0).rgb;
          float h = p.y - wing.x;
          float c = p.z - wing.y;
          float chord = wing.z - wing.y;
          float wall = uShock * chord - 0.5 * (1.0 - uSharp) * max(h, 0.0);
          float soft = 0.12 + 0.2 * chord * (1.0 - uSharp);
          float above = smoothstep(0.02, 0.25, h);
          float lift = 0.0;
          // Outside the tips and behind the shock wave all this comes to nothing.
          if (x < tip && c < wall + soft && max(uLift, uWing) > 0.0) {
            float high = uSqueeze * abs(h) + 0.05;
            float side = min(1.0, x / tip);
            float fill = smoothstep(0.0, 0.5 * tip, abs(h));
            float spread = mix(0.45 + 0.75 * smoothstep(0.0, 0.5, side), min(${FULLEST.toFixed(2)}, uDepth / chord), fill) * sqrt(max(0.0, 1.0 - side * side)) * (1.0 - smoothstep(tip - 0.1, tip + 0.4, x)) / length(vec2(1.0, h / tip));
            lift = spread * (uLift * angle(c, (1.0 - max(0.0, 1.0 - uShock) * uSharp) * chord, high) * (2.0 * above - 1.0) + max(0.0, uWing - uLift) * angle(c, ${FRONT.toFixed(2)} * chord, high) * above) * (1.0 - smoothstep(wall - soft, wall + soft, c));
          }
          vec4 root = uInner;
          float d = p.z - root.z;
          float start = 0.25 * (root.w - root.z);
          float along = (d - start) / (uShock * (root.w - root.z) - start);
          if (uCone > 0.0 && along > -0.1 && along < 1.02) {
            float cone = uCone * (0.55 + 0.45 * clamp(along, 0.0, 1.0)) * smoothstep(-0.1, 0.05, along) * (1.0 - smoothstep(0.98, 1.02, along)) / length(vec2(1.0, length(vec2(p.x, p.y - root.y)) / uWide));
            lift = pow(pow(max(lift, 0.0), ${JOIN.toFixed(1)}) + pow(cone, ${JOIN.toFixed(1)}), ${(1 / JOIN).toFixed(4)}) + min(lift, 0.0);
          }
          float core = 0.0;
          // The whirl from the front of the wing root: a hollow core that widens until it bursts, where its cloud is gone.
          float r = (0.2 + 0.05 * max(d, 0.0)) * (1.0 + 0.35 * smoothstep(uBurst - 2.5, uBurst + 1.0, d));
          vec2 off = vec2(x - root.x - 0.22 * d, p.y - root.y - 0.18 - 0.1 * d);
          float q = dot(off, off) / (r * r);
          // Thin threads wind round it; much colder than the need it looks no different, and its end is torn.
          if (d > 0.0 && d < uBurst + 3.7 && h > 0.02 && q < 14.0 && uRoot > 0.0) {
            float threads = 1.0 + 0.1 * sin(2.0 * atan(off.y, off.x) * sign(p.x) + 3.2 * d - 9.0 * uTime);
            core = min(uRoot, 2.1 * uNeed) * threads * exp(-0.8 * q) * (1.0 - 0.45 * exp(-9.0 * q)) * smoothstep(0.0, 0.7, d) * (1.0 - smoothstep(uBurst - 3.5, uBurst + 3.7, d)) * (1.0 - smoothstep(0.35, 1.2, d / (root.w - root.z))) * above;
          }
          behind = max(0.0, core > lift ? d : max(c, 0.0) + 0.3 * max(h, 0.0));
          return max(lift, core);
        }
        /** Water that has left the air as droplets when it is this cold, g in a cubic metre. The heat this frees keeps about half of it back. */
        float drops(float cold) {
          float t = uKelvin - min(cold, 80.0);
          return max(0.0, uMoist * pow(t / uKelvin, 3.5) - 6.112 * exp(17.62 * (t - 273.15) / (t - 30.03))) * 216.7 / t * 0.5;
        }
        void main() {
          // Each pixel looks a little nearer or farther than its slice, another each frame, so that the slices cannot be seen.
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFrame, vec2(0.06711056, 0.00583715))));
          vec3 p = vAt + vWay * (grain - 0.5) * vStep * 0.7;
          // Under Windows a pixel that is thrown away is still worked out to the end, unless it returns.
          // Most of the box is empty: there is nothing to work out above and below the cloud.
          ivec2 spot = ivec2(clamp(vec2(abs(p.x), p.z - uInner.z) / uStep + 0.5, vec2(0.0), vec2(${(ACROSS - 1).toFixed(1)}, ${(ALONG - 1).toFixed(1)})));
          vec2 room = uRoom[spot.x * ${ALONG} + spot.y];
          if (p.y < room.x || p.y > room.y) { discard; return; }
          float cold = cooled(p);
          float since = behind;
          if (cold * ${MOST} < uNeed) { discard; return; }
          // Shreds stream along with the air. Read at a set level: a plain read compares neighbouring pixels, and for that the sums would be done for every pixel, cloud or not.
          vec3 q = vec3(p.x, p.y - 0.15 * p.z, p.z * 0.24 - uTime * 11.0) / 32.0;
          float rough = 0.6 * textureLod(uShreds, q * 1.4, 0.0).r + 0.4 * textureLod(uShreds, q * 3.7 + 0.37, 0.0).r;
          float billow = 0.6 * textureLod(uShreds, q * 2.3, 0.0).g + 0.4 * textureLod(uShreds, q * 5.9 + 0.71, 0.0).g;
          float over = cold * (${(2 - MOST).toFixed(1)} + ${(2 * MOST - 2).toFixed(1)} * rough) - uNeed;
          // The billows eat into the thin edge and leave the thick middle whole.
          float full = smoothstep(0.0, 9.0, over);
          full = clamp((full - billow * (1.0 - full)) / (1.0 - billow * (1.0 - full) + 0.001), 0.0, 1.0);
          float a = 1.0 - exp(-full * drops(cold) * ${HIDES} * (1.0 - exp(-since / uGrow)) * vStep);
          if (a < 0.003) { discard; return; }
          // The side to the sun is white, and the rest lies in the cloud's own shade.
          float shade = 0.0;
          for (int i = 0; i < 3; i++) shade += smoothstep(0.0, 20.0, cooled(p + uToSun * (0.4 + 0.7 * (float(i) + grain))) - uNeed) / 3.0;
          gl_FragColor = vec4(cloud() * mix(1.0, 0.55, shade) * (0.8 + 0.4 * rough), a);
          #include <colorspace_fragment>
        }`,
    }));
    this.body.frustumCulled = false;
    // There from the start, though hidden, so that its shader is made while loading and not in the middle of the first hard turn.
    scene.add(this.body);
    const line = new ShaderMaterial({
      ...shared,
      uniforms: light,
      vertexShader: /* glsl */ `
        attribute vec2 look;
        varying vec2 vLook;
        void main() {
          vLook = look;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vLook;
        ${COLOUR_GLSL}
        void main() {
          gl_FragColor = vec4(cloud(), vLook.y * (1.0 - vLook.x * vLook.x) * 0.85);
          #include <colorspace_fragment>
        }`,
    });
    this.trails = [new Trail(line), new Trail(line)];
    for (const { mesh } of this.trails) scene.add(mesh);
    this.hide();
  }

  hide(): void {
    this.body.visible = false;
    for (const { mesh } of this.trails) mesh.visible = false;
  }

  clear(): void {
    this.hide();
    Object.assign(this.now, { wing: 0, tip: 0, root: 0, lift: 0, cone: 0 });
    for (const trail of this.trails) trail.clear();
  }

  /** `place` is where the jet itself is drawn: the world, or the pass from the seat. */
  update(spec: AircraftSpec, flight: Pick<FlightState, 'g' | 'mach' | 'airspeed' | 'alpha' | 'time' | 'crashed'> & { position: { y: number } }, position: Vector3, orientation: Quaternion, place: Object3D, eye: Vector3, dt: number): void {
    if (spec !== this.spec) {
      this.spec = spec;
      const { uInner, uTip, uLine } = this.body.material.uniforms as { uInner: { value: Vector4 }; uTip: { value: number }; uLine: { value: DataTexture | null } };
      uInner.value.set(...spec.wing[0]!);
      uTip.value = spec.wing[spec.wing.length - 1]![0];
      uLine.value?.dispose();
      uLine.value = wingLine(spec.wing);
      this.clear();
    }
    if (flight.crashed) return this.clear();
    const { now } = this;
    const next = vapourOf(spec, flight);
    const quick = 1 - Math.exp(-dt / EASE);
    now.wing += (next.wing - now.wing) * quick;
    now.tip += (next.tip - now.tip) * quick;
    now.root += (next.root - now.root) * quick;
    now.lift += (next.lift - now.lift) * quick;
    now.cone += (next.cone - now.cone) * quick;
    now.burst += (next.burst - now.burst) * quick;
    const { wing: _, tip: _t, root: _r, lift: _l, cone: _c, burst: _b, ...rest } = next;
    Object.assign(now, rest);
    const possible = Math.max(now.wing + now.cone, now.root) * MOST > now.need && now.water > 0.02;
    const box = possible ? cloudBox(spec.wing, now) : null;
    this.body.visible = box?.any ?? false;
    if (box?.any) {
      if (this.body.parent !== place) place.add(this.body);
      this.body.position.copy(position);
      this.body.quaternion.copy(orientation);
      const { middle, half, room, step } = box;
      const u = this.body.material.uniforms;
      for (const [name, value] of Object.entries({ uWing: now.wing, uLift: now.lift, uCone: now.cone, uWide: now.wide, uShock: now.shock, uSharp: now.sharp, uDepth: now.depth, uSqueeze: now.squeeze, uKelvin: now.kelvin, uMoist: now.moist, uGrow: now.grow, uRoot: now.root, uBurst: now.burst, uNeed: now.need, uTime: flight.time % 512 })) u[name]!.value = value;
      u['uFrame']!.value = (u['uFrame']!.value + 1) % 64;
      (u['uMiddle']!.value as Vector3).copy(middle);
      (u['uHalf']!.value as Vector3).copy(half);
      u['uRoom']!.value = room;
      u['uStep']!.value = step;
      const sun = (u['uToSun']!.value as Vector3).copy(this.palette.uSun.value).applyQuaternion(this.turn.copy(orientation).invert());
      // Light from under the wing comes round its edges: looking for shade below the wing would draw lines on the cloud.
      sun.y = Math.max(sun.y, 0.35);
      sun.normalize();
    }
    const [x, y, front, back] = spec.wing[spec.wing.length - 1]!;
    const strength = Math.min(1, Math.max(0, (now.tip - now.need) / 14)) * now.water;
    this.trails.forEach((trail, i) => trail.update(this.tip.set(i === 0 ? -x : x, y, front + (back - front) * 0.8).applyQuaternion(orientation).add(position), strength, dt, eye));
  }

  /** For tests. */
  get shown(): Vapour & { cloud: boolean; trails: boolean } {
    return { ...this.now, cloud: this.body.visible, trails: this.trails.some(({ mesh }) => mesh.visible) };
  }
}
