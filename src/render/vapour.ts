import {
  BufferAttribute, BufferGeometry, Data3DTexture, DoubleSide, DynamicDrawUsage, LinearFilter, Mesh, type Object3D, Quaternion, RedFormat, RepeatWrapping, type Scene, ShaderMaterial, Vector3, Vector4, MathUtils,
} from 'three';
import type { AircraftSpec } from '../sim/aircraft';
import type { FlightState } from '../sim/flight';
import { seeded } from '../sim/math';
import { type Vapour, vapourOf } from '../sim/vapour';
import type { Palette } from './haze';

const { smoothstep } = MathUtils;

/** The cloud round a jet is cut into this many slices across the line of sight. */
const SLICES = 56;
/** It leans back by this much for each metre up, and the shreds in it are at most so much colder than the rest. */
const LEAN = 0.45;
const MOST = 1.3;
/** Straight from behind, a player's own cloud is only this dense, so that it never hides what the jet is turning to. */
const BEHIND = 0.4;
/** Corners of a wing's shape at most. */
const CORNERS = 6;
/** The trail from a wingtip: points, metres between them, seconds until it is gone, and its width when young and old, m. */
const [POINTS, SPACING, LIFE] = [80, 4, 1.1];
const [THIN, WIDE] = [0.1, 0.5];
/** How quickly the cloud follows the wing, s. */
const EASE = 0.12;

const COLOUR_GLSL = /* glsl */ `
      uniform vec3 uHorizon;
      uniform float uNight;
      vec3 cloud() { return mix(uHorizon, vec3(1.0), 0.8 - 0.45 * uNight); }`;

/** The space the cloud can fill now, as seen from the jet: its middle and half its size, m. */
export function cloudBox(wing: AircraftSpec['wing'], { wing: cold, root, need, high }: Vapour): { middle: Vector3; half: Vector3 } {
  const [first, last] = [wing[0]!, wing[wing.length - 1]!];
  const up = Math.max(1.8 * Number(root > need * 0.7), high * Math.log(Math.max(1, (cold * MOST) / need)));
  const low = Math.min(...wing.map((w) => w[1])) - 0.2;
  const [top, front] = [Math.max(...wing.map((w) => w[1])) + up, first[2] - 0.3];
  const back = first[3] + (first[3] - first[2]) * 0.5 + up * LEAN;
  return { middle: new Vector3(0, (low + top) / 2, (front + back) / 2), half: new Vector3(last[0] + 0.5, (top - low) / 2, (back - front) / 2) };
}

/** Random numbers in a cube that repeats, for the shreds in the cloud. */
function shreds(): Data3DTexture {
  const chance = seeded(7);
  const size = 32;
  const texture = new Data3DTexture(Uint8Array.from({ length: size ** 3 }, () => chance() * 255), size, size, size);
  texture.format = RedFormat;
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
  private readonly now: Vapour = { wing: 0, tip: 0, root: 0, burst: 9, high: 2, need: 99, water: 0 };
  private readonly tip = new Vector3();
  private readonly turn = new Quaternion();

  constructor(scene: Scene, private readonly palette: Palette) {
    const shared = { transparent: true, depthWrite: false, side: DoubleSide };
    const light = { uHorizon: palette.uHorizon, uNight: palette.uNight };
    this.body = new Mesh(slices(), new ShaderMaterial({
      ...shared,
      uniforms: {
        ...light, uShreds: { value: shreds() }, uShape: { value: Array.from({ length: CORNERS }, () => new Vector4()) }, uCount: { value: 2 }, uMiddle: { value: new Vector3() }, uHalf: { value: new Vector3() },
        uWing: { value: 0 }, uHigh: { value: 2 }, uRoot: { value: 0 }, uBurst: { value: 9 }, uNeed: { value: 99 }, uWater: { value: 0 }, uTime: { value: 0 }, uDense: { value: 1 }, uToSun: { value: new Vector3(0, 1, 0) },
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
        uniform vec4 uShape[${CORNERS}];
        uniform int uCount;
        uniform float uWing;
        uniform float uHigh;
        uniform float uRoot;
        uniform float uBurst;
        uniform float uNeed;
        uniform float uWater;
        uniform float uTime;
        uniform float uDense;
        uniform vec3 uToSun;
        varying vec3 vAt;
        varying vec3 vWay;
        varying float vStep;
        ${COLOUR_GLSL}
        /** How far the air has cooled here, K. */
        float cooled(vec3 p) {
          float x = abs(p.x);
          float tip = uShape[uCount - 1].x;
          vec3 wing = uShape[0].yzw;
          for (int i = 1; i < uCount; i++) {
            vec4 a = uShape[i - 1];
            vec4 b = uShape[i];
            if (x > a.x) wing = mix(a.yzw, b.yzw, min(1.0, (x - a.x) / (b.x - a.x)));
          }
          float h = p.y - wing.x;
          // The suction starts at the front edge, leans back higher up, and is over soon behind the wing.
          float c = (p.z - ${LEAN} * max(h, 0.0) - wing.y) / max(wing.z - wing.y, 1.5);
          float over = sqrt(max(0.0, 1.0 - 0.85 * x * x / (tip * tip))) * smoothstep(tip + 0.5, tip - 0.4, x);
          float lift = uWing * over * smoothstep(-0.03, 0.28, c) * (1.0 - smoothstep(0.7, 1.4, c)) * exp(-max(h, 0.0) / uHigh) * smoothstep(-0.1, 0.3, h);
          // The whirl from the front of the wing root: a thin core that bursts further back.
          vec4 root = uShape[0];
          float d = p.z - root.z;
          float burst = smoothstep(uBurst, uBurst + 2.5, d);
          float r = (0.24 + 0.055 * max(d, 0.0)) * (1.0 + 1.3 * burst);
          vec2 off = vec2(x - root.x - 0.22 * d, p.y - root.y - 0.18 - 0.1 * d);
          float core = uRoot * exp(-dot(off, off) / (r * r)) * (1.0 - 0.4 * burst) * smoothstep(0.0, 0.7, d) * (1.0 - smoothstep(0.75, 1.3, d / (root.w - root.z))) * smoothstep(-0.1, 0.3, h);
          return max(lift, core) + 0.3 * min(lift, core);
        }
        void main() {
          // Each pixel looks a little nearer or farther than its slice, so that the slices cannot be seen.
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 p = vAt + vWay * (grain - 0.5) * vStep * 0.7;
          float cold = cooled(p);
          if (cold * ${MOST} < uNeed) discard;
          // Shreds stream along with the air.
          vec3 q = vec3(p.x, p.y - 0.25 * p.z, p.z * 0.24 - uTime * 11.0) / 32.0;
          float rough = 0.42 * texture(uShreds, q * 1.4).r + 0.33 * texture(uShreds, q * 3.7 + 0.37).r + 0.25 * texture(uShreds, q * 9.1 + 0.71).r;
          float over = cold * (0.15 + 1.5 * rough) - uNeed;
          float thick = smoothstep(0.0, 30.0, over) * uWater * uDense * 2.4;
          float a = 1.0 - exp(-thick * vStep);
          if (a < 0.003) discard;
          // The side to the sun is white, and the rest lies in the cloud's own shade.
          float shade = 0.0;
          for (int i = 0; i < 3; i++) shade += smoothstep(0.0, 34.0, cooled(p + uToSun * (0.5 + 0.8 * (float(i) + grain))) - uNeed) / 3.0;
          gl_FragColor = vec4(cloud() * mix(1.0, 0.55, shade) * (0.8 + 0.4 * rough), a);
          #include <colorspace_fragment>
        }`,
    }));
    this.body.frustumCulled = false;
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
    this.now.wing = this.now.tip = 0;
    for (const trail of this.trails) trail.clear();
  }

  /** `place` is where the jet itself is drawn: the world, or the pass from the seat. `own` is the player's. */
  update(spec: AircraftSpec, flight: FlightState, position: Vector3, orientation: Quaternion, place: Object3D, eye: Vector3, dt: number, own = false): void {
    if (spec !== this.spec) {
      this.spec = spec;
      const { uShape, uCount } = this.body.material.uniforms as { uShape: { value: Vector4[] }; uCount: { value: number } };
      spec.wing.forEach((corner, i) => uShape.value[i]!.set(...corner));
      uCount.value = spec.wing.length;
      this.clear();
    }
    if (flight.crashed) return this.clear();
    const { now } = this;
    const next = vapourOf(spec, flight);
    const quick = 1 - Math.exp(-dt / EASE);
    now.wing += (next.wing - now.wing) * quick;
    now.tip += (next.tip - now.tip) * quick;
    now.root += (next.root - now.root) * quick;
    now.high += (next.high - now.high) * quick;
    now.burst += (next.burst - now.burst) * quick;
    now.need = next.need;
    now.water = next.water;
    this.body.visible = Math.max(now.wing, now.root) * MOST > now.need && now.water > 0.02;
    if (this.body.visible) {
      if (this.body.parent !== place) place.add(this.body);
      this.body.position.copy(position);
      this.body.quaternion.copy(orientation);
      const astern = own ? this.tip.subVectors(eye, position).normalize().applyQuaternion(this.turn.copy(orientation).invert()).z : 0;
      const { middle, half } = cloudBox(spec.wing, now);
      const u = this.body.material.uniforms;
      for (const [name, value] of Object.entries({ uWing: now.wing, uHigh: now.high, uRoot: now.root, uBurst: now.burst, uNeed: now.need, uWater: now.water, uTime: flight.time % 512, uDense: 1 - (1 - BEHIND) * smoothstep(astern, 0.7, 0.95) })) u[name]!.value = value;
      (u['uMiddle']!.value as Vector3).copy(middle);
      (u['uHalf']!.value as Vector3).copy(half);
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
