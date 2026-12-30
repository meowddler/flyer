import { BufferAttribute, type BufferGeometry, Color, CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Airfield, inBuilding, inOutline, isPaved, middleOf } from '../sim/airfield';
import { middleOfShape } from './tarmac';

/** A whole number from three others, always the same. */
export function hash(x: number, z: number, k: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ Math.imul(k + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A broad tree one metre tall: a trunk and lumps of leaves, darker underneath. */
export function treeShape(): BufferGeometry {
  const lump = (x: number, y: number, z: number, r: number, seed: number): BufferGeometry => {
    const g = new IcosahedronGeometry(r, 1);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      // Corners that meet move together.
      const k = 0.82 + 0.36 * ((hash(Math.round(p.getX(i) * 1e3), Math.round(p.getY(i) * 1e3), Math.round(p.getZ(i) * 1e3) + seed) & 255) / 255);
      p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.85 + y, p.getZ(i) * k + z);
    }
    g.computeVertexNormals();
    return g;
  };
  const trunk = new CylinderGeometry(0.022, 0.04, 0.5, 5, 1, true).translate(0, 0.25, 0).toNonIndexed();
  const parts = [trunk, lump(0, 0.66, 0, 0.3, 1), lump(0.17, 0.5, 0.08, 0.2, 2), lump(-0.14, 0.52, -0.12, 0.21, 3)];
  parts.forEach((g, part) => {
    const p = g.getAttribute('position');
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const light = part ? 0.45 + 0.75 * Math.max(0, Math.min(1, (p.getY(i) - 0.3) / 0.6)) : 1;
      colors.set(part ? [0.085 * light, 0.15 * light, 0.045 * light] : [0.12, 0.085, 0.055], i * 3);
    }
    g.setAttribute('color', new BufferAttribute(colors, 3));
    g.deleteAttribute('uv');
  });
  return mergeGeometries(parts);
}
export const treeMaterial = (): MeshLambertMaterial => new MeshLambertMaterial({ vertexColors: true });

export interface Tree { x: number; z: number; size: number; turn: number }

/** Where trees stand on the base: in groups, thick among the homes, never near wheels, wings or the ends of a runway. */
export function plantTrees(field: Airfield): Tree[] {
  const trees: Tree[] = [];
  const [xs, zs] = [field.boundary.map((p) => p[0]), field.boundary.map((p) => p[1])];
  const step = 15;
  const part = (h: number, shift: number): number => ((h >>> shift) & 255) / 255;
  for (let i = Math.floor(Math.min(...xs) / step); i * step < Math.max(...xs); i++) for (let j = Math.floor(Math.min(...zs) / step); j * step < Math.max(...zs); j++) {
    const h = hash(i, j, 77);
    const [x, z] = [(i + part(h, 0)) * step, (j + part(h, 8)) * step];
    const home = inOutline(field.homes, x, z);
    const around = (reach: number, hit: (a: number, b: number) => boolean): boolean => [0, 1, 2, 3, 4, 5, 6, 7].some((k) =>
      hit(x + Math.cos((k * Math.PI) / 4) * reach, z + Math.sin((k * Math.PI) / 4) * reach));
    // Groups of about 100 m.
    const group = part(hash(Math.floor(i / 7), Math.floor(j / 7), 5), 3);
    // Among the homes: a belt inside the walls, clumps wherever nothing is built, and one here and there in the gardens.
    const open = home && !around(32, (a, b) => inBuilding(field, a, 1, b));
    const edge = home && around(75, (a, b) => !inOutline(field.homes, a, b));
    if (part(h, 16) > (edge ? 0.75 : open ? 0.62 : home ? 0.6 : group > 0.72 ? 0.24 : 0.01)) continue;
    if (!inOutline(field.boundary, x, z) || field.greens.some((g) => inOutline(g, x, z)) || field.parks.some((p) => inOutline(p.shape, x, z))) continue;
    if (field.runways.some((r) => Math.abs(x - middleOf(r).x) < (z > r.minZ - 20 && z < r.maxZ + 20 ? 120 : 170))) continue;
    if (around(home ? 6 : 17, (a, b) => isPaved(field, a, b)) || around(home ? 3.5 : 6, (a, b) => inBuilding(field, a, 1, b)) || inBuilding(field, x, 1, z)) continue;
    trees.push({ x, z, size: 7 + 6 * part(h, 24), turn: part(h, 4) * 6.28 });
  }
  // Parks: a ring of trees outside the path, and groves inside it, clear of the water.
  for (const { shape, pond } of field.parks) {
    const [cx, cz] = middleOfShape(shape);
    const spot = (p: readonly [number, number], k: number): [number, number] => [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k];
    const plant = ([x, z]: [number, number], h: number): void => {
      if (!inBuilding(field, x, 1, z) && !isPaved(field, x, z)) trees.push({ x, z, size: 8 + 5 * part(h, 24), turn: part(h, 4) * 6.28 });
    };
    shape.forEach((a, i) => {
      const b = shape[(i + 1) % shape.length]!;
      const n = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 13);
      for (let k = 0; k < n; k++) plant(spot([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], 0.93), hash(i, k, 21));
    });
    const [inner, water] = [shape.map((p) => spot(p, 0.68)), pond.map((p) => { const [x, z] = middleOfShape(pond); return [x + (p[0] - x) * 1.35, z + (p[1] - z) * 1.35] as const; })];
    for (let x = cx - 160; x < cx + 160; x += 17) for (let z = cz - 160; z < cz + 160; z += 17) {
      const h = hash(Math.round(x), Math.round(z), 9);
      const [px, pz] = [x + part(h, 0) * 12, z + part(h, 8) * 12];
      if (part(h, 16) < 0.5 && inOutline(inner, px, pz) && !inOutline(water, px, pz)) plant([px, pz], h);
    }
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

/** In patches of ground, so that those out of sight cost nothing. */
export function growTrees(trees: readonly Tree[]): Group {
  const patches = new Map<string, Tree[]>();
  for (const t of trees) {
    const key = `${Math.floor(t.x / 700)},${Math.floor(t.z / 700)}`;
    patches.set(key, [...(patches.get(key) ?? []), t]);
  }
  const root = new Group();
  const [shape, material] = [treeShape(), treeMaterial()];
  const [at, size, turn, matrix, color] = [new Vector3(), new Vector3(), new Quaternion(), new Matrix4(), new Color()];
  for (const patch of patches.values()) {
    const mesh = new InstancedMesh(shape, material, patch.length);
    patch.forEach((t, i) => {
      turn.setFromAxisAngle(new Vector3(0, 1, 0), t.turn);
      mesh.setMatrixAt(i, matrix.compose(at.set(t.x, 0, t.z), turn, size.set(t.size * 0.95, t.size, t.size * 0.95)));
      const k = 0.8 + ((i * 37) % 100) / 220;
      mesh.setColorAt(i, color.setRGB(k * (1 + ((i * 13) % 30) / 110), k, k * 0.9));
    });
    mesh.computeBoundingSphere();
    root.add(mesh);
  }
  return root;
}
