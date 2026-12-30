import { type Airfield, type Area, middleOf, runwayNames, type Spot } from '../sim/airfield';

/** How far past the threshold landings aim, m. */
export const AIM_DISTANCE = 300;

/** Painted shapes, by colour. */
export interface Paint { shape: Spot[]; color: 'white' | 'yellow' }

type Line = Spot[];
/** Part of an oval in a letter's box, from one angle to another, degrees anticlockwise from the right. */
const arc = (y: number, tall: number, from: number, to: number): Line => Array.from({ length: 13 }, (_, i): Spot => {
  const a = ((from + ((to - from) * i) / 12) * Math.PI) / 180;
  return [0.5 + 0.375 * Math.cos(a), y + tall * Math.sin(a)];
});
const [TOP, LOW, MIDDLE] = [2.875, 0.125, 1.5];
/** Letters as lines in a box 1 wide and 3 tall, as tall and thin as those on a runway. */
const LETTERS: Record<string, Line[]> = {
  0: [arc(MIDDLE, 1.375, 0, 360)],
  1: [[[0.5, LOW], [0.5, TOP], [0.28, TOP - 0.3]]],
  2: [[...arc(2.19, 0.685, 170, -30), [0.125, LOW], [0.875, LOW]]],
  3: [[...arc(2.19, 0.685, 165, -90), [0.45, MIDDLE]], arc(0.81, 0.685, 90, -165)],
  4: [[[0.7, LOW], [0.7, TOP], [0.125, 0.95], [0.9, 0.95]]],
  5: [[[0.82, TOP], [0.17, TOP], [0.15, 1.6], ...arc(0.95, 0.825, 115, -160)]],
  6: [arc(0.85, 0.725, 0, 360), [[0.125, 0.85], [0.125, 2.05], ...arc(2.05, 0.825, 180, 25)]],
  7: [[[0.125, TOP], [0.875, TOP], [0.4, LOW]]],
  8: [arc(2.19, 0.685, 0, 360), arc(0.81, 0.685, 0, 360)],
  9: [arc(2.15, 0.725, 0, 360), [[0.875, 2.15], [0.875, 0.95], ...arc(0.95, 0.825, 0, -155)]],
  L: [[[0.125, TOP], [0.125, LOW], [0.875, LOW]]],
  R: [[[0.125, LOW], [0.125, TOP], [0.5, TOP], ...arc(2.19, 0.685, 80, -80), [0.125, MIDDLE]], [[0.5, MIDDLE], [0.875, LOW]]],
};
const STROKE = 0.24;

/** A strip along part of a line. */
export function bar(a: Spot, b: Spot, width: number): Spot[] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [x, z] = [((b[1] - a[1]) / length) * (width / 2), (-(b[0] - a[0]) / length) * (width / 2)];
  return [[a[0] + x, a[1] + z], [b[0] + x, b[1] + z], [b[0] - x, b[1] - z], [a[0] - x, a[1] - z]];
}

/** Writing on the ground: the middle of its foot is at `foot`, its top points along `up` (one long). `height` in m. */
export function writing(text: string, foot: Spot, up: Spot, height: number): Spot[][] {
  const unit = height / 3;
  const right: Spot = [-up[1], up[0]];
  const pitch = 1.45;
  const start = -((text.length - 1) * pitch) / 2 - 0.5;
  return [...text].flatMap((letter, i) => (LETTERS[letter] ?? []).flatMap((line) => {
    const at = line.map(([x, y]): Spot => {
      const [u, v] = [(start + i * pitch + x) * unit, y * unit];
      return [foot[0] + right[0] * u + up[0] * v, foot[1] + right[1] * u + up[1] * v];
    });
    const joint = (p: Spot): Spot[] => Array.from({ length: 8 }, (_, k): Spot => {
      const a = (k * Math.PI) / 4;
      return [p[0] + Math.cos(a) * STROKE * unit * 0.5, p[1] + Math.sin(a) * STROKE * unit * 0.5];
    });
    return [...at.slice(1).map((b, k) => bar(at[k]!, b, STROKE * unit)), ...at.slice(1, -1).map(joint)];
  }));
}

function runwayPaint({ minX, maxX, minZ, maxZ }: Area, names: { south: string; north: string }): Paint[] {
  const paint: Paint[] = [];
  const white = (x0: number, x1: number, z0: number, z1: number): void => {
    paint.push({ shape: [[x0, z1], [x1, z1], [x1, z0], [x0, z0]], color: 'white' });
  };
  const middle = (minX + maxX) / 2;
  for (const side of [minX + 1, maxX - 2]) white(side, side + 1, minZ, maxZ);
  for (let z = minZ + 125; z < maxZ - 160; z += 60) white(middle - 0.45, middle + 0.45, z, z + 36);
  // The same markings at both ends, measured inwards.
  for (const [end, inward, name] of [[maxZ, -1, names.south], [minZ, 1, names.north]] as const) {
    const stripe = (x: number, width: number, from: number, length: number): void => {
      const [a, b] = [end + inward * from, end + inward * (from + length)];
      white(x - width / 2, x + width / 2, Math.min(a, b), Math.max(a, b));
    };
    white(minX + 2, maxX - 2, Math.min(end, end + inward * 1.8), Math.max(end, end + inward * 1.8));
    for (let i = 0; i < 6; i++) for (const side of [-1, 1]) stripe(middle + side * (2.7 + i * 3.3), 1.75, 6, 45.7);
    // Read by a pilot coming in: the letter first, then the number beyond it.
    const [number, letter] = [name.slice(0, 2), name.slice(2)];
    if (letter) for (const shape of writing(letter, [middle, end + inward * 62], [0, inward], 18.3)) paint.push({ shape, color: 'white' });
    for (const shape of writing(number, [middle, end + inward * (letter ? 87 : 64)], [0, inward], 18.3)) paint.push({ shape, color: 'white' });
    for (const side of [-1, 1]) {
      stripe(middle + side * 10, 8, AIM_DISTANCE, 45);
      for (const [from, stripes] of [[150, 3], [450, 2], [600, 2], [750, 1]] as const) {
        for (let i = 0; i < stripes; i++) stripe(middle + side * (7.5 + i * 3), 1.8, from, 22.5);
      }
    }
  }
  return paint;
}

/** Hold here before the runway: two whole lines, then two broken ones nearer to it. */
function holdLines({ taxiways, runways }: Airfield): Spot[][] {
  const lines: Spot[][] = [];
  for (const { points, width } of taxiways) for (const [end, from] of [[points[0]!, points[1]!], [points.at(-1)!, points.at(-2)!]] as const) {
    if (!runways.some((r) => Math.abs(end[0] - middleOf(r).x) < 1)) continue;
    const length = Math.hypot(from[0] - end[0], from[1] - end[1]);
    const v: Spot = [(from[0] - end[0]) / length, (from[1] - end[1]) / length];
    // The curves that lead off a runway begin along it. Their taxiway has the line.
    if (Math.abs(v[0]) < 0.4) continue;
    const m: Spot = [-v[1], v[0]];
    const out = 76 / Math.abs(v[0]);
    const across = (d: number, a: number, b: number): Spot[] => bar(
      [end[0] + v[0] * d + m[0] * a, end[1] + v[1] * d + m[1] * a], [end[0] + v[0] * d + m[0] * b, end[1] + v[1] * d + m[1] * b], 0.3);
    const half = width / 2 - 1;
    for (const d of [out + 1.8, out + 1.2]) lines.push(across(d, -half, half));
    for (const d of [out + 0.6, out]) for (let a = -half; a < half; a += 1.8) lines.push(across(d, a, Math.min(half, a + 0.9)));
  }
  return lines;
}

/** Everything painted on the pavement. */
export function markingsOf(field: Airfield): Paint[] {
  const yellow = (shape: Spot[]): Paint => ({ shape, color: 'yellow' });
  const paint = field.taxiways.flatMap(({ points }) => points.slice(1).map((b, i) => yellow(bar(points[i]!, b, 0.4))));
  paint.push(...holdLines(field).map(yellow));
  for (const { x, z, facing, number } of field.stands) {
    const angle = (facing * Math.PI) / 180;
    const nose: Spot = [Math.sin(angle), -Math.cos(angle)];
    const side: Spot = [-nose[1], nose[0]];
    const at = (ahead: number, right: number): Spot => [x + nose[0] * ahead + side[0] * right, z + nose[1] * ahead + side[1] * right];
    paint.push(yellow(bar(at(-9, 0), at(16, 0), 0.25)), yellow(bar(at(-9, -2.5), at(-9, 2.5), 0.25)));
    paint.push(...writing(String(number), at(12, 3.4), [-nose[0], -nose[1]], 2.6).map(yellow));
  }
  for (const { x, z } of field.pads) {
    const ring = Array.from({ length: 33 }, (_, i): Spot => [x + Math.cos((i * Math.PI) / 16) * 12, z + Math.sin((i * Math.PI) / 16) * 12]);
    paint.push(...ring.slice(1).map((b, i): Paint => ({ shape: bar(ring[i]!, b, 0.5), color: 'white' })));
    for (const side of [-3, 3]) paint.push({ shape: bar([x + side, z - 4.5], [x + side, z + 4.5], 0.9), color: 'white' });
    paint.push({ shape: bar([x - 3, z], [x + 3, z], 0.9), color: 'white' });
  }
  return [...paint, ...field.runways.flatMap((r, i) => runwayPaint(r, runwayNames(field, i)))];
}
