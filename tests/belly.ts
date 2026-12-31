import { Mesh, type Object3D, Vector3 } from 'three';

const CELL = 0.02;
const key = (x: number, z: number): string => `${Math.round(x / CELL)},${Math.round(z / CELL)}`;

/** The lowest skin over every spot under a jet, m: what is seen from below. `skip` leaves parts out by name. */
export function bellyOf(root: Object3D, skip: (name: string) => boolean, reach = 2.2): Map<string, number> {
  const low = new Map<string, number>();
  root.updateMatrixWorld(true);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const visit = (o: Object3D): void => {
    if (!o.visible || skip(o.name)) return;
    if (o instanceof Mesh) {
      const position = o.geometry.getAttribute('position');
      const index = o.geometry.getIndex();
      for (let i = 0; i < (index ? index.count : position.count); i += 3) {
        [a, b, c].forEach((p, k) => p.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld));
        const [x0, x1, z0, z1] = [Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x), Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z)];
        if (x0 > reach || x1 < -reach) continue;
        const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
        if (Math.abs(area) < 1e-9) continue;
        for (let x = Math.ceil(x0 / CELL) * CELL; x <= x1; x += CELL) for (let z = Math.ceil(z0 / CELL) * CELL; z <= z1; z += CELL) {
          const u = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / area;
          const v = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / area;
          if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
          const y = a.y + u * (b.y - a.y) + v * (c.y - a.y);
          const k = key(x, z);
          if (y < (low.get(k) ?? Infinity)) low.set(k, y);
        }
      }
    }
    o.children.forEach(visit);
  };
  visit(root);
  return low;
}

/** How far a part hangs out below that skin, m, and where. Nothing over it counts as hanging out all the way. */
export function hangsOut(part: Object3D, belly: Map<string, number>): { depth: number; at: Vector3; share: number } {
  part.updateWorldMatrix(true, true);
  const p = new Vector3();
  const worst = { depth: -Infinity, at: new Vector3(), share: 0 };
  let [all, out] = [0, 0];
  part.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const position = o.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld);
      const skin = belly.get(key(p.x, p.z));
      const depth = skin === undefined ? 1 : skin - p.y;
      all++;
      if (depth > 0.01) out++;
      if (depth > worst.depth) {
        worst.depth = depth;
        worst.at.copy(p);
      }
    }
  });
  worst.share = out / Math.max(1, all);
  return worst;
}
export const skinAt = (belly: Map<string, number>, x: number, z: number): number | undefined => belly.get(key(x, z));
