import { BufferAttribute, type BufferGeometry, Color, CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Airfield, inBuilding, inOutline, inside, isPaved, middleOf } from '../sim/airfield';

/** A whole number from three others, always the same. */
export function hash(x: number, z: number, k: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ Math.imul(k + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A broad tree one metre tall: a trunk and lumps of leaves, darker underneath. The further away, the fewer triangles: about 250, 70 and 20. */
export function treeShape(far: 0 | 1 | 2 = 0): BufferGeometry {
  const lump = (x: number, y: number, z: number, r: number, seed: number): BufferGeometry => {
    const g = new IcosahedronGeometry(r, far ? 0 : 1);
    const p = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      // Corners that meet move together.
      const k = 0.82 + 0.36 * ((hash(Math.round(p.getX(i) * 1e3), Math.round(p.getY(i) * 1e3), Math.round(p.getZ(i) * 1e3) + seed) & 255) / 255);
      const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
      // Few corners look round when they are lit as a ball.
      if (far) normal.setXYZ(i, a / r, b / r, c / r);
      p.setXYZ(i, a * k + x, b * k * 0.85 + y, c * k + z);
    }
    if (!far) g.computeVertexNormals();
    return g;
  };
  const trunk = new CylinderGeometry(0.022, 0.04, 0.5, 5, 1, true).translate(0, 0.25, 0).toNonIndexed();
  const parts = far === 2 ? [lump(0, 0.58, 0, 0.36, 1)] : [trunk, lump(0, 0.66, 0, far ? 0.33 : 0.3, 1), lump(0.17, 0.5, 0.08, far ? 0.22 : 0.2, 2), lump(-0.14, 0.52, -0.12, far ? 0.23 : 0.21, 3)];
  parts.forEach((g) => {
    const p = g.getAttribute('position');
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const light = 0.45 + 0.75 * Math.max(0, Math.min(1, (p.getY(i) - 0.3) / 0.6));
      colors.set(g === trunk ? [0.12, 0.085, 0.055] : [0.085 * light, 0.15 * light, 0.045 * light], i * 3);
    }
    g.setAttribute('color', new BufferAttribute(colors, 3));
    g.deleteAttribute('uv');
  });
  return mergeGeometries(parts);
}
/** A fir one metre tall with snow on its branches. */
export function firShape(far: 0 | 1 | 2 = 0): BufferGeometry {
  const sides = [9, 6, 4][far]!;
  const layers = [4, 3, 2][far]!;
  const parts: BufferGeometry[] = [];
  const paint = (g: BufferGeometry, shade: (y: number, out: number) => readonly [number, number, number]): void => {
    const p = g.getAttribute('position');
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) colors.set(shade(p.getY(i), Math.hypot(p.getX(i), p.getZ(i))), i * 3);
    g.setAttribute('color', new BufferAttribute(colors, 3));
    parts.push(g.deleteAttribute('uv'));
  };
  if (far < 2) paint(new CylinderGeometry(0.014, 0.022, 0.2, 5, 1, true).translate(0, 0.1, 0).toNonIndexed(), () => [0.1, 0.075, 0.05]);
  for (let k = 0; k < layers; k++) {
    const [low, wide] = [0.13 + (k * 0.72) / layers, 0.21 * (1 - (k * 0.78) / layers)];
    const tall = 0.36 + 0.5 / layers;
    const top = Math.min(1, low + tall);
    const cone = new CylinderGeometry(0.004, wide, top - low, sides, 1, true).rotateY(k * 0.7).translate(0, (low + top) / 2, 0).toNonIndexed();
    // White on the upper part of each layer, dark needles at its edge.
    paint(cone, (y, out) => (out > wide * 0.6 ? [0.028, 0.055, 0.035] : k === layers - 1 || y > low + 0.1 ? [0.5, 0.55, 0.6] : [0.05, 0.08, 0.055]));
  }
  return mergeGeometries(parts);
}
export const treeMaterial = (): MeshLambertMaterial => new MeshLambertMaterial({ vertexColors: true });

export interface Tree { x: number; z: number; size: number; turn: number }

/** Woods with winding edges, about half of the ground. */
const wood = (x: number, z: number): boolean => Math.sin(x / 47 + 1.7 * Math.sin(z / 83)) + Math.sin(z / 53 + 1.5 * Math.sin(x / 71 + 2)) + 0.5 * Math.sin((x + z) / 29) > 0.05;

/** Where trees stand on the base: in groves between the yards of the supply side, a belt inside its wall, and a few elsewhere; never near wheels, wings or the ends of a runway. */
export function plantTrees(field: Airfield): Tree[] {
  const trees: Tree[] = [];
  const [xs, zs] = [field.boundary.map((p) => p[0]), field.boundary.map((p) => p[1])];
  const step = 15;
  const part = (h: number, shift: number): number => ((h >>> shift) & 255) / 255;
  for (let i = Math.floor(Math.min(...xs) / step); i * step < Math.max(...xs); i++) for (let j = Math.floor(Math.min(...zs) / step); j * step < Math.max(...zs); j++) {
    const h = hash(i, j, 77);
    const [x, z] = [(i + part(h, 0)) * step, (j + part(h, 8)) * step];
    if (part(h, 16) > 0.75 || !inOutline(field.boundary, x, z)) continue;
    const supply = inOutline(field.supply, x, z);
    const around = (reach: number, hit: (a: number, b: number) => boolean): boolean => [0, 1, 2, 3, 4, 5, 6, 7].some((k) =>
      hit(x + Math.cos((k * Math.PI) / 4) * reach, z + Math.sin((k * Math.PI) / 4) * reach));
    // Groups of about 100 m.
    const group = part(hash(Math.floor(i / 7), Math.floor(j / 7), 5), 3);
    const edge = supply && around(45, (a, b) => !inOutline(field.supply, a, b));
    if (field.snowy) {
      // Small dense woods, as firs grow.
      if (field.snowy.clear.some((c) => inside(c, x, z)) || part(h, 16) > (wood(x * 0.7, z * 0.7) ? 0.42 : 0.03)) continue;
    } else if (part(h, 16) > (edge ? 0.42 : supply ? (wood(x, z) ? 0.44 : 0.01) : group > 0.8 ? 0.2 : 0.005)) continue;
    if (field.runways.some((r) => Math.abs(x - middleOf(r).x) < (z > r.minZ - 20 && z < r.maxZ + 20 ? 120 : 170))) continue;
    if (isPaved(field, x, z) || around(5, (a, b) => isPaved(field, a, b)) || around(supply ? 8 : 17, (a, b) => isPaved(field, a, b)) || around(6, (a, b) => inBuilding(field, a, 1, b)) || inBuilding(field, x, 1, z)) continue;
    trees.push({ x, z, size: 7 + 6 * part(h, 24), turn: part(h, 4) * 6.28 });
  }
  // An avenue: rows along the main road.
  for (const { points, width } of field.roads) if (width >= 12) points.slice(1).forEach((b, i) => {
    const a = points[i]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [u, v] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    for (let d = 8; d < length; d += 19) for (const side of [-1, 1]) {
      const [x, z] = [a[0] + u * d - v * side * (width / 2 + 5), a[1] + v * d + u * side * (width / 2 + 5)];
      const free = [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]].every(([p, q]) => !inBuilding(field, x + p!, 1, z + q!) && !isPaved(field, x + p! * 0.6, z + q! * 0.6));
      if (free) trees.push({ x, z, size: 9 + (Math.round(d) % 4) * 0.7, turn: d });
    }
  });
  return trees;
}

/** Patches this wide, m, and how far from the eye they are drawn in full, and in the middle way. */
const PATCH = 350;
const FULL = 420;
const HALF = 1300;

/** The trees in patches of ground, so that those out of sight cost nothing, and those far away very little. */
export class Trees {
  readonly root = new Group();
  private readonly patches: { x: number; z: number; ways: InstancedMesh[] }[] = [];

  constructor(trees: readonly Tree[], shapeAt: (far: 0 | 1 | 2) => BufferGeometry = treeShape) {
    const lists = new Map<string, Tree[]>();
    for (const t of trees) {
      const key = `${Math.floor(t.x / PATCH)},${Math.floor(t.z / PATCH)}`;
      const list = lists.get(key);
      if (list) list.push(t);
      else lists.set(key, [t]);
    }
    const [shapes, material] = [([0, 1, 2] as const).map(shapeAt), treeMaterial()];
    const [at, size, turn, matrix, color, up] = [new Vector3(), new Vector3(), new Quaternion(), new Matrix4(), new Color(), new Vector3(0, 1, 0)];
    for (const list of lists.values()) {
      const [first, ...others] = shapes.map((shape): InstancedMesh => new InstancedMesh(shape, material, list.length)) as [InstancedMesh, ...InstancedMesh[]];
      const ways = [first, ...others];
      list.forEach((t, i) => {
        turn.setFromAxisAngle(up, t.turn);
        first.setMatrixAt(i, matrix.compose(at.set(t.x, 0, t.z), turn, size.set(t.size * 0.95, t.size, t.size * 0.95)));
        const k = 0.8 + ((i * 37) % 100) / 220;
        first.setColorAt(i, color.setRGB(k * (1 + ((i * 13) % 30) / 110), k, k * 0.9));
      });
      first.computeBoundingSphere();
      // The same places and colours for all three.
      for (const other of others) {
        other.instanceMatrix = first.instanceMatrix;
        other.instanceColor = first.instanceColor;
        other.boundingSphere = first.boundingSphere;
        other.visible = false;
      }
      this.root.add(...ways);
      this.patches.push({ x: first.boundingSphere!.center.x, z: first.boundingSphere!.center.z, ways });
    }
  }

  update(eye: Vector3): void {
    for (const { x, z, ways } of this.patches) {
      const away = Math.hypot(eye.x - x, eye.y, eye.z - z);
      const way = away < FULL ? 0 : away < HALF ? 1 : 2;
      ways.forEach((mesh, i) => { mesh.visible = i === way; });
    }
  }
}
