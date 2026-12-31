import {
  Box3, BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, type Group, type InstancedMesh, type InterleavedBufferAttribute, type Material, Mesh,
  MeshStandardMaterial, type Object3D, Uint32BufferAttribute, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* Taking loaded models apart and putting the pieces back on hinges. */

export interface Piece {
  geometry: BufferGeometry;
  material: Material;
}

/** Only what every piece has, in one layout, so that pieces can be merged. */
export function plain(source: BufferGeometry): BufferGeometry {
  const result = new BufferGeometry();
  const count = source.getAttribute('position').count;
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
    const from = source.getAttribute(name) as BufferAttribute | InterleavedBufferAttribute | undefined;
    const values = new Float32Array(count * size);
    if (from) for (let i = 0; i < count; i++) for (let c = 0; c < size; c++) values[i * size + c] = from.getComponent(i, c);
    result.setAttribute(name, new Float32BufferAttribute(values, size));
  }
  const index = source.getIndex();
  result.setIndex(new Uint32BufferAttribute(index ? Uint32Array.from(index.array) : Uint32Array.from({ length: count }, (_, i) => i), 1));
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

/** Simple shapes of many colours, drawn as one mesh. */
export class Kit {
  private readonly shapes: BufferGeometry[] = [];

  add(shape: BufferGeometry, color: number): void {
    const part = plain(shape);
    const { r, g, b } = new Color(color);
    part.setAttribute('color', new Float32BufferAttribute(Array.from({ length: part.getAttribute('position').count }, () => [r, g, b]).flat(), 3));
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
  const index = source.getIndex()!;
  const position = source.getAttribute('position');
  const picked: number[] = [];
  const rest: number[] = [];
  const bounds = new Box3();
  const point = new Vector3();
  for (let i = 0; i < index.count; i += 3) {
    bounds.makeEmpty();
    for (let c = 0; c < 3; c++) bounds.expandByPoint(point.fromBufferAttribute(position, index.getX(i + c)));
    (pick(bounds, i / 3) ? picked : rest).push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  return [picked, rest].map((corners) => {
    const part = new BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
      const from = source.getAttribute(name);
      // Plain loops: a jet has hundreds of thousands of corners, and is loaded while another one flies.
      const values = new Float32Array(corners.length * size);
      for (let i = 0; i < corners.length; i++) for (let k = 0; k < size; k++) values[i * size + k] = from.getComponent(corners[i]!, k);
      part.setAttribute(name, new BufferAttribute(values, size));
    }
    part.setIndex(new Uint32BufferAttribute(Uint32Array.from(corners, (_, i) => i), 1));
    return part;
  }) as [BufferGeometry, BufferGeometry];
}

/** Make whatever has its corners in `box` wider and taller, standing on the box's floor. */
export function stretch(pieces: readonly Piece[], box: Box3, wide: number, tall: number): void {
  const corner = new Vector3();
  for (const { geometry } of pieces) {
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      if (box.containsPoint(corner.fromBufferAttribute(position, i))) position.setXY(i, corner.x * wide, box.min.y + (corner.y - box.min.y) * tall);
    }
  }
}

/** Bounds of the connected piece that each triangle belongs to. Corners in the same place are connected. */
export function looseParts(source: BufferGeometry): Box3[] {
  const index = source.getIndex()!;
  const position = source.getAttribute('position');
  const parent = Array.from({ length: position.count }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const seen = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = `${Math.round(position.getX(i) * 1000)},${Math.round(position.getY(i) * 1000)},${Math.round(position.getZ(i) * 1000)}`;
    const twin = seen.get(key);
    if (twin === undefined) seen.set(key, i);
    else parent[find(i)] = find(twin);
  }
  for (let i = 0; i < index.count; i++) parent[find(index.getX(i))] = find(index.getX(i - (i % 3)));
  const bounds = new Map<number, Box3>();
  const point = new Vector3();
  return Array.from({ length: index.count / 3 }, (_, triangle) => {
    const root = find(index.getX(triangle * 3));
    const box = bounds.get(root) ?? new Box3();
    bounds.set(root, box);
    for (let c = 0; c < 3; c++) box.expandByPoint(point.fromBufferAttribute(position, index.getX(triangle * 3 + c)));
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
