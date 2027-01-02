import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, type Group, type InstancedMesh, type InterleavedBufferAttribute, type Material, Mesh,
  MeshStandardMaterial, type Object3D, Uint32BufferAttribute, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Steps } from './steps';

/* Taking loaded models apart and putting the pieces back on hinges. */

export interface Piece {
  geometry: BufferGeometry;
  material: Material;
}

/** What every piece has, in one layout, so that pieces can be merged. */
const LAYOUT = [['position', 3], ['normal', 3], ['uv', 2]] as const;

/**
 * These corners of a shape, or all of them, in the layout of a piece. Straight from list to list: a jet has hundreds of thousands of corners, and is loaded
 * while another one flies.
 */
function corners(source: BufferGeometry, which?: ArrayLike<number>): BufferGeometry {
  const result = new BufferGeometry();
  const count = which?.length ?? source.getAttribute('position').count;
  for (const [name, size] of LAYOUT) {
    const from = source.getAttribute(name) as BufferAttribute | InterleavedBufferAttribute | undefined;
    const values = new Float32Array(count * size);
    if (from && !from.normalized && from.array instanceof Float32Array) {
      const [list, step, first] = 'data' in from ? [from.array, from.data.stride, from.offset] : [from.array, from.itemSize, 0];
      if (!which && step === size) values.set(list.subarray(0, values.length));
      else for (let i = 0, to = 0; i < count; i++) for (let c = 0, at = (which ? which[i]! : i) * step + first; c < size; c++) values[to++] = list[at + c]!;
    } else if (from) for (let i = 0; i < count; i++) for (let c = 0; c < size; c++) values[i * size + c] = from.getComponent(which ? which[i]! : i, c);
    result.setAttribute(name, new BufferAttribute(values, size));
  }
  return result;
}

const inOrder = (count: number): BufferAttribute => {
  const index = new Uint32Array(count);
  for (let i = 0; i < count; i++) index[i] = i;
  return new BufferAttribute(index, 1);
};

/** Only what every piece has, in one layout, so that pieces can be merged. */
export function plain(source: BufferGeometry): BufferGeometry {
  const result = corners(source);
  const index = source.getIndex();
  result.setIndex(index ? new BufferAttribute(Uint32Array.from(index.array), 1) : inOrder(result.getAttribute('position').count));
  return result;
}

/** The same, with only the corners its triangles use, each on its own: many parts of a file can share one long list of corners. */
export function plainOwn(source: BufferGeometry): BufferGeometry {
  const index = source.getIndex();
  const result = corners(source, index?.array);
  result.setIndex(inOrder(result.getAttribute('position').count));
  return result;
}

/** Send only the first `count` of many equal things to the graphics card, not all the room there is for more. */
export function sendUsed(mesh: InstancedMesh): void {
  for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
    if (!attribute) continue;
    attribute.clearUpdateRanges();
    if (mesh.count === 0) continue;
    attribute.addUpdateRange(0, mesh.count * attribute.itemSize);
    attribute.needsUpdate = true;
  }
}

/** Its parts never move again, so their places are worked out once and not for every picture. */
export function standStill(thing: Object3D): void {
  thing.traverse((part) => {
    part.updateMatrix();
    part.matrixAutoUpdate = false;
  });
}

/** Keep corners that are exactly the same only once: the graphics card has fewer to work out, and nothing looks different. */
export function weld(geometry: BufferGeometry): BufferGeometry {
  const attributes = Object.entries(geometry.attributes) as [string, BufferAttribute][];
  const { count } = geometry.getAttribute('position');
  const parts = attributes.map(([, { array, itemSize }]) => ({ bits: new Uint32Array((array as Float32Array).slice(0, count * itemSize).buffer), size: itemSize }));
  let room = 1024;
  while (room < count * 2) room *= 2;
  const slots = new Int32Array(room).fill(-1);
  const [from, to] = [new Uint32Array(count), new Uint32Array(count)];
  let kept = 0;
  const same = (a: number, b: number): boolean => parts.every(({ bits, size }) => {
    for (let k = 0; k < size; k++) if (bits[a * size + k] !== bits[b * size + k]) return false;
    return true;
  });
  for (let i = 0; i < count; i++) {
    let h = 17;
    for (const { bits, size } of parts) for (let k = 0; k < size; k++) h = Math.imul(h ^ bits[i * size + k]!, 0x9e3779b1) ^ (h >>> 15);
    let slot = (h ^ (h >>> 13)) & (room - 1);
    while (slots[slot]! >= 0 && !same(from[slots[slot]!]!, i)) slot = (slot + 1) & (room - 1);
    if (slots[slot]! < 0) {
      slots[slot] = kept;
      from[kept++] = i;
    }
    to[i] = slots[slot]!;
  }
  const result = new BufferGeometry();
  for (const [name, { array, itemSize }] of attributes) {
    const values = new Float32Array(kept * itemSize);
    for (let i = 0; i < kept; i++) for (let k = 0; k < itemSize; k++) values[i * itemSize + k] = array[from[i]! * itemSize + k]!;
    result.setAttribute(name, new BufferAttribute(values, itemSize));
  }
  const old = geometry.getIndex();
  const index = old ? Uint32Array.from(old.array, (i) => to[i]!) : to;
  return result.setIndex(new BufferAttribute(kept < 65_536 ? Uint16Array.from(index) : index, 1));
}

/** Add pieces to a group whose origin is at `origin`, as one mesh for each material. */
export function addPieces(group: Group, pieces: readonly Piece[], origin: Vector3): void {
  const byMaterial = new Map<Material, BufferGeometry[]>();
  for (const { geometry, material } of pieces) byMaterial.set(material, [...(byMaterial.get(material) ?? []), geometry]);
  for (const [material, geometries] of byMaterial) {
    group.add(new Mesh(mergeGeometries(geometries).translate(-origin.x, -origin.y, -origin.z), material));
  }
}

/** The same with a stop between two materials. */
export function* addPiecesSlowly(group: Group, pieces: readonly Piece[], origin: Vector3): Steps<void> {
  for (const material of new Set(pieces.map((p) => p.material))) {
    addPieces(group, pieces.filter((p) => p.material === material), origin);
    yield;
  }
}

/** Simple shapes of many colours, drawn as one mesh. */
export class Kit {
  private readonly shapes: BufferGeometry[] = [];

  /** `shade` darkens a place, 0 to 1. */
  add(shape: BufferGeometry, color: number, shade?: (x: number, y: number, z: number) => number): void {
    const part = plain(shape);
    const { r, g, b } = new Color(color);
    const at = part.getAttribute('position');
    const colors = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) {
      const k = shade ? shade(at.getX(i), at.getY(i), at.getZ(i)) : 1;
      [colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]] = [r * k, g * k, b * k];
    }
    part.setAttribute('color', new BufferAttribute(colors, 3));
    this.shapes.push(part);
  }

  mesh(): Mesh {
    return new Mesh(mergeGeometries(this.shapes), new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
  }
}

export function boundsOf(pieces: readonly Piece[]): Box3 {
  const box = new Box3();
  for (const { geometry } of pieces) {
    geometry.computeBoundingBox();
    box.union(geometry.boundingBox!);
  }
  return box;
}

/** Split a geometry by triangle. `pick` gets each triangle's bounds, and its number. */
export function split(source: BufferGeometry, pick: (bounds: Box3, triangle: number) => boolean): [BufferGeometry, BufferGeometry] {
  const index = source.getIndex()!.array;
  const place = source.getAttribute('position').array;
  const [picked, rest]: number[][] = [[], []];
  const bounds = new Box3();
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!];
    bounds.makeEmpty();
    grow(bounds, place, a);
    grow(bounds, place, b);
    grow(bounds, place, c);
    (pick(bounds, i / 3) ? picked! : rest!).push(a, b, c);
  }
  return [picked!, rest!].map((list) => corners(source, list).setIndex(inOrder(list.length))) as [BufferGeometry, BufferGeometry];
}

/** Make a box big enough for a corner too. */
function grow({ min, max }: Box3, place: ArrayLike<number>, corner: number): void {
  const [x, y, z] = [place[corner * 3]!, place[corner * 3 + 1]!, place[corner * 3 + 2]!];
  if (x < min.x) min.x = x;
  if (y < min.y) min.y = y;
  if (z < min.z) min.z = z;
  if (x > max.x) max.x = x;
  if (y > max.y) max.y = y;
  if (z > max.z) max.z = z;
}

/** Cut a geometry along a plane, through its triangles. First what lies on the side `normal` points to, `far` along it, then the rest. */
export function clip(source: BufferGeometry, normal: Vector3, far: number): [BufferGeometry, BufferGeometry] {
  const index = source.getIndex()!;
  const names = [['position', 3], ['normal', 3], ['uv', 2]] as const;
  const halves = [0, 1].map(() => names.map((): number[] => []));
  const point = new Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((c) => {
      const at = index.getX(i + c);
      const values = names.map(([name, size]) => Array.from({ length: size }, (_, k) => source.getAttribute(name).getComponent(at, k)));
      return { values, side: point.fromArray(values[0]!).dot(normal) - far };
    });
    halves.forEach((half, which) => {
      const sign = which === 0 ? 1 : -1;
      const kept: number[][][] = [];
      corners.forEach((a, c) => {
        const b = corners[(c + 1) % 3]!;
        if (a.side * sign >= 0) kept.push(a.values);
        if (a.side * b.side < 0) {
          const t = a.side / (a.side - b.side);
          kept.push(a.values.map((v, n) => v.map((x, k) => x + t * (b.values[n]![k]! - x))));
        }
      });
      for (let k = 2; k < kept.length; k++) for (const corner of [kept[0]!, kept[k - 1]!, kept[k]!]) corner.forEach((v, n) => half[n]!.push(...v));
    });
  }
  return halves.map((half) => {
    const part = new BufferGeometry();
    names.forEach(([name, size], n) => part.setAttribute(name, new Float32BufferAttribute(half[n]!, size)));
    return plain(part);
  }) as [BufferGeometry, BufferGeometry];
}

/** Bounds of the connected piece that each triangle belongs to. Corners in the same place are connected. */
export function looseParts(source: BufferGeometry): Box3[] {
  const index = source.getIndex()!.array;
  const position = source.getAttribute('position');
  const { count } = position;
  const place = position.array;
  const parent = new Int32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  // Where each corner is, to the millimetre, and the first one there.
  const spot = new Int32Array(count * 3);
  for (let i = 0; i < spot.length; i++) spot[i] = Math.round(place[i]! * 1000);
  let room = 1024;
  while (room < count * 2) room *= 2;
  const slots = new Int32Array(room).fill(-1);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [spot[i * 3]!, spot[i * 3 + 1]!, spot[i * 3 + 2]!];
    let slot = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
    slot = (slot ^ (slot >>> 15)) & (room - 1);
    for (;;) {
      const twin = slots[slot]!;
      if (twin < 0) {
        slots[slot] = i;
        break;
      }
      if (spot[twin * 3] === x && spot[twin * 3 + 1] === y && spot[twin * 3 + 2] === z) {
        parent[find(i)] = find(twin);
        break;
      }
      slot = (slot + 1) & (room - 1);
    }
  }
  for (let i = 0; i < index.length; i++) parent[find(index[i]!)] = find(index[i - (i % 3)]!);
  const bounds = new Map<number, Box3>();
  return Array.from({ length: index.length / 3 }, (_, triangle) => {
    const root = find(index[triangle * 3]!);
    let box = bounds.get(root);
    if (!box) bounds.set(root, box = new Box3());
    for (let c = 0; c < 3; c++) grow(box, place, index[triangle * 3 + c]!);
    return box;
  });
}

/** Find a surface's hinge line from its two ends. */
export function hingeOf(pieces: readonly Piece[], along: 'x' | 'y', edge: -1 | 0 | 1): { point: Vector3; axis: Vector3 } {
  const box = boundsOf(pieces);
  const band = (box.max[along] - box.min[along]) * 0.1;
  const points = pieces.flatMap(({ geometry }) => {
    const position = geometry.getAttribute('position');
    return Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i));
  });
  const end = (inBand: (p: Vector3) => boolean): Vector3 => {
    const near = points.filter(inBand);
    if (edge === 0) return new Box3().setFromPoints(near).getCenter(new Vector3());
    return near.reduce((best, p) => (p.z * edge > best.z * edge ? p : best)).clone();
  };
  const low = end((p) => p[along] < box.min[along] + band);
  const high = end((p) => p[along] > box.max[along] - band);
  if (edge === 0) {
    // A one-piece tailplane turns on a shaft straight out from the body.
    return { point: Math.abs(low.x) < Math.abs(high.x) ? low : high, axis: new Vector3(1, 0, 0) };
  }
  return { point: low, axis: high.sub(low).normalize() };
}

/**
 * The hinge of a flap or slat with a round end that turns inside the wing: the middle of that roundness, near both ends of the panel, and not its tip,
 * or the whole panel would drop and leave a hole. `edge` is the side it is on, `deep` how far in it lies at least, m.
 */
export function roundHinge(pieces: readonly Piece[], edge: -1 | 1, deep: number): { point: Vector3; axis: Vector3 } {
  const { min, max } = boundsOf(pieces);
  const centre = (x: number): Vector3 => {
    const cuts: [number, number, number, number][] = [];
    for (const { geometry } of pieces) {
      const [position, index] = [geometry.getAttribute('position'), geometry.getIndex()!];
      for (let i = 0; i < index.count; i += 3) {
        const ends: number[] = [];
        for (let k = 0; k < 3; k++) {
          const [a, b] = [index.getX(i + k), index.getX(i + ((k + 1) % 3))];
          const [from, to] = [position.getX(a), position.getX(b)];
          if (from > x === to > x) continue;
          const t = (x - from) / (to - from);
          ends.push(position.getZ(a) + t * (position.getZ(b) - position.getZ(a)), position.getY(a) + t * (position.getY(b) - position.getY(a)));
        }
        if (ends.length === 4) cuts.push(ends as [number, number, number, number]);
      }
    }
    const tip = Math.max(...cuts.flatMap(([z1, , z2]) => [z1 * edge, z2 * edge]));
    for (let d = deep; d < 0.6; d += 0.005) {
      const z = (tip - d) * edge;
      const heights = cuts.filter(([z1, , z2]) => z1 > z !== z2 > z).map(([z1, y1, z2, y2]) => y1 + ((y2 - y1) * (z - z1)) / (z2 - z1));
      const [low, high] = [Math.min(...heights), Math.max(...heights)];
      if (heights.length > 1 && high - low > 0.05 && (high - low) / 2 <= d) return new Vector3(x, (low + high) / 2, z);
    }
    throw new Error('A flap has no round edge to turn on');
  };
  const [from, to] = [0.08, 0.92].map((k) => centre(min.x + (max.x - min.x) * k)) as [Vector3, Vector3];
  return { point: from, axis: to.sub(from).normalize() };
}

/**
 * What closes the slit behind a front edge, or before a flap, once it goes down: a sheet round the hinge from the panel's upper edge into the wing, `sweep` long, rad.
 * It wears the paint at that edge. `edge` is the side the hinge is on, as in `hingeOf`.
 */
export function slitCover({ geometry, material }: Piece, point: Vector3, axis: Vector3, edge: -1 | 1, sweep: number): Piece {
  const [ALONG, ROUND] = [24, 5];
  const [position, uv, index] = [geometry.getAttribute('position'), geometry.getAttribute('uv'), geometry.getIndex()!];
  const back = new Vector3(0, 0, edge).addScaledVector(axis, -axis.z * edge).normalize();
  const up = back.clone().cross(axis).normalize();
  if (up.y < 0) up.negate();
  const place = new Vector3();
  // Along the hinge, behind it, over it, and the paint.
  const corners = Array.from({ length: position.count }, (_, i) => {
    place.fromBufferAttribute(position, i).sub(point);
    return [place.dot(axis), place.dot(back), place.dot(up), uv.getX(i), uv.getY(i)] as const;
  });
  const [first, last] = [Math.min(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[0]))];
  const [places, paints, faces]: [number[], number[], number[]] = [[], [], []];
  let joined = false;
  for (let i = 0; i <= ALONG; i++) {
    const t = first + (last - first) * (0.002 + (0.996 * i) / ALONG);
    // The panel cut across there: its upper edge at the hinge is the place furthest back that lies over it.
    let found: number[] | undefined;
    for (let k = 0; k < index.count; k += 3) {
      const [a, b, c] = [corners[index.getX(k)]!, corners[index.getX(k + 1)]!, corners[index.getX(k + 2)]!];
      if (a[0] > t === b[0] > t && b[0] > t === c[0] > t) continue;
      const ends = ([[a, b], [b, c], [c, a]] as const).filter(([p, q]) => p[0] > t !== q[0] > t)
        .map(([p, q]) => p.map((v, n) => v + ((q[n]! - v) * (t - p[0])) / (q[0] - p[0]))).sort((p, q) => q[1]! - p[1]!);
      const [rear, front] = ends as [number[], number[]];
      const long = rear[1]! - front[1]!;
      // Only skin that lies flat: the walls at the joint are painted black.
      if (long < 0.01 || Math.abs(rear[2]! - front[2]!) > long || rear[2]! < 0.008 || rear[2]! > 0.2 || Math.abs(rear[1]!) > 0.15) continue;
      if (found && rear[1]! <= found[1]!) continue;
      const inward = Math.min(0.8, 0.05 / long);
      found = [t, rear[1]!, rear[2]!, rear[3]! + (front[3]! - rear[3]!) * inward, rear[4]! + (front[4]! - rear[4]!) * inward];
    }
    if (!found) {
      joined = false;
      continue;
    }
    // A hair under the skin, so that nothing shows while it is up.
    const [far, start] = [Math.hypot(found[1]!, found[2]!) - 0.006, Math.atan2(found[2]!, found[1]!)];
    const row = places.length / 3;
    for (let k = 0; k <= ROUND; k++) {
      const angle = start - (sweep * k) / ROUND;
      place.copy(point).addScaledVector(axis, t).addScaledVector(up, far * Math.sin(angle)).addScaledVector(back, far * Math.cos(angle));
      places.push(place.x, place.y, place.z);
      paints.push(found[3]!, found[4]!);
      if (!joined || k === ROUND) continue;
      const [a, b] = [row - ROUND - 1 + k, row + k];
      faces.push(...(edge > 0 ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1]));
    }
    joined = true;
  }
  const sheet = new BufferGeometry();
  sheet.setAttribute('position', new Float32BufferAttribute(places, 3));
  sheet.setAttribute('uv', new Float32BufferAttribute(paints, 2));
  sheet.setIndex(faces);
  sheet.computeVertexNormals();
  return { geometry: plain(sheet), material };
}

/** A square bar along the open edges of a sheet, `thick` wide: the frame of a pane of glass. */
export function frameRound(sheet: BufferGeometry, thick: number): BufferGeometry {
  const [position, index] = [sheet.getAttribute('position'), sheet.getIndex()!];
  const key = (i: number): string => [position.getX(i), position.getY(i), position.getZ(i)].map((v) => Math.round(v * 500)).join();
  const edges = new Map<string, { count: number; from: number; to: number }>();
  for (let i = 0; i < index.count; i++) {
    const [from, to] = [index.getX(i), index.getX(i % 3 === 2 ? i - 2 : i + 1)];
    const name = [key(from), key(to)].sort().join('|');
    const known = edges.get(name);
    if (known) known.count++;
    else edges.set(name, { count: 1, from, to });
  }
  const bars: BufferGeometry[] = [];
  const [a, b] = [new Vector3(), new Vector3()];
  for (const { count, from, to } of edges.values()) {
    if (count !== 1) continue;
    a.fromBufferAttribute(position, from);
    b.fromBufferAttribute(position, to);
    const length = a.distanceTo(b);
    if (length < 0.004) continue;
    const bar = new BoxGeometry(thick, thick, length + thick * 0.5);
    bar.lookAt(b.clone().sub(a)).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    bars.push(plain(bar));
  }
  return mergeGeometries(bars);
}

export interface Bay {
  from: number;
  to: number;
  like: [number, number];
  angles: [number, number];
  reach: number;
}

/**
 * A panel over an opening in a body that runs along z, from `from` to `to`. It follows a straight line through the body's outlines
 * at the two places in `like`, paint included.
 * Angles are about the body's middle, rad: 0 is straight down, positive towards +X. Parts further out than `reach` are ignored.
 */
export function bridge(body: BufferGeometry, { from, to, like, angles, reach }: Bay): BufferGeometry {
  const STEPS = 24;
  /** Just proud of the body, so that the two do not flicker where they meet. */
  const LIFT = 0.004;
  const index = body.getIndex()!;
  const position = body.getAttribute('position');
  const uv = body.getAttribute('uv');
  type Corner = [number, number, number, number, number];
  const corner = (i: number): Corner => [position.getX(i), position.getY(i), position.getZ(i), uv.getX(i), uv.getY(i)];
  const mix = (a: Corner, b: Corner, k: number): Corner => a.map((v, i) => v + k * (b[i]! - v)) as Corner;
  const outline = (z: number): Corner[] => {
    const cuts: [Corner, Corner][] = [];
    for (let i = 0; i < index.count; i += 3) {
      const triangle = [0, 1, 2].map((c) => corner(index.getX(i + c)));
      const ends: Corner[] = [];
      triangle.forEach((a, c) => {
        const b = triangle[(c + 1) % 3]!;
        if (a[2] > z !== b[2] > z) ends.push(mix(a, b, (z - a[2]) / (b[2] - a[2])));
      });
      if (ends.length === 2) cuts.push(ends as [Corner, Corner]);
    }
    return Array.from({ length: STEPS + 1 }, (_, step) => {
      const angle = angles[0] + ((angles[1] - angles[0]) * step) / STEPS;
      const [x, y] = [Math.sin(angle), -Math.cos(angle)];
      let far = 0;
      let found: Corner | undefined;
      for (const [a, b] of cuts) {
        const [sa, sb] = [a[0] * y - a[1] * x, b[0] * y - b[1] * x];
        if (sa * sb > 0 || sa === sb) continue;
        const hit = mix(a, b, sa / (sa - sb));
        const out = hit[0] * x + hit[1] * y;
        if (out > far && out < reach) [far, found] = [out, hit];
      }
      if (!found) throw new Error(`The body has no outline at z ${z}`);
      found[0] += x * LIFT;
      found[1] += y * LIFT;
      return found;
    });
  };
  const [near, far] = [outline(like[0]), outline(like[1])];
  const corners = [from, to].flatMap((z) => near.map((c, i) => mix(c, far[i]!, (z - like[0]) / (like[1] - like[0]))));
  const triangles: number[] = [];
  for (let i = 0; i < STEPS; i++) {
    const [a, b, c, d] = [i, i + 1, i + STEPS + 1, i + STEPS + 2];
    triangles.push(...(angles[1] > angles[0] === to > from ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
  }
  const panel = new BufferGeometry();
  panel.setAttribute('position', new Float32BufferAttribute(corners.flatMap((c) => c.slice(0, 3)), 3));
  panel.setAttribute('uv', new Float32BufferAttribute(corners.flatMap((c) => c.slice(3)), 2));
  panel.setIndex(new Uint32BufferAttribute(triangles, 1));
  panel.computeVertexNormals();
  return plain(panel);
}
