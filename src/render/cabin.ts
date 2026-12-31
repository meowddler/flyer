import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path,
  RepeatWrapping, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, type Vector3,
} from 'three';
import type { Point } from '../sim/aircraft';
import { floodlit } from './instruments';
import type { Panel } from './panels';
import { Kit } from './parts';

/* What the insides of our own cockpits have in common: round canopy frames, painted panels, worn surfaces and light on the glass. Measures are from the pilot's eye, m. */

type Pen = CanvasRenderingContext2D;
type Span = readonly [number, number];
/** Little light gets down to the floor. */
export const shade = (_: number, y: number): number => MathUtils.lerp(0.3, 1, MathUtils.smoothstep(y, -1, -0.45));

export type Add = (color: number, shape: BufferGeometry) => void;
export interface Builder {
  add: Add;
  box(color: number, x: Span, y: Span, z: Span): void;
  /** The same box at both sides, given for the right one. */
  both(color: number, x: Span, y: Span, z: Span): void;
}

export function builderOf(kit: Kit): Builder {
  const add: Add = (color, shape) => kit.add(shape, color, shade);
  const box: Builder['box'] = (color, x, y, z) =>
    add(color, new BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]).translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2));
  return { add, box, both: (color, x, y, z) => { box(color, x, y, z); box(color, [-x[1], -x[0]], y, z); } };
}

/** A picture drawn in the browser. On Node there is none. */
export function picture(width: number, height: number, draw: (pen: Pen) => void): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [Math.round(width), Math.round(height)];
  draw(canvas.getContext('2d')!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The same scratches every time. */
function dice(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Uneven, slightly worn paint: cloudy patches, grain and fine scratches. `strong` is for a surface close to the eye. */
export function wear(pen: Pen, w: number, h: number, strong: number): void {
  const next = dice(7);
  for (let i = 0; i < 60; i++) {
    const [x, y, r] = [next() * w, next() * h, (0.05 + next() * 0.16) * w];
    const cloud = pen.createRadialGradient(x, y, 0, x, y, r);
    const tone = next() < 0.55 ? '10, 24, 26' : '225, 245, 240';
    cloud.addColorStop(0, `rgba(${tone}, ${0.05 * strong})`);
    cloud.addColorStop(1, `rgba(${tone}, 0)`);
    pen.fillStyle = cloud;
    pen.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < 9000; i++) {
    pen.fillStyle = next() < 0.5 ? `rgba(0, 0, 0, ${0.06 * strong})` : `rgba(255, 255, 255, ${0.06 * strong})`;
    pen.fillRect(next() * w, next() * h, 2, 2);
  }
  pen.lineWidth = 1;
  for (let i = 0; i < 70; i++) {
    const [x, y, a, long] = [next() * w, next() * h, next() * 6.3, 6 + next() * 40];
    pen.strokeStyle = `rgba(214, 226, 222, ${(0.08 + next() * 0.14) * strong})`;
    pen.beginPath();
    pen.moveTo(x, y);
    pen.lineTo(x + long * Math.cos(a), y + long * Math.sin(a));
    pen.stroke();
  }
}

/** One mesh of a cockpit's painted shapes, with a fine grain. */
export function grained(kit: Kit): Mesh {
  const mesh = kit.mesh();
  const grain = picture(512, 512, (pen) => {
    pen.fillStyle = '#e9e9e9';
    pen.fillRect(0, 0, 512, 512);
    wear(pen, 512, 512, 0.7);
  });
  if (grain) grain.wrapS = grain.wrapT = RepeatWrapping;
  mesh.material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, map: grain });
  return mesh;
}

/** The painted face of an instrument panel. */
export interface FasciaSpec {
  /** Its outline, right half, from the top. */
  edge: readonly Span[];
  /** From a place on the face to one in the cockpit. */
  on: (x: number, y: number, proud: number) => Point;
  paint: number;
  panel: Panel;
  /** Pages of screens, and round holes, that stand on something else, or need shade too. */
  skip?: readonly string[];
  holes?: readonly { x: number; y: number; r: number }[];
  joints: readonly (readonly Span[])[];
  screws: readonly Span[];
  screw: string;
  labels?: readonly (readonly [string, number, number])[];
  /** Painted before the shade of the instruments falls on it. */
  extra?: (pen: Pen, x: (x: number) => number, y: (y: number) => number, scale: number) => void;
}
/** Pixels to a metre of panel. */
const FACE_SCALE = 2300;

export function fasciaOf({ edge, on, paint, panel, skip = [], holes = [], joints, screws, screw, labels = [], extra }: FasciaSpec): Mesh {
  const outline = [...edge, ...edge.map(([x, y]): Span => [-x, y]).reverse()];
  const [xs, ys] = [outline.map(([x]) => x), outline.map(([, y]) => y)];
  const [left, right, foot, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const face = new ShapeGeometry(new Shape(outline.map(([x, y]) => new Vector2(x, y))));
  const [place, uv] = [face.getAttribute('position'), face.getAttribute('uv')];
  for (let i = 0; i < place.count; i++) {
    const [x, y] = [place.getX(i), place.getY(i)];
    uv.setXY(i, (x - left) / (right - left), (y - foot) / (top - foot));
    place.setXYZ(i, ...on(x, y, 0));
  }
  face.computeVertexNormals();
  const scale = FACE_SCALE;
  const [w, h] = [(right - left) * scale, (top - foot) * scale];
  const map = picture(w, h, (pen) => {
    const X = (x: number): number => (x - left) * scale;
    const Y = (y: number): number => (top - y) * scale;
    pen.fillStyle = `#${paint.toString(16).padStart(6, '0')}`;
    pen.fillRect(0, 0, w, h);
    wear(pen, w, h, 1);
    for (const points of joints) {
      for (const [off, color, wide] of [[0, 'rgba(4, 12, 13, 0.85)', 3.5], [3, 'rgba(215, 235, 232, 0.26)', 2]] as const) {
        pen.strokeStyle = color;
        pen.lineWidth = wide;
        pen.beginPath();
        for (const [x, y] of points) pen.lineTo(X(x), Y(y) + off);
        pen.stroke();
      }
    }
    extra?.(pen, X, Y, scale);
    // Soft shade under each instrument, falling down as from the light above.
    const under = (x: number, y: number, half: number, high: number, round: boolean): void => {
      pen.save();
      pen.shadowColor = 'rgba(2, 8, 9, 0.95)';
      pen.shadowBlur = 0.016 * scale;
      pen.shadowOffsetY = 0.006 * scale;
      pen.fillStyle = '#0b1111';
      pen.beginPath();
      if (round) pen.arc(X(x), Y(y), half * scale, 0, 7);
      else pen.rect(X(x - half), Y(y + high), 2 * half * scale, 2 * high * scale);
      pen.fill();
      pen.fill();
      pen.restore();
    };
    for (const { at: [x, y], size, frame = 0, page } of panel.screens) {
      if (skip.includes(page)) continue;
      if (typeof size === 'number') under(x, y, size + frame, 0, true);
      else under(x, y, size[0] / 2 + frame, size[1] / 2 + frame, false);
    }
    for (const { at: [x, y], size: [a, b] } of [...panel.boards.filter(({ tilt, at }) => tilt < 0.5 && Math.abs(on(at[0], at[1], 0)[2] - at[2]) < 0.012), ...panel.quadrants]) under(x, y, a / 2, b / 2, false);
    for (const { x, y, r } of holes) under(x, y, r, 0, true);
    for (const [x, y] of screws) {
      const [a, b, r] = [X(x), Y(y), 0.0026 * scale];
      pen.fillStyle = 'rgba(3, 10, 11, 0.7)';
      pen.beginPath();
      pen.arc(a, b + 1.5, r * 1.35, 0, 7);
      pen.fill();
      pen.fillStyle = screw;
      pen.beginPath();
      pen.arc(a, b, r, 0, 7);
      pen.fill();
      pen.strokeStyle = '#1c2526';
      pen.lineWidth = 1.6;
      pen.beginPath();
      pen.moveTo(a - r * 0.7, b - r * 0.4);
      pen.lineTo(a + r * 0.7, b + r * 0.4);
      pen.stroke();
    }
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    // Dark letters on pale paint.
    pen.fillStyle = (paint >> 8 & 255) > 150 ? '#15191a' : '#dfe8e4';
    pen.font = `600 ${0.0072 * scale}px Bahnschrift, Arial, sans-serif`;
    for (const [text, x, y] of labels) pen.fillText(text, X(x), Y(y));
  });
  const fascia = new Mesh(face, new MeshStandardMaterial({ roughness: 0.62, map }));
  if (map) floodlit(fascia.material);
  else fascia.material.color.set(paint);
  return fascia;
}

/** A flat patch between four corners, going round, seen from the side it turns left on. */
export function patch(corners: readonly Point[]): BufferGeometry {
  const [a, b, c, d] = corners as unknown as [Point, Point, Point, Point];
  const shape = new BufferGeometry();
  const all = [a, c, b, a, d, c];
  shape.setAttribute('position', new Float32BufferAttribute(all.flat(), 3));
  shape.setAttribute('uv', new Float32BufferAttribute(all.flatMap(([x, y, z]) => [z * 1.4 + x * 0.8, y * 1.4 + x * 0.5]), 2));
  shape.computeVertexNormals();
  return shape;
}

/** The same patch seen from the other side. */
export function turned(shape: BufferGeometry): BufferGeometry {
  const place = shape.getAttribute('position');
  for (let i = 0; i < place.count; i += 3) {
    const [x, y, z] = [place.getX(i), place.getY(i), place.getZ(i)];
    place.setXYZ(i, place.getX(i + 1), place.getY(i + 1), place.getZ(i + 1));
    place.setXYZ(i + 1, x, y, z);
  }
  shape.computeVertexNormals();
  return shape;
}

export const mirrored = <T extends readonly Point[]>(side: number, corners: T): readonly Point[] => (side > 0 ? corners : corners.map(([x, y, z]): Point => [-x, y, z]).reverse());

/** The frame of a windscreen: a true circle, never an egg or a pointed arch. It stands on two feet and goes over the top between them. */
export interface BowSpec {
  /** Half the way between its feet, their height, and its highest point. */
  across: number;
  foot: number;
  top: number;
  z: number;
  thick: number;
  depth: number;
  /** How far it leans back for each metre up. */
  lean: number;
}

/** The one circle through both feet and the top. */
export function circleOf({ across, foot, top }: Pick<BowSpec, 'across' | 'foot' | 'top'>): { r: number; y: number } {
  const rise = top - foot;
  const r = (across ** 2 + rise ** 2) / (2 * rise);
  return { r, y: top - r };
}

export function addBow(add: Add, spec: BowSpec, colors: { frame: number; seal: number; rivet: number }): void {
  const { across, foot, z, thick, depth, lean } = spec;
  const { r, y } = circleOf(spec);
  const start = Math.atan2(foot - y, across);
  const back = new Matrix4().makeShear(0, 0, 0, lean, 0, 0);
  const ring = (outer: number, wide: number, deep: number, bevel: number): BufferGeometry => {
    const shape = new Shape();
    shape.absarc(0, y, outer, start, Math.PI - start, false);
    for (const point of new Path().absarc(0, y, outer - wide, Math.PI - start, start, true).getPoints(56)) shape.lineTo(point.x, point.y);
    return new ExtrudeGeometry(shape, { depth: deep, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 56 });
  };
  add(colors.frame, ring(r, thick, depth, 0.004).applyMatrix4(back).translate(0, 0, z));
  // A rubber seal along its inner edge.
  add(colors.seal, ring(r - thick + 0.002, 0.007, depth * 0.45, 0.002).applyMatrix4(back).translate(0, 0, z + depth * 0.27));
  const count = 36;
  for (let i = 1; i < count; i++) {
    const angle = MathUtils.lerp(start, Math.PI - start, i / count);
    const [a, b] = [(r - thick * 0.42) * Math.cos(angle), y + (r - thick * 0.42) * Math.sin(angle)];
    add(colors.rivet, new SphereGeometry(0.0034, 7, 5).translate(a, b, z + depth + 0.0045 + lean * b));
  }
}

/** Light that slides over the curved glass: a few soft bands, brightest in the middle of each and clear everywhere else. */
export function streaks(bow: BowSpec): Mesh {
  const [place, color, index]: number[][] = [[], [], []];
  const circle = circleOf(bow);
  const band = (from: number, to: number, z0: number, z1: number, slant: number, strength: number): void => {
    const [across, along] = [10, 6];
    const start = place.length / 3;
    for (let i = 0; i <= across; i++) {
      for (let k = 0; k <= along; k++) {
        const [u, v] = [i / across, k / along];
        const angle = MathUtils.lerp(from, to, u) + slant * (v - 0.5);
        const z = MathUtils.lerp(z0, z1, v);
        // The glass comes down towards the nose.
        const size = circle.r * 0.97 * (z < bow.z ? 1 - 0.75 * (bow.z - z) : 1);
        place.push(size * Math.cos(angle), circle.y + size * Math.sin(angle), z);
        const glow = strength * Math.sin(Math.PI * u) ** 2 * Math.sin(Math.PI * v);
        color.push(glow * 0.8, glow * 0.95, glow);
        if (i < across && k < along) {
          const a = start + i * (along + 1) + k;
          index.push(a, a + 1, a + along + 1, a + 1, a + along + 2, a + along + 1);
        }
      }
    }
  };
  band(0.35, 0.75, bow.z - 0.47, bow.z - 0.02, 0.25, 0.009);
  band(2.2, 2.42, bow.z - 0.42, bow.z - 0.02, -0.3, 0.004);
  band(2.5, 2.58, bow.z - 0.42, bow.z - 0.02, -0.3, 0.006);
  band(0.55, 0.95, bow.z + 0.1, 0.3, 0.5, 0.007);
  band(2.3, 2.5, bow.z + 0.1, 0.3, -0.5, 0.006);
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(place, 3));
  shape.setAttribute('color', new Float32BufferAttribute(color, 3));
  shape.setIndex(index);
  const glass = new Mesh(shape, new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, side: 2 }));
  glass.name = 'glass-light';
  return glass;
}

/** Straight walls, consoles and sills, with ribs and rivets, the floor and the pedals. */
export interface TubSpec {
  /** Inner edge and top of the consoles, the walls, and the sills with their outer edge. */
  console: { x: number; y: number };
  wall: number;
  sill: { y: number; out: number };
  /** From the panel to behind the seat. */
  from: number;
  to: number;
  colors: { console: number; wall: number; sill: number; dark: number; rivet: number; pedal: number };
}

export function addTub({ add, box, both }: Builder, { console: { x, y }, wall, sill, from, to, colors }: TubSpec): void {
  both(colors.console, [x, wall + 0.004], [-1, y], [from, to]);
  // A pale edge where hands have rubbed the console.
  both(colors.rivet, [x - 0.001, x + 0.003], [y - 0.004, y + 0.0006], [from, to]);
  both(colors.wall, [wall, wall + 0.015], [-1, sill.y], [from - 0.55, to]);
  both(colors.sill, [wall - 0.004, sill.out], [sill.y - 0.08, sill.y], [from - 0.2, to + 0.6]);
  both(colors.dark, [wall - 0.012, wall], [sill.y - 0.034, sill.y - 0.006], [from - 0.15, to]);
  for (const side of [-1, 1]) {
    for (const z of [from + 0.12, from + 0.42, from + 0.72]) {
      box(colors.wall, side > 0 ? [wall - 0.008, wall] : [-wall, 0.008 - wall], [y, sill.y - 0.036], [z - 0.008, z + 0.008]);
      box(colors.dark, side > 0 ? [wall + 0.004, wall + 0.04] : [-wall - 0.04, -wall - 0.004], [sill.y, sill.y + 0.012], [z - 0.02, z + 0.02]);
    }
    for (let z = from - 0.1; z < to; z += 0.055) add(colors.rivet, new SphereGeometry(0.0028, 6, 4).translate(side * (sill.out - 0.014), sill.y + 0.001, z));
    const pedal = (color: number, shape: BufferGeometry): void => add(color, shape.rotateX(-0.35).translate(side * 0.15, -0.88, -0.9));
    pedal(colors.pedal, new BoxGeometry(0.1, 0.17, 0.012));
    for (let i = -4; i <= 4; i++) pedal(0x3f4648, new BoxGeometry(0.096, 0.005, 0.006).translate(0, i * 0.017, 0.009));
    pedal(colors.dark, new BoxGeometry(0.018, 0.24, 0.018).translate(-side * 0.066, 0.02, -0.01));
  }
  box(colors.dark, [-wall - 0.02, wall + 0.02], [-1.02, -1], [from - 0.62, to]);
  box(colors.dark, [-wall - 0.02, wall + 0.02], [-1, sill.y + 0.02], [from - 0.62, from - 0.6]);
  box(colors.wall, [-wall - 0.02, wall + 0.02], [-1, sill.y - 0.02], [to, to + 0.02]);
}

/** An ejection seat: pan, cushions, belts with their buckle, headrest, and a loop to pull between the knees. */
export function addSeat({ add, box, both }: Builder, { pan, cloth, frame, belt, loop }: { pan: number; cloth: number; frame: number; belt: number; loop: 'striped' | 'red' }): void {
  const steel = 0x9aa3a5;
  box(frame, [-0.2, 0.2], [-1, pan - 0.08], [-0.24, 0.36]);
  for (const [z0, z1, drop] of [[-0.22, -0.06, 0], [-0.055, 0.11, 0.005], [0.115, 0.26, 0.008]] as const) box(cloth, [-0.19, 0.19], [pan - 0.09, pan - drop], [z0, z1]);
  for (const [y0, y1] of [[pan, -0.58], [-0.575, -0.38], [-0.375, -0.18]] as const) box(cloth, [-0.17, 0.17], [y0, y1], [0.24, 0.3]);
  box(frame, [-0.2, 0.2], [pan - 0.1, -0.1], [0.3, 0.38]);
  box(0x4a3c2e, [-0.095, 0.095], [-0.13, 0.02], [0.26, 0.32]);
  box(frame, [-0.115, 0.115], [-0.16, 0.04], [0.32, 0.42]);
  both(steel, [0.125, 0.145], [-0.3, 0.05], [0.35, 0.39]);
  for (const side of [-1, 1]) {
    add(belt, new BoxGeometry(0.043, 0.004, 0.2).rotateY(side * 0.5).translate(side * 0.11, pan + 0.003, -0.03));
    add(steel, new BoxGeometry(0.052, 0.008, 0.016).rotateY(side * 0.5).translate(side * 0.095, pan + 0.004, -0.055));
    add(belt, new BoxGeometry(0.045, 0.52, 0.004).translate(side * 0.09, (pan - 0.2) / 2, 0.237));
  }
  add(frame, new CylinderGeometry(0.03, 0.034, 0.016, 26).translate(0, pan + 0.008, -0.07));
  add(steel, new CylinderGeometry(0.018, 0.018, 0.005, 20).translate(0, pan + 0.018, -0.07));
  if (loop === 'red') add(0xb02a20, new TorusGeometry(0.045, 0.007, 10, 28).rotateX(-1).translate(0, pan + 0.02, -0.24));
  else for (let i = 0; i < 12; i++) add(i % 2 ? 0xe0b020 : 0x111416, new TorusGeometry(0.045, 0.007, 8, 4, Math.PI / 6).rotateZ((i * Math.PI) / 6).rotateX(-1).translate(0, pan + 0.02, -0.24));
}

/** Nothing but the round frame and the light on the glass, for a jet whose file has the rest. */
export function frameOnly(bow: BowSpec, eye: Vector3): Group {
  const inside = new Group();
  inside.name = 'cockpit';
  const kit = new Kit();
  addBow(builderOf(kit).add, bow, { frame: 0x34363a, seal: 0x121415, rivet: 0x6a7074 });
  inside.add(grained(kit), streaks(bow));
  inside.position.copy(eye);
  return inside;
}
