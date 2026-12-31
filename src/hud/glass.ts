import type { Point } from '../sim/aircraft';

/** A place on the head-up display as the pilot sees it, in thousandths of the distance ahead: right of the nose, and above it. */
export interface Spot { x: number; y: number }
export type Outline = readonly Spot[];

/** Free glass at each side, as a share of the width there, and at the top and foot, as a share of the height. */
export const MARGIN = { side: 0.08, end: 0.06 } as const;
/** Letters are not drawn smaller than this, px, unless they would no longer fit. */
const READABLE = 9;
const MOST_ENLARGED = 1.25;

/** The corners of a glass, from the pilot's eye in m, as the pilot sees them. */
export const outlineOf = (corners: readonly Point[]): Outline => corners.map(([x, y, z]) => ({ x: (-1000 * x) / z, y: (-1000 * y) / z }));

/** Whether a point is inside a convex outline, whichever way round it runs. */
export function inside(outline: Outline, { x, y }: Spot, slack = 0): boolean {
  let side = 0;
  return outline.every((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    const off = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
    if (Math.abs(off) <= slack) return true;
    side ||= Math.sign(off);
    return Math.sign(off) === side;
  });
}

/** From the middle line to the nearer side of the glass at one height. */
export function halfWidth(outline: Outline, y: number): number {
  let [left, right] = [Infinity, -Infinity];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    if ((a.y - y) * (b.y - y) > 0) return;
    for (const x of a.y === b.y ? [a.x, b.x] : [a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)]) [left, right] = [Math.min(left, x), Math.max(right, x)];
  });
  return Math.max(0, Math.min(-left, right));
}

/** The part of an outline below a height. */
export function below(outline: Outline, top: number): Outline {
  return outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    const cut = (a.y - top) * (b.y - top) < 0 ? [{ x: a.x + ((b.x - a.x) * (top - a.y)) / (b.y - a.y), y: top }] : [];
    return a.y <= top ? [a, ...cut] : cut;
  });
}

export interface GlassLayout {
  /** A hundredth of half the glass's width at the readings: the measure for lines and symbols. */
  unit: number;
  /** Letters, by height. */
  small: number;
  large: number;
  /** Speed and height boxes: their middle height, outer edge from the middle line, and size. */
  box: { y: number; outer: number; width: number; height: number };
  /** Heights of the small readings under the boxes. */
  lines: readonly number[];
  /** Where the letters of the heading scale are, how far it reaches to each side, and where it ends below. */
  tape: { y: number; reach: number; letters: number; perDegree: number; foot: number };
  /** Lowest line for words such as GEAR DOWN, and the step up to the next. */
  words: { y: number; step: number };
  /** Middle of the wing warning. */
  warning: number;
  /** Rungs run from `gap` to `outer` at each side of the middle, and the horizon to `horizon`. */
  rung: { gap: number; outer: number; horizon: number; letters: number };
}

/** Whether a line from one spot to another runs into the readings at the sides, or nearly. */
export function meetsReadings({ unit, box, lines, small }: GlassLayout, from: Spot, to: Spot): boolean {
  const room = 3 * unit;
  const [top, foot] = [box.y + box.height / 2 + room, lines[2]! - small / 2 - room];
  const [near, far] = [box.outer - box.width - room, box.outer + room];
  for (let i = 0; i <= 16; i++) {
    const [x, y] = [Math.abs(from.x + ((to.x - from.x) * i) / 16), from.y + ((to.y - from.y) * i) / 16];
    if (x > near && x < far && y < top && y > foot) return true;
  }
  return false;
}

/** Fit the display to a glass of any shape. `pixels` is how many screen pixels one unit of the outline takes. `raise` and `gap` are a jet's own, in units. */
export function layOut(outline: Outline, pixels: number, { raise = -4, gap = 11 }: { raise?: number; gap?: number } = {}): GlassLayout {
  const ys = outline.map(({ y }) => y);
  const [foot, top] = [Math.min(...ys), Math.max(...ys)];
  const margin = MARGIN.end * (top - foot);
  const clear = 1 - 2 * MARGIN.side;

  const wide = halfWidth(outline, 0);
  const enlarged = (unit: number): number => Math.max(1, Math.min(MOST_ENLARGED, READABLE / (8.5 * unit * pixels)));
  // The readings share one size, set by the narrowest part of the glass beside them.
  const first = (wide / 100) * enlarged(wide / 100);
  const [high, low] = [(raise + 10) * first, (raise - 46) * first];
  const narrow = Math.min(...[high, low, ...ys.filter((y) => y > low && y < high)].map((y) => halfWidth(outline, y)));
  const unit = narrow / 100;
  const k = enlarged(unit);
  const small = 8.5 * k * unit;

  // The scale at the top has its own, narrower glass.
  const upper = halfWidth(outline, top - margin);
  const letters = Math.max(Math.min(small, (8.5 * upper) / 100), Math.min(small, READABLE / pixels));
  const tapeY = top - margin - letters / 2;
  const tapeFoot = tapeY - 0.7 * letters - 11 * unit;

  const box = { y: raise * unit, outer: clear * narrow, width: 42 * k * unit, height: 16 * k * unit };
  const inner = box.outer - box.width;
  const rungLetters = 7.5 * k * unit;
  const outer = Math.min(30 * unit, inner - 7 * unit - 1.2 * rungLetters);
  return {
    unit, small, large: 10.5 * k * unit, box,
    lines: [0, 1, 2].map((i) => box.y - (18 + 11 * i) * k * unit),
    tape: { y: tapeY, reach: Math.min(42 * unit, clear * upper), letters, perDegree: 2.5 * unit, foot: tapeFoot },
    words: { y: foot + margin + small / 2, step: 11 * k * unit },
    warning: -33 * unit,
    rung: { gap: Math.min(gap * unit, outer * 0.55), outer, horizon: inner - 3 * unit, letters: rungLetters },
  };
}
