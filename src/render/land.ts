import {
  BufferAttribute, BufferGeometry, CustomBlending, DataTexture, Group, LinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Sphere, Vector2, Vector3, Vector4, type WebGLRenderer,
} from 'three';
import { type Airfield, DOORWAY, fromOutpost, HOLE_EDGE, inOutline } from '../sim/airfield';
import { COLD, DRY, MAP, SEA } from '../sim/terrain';
import { CHANCE_GLSL, chanceTable } from './chance';
import { HORIZON_GLSL, NOISE_GLSL, type Palette } from './haze';
import { FINEST, isSunk, type Patch, patchCorners, patchIndex, SQUARES, STEEPEST } from './patch';
import { standStill } from './parts';
import { SHADED_GLSL, SUN_GLSL, sunUniforms } from './sunlight';
import { JET_SHADE_GLSL, shadeUniforms } from './sunshade';
import { groundTexture } from './tarmac';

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
    const uniforms = {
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

  /** All but the finest land has been there at the last update: enough for a first picture. */
  rough = false;

  /** Draw what this eye needs, and ask for what is missing. Returns whether nothing is. */
  update(camera: { x: number; y: number; z: number }, now: number, snap: number, queue = 3): boolean {
    this.time.value = now;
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
      uniform sampler2D uBase;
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

      // Random brightness, a number for each square of this size and even steps between them, faded to the mean once a square is smaller than a pixel.
      vec2 spread;
      float widest;
      float cells(float size) {
        float gone = smoothstep(0.35, 1.0, widest / size);
        return gone < 1.0 ? mix(chanceAt((vPlane + uOffset) / size), 0.5, gone) : 0.5;
      }
      // The same with sharp edges, no thinner than a pixel.
      float fields(float size) {
        float gone = smoothstep(0.35, 1.0, widest / size);
        if (gone >= 1.0) return 0.5;
        vec2 p = (vPlane + uOffset) / size;
        vec2 c = floor(p);
        return mix(chanceAt(c + clamp((p - c - 0.5) / max(vec2(0.02), spread / size) + 0.5, 0.0, 1.0)), 0.5, gone);
      }

      // How dry the country is: 1 in the two canyon lands.
      float dryness(vec2 at) {
        float least = 9.0;
        ${DRY.map(({ x, z, rx, rz }) => `least = min(least, length((at - vec2(${(x * 1000).toFixed(1)}, ${(z * 1000).toFixed(1)})) / vec2(${(rx * 1000).toFixed(1)}, ${(rz * 1000).toFixed(1)})));`).join('\n        ')}
        return 1.0 - smoothstep(0.75, 1.1, least);
      }

      // The face of a rock from close by, round 1: grain, ledges and gullies. Along it and up it, m.
      float rockFace(vec2 face) {
        float grit = noise(face * vec2(0.35, 0.9)) * 0.45 + noise(face * vec2(1.1, 2.6) + 7.0) * 0.35 + noise(face * 6.0) * 0.2;
        float crack = smoothstep(0.12, 0.55, noise(face * vec2(0.24, 0.045) + 31.0)) * (0.55 + 0.45 * smoothstep(0.1, 0.4, noise(face * vec2(0.8, 0.12) + 5.0)));
        return (0.5 + grit) * (0.55 + 0.6 * crack);
      }

      // Most of the land needs only a small part of all this. What would count for nothing in a pixel is not worked out there.
      void main() {
        // All that compares neighbouring pixels, before the ways part.
        vec2 dx = dFdx(vPlane);
        vec2 dy = dFdy(vPlane);
        spread = abs(dx) + abs(dy);
        widest = max(spread.x, spread.y);
        float climb = fwidth(vHeight);
        vec2 at = vPlane + uOffset;
        ${edged ? `// The sea is already painted, and lies below everything else.
        float edge = clamp((vHeight - (${SEA.toFixed(1)})) / max(climb, 1e-4) + 0.5, 0.0, 1.0);
        if (edge <= 0.0) { discard; return; }` : 'const float edge = 1.0;'}
        ${hollows ? `if (vDepth < 6000.0) for (int i = 0; i < ${hollows}; i++) {
          vec2 off = at - uHollows[i].xy;
          vec2 way = uHollows[i].zw;
          if (vHeight < uHollowSizes[i].z && abs(dot(off, vec2(-way.y, way.x))) < uHollowSizes[i].x && abs(dot(off, way)) < uHollowSizes[i].y) { discard; return; }
        }` : ''}
        vec2 seen = (at - uBox.xy) / uBox.zw;
        vec2 own = all(lessThan(abs(seen - 0.5), vec2(0.5))) ? textureLod(uBase, seen, 0.0).rg : vec2(0.0);
        float inside = smoothstep(0.35, 0.65, own.r);
        vec3 n = normalize(vec3(-vSlope.x, 1.0, -vSlope.y));
        float broad = cells(2000.0);

        vec3 open = vec3(0.0);
        // Rock, snow and stones, where no grass grows.
        float barren = 0.0;
        if (inside < 1.0) {
          float steep = 1.0 - n.y;
          float small = cells(20.0);
          float rough = cells(400.0) * 0.4 + cells(100.0) * 0.35 + small * 0.25;
          float arid = clamp(dryness(at) + (rough - 0.5) * 0.4, 0.0, 1.0);
          float cold = 1.0 - smoothstep(${COLD.near.toFixed(1)}, ${COLD.far.toFixed(1)}, length(at - vec2(${COLD.x.toFixed(1)}, ${COLD.z.toFixed(1)})) + (rough - 0.5) * 1500.0);
          float bare = smoothstep(0.1, 0.24, steep + (rough - 0.5) * 0.1);
          float snow = smoothstep(1750.0, 2250.0, vHeight + (rough - 0.5) * 700.0 - 1500.0 * max(steep - 0.25, 0.0));

          // Nobody ploughs a hillside.
          float wild = max(smoothstep(0.0012, 0.006, steep + (rough - 0.5) * 0.003), max(smoothstep(90.0, 170.0, vHeight), cold));
          if (wild < 1.0) open = mix(vec3(0.075, 0.13, 0.045), vec3(0.2, 0.2, 0.085), fields(250.0)) * (0.82 + 0.36 * small);
          vec3 meadow = mix(vec3(0.045, 0.09, 0.03), vec3(0.135, 0.15, 0.06), smoothstep(0.3, 0.7, rough));
          meadow = mix(meadow, vec3(0.17, 0.165, 0.09), smoothstep(700.0, 1700.0, vHeight + (rough - 0.5) * 500.0));
          vec3 scrub = mix(vec3(0.27, 0.19, 0.105), vec3(0.2, 0.175, 0.085), smoothstep(0.35, 0.7, rough));
          open = mix(mix(open, meadow, wild), scrub, arid * max(wild, 0.55));

          // Too cold for grass: stones and frozen earth between the drifts.
          open = mix(open, mix(vec3(0.17, 0.155, 0.135), vec3(0.3, 0.285, 0.265), rough), cold);

          // Bare rock where nothing holds on, in layers.
          if (bare > 0.0) {
            float far = smoothstep(0.3, 1.2, climb / 17.0);
            float layer = 0.5;
            if (far < 1.0) layer = mix(softNoise(vec2(vHeight / 17.0 + rough * 1.6, broad * 3.0)) * 0.6 + softNoise(vec2(vHeight / 5.0, rough * 4.0)) * 0.4, 0.5, far);
            vec3 rock = mix(vec3(0.15, 0.142, 0.13), vec3(0.27, 0.255, 0.23), layer);
            rock = mix(rock, mix(vec3(0.23, 0.115, 0.06), vec3(0.42, 0.27, 0.16), layer), arid);
            // Gullies and ledges to be seen from close by, where jets roll up to the rock.
            float close = 1.0 - smoothstep(0.4, 1.4, max(widest, climb));
            if (cold * close > 0.0 && vDepth < 2500.0) {
              float turn = smoothstep(0.35, 0.65, abs(n.z) / (abs(n.x) + abs(n.z) + 1e-4));
              rock *= mix(1.0, mix(rockFace(vec2(at.y, vHeight)), rockFace(vec2(at.x, vHeight)), turn), cold * close);
            }
            open = mix(open, rock * (0.75 + 0.5 * rough), bare);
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
          open = mix(open, vec3(0.72, 0.76, 0.82), snow * (1.0 - smoothstep(0.42, 0.62, steep)));
          // A beach, wet where the sea reaches it.
          float shore = vHeight - (${SEA.toFixed(1)}) + (rough - 0.5) * 2.5;
          open = mix(open, vec3(0.42, 0.36, 0.24) * (0.6 + 0.4 * smoothstep(0.2, 1.4, shore)), (1.0 - smoothstep(2.5, 4.5, shore)) * (1.0 - smoothstep(0.1, 0.25, steep)));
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
          vec3 tufts = textureGrad(uGrass, turned * vPlane / 12.5, turned * dx / 12.5, turned * dy / 12.5).rgb / mean;
          color *= mix(vec3(1.0), tufts, 0.7 * grown * exp(-vDepth / 450.0));
          if (vDepth < 420.0) color *= mix(vec3(1.0), textureGrad(uGrass, vPlane / 2.5, dx / 2.5, dy / 2.5).rgb / mean, 0.75 * grown * exp(-vDepth / 60.0));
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
      varying vec2 vPlane;
      varying float vDepth;
      varying vec3 vTo;
      // Waves running with the wind, fading where they are smaller than a pixel.
      vec2 spread;
      vec2 waves(float size, vec2 way, float speed) {
        float seen = 1.0 - smoothstep(0.25, 0.9, max(spread.x, spread.y) / size);
        if (seen <= 0.0) return vec2(0.0);
        vec2 p = (vPlane + way * uTime * speed) / size;
        // The height here, a little to the east and a little to the south: three times noise(), mostly from the same four corners.
        vec2 c = floor(p);
        vec2 f = p - c;
        vec4 four = vec4(hash(c), hash(c + vec2(1, 0)), hash(c + vec2(0, 1)), hash(c + 1.0));
        vec2 u = f * f * (3.0 - 2.0 * f);
        vec2 g = f + 0.15;
        vec4 east = four;
        vec4 south = four;
        if (g.x >= 1.0) { g.x -= 1.0; east = vec4(four.y, hash(c + vec2(2, 0)), four.w, hash(c + vec2(2, 1))); }
        if (g.y >= 1.0) { g.y -= 1.0; south = vec4(four.zw, hash(c + vec2(0, 2)), hash(c + vec2(1, 2))); }
        g *= g * (3.0 - 2.0 * g);
        float h = mix(mix(four.x, four.y, u.x), mix(four.z, four.w, u.x), u.y);
        return vec2(mix(mix(east.x, east.y, g.x), mix(east.z, east.w, g.x), u.y) - h, mix(mix(south.x, south.y, u.x), mix(south.z, south.w, u.x), g.y) - h) / 0.15 * seen;
      }
      void main() {
        spread = fwidth(vPlane);
        vec2 slope = waves(4.0, vec2(0.8, 0.6), 2.2) * 0.08 + waves(17.0, vec2(0.6, 0.8), 4.0) * 0.09 + waves(90.0, vec2(1.0, 0.1), 8.0) * 0.06;
        vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
        vec3 way = normalize(vTo);
        float facing = max(dot(-way, n), 0.02);
        float mirror = 0.03 + 0.97 * pow(1.0 - facing, 5.0);
        vec3 back = reflect(way, n);
        back.y = abs(back.y);
        vec3 sky = skyAt(back.y, dot(back, uSun));
        float patchy = noise(vPlane / 900.0) * 0.6 + noise(vPlane / 260.0) * 0.4;
        vec3 deep = mix(vec3(0.008, 0.045, 0.075), vec3(0.014, 0.075, 0.1), patchy) * uTint;
        vec3 color = mix(deep, sky, min(mirror, 0.75));
        float glint = pow(max(dot(back, uSun), 0.0), 180.0);
        float lit = sunAt(vTo + cameraPosition);
        color += uGlow * glint * 1.6 * lit;
        // Water takes a shade only as far as the light comes back out of it.
        color *= 0.55 + 0.45 * jetSun(vTo) * lit;
        gl_FragColor = vec4(throughAir(color, vTo), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = ORDER.sea;
  return mesh;
}
