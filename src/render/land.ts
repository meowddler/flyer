import {
  BufferAttribute, BufferGeometry, CustomBlending, DataTexture, Group, LinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Sphere, Vector2, Vector3, Vector4, type WebGLRenderer,
} from 'three';
import { type Airfield, DOORWAY, fromOutpost, HOLE_EDGE, inOutline } from '../sim/airfield';
import { COLD, DRY, MAP, SEA } from '../sim/terrain';
import { CHANCE_GLSL, chanceTable } from './chance';
import { HORIZON_GLSL, NOISE_GLSL, type Palette } from './haze';
import { CLEAR, FINEST, isSunk, type Patch, patchCorners, patchIndex, SQUARES, STEEPEST } from './patch';
import { standStill } from './parts';
import { LOOK_GLSL, Relief, RELIEF_GLSL } from './relief';
import { SHADED_GLSL, SUN_GLSL, sunUniforms } from './sunlight';
import { define, JET_SHADE_GLSL, shadeUniforms } from './sunshade';
import { groundTexture } from './tarmac';
import { swellMap } from './waves';

/** The largest patch covers the whole map: this many times twice as wide as the smallest. */
export const LEVELS = 7;
/** A patch is used up to so many times its own side away. Nearer, the four finer ones in it are. */
export const REACH = 3.6;
/** From this share of that on it melts into the coarser one, so that no change is seen.
 * REACH * (2 * MELT - 1) must stay above a patch's diagonal, 2.83, or gaps open where two levels meet. */
export const MELT = 0.9;
const WHOLE = FINEST * 2 ** (LEVELS - 1);
const CORNER = { x: Math.round((MAP.x - WHOLE / 2) / FINEST) * FINEST, z: Math.round((MAP.z - WHOLE / 2) / FINEST) * FINEST };
/** Patches kept, about 70 KB each, and more only while they are in use. */
const KEPT = 520;
/** One asked for this short a time ago is in use, ms: while a far place is got ready the old one is still being drawn, and neither may push the other out. */
const IN_USE = 4000;
const WORKERS = Math.min(4, Math.max(2, Math.floor((globalThis.navigator?.hardwareConcurrency ?? 4) / 3)));

/** One square of the map at one level. */
interface Square { key: string; level: number; x: number; z: number; size: number }
const squareAt = (level: number, i: number, j: number): Square => {
  const size = FINEST * 2 ** level;
  return { key: `${level}:${i}:${j}`, level, x: CORNER.x + i * size, z: CORNER.z + j * size, size };
};
const quarters = ({ level, x, z, size }: Square): Square[] => {
  const [i, j] = [Math.round((x - CORNER.x) / size) * 2, Math.round((z - CORNER.z) / size) * 2];
  return [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => squareAt(level - 1, i + a!, j + b!));
};
/** How far an eye is from a square, m. `up` is its height over the land. */
export function distanceTo(square: Pick<Square, 'x' | 'z' | 'size'>, eye: { x: number; z: number }, up: number): number {
  const [x, z] = [Math.max(square.x - eye.x, eye.x - square.x - square.size, 0), Math.max(square.z - eye.z, eye.z - square.z - square.size, 0)];
  return Math.hypot(x, z, up);
}

/**
 * Which squares to draw for an eye, finest close by. A square is split only when all four quarters are `ready`; what is still missing
 * goes to `want`.
 */
export function chooseSquares(eye: { x: number; z: number }, up: number, ready: (s: Square) => boolean, want: (s: Square, distance: number) => void): Square[] {
  const drawn: Square[] = [];
  const visit = (square: Square): void => {
    // Always there before its quarters, so that something can be drawn whenever the eye moves away.
    if (!ready(square)) return want(square, 0);
    const near = distanceTo(square, eye, up);
    if (square.level > 0 && near < FINEST * 2 ** (square.level - 1) * REACH) {
      const four = quarters(square);
      const missing = four.filter((q) => !ready(q));
      if (!missing.length) return four.forEach(visit);
      for (const q of missing) want(q, distanceTo(q, eye, up));
    }
    drawn.push(square);
  };
  visit(squareAt(LEVELS - 1, 0, 0));
  return drawn;
}

/** Where the base's own mown grass is, softened at the edge: a picture seen from above, and the ground it covers. */
function baseMask(field: Airfield): { map: DataTexture; box: Vector4 } {
  const size = 512;
  const [xs, zs] = [field.boundary.map((p) => p[0]), field.boundary.map((p) => p[1])];
  const [x0, z0] = [Math.min(...xs) - 40, Math.min(...zs) - 40];
  const [w, d] = [Math.max(...xs) + 40 - x0, Math.max(...zs) + 40 - z0];
  const west = Math.min(...field.supply.map((p) => p[0]));
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const [x, z] = [x0 + ((i + 0.5) / size) * w, z0 + ((j + 0.5) / size) * d];
    if (inOutline(field.boundary, x, z)) data[(j * size + i) * 4] = 255;
    // Greener towards the woods, without a line where they begin.
    if (inOutline(field.supply, x, z)) data[(j * size + i) * 4 + 1] = 255 * Math.min(1, (x - west) / 260);
  }
  const map = new DataTexture(data, size, size);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return { map, box: new Vector4(x0, z0, w, d) };
}

/** Where the mountain is hollow behind the open front of a shelter: its middle and the way in, half its size, and its roof, m on the map. */
function hollowsOf(field: Airfield): { at: Vector4; size: Vector3 }[] {
  return (field.others ?? []).flatMap((o) => o.field.buildings.filter((b) => b.kind === 'cavern').map((b) => {
    const [x, z] = fromOutpost(o, b.x, b.z);
    const way = ((b.facing + o.turn) * Math.PI) / 180;
    return { at: new Vector4(x, z, Math.sin(way), -Math.cos(way)), size: new Vector3((b.width * DOORWAY.width) / 2 + HOLE_EDGE, b.depth / 2, o.height + b.height * DOORWAY.height + HOLE_EDGE) };
  }));
}

/** Light on a slope, 1 on level ground. */
const LIGHT_GLSL = /* glsl */ `
      float lightOn(vec3 n) {
        float low = max(uSun.y, 0.22);
        return clamp((0.55 + 0.75 * max(dot(n, uSun), 0.0) / low * 0.6) / (0.55 + 0.45 * uSun.y / low), 0.0, 1.9);
      }`;

/** The country: mountains, canyons, fields and beaches, and the sea all round. */
export class Land {
  readonly relief: Relief;
  readonly root = new Group();
  private readonly land = new Group();
  private readonly sea: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly offset = new Vector2();
  private readonly eye = new Vector3();
  private readonly time = { value: 0 };
  /** For each level: for most of the land, and for patches with a coast or the hollow of a shelter in them, which cost more. */
  private readonly materials: { plain: ShaderMaterial; edged: ShaderMaterial }[];
  private readonly hollows: { at: Vector4; size: Vector3 }[];
  private readonly index = new BufferAttribute(patchIndex(), 1);
  private readonly corners = new BufferAttribute(patchCorners(), 2);
  /** What has been worked out: a mesh, or null for the bottom of the sea. In the order they were last used. */
  private readonly patches = new Map<string, Mesh | null>();
  private readonly asked = new Map<string, number>();
  private readonly pinned = new Set<string>();
  private readonly waiting = new Set<string>();
  private readonly workers: Worker[] = [];
  private readonly busy: number[] = [];
  private readonly strips: ((from: number, pixels: Uint8ClampedArray<ArrayBuffer>) => void)[] = [];

  /** `ground` tells how high the land is. */
  constructor(renderer: WebGLRenderer, field: Airfield, palette: Palette, private readonly ground: (x: number, z: number) => number) {
    const base = baseMask(field);
    const hollows = this.hollows = hollowsOf(field);
    this.relief = new Relief(renderer);
    const uniforms = {
      ...this.relief.uniforms, uCliff: { value: groundTexture('cliff') }, uStony: { value: groundTexture('stony') }, uSwell: { value: swellMap(renderer) },
      ...shadeUniforms, ...sunUniforms,
      uHollows: { value: hollows.map((h) => h.at) }, uHollowSizes: { value: hollows.map((h) => h.size) },
      ...palette, uOffset: { value: this.offset }, uEye: { value: this.eye }, uTime: this.time,
      uGrass: { value: groundTexture('grass') }, uChance: { value: chanceTable(renderer) }, uBase: { value: base.map }, uBox: { value: base.box },
    };
    this.materials = Array.from({ length: LEVELS }, (_, level) => landMaterials(uniforms, level, hollows.length));
    this.sea = createSea(uniforms);
    this.root.add(this.sea, this.land);
    for (let i = 0; i < WORKERS; i++) {
      const worker = new Worker(new URL('./patch-worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<{ key: string; patch: Patch } | { from: number; pixels: Uint8ClampedArray<ArrayBuffer> }>) => {
        if ('from' in data) return this.strips.forEach((tell) => tell(data.from, data.pixels));
        this.busy[i]!--;
        this.waiting.delete(data.key);
        this.asked.set(data.key, performance.now());
        this.patches.set(data.key, this.meshOf(data.key, data.patch));
      };
      this.workers.push(worker);
      this.busy.push(0);
    }
  }

  private meshOf(key: string, patch: Patch): Mesh | null {
    if (isSunk(patch)) return null;
    const [level, i, j] = key.split(':').map(Number) as [number, number, number];
    const { x, z, size } = squareAt(level, i, j);
    const geometry = new BufferGeometry();
    geometry.setIndex(this.index);
    geometry.setAttribute('corner', this.corners);
    geometry.setAttribute('heights', new BufferAttribute(patch.heights, 2));
    geometry.setAttribute('slope', new BufferAttribute(patch.slope, 4, true));
    const middle = (patch.lowest + patch.highest) / 2;
    geometry.boundingSphere = new Sphere(new Vector3(size / 2, middle, size / 2), Math.hypot(size * Math.SQRT1_2, patch.highest - middle) + 50);
    const edged = patch.lowest < SEA + SHORE || this.hollows.some(({ at, size: { x: wide, y: deep } }) =>
      distanceTo({ x, z, size }, { x: at.x, z: at.y }, 0) < wide + deep);
    const mesh = new Mesh(geometry, this.materials[level]![edged ? 'edged' : 'plain']);
    mesh.position.set(x, 0, z);
    standStill(mesh);
    mesh.renderOrder = edged ? ORDER.edged : ORDER.plain;
    return mesh;
  }

  private detailed: boolean | null = null;
  /** Every size of crack, plot and wave, or for a weak card only those that count most. */
  set rich(on: boolean) {
    if (on === this.detailed) return;
    this.detailed = on;
    for (const material of [this.sea.material, ...this.materials.flatMap((m) => [m.plain, m.edged])]) define(material, on ? { RICH: '' } : {});
  }

  /** All but the finest land has been there at the last update: enough for a first picture. */
  rough = false;

  /** Draw what this eye needs, and ask for what is missing. Returns whether nothing is. */
  update(camera: { x: number; y: number; z: number }, now: number, snap: number, queue = 3): boolean {
    this.time.value = now;
    if (this.detailed) this.relief.update(now);
    this.offset.set(Math.round(camera.x / snap) * snap, Math.round(camera.z / snap) * snap);
    this.sea.position.set(this.offset.x, SEA, this.offset.y);
    const up = Math.max(0, camera.y - this.ground(camera.x, camera.z));
    this.eye.set(camera.x, up, camera.z);
    const missing: { square: Square; distance: number }[] = [];
    const used = new Set<string>();
    const clock = performance.now();
    const ready = ({ key }: Square): boolean => {
      const mesh = this.patches.get(key);
      if (mesh === undefined) return false;
      if (!used.has(key)) {
        // Used now, so it goes to the end of the line.
        used.add(key);
        this.asked.set(key, clock);
        this.patches.delete(key);
        this.patches.set(key, mesh);
      }
      return true;
    };
    const drawn = chooseSquares(camera, up, ready, (square, distance) => missing.push({ square, distance }));

    const wanted = drawn.map((s) => this.patches.get(s.key)!).filter((m) => m !== null);
    const children = this.land.children;
    if (children.length !== wanted.length || wanted.some((m, i) => m !== children[i])) {
      this.land.clear();
      if (wanted.length) this.land.add(...wanted);
    }

    this.rough = missing.every(({ square }) => square.level < 2);
    missing.sort((a, b) => b.square.level - a.square.level || a.distance - b.distance);
    for (const { square: { key, x, z, size } } of missing) {
      if (this.waiting.has(key)) continue;
      const least = this.busy.indexOf(Math.min(...this.busy));
      // Only `queue` each at a time, so that a jet that has moved on does not wait for old ones.
      if (this.busy[least]! >= queue) break;
      this.waiting.add(key);
      this.busy[least]!++;
      this.workers[least]!.postMessage({ key, x, z, size });
    }
    this.forget(used, clock);
    return missing.length === 0;
  }

  /** Draw the map of the whole land in strips, between other work. `size` is its height in pixels. */
  drawMap(size: number, tell: (from: number, pixels: Uint8ClampedArray<ArrayBuffer>) => void): void {
    this.strips.push(tell);
    for (let from = 0, i = 0; from < size; from += 50, i++) this.workers[i % this.workers.length]!.postMessage({ from, to: Math.min(size, from + 50) });
  }

  /** Keep for good what is loaded now: the way back to the airbase never has to wait. */
  pin(): void {
    for (const key of this.patches.keys()) this.pinned.add(key);
  }

  private forget(used: ReadonlySet<string>, clock: number): void {
    if (this.patches.size <= KEPT) return;
    for (const [key, mesh] of this.patches) {
      if (this.patches.size <= KEPT * 0.9) return;
      if (used.has(key) || this.pinned.has(key) || Number(key[0]) >= LEVELS - 3 || clock - (this.asked.get(key) ?? 0) < IN_USE) continue;
      // Those that all patches share stay.
      mesh?.geometry.deleteAttribute('corner').setIndex(null);
      mesh?.geometry.dispose();
      this.patches.delete(key);
      this.asked.delete(key);
    }
  }
}

/** Land this far above the sea has no pixel in which the two meet, m. */
const SHORE = 4;
/**
 * What is drawn first hides what comes later, which then costs nothing: most of the land, then the sky and the sea only where they are still seen,
 * then the land that is mixed with the sea at its edge.
 */
export const ORDER = { plain: -0.9, sky: -0.87, sea: -0.85, edged: -0.8 } as const;
/** For what lies behind everything else, however far away it is. */
export const FARTHEST_GLSL = /* glsl */ `
        #ifdef USE_REVERSED_DEPTH_BUFFER
          gl_Position.z = 0.0;
        #else
          gl_Position.z = gl_Position.w;
        #endif`;

type Uniforms = Record<string, { value: unknown }>;

function landMaterials(uniforms: Uniforms, level: number, hollows: number): { plain: ShaderMaterial; edged: ShaderMaterial } {
  const reach = level === LEVELS - 1 ? 1e9 : FINEST * 2 ** level * REACH;
  const own = { ...uniforms, uMelt: { value: new Vector2(reach * MELT, reach) }, uSquare: { value: (FINEST * 2 ** level) / SQUARES } };
  return { plain: landMaterial(own, 0, false), edged: landMaterial(own, hollows, true) };
}

/** `edged` has the water's edge and the hollows in it. */
function landMaterial(uniforms: Uniforms, hollows: number, edged: boolean): ShaderMaterial {
  return new ShaderMaterial({
    // Drawn with everything solid, but the last pixel at the water's edge is mixed with the sea behind it.
    ...(edged ? { blending: CustomBlending } : {}),
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec2 corner;
      attribute vec2 heights;
      attribute vec4 slope;
      uniform float uSquare;
      uniform vec2 uOffset;
      uniform vec3 uEye;
      uniform vec2 uMelt;
      varying vec2 vPlane;
      varying float vDepth;
      varying float vHeight;
      varying vec2 vSlope;
      varying vec3 vTo;
      // The haze changes so little from one corner to the next that pixels need not work it out. The shade of mountains and clouds is known every 60 m only.
      varying vec3 vClear;
      varying vec3 vAir;
      varying float vLit;
      ${HORIZON_GLSL}
      ${SUN_GLSL}
      void main() {
        vec2 from = modelMatrix[3].xz;
        vec2 on = corner * uSquare;
        float away = length(vec3(on.x + from.x - uEye.x, uEye.y, on.y + from.y - uEye.z));
        float melt = clamp((away - uMelt.x) / (uMelt.y - uMelt.x), 0.0, 1.0);
        vec3 at = vec3(on.x, mix(heights.x, heights.y, melt), on.y);
        vSlope = mix(slope.xy, slope.zw, melt) * ${STEEPEST.toFixed(1)};
        vHeight = at.y;
        vPlane = on + (from - uOffset);
        vTo = (modelMatrix * vec4(at, 1.0)).xyz - cameraPosition;
        vClear = clearness(vTo);
        vAir = horizon(vTo) * (1.0 - vClear);
        vLit = sunAt(vTo + cameraPosition);
        vec4 view = modelViewMatrix * vec4(at, 1.0);
        vDepth = -view.z;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uOffset;
      uniform sampler2D uGrass;
      uniform sampler2D uCliff;
      uniform sampler2D uStony;
      uniform sampler2D uBase;
      uniform float uTime;
      uniform vec4 uBox;
      uniform vec3 uTint;
      uniform vec3 uSun;
      varying vec3 vClear;
      varying vec3 vAir;
      varying float vLit;
      ${hollows ? `uniform vec4 uHollows[${hollows}];
      uniform vec3 uHollowSizes[${hollows}];` : ''}
      ${SHADED_GLSL}
      ${JET_SHADE_GLSL}
      varying vec2 vPlane;
      varying float vDepth;
      varying float vHeight;
      varying vec2 vSlope;
      varying vec3 vTo;

      ${NOISE_GLSL}
      ${CHANCE_GLSL}
      ${LIGHT_GLSL}
      ${LOOK_GLSL}
      ${RELIEF_GLSL}

      // Random brightness, a number for each square of this size and even steps between them, faded to the mean once a square is smaller than a pixel.
      vec2 spread;
      float widest;
      float cells(float size) {
        float gone = smoothstep(0.35, 1.0, widest / size);
        return gone < 1.0 ? mix(chanceAt((vPlane + uOffset) / size), 0.5, gone) : 0.5;
      }
      // Farmland. Every stretch of it, about 1 km wide with crooked borders, is ploughed its own way, in strips that are cut into plots of any length, with banks and hedges between them.
      const vec3 FARMED = vec3(0.134, 0.145, 0.061);
      #ifndef RICH
      // The same for a weak card, as plain as it can be: crooked strips of plots with banks between them.
      vec3 farm(vec2 at) {
        vec2 q = at + (chanceAt(at / 620.0) - 0.5) * vec2(420.0, -330.0);
        float strip = floor(q.y / 105.0);
        vec2 on = vec2(q.x / 240.0 + fract(strip * 0.618), q.y / 105.0);
        vec2 name = floor(on);
        float crop = chanceAt(name);
        vec2 rim = min(on - name, 1.0 - on + name) * vec2(240.0, 105.0);
        vec3 color = mix(mix(vec3(0.07, 0.125, 0.036), vec3(0.2, 0.185, 0.075), smoothstep(0.35, 0.7, crop)), vec3(0.17, 0.13, 0.085), step(0.78, crop));
        float bank = clamp((min(rim.x, rim.y) - 1.2) / max(widest, 1.2), 0.0, 1.0);
        return mix(color * (0.6 + 0.4 * bank), FARMED, smoothstep(0.5, 1.7, widest / 90.0));
      }
      #else
      vec3 farm(vec2 at) {
        float gone = smoothstep(0.5, 1.7, widest / 90.0);
        if (gone >= 1.0) return FARMED;
        vec2 bent = at + (vec2(softNoise(at / 620.0), softNoise(at / 620.0 + 41.0)) - 0.5) * 330.0;
        bent += (vec2(softNoise(at / 130.0 + 9.0), softNoise(at / 130.0 + 77.0)) - 0.5) * 26.0;
        float bush = smoothstep(0.35, 0.6, softNoise(at / 7.0));
        vec2 part = floor(bent / 1050.0);
        vec2 rest = abs(bent / 1050.0 - part - 0.5);
        float own = chanceAt(part + 300.0);
        float c = cos(own * 3.1416);
        float s = sin(own * 3.1416);
        vec2 q = vec2(c * bent.x - s * bent.y, s * bent.x + c * bent.y);
        float wide = 62.0 + 70.0 * fract(own * 7.3);
        float strip = floor(q.y / wide);
        float way = chanceAt(vec2(strip, own * 900.0));
        float length_ = 120.0 + 210.0 * fract(way * 5.7);
        float along = q.x / length_ + way * 9.0;
        vec2 name = vec2(floor(along) + floor(own * 700.0), strip + floor(own * 300.0));
        float crop = chanceAt(name);
        float ripe = chanceAt(name + 531.0);
        vec3 color = crop < 0.34 ? mix(vec3(0.06, 0.115, 0.032), vec3(0.1, 0.155, 0.045), ripe) : crop < 0.56 ? mix(vec3(0.155, 0.165, 0.06), vec3(0.235, 0.2, 0.085), ripe)
          : crop < 0.74 ? mix(vec3(0.15, 0.112, 0.07), vec3(0.2, 0.155, 0.1), ripe) : mix(vec3(0.085, 0.125, 0.045), vec3(0.16, 0.17, 0.075), ripe);
        // Rows, along the strip or across it.
        float rows = (ripe > 0.5 ? q.y : q.x) / 3.2;
        color *= 1.0 + 0.16 * sin(rows * 6.2831853) * (1.0 - smoothstep(0.15, 0.45, widest / 3.2));
        // How far the next border is, m. A plot has a bank, a stretch of land a lane with bushes.
        float bank = min(min(fract(q.y / wide), 1.0 - fract(q.y / wide)) * wide, min(fract(along), 1.0 - fract(along)) * length_);
        float lane = (0.5 - max(rest.x, rest.y)) * 1050.0;
        float hedge = (1.0 - smoothstep(0.0, 1.0, (bank - 1.2) / max(widest, 1.2))) * min(1.0, 2.4 / max(widest, 1e-3));
        color = mix(color, mix(vec3(0.125, 0.125, 0.06), vec3(0.035, 0.065, 0.022), bush), hedge * 0.75);
        float road = (1.0 - smoothstep(0.0, 1.0, (lane - 2.5) / max(widest, 1.0))) * min(1.0, 5.0 / max(widest, 1e-3));
        float side = (1.0 - smoothstep(0.0, 1.0, (lane - 8.0) / max(widest, 1.5))) * min(1.0, 14.0 / max(widest, 1e-3));
        color = mix(color, vec3(0.035, 0.065, 0.022), side * bush * 0.85);
        color = mix(color, vec3(0.24, 0.2, 0.14), road);
        return mix(color, FARMED, gone);
      }
      #endif

      // How dry the country is: 1 in the two canyon lands.
      float dryness(vec2 at) {
        float least = 9.0;
        ${DRY.map(({ x, z, rx, rz }) => `least = min(least, length((at - vec2(${(x * 1000).toFixed(1)}, ${(z * 1000).toFixed(1)})) / vec2(${(rx * 1000).toFixed(1)}, ${(rz * 1000).toFixed(1)})));`).join('\n        ')}
        return 1.0 - smoothstep(0.75, 1.1, least);
      }

      // The face of a rock: how it leans, along it and up it, and how bright it is, round 1. Ledges as high as houses, and cracks in them from close by. Given the place along it and up it, m.
      vec3 rockFace(vec2 face, vec2 fx, vec2 fy) {
        mat2 askew = mat2(0.97, 0.24, -0.24, 0.97);
        vec3 sum;
        #ifndef RICH
          float far = smoothstep(2000.0, 3000.0, vDepth);
          vec3 one = vec3(0.0);
          if (far < 1.0) one = look(uCliff, 1024.0, face / 131.0, fx / 131.0, fy / 131.0).rgb * (1.0 - far);
          if (far > 0.0) one += look(uCliff, 1024.0, askew * face / 830.0, askew * fx / 830.0, askew * fy / 830.0).rgb * far;
          sum = vec3(one.xy * 2.0 - 1.0, 2.1 * one.z);
        #else
        // Each size gives way to the next with distance, before the eye can see that it repeats.
        face += (vec2(softNoise(face / 210.0), softNoise(face / 210.0 + 23.0)) - 0.5) * 90.0;
        vec3 whole = look(uCliff, 1024.0, askew * face / 830.0, askew * fx / 830.0, askew * fy / 830.0).rgb * 2.0 - 1.0;
        sum = vec3(whole.xy * 0.8, 1.0 + whole.z * 1.2);
        if (vDepth < 9000.0) {
          float near = exp(-vDepth / 2000.0);
          vec3 big = look(uCliff, 1024.0, face / 131.0, fx / 131.0, fy / 131.0).rgb * 2.0 - 1.0;
          sum = vec3(sum.xy + big.xy * near, sum.z * (1.0 + big.z * 1.1 * near));
        }
        if (vDepth < 1800.0) {
          float near = exp(-vDepth / 380.0);
          vec3 small = look(uCliff, 1024.0, askew * face / 19.0, askew * fx / 19.0, askew * fy / 19.0).rgb * 2.0 - 1.0;
          sum = vec3(sum.xy + small.xy * near, sum.z * (1.0 + small.z * 1.1 * near));
        }
        #endif
        return sum;
      }

      // Most of the land needs only a small part of all this. What would count for nothing in a pixel is not worked out there.
      void main() {
        // All that compares neighbouring pixels, before the ways part.
        vec2 dx = dFdx(vPlane);
        vec2 dy = dFdy(vPlane);
        spread = abs(dx) + abs(dy);
        widest = max(spread.x, spread.y);
        float rise = dFdx(vHeight);
        float risen = dFdy(vHeight);
        float climb = abs(rise) + abs(risen);
        vec2 at = vPlane + uOffset;
        ${edged ? `// The sea is already painted, and lies below everything else. Near the shore its bottom shines through, and the last waves break.
        float deep = ${SEA.toFixed(1)} - vHeight;
        if (deep > 0.0) {
          if (deep > ${CLEAR.toFixed(1)}) { discard; return; }
          float facing = max(-normalize(vTo).y, 0.0);
          float clear = exp(-deep * 0.42) * (1.0 - smoothstep(${(CLEAR * 0.6).toFixed(1)}, ${CLEAR.toFixed(1)}, deep)) * (1.0 - pow(1.0 - facing, 5.0)) * smoothstep(0.0, 0.25, facing);
          #ifdef RICH
          float patchy = softNoise(at / 24.0) * 0.6 + softNoise(at / 7.0) * 0.4;
          #else
          const float patchy = 0.5;
          #endif
          // Red light is lost first.
          vec3 bottom = mix(vec3(0.34, 0.3, 0.2), vec3(0.1, 0.12, 0.07), smoothstep(0.5, 0.75, patchy) * smoothstep(0.8, 2.5, deep)) * exp(-deep * vec3(0.5, 0.11, 0.13)) + vec3(0.0, 0.035, 0.035) * min(deep, 2.0);
          // Waves come in about 25 m apart, steepen over the last metre and a half, and run up the beach.
          float beat = deep * 4.2 + uTime * 0.75 + softNoise(at / 70.0) * 5.0;
          float crest = pow(0.5 + 0.5 * sin(beat), 7.0) * smoothstep(1.9, 0.7, deep) * smoothstep(0.3, 0.6, softNoise(at / 45.0 + vec2(uTime * 0.05, 0.0)));
          float wash = 1.0 - smoothstep(0.0, 0.16 + 0.14 * sin(beat), deep);
          #ifdef RICH
          float lace = smoothstep(0.25, 0.7, softNoise(at / 2.3 + vec2(0.0, uTime * 0.3)) * 0.6 + softNoise(at / 0.9) * 0.4);
          #else
          const float lace = 0.6;
          #endif
          float foam = clamp(max(crest, wash) * mix(lace, 0.6, smoothstep(0.5, 3.0, widest)) * 1.25, 0.0, 0.9);
          float lit_ = clamp(vLit, 0.0, 1.0);
          float alpha = clear + foam * (1.0 - clear);
          vec3 water = mix(bottom, vec3(0.62, 0.66, 0.68), foam / max(alpha, 1e-3)) * uTint * shaded(lit_) * mix(1.0, jetGround(vTo, vec3(0.0, 1.0, 0.0), uSun), lit_);
          gl_FragColor = vec4(water * vClear + vAir, alpha);
          #include <colorspace_fragment>
          return;
        }` : ''}
        const float edge = 1.0;
        ${hollows ? `if (vDepth < 6000.0) for (int i = 0; i < ${hollows}; i++) {
          vec2 off = at - uHollows[i].xy;
          vec2 way = uHollows[i].zw;
          if (vHeight < uHollowSizes[i].z && abs(dot(off, vec2(-way.y, way.x))) < uHollowSizes[i].x && abs(dot(off, way)) < uHollowSizes[i].y) { discard; return; }
        }` : ''}
        vec2 seen = (at - uBox.xy) / uBox.zw;
        vec2 own = all(lessThan(abs(seen - 0.5), vec2(0.5))) ? textureLod(uBase, seen, 0.0).rg : vec2(0.0);
        float inside = smoothstep(0.35, 0.65, own.r);
        // What water has carved lies on top of the land's own slope.
        #ifdef RICH
        vec4 carved = vec4(0.0);
        if (inside < 1.0) carved = reliefAt(at, dx, dy) * (1.0 - inside);
        #else
        const vec4 carved = vec4(0.0);
        #endif
        vec3 whole = normalize(vec3(-vSlope.x, 1.0, -vSlope.y));
        vec3 n = normalize(vec3(-vSlope.x - carved.x, 1.0, -vSlope.y - carved.y));
        float broad = cells(2000.0);

        vec3 open = vec3(0.0);
        // Rock, snow and stones, where no grass grows.
        float barren = 0.0;
        if (inside < 1.0) {
          float flatness = 1.0 - whole.y;
          // Ribs stand bare, gullies fill up.
          float steep = mix(flatness, 1.0 - n.y, 0.6) + 0.035 * carved.z * smoothstep(0.03, 0.12, flatness);
          float small = cells(20.0);
          float rough = cells(400.0) * 0.4 + cells(100.0) * 0.35 + small * 0.25;
          float arid = clamp(dryness(at) + (rough - 0.5) * 0.4, 0.0, 1.0);
          float cold = 1.0 - smoothstep(${COLD.near.toFixed(1)}, ${COLD.far.toFixed(1)}, length(at - vec2(${COLD.x.toFixed(1)}, ${COLD.z.toFixed(1)})) + (rough - 0.5) * 1500.0);
          float bare = smoothstep(0.1, 0.24, steep + (rough - 0.5) * 0.1);
          float snow = smoothstep(1750.0, 2250.0, vHeight + (rough - 0.5) * 700.0 - 1500.0 * max(steep - 0.25, 0.0));

          // Nobody ploughs a hillside.
          float wild = max(smoothstep(0.0012, 0.006, flatness + (rough - 0.5) * 0.003), max(smoothstep(90.0, 170.0, vHeight), cold));
          if (wild < 1.0) open = farm(at) * (0.9 + 0.2 * small);
          // The ground seen from above, 90 m of it and, turned, 400 m: earth, stones and tussocks.
          vec3 stony = vec3(0.0, 0.0, 1.0);
          #ifdef RICH
          if (wild > 0.0) {
            mat2 aside = mat2(0.6, 0.8, -0.8, 0.6);
            vec3 far = look(uStony, 1024.0, aside * at / 410.0, aside * dx / 410.0, aside * dy / 410.0).rgb * 2.0 - 1.0;
            stony = vec3(far.xy * 0.45, 1.0 + far.z * 0.75);
            if (vDepth < 6000.0) {
              vec3 close = look(uStony, 1024.0, at / 90.0, dx / 90.0, dy / 90.0).rgb * 2.0 - 1.0;
              float here = exp(-vDepth / 2200.0);
              stony = vec3(stony.xy + close.xy * 0.6 * here, stony.z * (1.0 + close.z * 0.8 * here));
            }
          }
          #endif
          vec3 meadow = mix(vec3(0.045, 0.09, 0.03), vec3(0.135, 0.15, 0.06), smoothstep(0.3, 0.7, rough));
          meadow = mix(meadow, vec3(0.17, 0.165, 0.09), smoothstep(700.0, 1700.0, vHeight + (rough - 0.5) * 500.0));
          #ifdef RICH
          // Bushes and trees where water runs, thin grass on the ribs.
          float moist = smoothstep(0.3, 0.75, carved.w + 0.25 * (rough - 0.5)) * smoothstep(0.35, -0.25, carved.z);
          float thicket = clamp(moist + 0.55 * smoothstep(-0.1, -0.6, carved.z) + smoothstep(0.55, 0.75, rough * 0.6 + small * 0.4) * 0.5, 0.0, 1.0);
          meadow = mix(meadow * (1.0 + 0.22 * carved.z), vec3(0.03, 0.058, 0.02), thicket * 0.7 * (1.0 - smoothstep(900.0, 1500.0, vHeight)));
          #endif
          vec3 scrub = mix(vec3(0.27, 0.19, 0.105), vec3(0.2, 0.175, 0.085), smoothstep(0.35, 0.7, rough));
          #ifdef RICH
          scrub = mix(scrub, vec3(0.085, 0.095, 0.04), thicket * 0.5);
          #endif
          open = mix(mix(open, meadow, wild), scrub, arid * max(wild, 0.55));

          // Too cold for grass: stones and frozen earth between the drifts.
          open = mix(open, mix(vec3(0.17, 0.155, 0.135), vec3(0.3, 0.285, 0.265), rough), cold);

          #ifdef RICH
          open *= mix(1.0, stony.z, wild);
          #endif
          vec3 lean = vec3(stony.x, 0.0, stony.y) * 0.55 * wild;

          #ifdef RICH
          // Loose stones that have come down, below the rock and in its gullies.
          float fallen = smoothstep(0.06, 0.13, flatness + (rough - 0.5) * 0.05) * (1.0 - bare) * (1.0 - thicket) * smoothstep(0.35, 0.75, stony.z * 0.35 + rough * 0.5);
          vec3 stones = mix(vec3(0.2, 0.19, 0.17), vec3(0.31, 0.2, 0.12), arid);
          open = mix(open, stones * stony.z, fallen * 0.65);
          #endif

          // Bare rock where nothing holds on. Beds of it show in the dry country, where rivers have cut through them; mountains are folded, and worn by gullies.
          if (bare > 0.0) {
            float far = smoothstep(0.3, 1.2, climb / 17.0);
            float layer = 0.5;
            if (far < 1.0) layer = mix(softNoise(vec2(vHeight / 17.0 + rough * 1.6, broad * 3.0)) * 0.6 + softNoise(vec2(vHeight / 5.0, rough * 4.0)) * 0.4, 0.5, far);
            layer = mix(mix(0.5, layer, 0.22) + 0.5 * (rough - 0.5), layer, arid);
            vec3 rock = mix(vec3(0.15, 0.142, 0.13), vec3(0.27, 0.255, 0.23), clamp(layer, 0.0, 1.0));
            rock = mix(rock, mix(vec3(0.23, 0.115, 0.06), vec3(0.42, 0.27, 0.16), clamp(layer, 0.0, 1.0)), arid);
            // Seen from the side that it faces, both where it faces neither.
            float turn = smoothstep(0.35, 0.65, abs(whole.z) / (abs(whole.x) + abs(whole.z) + 1e-4));
            vec3 east = turn < 1.0 ? rockFace(vec2(at.y, vHeight), vec2(dx.y, rise), vec2(dy.y, risen)) : vec3(0.0);
            vec3 south = turn > 0.0 ? rockFace(vec2(at.x, vHeight), vec2(dx.x, rise), vec2(dy.x, risen)) : vec3(0.0);
            rock *= max(mix(east.z, south.z, turn), 0.15) * (1.0 + 0.5 * carved.z);
            vec3 face = vec3(south.x * turn, mix(east.y, south.y, turn), east.x * (1.0 - turn)) * 0.75;
            open = mix(open, rock * (0.75 + 0.5 * rough), bare);
            lean = mix(lean, face, bare);
          }
          // Snow, not on the steepest faces.
          if (cold > 0.0) {
            // Round the mountain base it lies all the way down, thinner on the valley floor, with grass and stones showing.
            vec2 askew = vec2(at.x * 0.8 - at.y * 0.6, at.x * 0.6 + at.y * 0.8);
            float lost = smoothstep(0.3, 1.0, (abs(dx.x * 0.8 - dx.y * 0.6) + abs(dy.x * 0.8 - dy.y * 0.6)) / 1.3);
            float fine = lost < 1.0 ? mix(noise(askew / 1.3), 0.5, lost) : 0.5;
            float drift = softNoise(at / 61.0) * 0.4 + softNoise(askew / 19.0) * 0.28 + noise(at / 5.7) * 0.18 + fine * 0.14;
            snow = max(snow, cold * smoothstep(0.24, 0.56, drift + 0.16 * smoothstep(10.0, 500.0, vHeight) - 0.55 * max(steep - 0.2, 0.0)));
          }
          // It stays longest in the gullies, and smooths what is under it.
          float white = snow * (1.0 - smoothstep(0.42, 0.62, steep + 0.1 * carved.z));
          open = mix(open, vec3(0.72, 0.76, 0.82), white);
          n = normalize(n + lean * (1.0 - 0.8 * white));
          // A beach, wet where the sea reaches it.
          float shore = vHeight - (${SEA.toFixed(1)}) + (rough - 0.5) * 2.5;
          open = mix(open, vec3(0.42, 0.36, 0.24) * (0.5 + 0.5 * smoothstep(0.25, 0.9, vHeight - (${SEA.toFixed(1)})
            #ifdef RICH
            + 0.2 * sin(uTime * 0.75 + softNoise(at / 70.0) * 5.0)
            #endif
            )) * (0.85 + 0.3 * small), (1.0 - smoothstep(2.5, 4.5, shore)) * (1.0 - smoothstep(0.1, 0.25, steep)));
          barren = max(max(bare, snow), 0.6 * cold) * (1.0 - inside);
        }

        // Airfield grass: dry and green in turn, mown in stripes, greener where people water it.
        vec3 lawn = vec3(0.0);
        if (inside > 0.0) {
          float dry = cells(140.0) * 0.5 + cells(38.0) * 0.35 + cells(9.0) * 0.15;
          lawn = mix(vec3(0.085, 0.13, 0.04), vec3(0.205, 0.19, 0.085), smoothstep(0.25, 0.75, dry));
          lawn = mix(lawn, vec3(0.08, 0.145, 0.042) * (0.75 + 0.5 * dry), 0.6 * own.g);
          lawn *= 1.0 + 0.07 * (step(0.5, fract(vPlane.x / 18.0)) - 0.5) * (1.0 - smoothstep(0.05, 0.4, spread.x / 18.0)) * (1.0 - own.g);
        }

        vec3 color = mix(open, lawn, inside) * (0.75 + 0.5 * broad);
        // Tufts, and blades close by. Beyond these distances they would change no pixel by as much as one step of its colour.
        float grown = 1.0 - barren;
        if (vDepth < 3000.0 && grown > 0.0) {
          vec3 mean = textureLod(uGrass, vec2(0.5), 12.0).rgb;
          mat2 turned = mat2(0.8, 0.6, -0.6, 0.8);
          vec3 tufts = look(uGrass, 1024.0, turned * vPlane / 12.5, turned * dx / 12.5, turned * dy / 12.5).rgb / mean;
          color *= mix(vec3(1.0), tufts, 0.7 * grown * exp(-vDepth / 450.0));
          if (vDepth < 420.0) color *= mix(vec3(1.0), look(uGrass, 1024.0, vPlane / 2.5, dx / 2.5, dy / 2.5).rgb / mean, 0.75 * grown * exp(-vDepth / 60.0));
        }
        // In the shade of a mountain or a cloud only the sky lights a slope, much the same whichever way it faces.
        float lit = clamp(vLit, 0.0, 1.0);
        vec3 light = shaded(lit) * mix(0.8 + 0.2 * n.y, lightOn(n) * jetGround(vTo, n, uSun), lit);
        gl_FragColor = vec4(color * uTint * light * vClear + vAir, edge);
        #include <colorspace_fragment>
      }`,
  });
}

const SEA_RADIUS = 200_000;

/** Painted wherever no land has been yet, as if it were behind everything: nothing on the map is lower, so it never flickers on a beach. */
function createSea(uniforms: Uniforms): Mesh<BufferGeometry, ShaderMaterial> {
  // Corners bunch up near the middle, which keeps the numbers precise there.
  const geometry = new PlaneGeometry(2, 2, 64, 64).rotateX(-Math.PI / 2);
  const p = geometry.attributes['position']!;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) ** 3 * SEA_RADIUS, 0, p.getZ(i) ** 3 * SEA_RADIUS);
  const mesh = new Mesh<BufferGeometry, ShaderMaterial>(geometry, new ShaderMaterial({
    depthWrite: false, uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vPlane;
      varying float vDepth;
      varying vec3 vTo;
      void main() {
        vPlane = position.xz;
        vTo = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vDepth = -view.z;
        gl_Position = projectionMatrix * view;
        ${FARTHEST_GLSL}
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uGlow;
      uniform vec3 uTint;
      ${HORIZON_GLSL}
      ${SUN_GLSL}
      ${JET_SHADE_GLSL}
      ${NOISE_GLSL}
      uniform sampler2D uSwell;
      uniform vec2 uOffset;
      ${LOOK_GLSL}
      varying vec2 vPlane;
      varying vec3 vTo;
      // The same waves at one size, running with the wind and turned: slope, its square and height.
      vec4 waves(float size, mat2 turn, float speed, vec2 dx, vec2 dy) {
        vec4 w = look(uSwell, 512.0, (turn * (vPlane + uOffset) - vec2(uTime * speed, 0.0)) / size, turn * dx / size, turn * dy / size);
        return vec4(w.xy * turn, w.zw);
      }
      void main() {
        vec2 dx = dFdx(vPlane);
        vec2 dy = dFdy(vPlane);
        // Ripples, waves and swell, sizes that never come round together, each turned a little from the others.
        vec4 a = waves(61.0, mat2(0.8, -0.6, 0.6, 0.8), 2.6, dx, dy);
        vec4 b = waves(223.0, mat2(0.93, 0.37, -0.37, 0.93), 4.6, dx, dy);
        vec4 c = vec4(0.0, 0.0, 1.0, 0.0);
        #ifdef RICH
        c = waves(1130.0, mat2(0.97, -0.24, 0.24, 0.97), 9.0, dx, dy);
        #endif
        // Gusts roughen it here and leave it smoother there.
        float patchy = noise((vPlane + uOffset) / 1900.0) * 0.6 + noise((vPlane + uOffset) / 520.0 + 11.0) * 0.4;
        float gust = 0.7 + 0.6 * patchy;
        vec3 part = vec3(0.1, 0.085, 0.05) * gust;
        vec2 slope = a.xy * part.x + b.xy * part.y + c.xy * part.z;
        // The waves that are smaller than a pixel, and ripples smaller than any here: they spread the light instead.
        float hidden = 0.0035 * gust + dot(part * part, max(vec3(a.z - dot(a.xy, a.xy), b.z - dot(b.xy, b.xy), c.z - dot(c.xy, c.xy)), 0.0));
        vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
        vec3 way = normalize(vTo);
        float facing = max(dot(-way, n), 0.02);
        // Seen along the water, only the sides of waves that face the eye are seen.
        float mirror = 0.02 + 0.98 * pow(1.0 - facing, 5.0) / (1.0 + 22.0 * hidden);
        vec3 back = reflect(way, n);
        back.y = abs(back.y) + 0.6 * sqrt(hidden) * (1.0 - facing);
        back = normalize(back);
        vec3 sky = skyAt(back.y, dot(back, uSun));
        float high = a.w * 0.25 + b.w * 0.5 + c.w * 0.4;
        vec3 deep = mix(vec3(0.007, 0.038, 0.062), vec3(0.011, 0.062, 0.08), patchy) * uTint;
        // Light comes through the tops of waves.
        deep *= 1.0 + 0.35 * clamp(high, -1.0, 1.5);
        vec3 color = mix(deep, sky, mirror);
        float lit = sunAt(vTo + cameraPosition);
        // The sun's track: as many bits of water as lean just so that they throw the sun into the eye.
        vec3 between = normalize(uSun - way);
        vec2 off = -between.xz / max(between.y, 0.05) - slope;
        float many = exp(-dot(off, off) / hidden) / (3.1416 * hidden);
        float thrown = 0.02 + 0.98 * pow(1.0 - max(dot(between, -way), 0.0), 5.0);
        color += uGlow * min(many * thrown / (4.0 * pow(max(between.y, 0.2), 4.0) * max(-way.y, 0.06)) * 0.55, 6.0) * lit;
        // White horses, few, where a gust meets a crest.
        float white = smoothstep(1.5, 2.3, high + 2.4 * (patchy - 0.55)) * 0.4;
        color = mix(color, vec3(0.6, 0.64, 0.66) * uTint, white);
        // Water takes a shade only as far as the light comes back out of it.
        color *= 0.6 + 0.4 * jetSun(vTo) * lit;
        gl_FragColor = vec4(throughAir(color, vTo), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = ORDER.sea;
  return mesh;
}
