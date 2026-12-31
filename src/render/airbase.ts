import { AdditiveBlending, BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Points, ShaderMaterial, Vector3 } from 'three';
import { type Airfield, isPaved, type Outpost, SHOULDER, toOutpost } from '../sim/airfield';
import { build, drifts, merge, night, sign } from './buildings';
import type { Palette } from './haze';
import { AIM_DISTANCE } from './markings';
import { standStill } from './parts';
import { JetShade, Tarmac } from './tarmac';
import { plantTrees, Trees } from './trees';

const PAPI_ANGLES = [2.5, 2.83, 3.17, 3.5];
const WHITE = new Color(0xe2e2da);
const RED = new Color(1, 0.12, 0.08);

const UP = new Vector3(0, 1, 0);
const local = new Vector3();

interface Lamp { x: number; y: number; z: number; color: Color; /** Its size, m. */ size: number }

/** Round lamps: as big as they are close by, and small sparks far away. */
function lights(lamps: readonly Lamp[], by: { value: number }): Points<BufferGeometry, ShaderMaterial> {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(lamps.flatMap((p) => [p.x, p.y, p.z]), 3));
  geometry.setAttribute('color', new Float32BufferAttribute(lamps.flatMap((p) => [p.color.r, p.color.g, p.color.b]), 3));
  geometry.setAttribute('size', new Float32BufferAttribute(lamps.map((p) => p.size), 1));
  const points = new Points(geometry, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uBright: by },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float size;
      uniform float uBright;
      varying vec3 vColor;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        float wide = size * 1100.0 / max(-view.z, 1.0);
        gl_PointSize = clamp(wide, 2.2, 26.0);
        // Too small to be drawn, it gets fainter instead.
        vColor = color * uBright * clamp(wide / 2.2, 0.22, 1.0) * exp(-pow(gl_Position.w / (24000.0 * uBright * uBright), 2.0));
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = 1.0 - smoothstep(0.35, 1.0, d);
        gl_FragColor = vec4(mix(vColor, vec3(max(vColor.r, max(vColor.g, vColor.b))), 0.18 * (1.0 - smoothstep(0.0, 0.5, d))) * a, a);
        #include <colorspace_fragment>
      }`,
  }));
  points.frustumCulled = false;
  return points;
}

/** Three strands of barbed wire on leaning posts, along the walls. */
function wire(field: Airfield): LineSegments {
  const at: number[] = [];
  for (const { x, z, width, depth, height, facing, kind } of field.buildings) {
    if (kind !== 'wall' || depth < 0.8) continue;
    const angle = (facing * Math.PI) / 180;
    const spot = (along: number, up: number, out: number): void => {
      at.push(x + Math.cos(angle) * along + Math.sin(angle) * out, height + up, z + Math.sin(angle) * along - Math.cos(angle) * out);
    };
    const half = width / 2;
    for (const k of [0.33, 0.66, 1]) { spot(-half, k * 0.75, k * 0.45); spot(half, k * 0.75, k * 0.45); }
    for (let a = -half; a <= half; a += 5) { spot(a, 0, 0); spot(a, 0.8, 0.48); }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(at, 3));
  return new LineSegments(geometry, new LineBasicMaterial({ color: 0x3a3c3c, transparent: true, opacity: 0.55 }));
}

/** Beyond this nothing is drawn of an outpost, m: only from high up would there be anything to see. */
const SEEN = 15_000;

/** Runways, taxiways, lights, trees and buildings, built from the airfield file. One that lies elsewhere on the map (`at`) is turned and set down there. */
export class Airbase {
  readonly root = new Group();
  readonly jetShade = new JetShade();
  private readonly tarmac: Tarmac;
  private readonly trees: Trees;
  private readonly papi: Points<BufferGeometry, ShaderMaterial>;
  private readonly papiLights: { x: number; z: number; inward: number; angle: number }[] = [];
  /** Lamps on the ground are hard to see by day. */
  private readonly lamps = { value: 1 };

  constructor(field: Airfield, palette: Palette, private readonly at: Outpost | null = null) {
    const trees = plantTrees(field);
    this.trees = new Trees(trees);
    this.tarmac = new Tarmac(field, palette, trees);
    this.root.add(this.tarmac.mesh, this.tarmac.shadows, this.trees.root, wire(field));
    // There is one jet to throw shade, and the first base has it.
    if (at) {
      this.root.position.set(at.x, at.height, at.z);
      this.root.rotation.y = (-at.turn * Math.PI) / 180;
    } else this.root.add(this.jetShade.mesh);

    const lamps: Lamp[] = [];
    const floods: Lamp[] = [];
    const [warm, green, red, blue] = [new Color(1, 0.8, 0.5), new Color(0.12, 1, 0.35), new Color(1, 0.1, 0.06), new Color(0.12, 0.3, 1)];
    for (const runway of field.runways) {
      for (let z = runway.minZ; z <= runway.maxZ; z += 60.96) {
        for (const x of [runway.minX - SHOULDER, runway.maxX + SHOULDER]) lamps.push({ x, y: 0.4, z, color: warm, size: 0.5 });
      }
      for (let i = 0; i <= 10; i++) {
        const x = runway.minX + ((runway.maxX - runway.minX) * i) / 10;
        // Green shows where it begins, red where it ends: here both, side by side.
        lamps.push({ x, y: 0.4, z: runway.maxZ + 3, color: green, size: 0.5 }, { x, y: 0.4, z: runway.minZ - 3, color: green, size: 0.5 });
      }
      // The way in: bars of lights before each end.
      for (const [end, out] of [[runway.maxZ, 1], [runway.minZ, -1]] as const) {
        for (let d = 60; d <= 300; d += 60) for (let i = -2; i <= 2; i++) {
          const x = (runway.minX + runway.maxX) / 2 + i * (d === 300 ? 5 : 1.4);
          lamps.push({ x, y: 0.5, z: end + out * d, color: warm, size: 0.45 });
        }
      }
    }
    for (const { points, width } of field.taxiways) {
      // Every 30 m along the line, however many pieces a curve has.
      let next = 10;
      points.slice(1).forEach((b, i) => {
        const a = points[i]!;
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const [u, v] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
        for (; next < length; next += 30) for (const side of [-1, 1]) {
          const off = side * (width / 2 + 1);
          const [x, z] = [a[0] + u * next - v * off, a[1] + v * next + u * off];
          if (!isPaved(field, x, z)) lamps.push({ x, y: 0.35, z, color: blue, size: 0.35 });
        }
        next -= length;
      });
    }
    // Red ones on everything tall, so that nobody flies into it.
    for (const b of field.buildings) {
      if (b.kind === 'tower') lamps.push({ x: b.x, y: b.height + 6.2, z: b.z, color: red, size: 1 });
      if (b.kind === 'hangar') lamps.push({ x: b.x, y: b.height + 0.4, z: b.z, color: red, size: 0.6 });
      if (b.kind === 'radar') lamps.push({ x: b.x, y: b.height + 0.4, z: b.z, color: red, size: 0.6 });
      if (b.kind === 'mast') {
        const a = (b.facing * Math.PI) / 180;
        floods.push({ x: b.x + Math.sin(a) * 0.6, y: b.height - 0.3, z: b.z - Math.cos(a) * 0.6, color: warm, size: 1.6 });
      }
    }
    this.root.add(lights(lamps, this.lamps), lights(floods, night));

    // Four lights left of each landing direction, level with the aiming point.
    for (const runway of field.runways) for (const inward of [-1, 1]) {
      const end = inward < 0 ? runway.maxZ : runway.minZ;
      PAPI_ANGLES.forEach((angle, i) => {
        const x = inward < 0 ? runway.minX - 14 - i * 7 : runway.maxX + 14 + i * 7;
        // The outermost light turns white first.
        this.papiLights.push({ x, z: end + inward * AIM_DISTANCE, inward, angle });
      });
    }
    this.papi = lights(this.papiLights.map(({ x, z }) => ({ x, y: 1, z, color: RED, size: 2.6 })), { value: 1.4 });
    (this.papi.geometry.getAttribute('color') as Float32BufferAttribute).setUsage(DynamicDrawUsage);
    this.root.add(this.papi);

    this.root.add(...merge([...field.buildings.map((b) => build(b, field.snowy)), ...(field.snowy ? [drifts(field)] : [])], field.snowy));
    for (const b of field.buildings) if (b.name) this.root.add(sign(b.name, b));
    for (const { name, hangar } of field.squadrons) {
      const home = field.buildings.find((b) => b.x === hangar?.x && b.z === hangar.z);
      if (home) this.root.add(sign(name.toUpperCase(), home));
    }
    standStill(this.root);
    this.jetShade.mesh.matrixAutoUpdate = true;
  }

  /** For a sun in this direction. `dark` is 0 by day and 1 in the evening. */
  setLight(sun: Vector3, dark: number): void {
    this.tarmac.shade(this.at ? sun.clone().applyAxisAngle(UP, (this.at.turn * Math.PI) / 180) : sun);
    this.jetShade.setSun(sun);
    night.value = dark;
    this.lamps.value = 0.55 + 0.45 * dark;
  }

  /** Colour the approach lights for where they are seen from: red too low, white too high, two of each on the slope. */
  update(from: Vector3): void {
    const { at } = this;
    let eye = from;
    if (at) {
      const [x, z] = toOutpost(at, from.x, from.z);
      eye = local.set(x, from.y - at.height, z);
      this.root.visible = eye.length() < SEEN;
      if (!this.root.visible) return;
    }
    this.trees.update(eye);
    const color = this.papi.geometry.getAttribute('color');
    const position = this.papi.geometry.getAttribute('position');
    this.papiLights.forEach(({ x, z, inward, angle }, i) => {
      const along = (z - eye.z) * inward;
      const seen = (Math.atan2(eye.y - 1, Math.hypot(along, eye.x - x)) * 180) / Math.PI;
      const c = seen > angle ? WHITE : RED;
      color.setXYZ(i, c.r, c.g, c.b);
      // They shine only towards arriving aircraft; from behind, hide them under the ground.
      position.setY(i, along > 0 ? 1 : -100);
    });
    color.needsUpdate = position.needsUpdate = true;
  }
}
