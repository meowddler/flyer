import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Points, PointsMaterial, type Vector3,
} from 'three';
import type { Airfield, Area } from '../sim/airfield';

/** How far past the threshold landings aim, m. */
export const AIM_DISTANCE = 300;
const PAPI_ANGLES = [2.5, 2.83, 3.17, 3.5];

type Rect = [minX: number, maxX: number, minZ: number, maxZ: number, color: Color];

const ASPHALT = new Color(0x34373a);
const CONCRETE = new Color(0x62656a);
const WHITE = new Color(0xe2e2da);
const YELLOW = new Color(0xc9a227);
const RED = new Color(1, 0.12, 0.08);

/** Flat coloured rectangles, painted straight onto the ground in the order given. */
function paint(rects: Rect[]): Mesh<BufferGeometry, MeshBasicMaterial> {
  const position: number[] = [];
  const color: number[] = [];
  for (const [x0, x1, z0, z1, c] of rects) {
    position.push(x0, 0, z1, x1, 0, z1, x1, 0, z0, x0, 0, z1, x1, 0, z0, x0, 0, z0);
    for (let i = 0; i < 6; i++) color.push(c.r, c.g, c.b);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
  // Drawn right after the ground and before anything standing on it, so it needs no depth and cannot flicker.
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false }));
  mesh.renderOrder = -0.5;
  return mesh;
}

function runwayPaint({ minX, maxX, minZ, maxZ }: Area): Rect[] {
  const rects: Rect[] = [[minX, maxX, minZ, maxZ, ASPHALT]];
  const middle = (minX + maxX) / 2;
  for (const side of [minX + 1, maxX - 2]) rects.push([side, side + 1, minZ, maxZ, WHITE]);
  for (let z = minZ + 90; z < maxZ - 120; z += 60) rects.push([middle - 0.5, middle + 0.5, z, z + 36, WHITE]);
  // The same markings at both ends, measured inwards.
  for (const [end, inward] of [[maxZ, -1], [minZ, 1]] as const) {
    const bar = (x: number, width: number, from: number, length: number): void => {
      const [a, b] = [end + inward * from, end + inward * (from + length)];
      rects.push([x - width / 2, x + width / 2, Math.min(a, b), Math.max(a, b), WHITE]);
    };
    for (let i = 0; i < 6; i++) for (const side of [-1, 1]) bar(middle + side * (3 + i * 3), 1.7, 6, 45);
    for (const side of [-1, 1]) {
      bar(middle + side * 9, 7, AIM_DISTANCE, 45);
      for (const [from, stripes] of [[150, 3], [450, 2], [600, 1]] as const) {
        for (let i = 0; i < stripes; i++) bar(middle + side * (7 + i * 3), 1.8, from, 22);
      }
    }
  }
  return rects;
}

function lights(points: { x: number; y: number; z: number; color: Color }[], size: number): Points {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points.flatMap((p) => [p.x, p.y, p.z]), 3));
  geometry.setAttribute('color', new Float32BufferAttribute(points.flatMap((p) => [p.color.r, p.color.g, p.color.b]), 3));
  return new Points(geometry, new PointsMaterial({ size, sizeAttenuation: false, vertexColors: true }));
}

/** Runway, taxiways, lights and buildings, built from the airfield file. */
export class Airbase {
  readonly root = new Group();
  private readonly pavement: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly papi: Points;
  private readonly papiLights: { x: number; z: number; inward: number; angle: number }[] = [];

  constructor(field: Airfield) {
    const { runway } = field;
    const taxiLines = field.paved.slice(0, -1).map((a): Rect => {
      const [x, z] = [(a.minX + a.maxX) / 2, (a.minZ + a.maxZ) / 2];
      return a.maxX - a.minX < a.maxZ - a.minZ ? [x - 0.2, x + 0.2, a.minZ, a.maxZ, YELLOW] : [a.minX, a.maxX, z - 0.2, z + 0.2, YELLOW];
    });
    this.pavement = paint([
      ...field.paved.map((a): Rect => [a.minX, a.maxX, a.minZ, a.maxZ, CONCRETE]), ...taxiLines, ...runwayPaint(runway),
    ]);
    this.root.add(this.pavement);

    const edge: { x: number; y: number; z: number; color: Color }[] = [];
    const [warm, green] = [new Color(1, 0.86, 0.6), new Color(0.15, 1, 0.35)];
    for (let z = runway.minZ; z <= runway.maxZ; z += 60.96) {
      for (const x of [runway.minX - 1.5, runway.maxX + 1.5]) edge.push({ x, y: 0.4, z, color: warm });
    }
    for (let i = 0; i <= 8; i++) {
      const x = runway.minX + ((runway.maxX - runway.minX) * i) / 8;
      edge.push({ x, y: 0.4, z: runway.maxZ + 2, color: green }, { x, y: 0.4, z: runway.minZ - 2, color: green });
    }
    this.root.add(lights(edge, 3));

    // Four lights left of each landing direction, level with the aiming point.
    for (const inward of [-1, 1]) {
      const end = inward < 0 ? runway.maxZ : runway.minZ;
      PAPI_ANGLES.forEach((angle, i) => {
        const x = inward < 0 ? runway.minX - 14 - i * 7 : runway.maxX + 14 + i * 7;
        // The outermost light turns white first.
        this.papiLights.push({ x, z: end + inward * AIM_DISTANCE, inward, angle });
      });
    }
    this.papi = lights(this.papiLights.map(({ x, z }) => ({ x, y: 1, z, color: RED })), 9);
    (this.papi.geometry.getAttribute('color') as Float32BufferAttribute).setUsage(DynamicDrawUsage);
    this.root.add(this.papi);

    const wall = new MeshLambertMaterial({ color: 0x9aa3a6 });
    const roof = new MeshLambertMaterial({ color: 0x5d6d74 });
    const door = new MeshLambertMaterial({ color: 0x3b444a });
    const block = (material: MeshLambertMaterial, w: number, h: number, d: number, x: number, y: number, z: number): void => {
      const mesh = new Mesh(new BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      this.root.add(mesh);
    };
    for (const { x, z, width, depth, height, kind } of field.buildings) {
      if (kind === 'tower') {
        block(wall, width * 0.6, height, depth * 0.6, x, height / 2, z);
        const cab = new Mesh(new CylinderGeometry(width * 0.75, width * 0.55, 5, 8), door);
        cab.position.set(x, height + 2.5, z);
        this.root.add(cab);
        block(roof, width * 1.3, 0.6, depth * 1.3, x, height + 5.3, z);
      } else {
        block(wall, width, height * 0.75, depth, x, height * 0.375, z);
        block(roof, width * 0.8, height * 0.25, depth + 1.5, x, height * 0.875, z);
        block(door, 0.4, height * 0.6, depth * 0.8, x - width / 2 - 0.2, height * 0.3, z);
      }
    }
  }

  /** Dim the painted ground to suit the sky's light. The lamps stay bright. */
  tint(color: Color): void {
    this.pavement.material.color.copy(color);
  }

  /** Colour the approach lights for where they are seen from: red too low, white too high, two of each on the slope. */
  update(eye: Vector3): void {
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
