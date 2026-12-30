import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, Mesh, type Object3D, type Quaternion, type Scene, ShaderMaterial, Vector3 } from 'three';
import type { AircraftSpec } from '../sim/aircraft';
import type { FlightState } from '../sim/flight';
import { type Vapour, vapourOf } from '../sim/vapour';
import { NOISE_GLSL, type Palette } from './haze';

/** The cloud above a wing: thin sheets over each other and others standing across the wing, this many, up to this high, m. */
const SHEETS = 12;
const STANDING = 14;
const HEIGHT = 0.95;
/** Squares of a sheet, along the wing and from front to back. It reaches this far behind the wing, in chords. */
const [ALONG, ACROSS, UPWARD] = [14, 12, 3];
const BEHIND = 1.35;
/** The trail from a wingtip: points, metres between them, seconds until it is gone, and its width when young and old, m. */
const [POINTS, SPACING, LIFE] = [80, 4, 1.1];
const [THIN, WIDE] = [0.1, 0.5];
/** How quickly the cloud follows the wing, s. */
const EASE = 0.12;

const COLOUR_GLSL = /* glsl */ `
      uniform vec3 uHorizon;
      uniform float uNight;
      vec3 cloud() { return mix(uHorizon, vec3(1.0), 0.6 - 0.35 * uNight); }`;

/**
 * Sheets over both wings, from the shape in the aircraft's file: [right, up, front edge, back edge] from the body to the tip.
 * Some lie over the wing and some stand across it, so that the cloud has a body from every side.
 */
export function wingSheets(wing: AircraftSpec['wing']): BufferGeometry {
  const [first, last] = [wing[0]!, wing[wing.length - 1]!];
  const [place, spot, index]: [number[], number[], number[]] = [[], [], []];
  /** One corner: how far along the wing, how far back in chords, and how high in the cloud. */
  const corner = (side: number, s: number, c: number, up: number): void => {
    const x = first[0] + (last[0] - first[0]) * s;
    const n = Math.max(1, wing.findIndex((w) => w[0] >= x - 1e-6));
    const [a, b] = [wing[n - 1]!, wing[n]!];
    const t = (x - a[0]) / (b[0] - a[0]);
    const [y, front, back] = [1, 2, 3].map((k) => a[k]! + (b[k]! - a[k]!) * t) as [number, number, number];
    // Low at the front edge, highest behind the middle, and lower towards the tip.
    place.push(side * x, y + 0.04 + HEIGHT * up * Math.sin(Math.PI * Math.min(1, 0.08 + c * 0.7)) * (1 - 0.6 * s), front + (back - front) * c);
    spot.push(s, c, up);
  };
  const sheet = (rows: number, columns: number, at: (row: number, column: number) => void): void => {
    const start = place.length / 3;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) {
      at(r / rows, c / columns);
      if (r === rows || c === columns) continue;
      const k = start + r * (columns + 1) + c;
      index.push(k, k + 1, k + columns + 1, k + 1, k + columns + 2, k + columns + 1);
    }
  };
  for (const side of [-1, 1]) {
    for (let k = 0; k < SHEETS; k++) sheet(ALONG, ACROSS, (s, c) => corner(side, s, c * BEHIND, (k + 0.3) / SHEETS));
    for (let k = 0; k < STANDING; k++) sheet(ALONG, UPWARD, (s, up) => corner(side, s, ((k + 0.7) / STANDING) * BEHIND, up));
  }
  return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(place), 3)).setAttribute('spot', new BufferAttribute(new Float32Array(spot), 3)).setIndex(index);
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
  private readonly sheets: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly body = new Group();
  private readonly trails: readonly [Trail, Trail];
  private spec: AircraftSpec | null = null;
  private readonly now: Vapour = { wing: 0, tip: 0, need: 99, water: 0 };
  private readonly tip = new Vector3();

  constructor(scene: Scene, palette: Palette) {
    const shared = { transparent: true, depthWrite: false, side: DoubleSide };
    const light = { uHorizon: palette.uHorizon, uNight: palette.uNight };
    this.sheets = new Mesh(new BufferGeometry(), new ShaderMaterial({
      ...shared,
      uniforms: { ...light, uWing: { value: 0 }, uNeed: { value: 99 }, uWater: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 spot;
        varying vec3 vSpot;
        varying vec3 vAt;
        varying vec3 vEye;
        void main() {
          vSpot = spot;
          vAt = position;
          vec4 eye = modelViewMatrix * vec4(position, 1.0);
          vEye = eye.xyz;
          gl_Position = projectionMatrix * eye;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uWing;
        uniform float uNeed;
        uniform float uWater;
        uniform float uTime;
        varying vec3 vSpot;
        varying vec3 vAt;
        varying vec3 vEye;
        ${NOISE_GLSL}
        ${COLOUR_GLSL}
        void main() {
          // Suction rises quickly behind the front edge, falls off to the back and to the tip, and dies away above the wing.
          float c = vSpot.y / ${BEHIND.toFixed(2)};
          float suction = pow(c, 0.45) * pow(1.0 - c, 0.85) / 0.49 * sqrt(max(0.0, 1.0 - vSpot.x * vSpot.x * 0.9)) * (1.0 - 0.45 * vSpot.z);
          // The air streams through it, so it is never still.
          vec2 flow = vec2(vAt.x * 1.7 + sign(vAt.x) * 31.0 + vSpot.z * 1.6, vAt.z * 0.6 - uTime * 19.0 + vSpot.z * 0.9);
          float rough = 0.55 * noise(flow) + 0.45 * noise(flow * 2.9 + 7.0);
          float cold = uWing * suction * (0.55 + 0.75 * rough) - uNeed;
          // The top is torn: the higher, the more holes.
          float torn = smoothstep(vSpot.z * 0.75 - 0.2, vSpot.z * 0.75 + 0.25, rough);
          // A sheet seen from its edge would be a line.
          float facing = abs(dot(normalize(cross(dFdx(vEye), dFdy(vEye))), normalize(vEye)));
          float a = smoothstep(0.0, 16.0, cold) * uWater * 0.2 * torn * (1.0 - vSpot.z * vSpot.z) * smoothstep(0.15, 0.7, facing) * smoothstep(0.0, 0.06, c) * smoothstep(1.0, 0.75, c);
          if (a < 0.004) discard;
          gl_FragColor = vec4(cloud() * (0.8 + 0.2 * vSpot.z), a);
          #include <colorspace_fragment>
        }`,
    }));
    this.sheets.frustumCulled = false;
    this.body.add(this.sheets);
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

  /** `place` is where the jet itself is drawn: the world, or the pass from the seat. */
  update(spec: AircraftSpec, flight: FlightState, position: Vector3, orientation: Quaternion, place: Object3D, eye: Vector3, dt: number): void {
    if (spec !== this.spec) {
      this.spec = spec;
      this.sheets.geometry.dispose();
      this.sheets.geometry = wingSheets(spec.wing);
      this.clear();
    }
    if (flight.crashed) return this.clear();
    const { now } = this;
    const next = vapourOf(spec, flight);
    const quick = 1 - Math.exp(-dt / EASE);
    now.wing += (next.wing - now.wing) * quick;
    now.tip += (next.tip - now.tip) * quick;
    now.need = next.need;
    now.water = next.water;
    this.body.visible = now.wing * 1.3 > now.need;
    if (this.body.visible) {
      if (this.body.parent !== place) place.add(this.body);
      this.body.position.copy(position);
      this.body.quaternion.copy(orientation);
      const { uWing, uNeed, uWater, uTime } = this.sheets.material.uniforms as Record<'uWing' | 'uNeed' | 'uWater' | 'uTime', { value: number }>;
      [uWing.value, uNeed.value, uWater.value, uTime.value] = [now.wing, now.need, now.water, flight.time % 600];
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
