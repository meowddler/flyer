import type { Reading, Track } from './readings';

/* The pages of the cockpit's screens and dials, drawn on 2D canvases. Everything is large: a screen is about 150 pixels wide in flight. */

export type Page = 'flight' | 'radar' | 'map' | 'engine' | 'engine-strip' | 'upfront'
  | 'warning' | 'speed' | 'height' | 'attitude' | 'airspeed' | 'altitude' | 'climb' | 'compass' | 'alpha' | 'g' | 'rpm' | 'gear';

export type Pen = CanvasRenderingContext2D;
export type Draw = (pen: Pen, w: number, h: number, reading: Reading) => void;

export const GREEN = '#6dff93';
const DIM = '#2f8a4c';
export const WHITE = '#eef4f2';
export const AMBER = '#ffc04d';
export const RED = '#ff5d50';
export const CYAN = '#6fd6ff';
const SKY = '#2c7fc4';
const EARTH = '#7d5630';
export const FONT = 'ui-monospace, "Cascadia Mono", Consolas, monospace';
export const TAU = Math.PI * 2;
/** Seconds from one blink of MISSILE to the next. */
const BLINK = 0.5;
const RAD = Math.PI / 180;
let letters = FONT;

/** How one jet's screens look, where they are not the plain ones. */
export interface Look {
  pages: Partial<Record<Page, Draw>>;
  glaze(pen: Pen, w: number, h: number, round: boolean): void;
  /** Letters, if not the plain ones. */
  font?: string;
}
const ROUND: readonly Page[] = ['attitude', 'airspeed', 'altitude', 'climb', 'compass', 'alpha', 'g', 'rpm', 'gear'];

export function drawPage(page: Page, pen: Pen, w: number, h: number, reading: Reading, look: Look): void {
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.fillStyle = '#050908';
  pen.fillRect(0, 0, w, h);
  pen.lineCap = 'butt';
  pen.textBaseline = 'middle';
  letters = look.font ?? FONT;
  // The biggest screen beside the radar calls out a missile, and shows its own page between the blinks.
  if (page === 'flight' && reading.warning === 'missile' && reading.time % BLINK < BLINK * 0.6) {
    pen.fillStyle = RED;
    pen.fillRect(0, 0, w, h);
    text(pen, 'MISSILE', w / 2, h / 2, Math.min(h * 0.4, w * 0.21), '#120604');
  } else (look.pages[page] ?? PAGES[page])!(pen, w, h, reading);
  look.glaze(pen, w, h, ROUND.includes(page));
}

export function text(pen: Pen, value: string, x: number, y: number, size: number, color = GREEN, align: CanvasTextAlign = 'center'): void {
  pen.font = `700 ${size}px ${letters}`;
  pen.textAlign = align;
  pen.fillStyle = color;
  pen.fillText(value, x, y);
}

export function line(pen: Pen, color: string, width: number, ...points: number[]): void {
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.beginPath();
  for (let i = 0; i < points.length; i += 2) pen.lineTo(points[i]!, points[i + 1]!);
  pen.stroke();
}

export function ring(pen: Pen, color: string, width: number, x: number, y: number, r: number, from = 0, to = TAU): void {
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.beginPath();
  pen.arc(x, y, r, from, to);
  pen.stroke();
}

/** Sky and earth, turned and slid behind a fixed jet. */
export function horizon(pen: Pen, x: number, y: number, r: number, { pitch, roll }: Reading, step: number, sky = SKY, earth = EARTH): void {
  const scale = r / 30;
  pen.save();
  pen.translate(x, y);
  pen.rotate(-roll * RAD);
  pen.translate(0, pitch * scale);
  const far = r * 12;
  pen.fillStyle = sky;
  pen.fillRect(-far, -far, far * 2, far);
  pen.fillStyle = earth;
  pen.fillRect(-far, 0, far * 2, far);
  line(pen, WHITE, r * 0.03, -far, 0, far, 0);
  for (let mark = -90; mark <= 90; mark += step) {
    if (mark === 0 || Math.abs(mark - pitch) > 28) continue;
    const half = r * (mark % 20 === 0 ? 0.36 : 0.22);
    line(pen, WHITE, r * 0.022, -half, -mark * scale, half, -mark * scale);
    if (mark % 20 === 0) text(pen, String(Math.abs(mark)), half + r * 0.16, -mark * scale, r * 0.17, WHITE);
  }
  pen.restore();
}

export function wings(pen: Pen, x: number, y: number, r: number): void {
  line(pen, AMBER, r * 0.06, x - r * 0.62, y, x - r * 0.24, y, x - r * 0.24, y + r * 0.1);
  line(pen, AMBER, r * 0.06, x + r * 0.62, y, x + r * 0.24, y, x + r * 0.24, y + r * 0.1);
  pen.fillStyle = AMBER;
  pen.fillRect(x - r * 0.035, y - r * 0.035, r * 0.07, r * 0.07);
}

export const speedColor = ({ stalled }: Reading): string => (stalled ? RED : WHITE);
export const heading3 = (heading: number): string => String(Math.round(heading) % 360).padStart(3, '0');

export const COLORS: Record<Track['kind'], string> = { runway: CYAN, enemy: RED, friend: GREEN, missile: AMBER };

export function drawTrack(pen: Pen, track: Track, x: number, y: number, size: number, milesToPixels: number): void {
  pen.save();
  pen.translate(x, y);
  pen.rotate(track.heading);
  if (track.kind === 'runway') {
    const half = Math.max(size, (track.length / 2) * milesToPixels);
    const side = size * 0.35;
    line(pen, CYAN, size * 0.3, -side, -half, -side, half);
    line(pen, CYAN, size * 0.3, side, -half, side, half);
  } else if (track.kind === 'missile') {
    ring(pen, AMBER, size * 0.35, 0, 0, size * 0.5);
  } else {
    pen.fillStyle = COLORS[track.kind];
    pen.beginPath();
    pen.moveTo(0, -size);
    pen.lineTo(size * 0.75, size * 0.8);
    pen.lineTo(-size * 0.75, size * 0.8);
    pen.fill();
  }
  pen.restore();
}

export const nearestOf = (tracks: readonly Track[]): Track | undefined =>
  tracks.reduce<Track | undefined>((best, t) => (!best || t.range < best.range ? t : best), undefined);

export function rose(pen: Pen, x: number, y: number, r: number, heading: number, letters: number): void {
  for (let angle = 0; angle < 360; angle += 30) {
    const a = (angle - heading) * RAD;
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    line(pen, WHITE, r * 0.03, x + r * sin, y - r * cos, x + r * 0.9 * sin, y - r * 0.9 * cos);
    if (angle % 90 === 0) text(pen, 'NESW'[angle / 90]!, x + r * 0.74 * sin, y - r * 0.74 * cos, letters, angle === 0 ? AMBER : WHITE);
  }
}

export function jetMark(pen: Pen, x: number, y: number, size: number, color: string): void {
  line(pen, color, size * 0.22, x, y - size, x, y + size * 0.9);
  line(pen, color, size * 0.22, x - size * 0.8, y + size * 0.1, x + size * 0.8, y + size * 0.1);
  line(pen, color, size * 0.18, x - size * 0.35, y + size * 0.8, x + size * 0.35, y + size * 0.8);
}

export const powerText = ({ afterburner, power }: Reading): string => (afterburner > 0.02 ? 'AB' : `${Math.round(power * 100)}`);

export function bar(pen: Pen, x: number, y: number, w: number, h: number, share: number, color: string): void {
  pen.fillStyle = '#17241c';
  pen.fillRect(x, y, w, h);
  pen.fillStyle = color;
  pen.fillRect(x, y, w * Math.max(0, Math.min(1, share)), h);
}

export const settled = (share: number, on: string, off: string, quiet = DIM): [string, string] =>
  (share <= 0 ? [off, quiet] : share >= 1 ? [on, GREEN] : ['MOVING', AMBER]);

/** A round scale from lower left to lower right, filled up to `share`. */
export function gauge(pen: Pen, x: number, y: number, r: number, share: number, color: string): void {
  const [from, sweep] = [Math.PI * 0.8, Math.PI * 1.4];
  ring(pen, '#22382b', r * 0.16, x, y, r * 0.88, from, from + sweep);
  ring(pen, color, r * 0.16, x, y, r * 0.88, from, from + sweep * Math.max(0.001, Math.min(1, share)));
}

/** A finer dial: small marks every `minor`, long ones every `major`, and a needle with a pale tip. */
export function dialFace(pen: Pen, w: number, name: string, low: number, high: number, minor: number, major: number, turn: (value: number) => number, value: number, label: (mark: number) => string): void {
  const [x, y, r] = [w / 2, w / 2, w * 0.47];
  for (let mark = low; mark <= high; mark += minor) {
    const long = (mark - low) % major === 0;
    const [sin, cos] = [Math.sin(turn(mark)), Math.cos(turn(mark))];
    line(pen, WHITE, r * (long ? 0.045 : 0.025), x + r * sin, y - r * cos, x + r * (long ? 0.84 : 0.91) * sin, y - r * (long ? 0.84 : 0.91) * cos);
    if (long && label(mark)) text(pen, label(mark), x + r * 0.64 * sin, y - r * 0.64 * cos, r * 0.27, WHITE);
  }
  if (name) text(pen, name, x, y - r * 0.26, r * 0.19, '#a9b4b0');
  const [sin, cos] = [Math.sin(turn(value)), Math.cos(turn(value))];
  pen.fillStyle = WHITE;
  pen.beginPath();
  for (const [out, side] of [[0.86, 0], [0.62, 0.055], [-0.18, 0.045], [-0.18, -0.045], [0.62, -0.055]] as const) pen.lineTo(x + r * (out * sin + side * cos), y - r * (out * cos - side * sin));
  pen.fill();
  pen.fillStyle = '#20272a';
  pen.beginPath();
  pen.arc(x, y, r * 0.12, 0, TAU);
  pen.fill();
}

/** One large figure on a small standby screen, with another below it. */
function figure(pen: Pen, w: number, h: number, name: string, value: string, color: string, below: string): void {
  text(pen, name, w * 0.05, h * 0.15, h * 0.17, GREEN, 'left');
  text(pen, value, w * 0.95, h * 0.48, h * 0.36, color, 'right');
  line(pen, DIM, h * 0.012, w * 0.05, h * 0.71, w * 0.95, h * 0.71);
  text(pen, below, w * 0.95, h * 0.86, h * 0.19, GREEN, 'right');
}

/** Pages that look much the same in every jet. */
export const PAGES: Partial<Record<Page, Draw>> = {
  speed: (pen, w, h, reading) =>
    figure(pen, w, h, 'KT', String(Math.round(reading.knots)), speedColor(reading), `M${reading.mach.toFixed(2)}`),
  height: (pen, w, h, { feet, feetPerMinute }) =>
    figure(pen, w, h, 'FT', String(Math.round(feet / 10) * 10), WHITE, `${feetPerMinute < -50 ? '-' : '+'}${Math.round(Math.abs(feetPerMinute) / 100) * 100}`),
  attitude: (pen, w, _, reading) => {
    horizon(pen, w / 2, w / 2, w * 0.5, reading, 10);
    wings(pen, w / 2, w / 2, w * 0.5);
  },
  compass: (pen, w, _, { heading }) => {
    rose(pen, w / 2, w / 2, w * 0.48, heading, w * 0.15);
    jetMark(pen, w / 2, w / 2, w * 0.13, AMBER);
  },
  // Three lights: nose, left, right.
  gear: (pen, w, _, { gear }) => {
    const color = gear >= 1 ? GREEN : gear > 0 ? AMBER : '#1c2a21';
    for (const [x, y] of [[0.5, 0.27], [0.27, 0.56], [0.73, 0.56]] as const) {
      pen.fillStyle = color;
      pen.beginPath();
      pen.arc(w * x, w * y, w * 0.115, 0, TAU);
      pen.fill();
    }
    text(pen, 'GEAR', w / 2, w * 0.84, w * 0.17, WHITE);
  },
};

/* What is printed on the panels. Drawn once. */

const PAINT = '#2b3033';
const PRINT = '#cfd6d4';
/** Letters are dark on a pale plate. */
let ink = PRINT;

/** Screws in the corners, and a pressed edge. */
function plate(pen: Pen, w: number, h: number, paint = PAINT): void {
  ink = parseInt(paint.slice(3, 5), 16) > 150 ? '#15191a' : PRINT;
  letters = FONT;
  pen.fillStyle = paint;
  pen.fillRect(0, 0, w, h);
  pen.strokeStyle = paint === PAINT ? '#14181a' : 'rgba(8, 26, 27, 0.75)';
  pen.lineWidth = 5;
  pen.strokeRect(2, 2, w - 4, h - 4);
  for (const x of [11, w - 11]) {
    for (const y of [11, h - 11]) {
      pen.fillStyle = '#6b7376';
      pen.beginPath();
      pen.arc(x, y, 5, 0, TAU);
      pen.fill();
      line(pen, '#1a1e20', 1.5, x - 4, y - 2, x + 4, y + 2);
    }
  }
}

/** One item of a board: a knob, toggle, button, guarded switch, striped pull handle, striped knob or switch in a striped box, with its place from 0 to 1. */
export interface Fitting {
  kind: 'k' | 't' | 'b' | 'g' | 'p' | 's' | 'h';
  label: string;
  x: number;
  y: number;
}

/** Read a board's rows, such as "k BRT|t GEN", and spread them out below the title. */
export function fittingsOf(rows: readonly string[], titled: boolean): Fitting[] {
  const top = titled ? 0.13 : 0;
  return rows.flatMap((row, r) => row.split('|').map((item, i, all) => ({
    kind: item[0] as Fitting['kind'], label: item.slice(2), x: (i + 0.5) / all.length, y: top + ((r + 0.6) / rows.length) * (1 - top),
  })));
}

export function drawBoard(pen: Pen, w: number, h: number, rows: readonly string[], title?: string, paint?: string): void {
  plate(pen, w, h, paint);
  pen.textBaseline = 'middle';
  if (title) text(pen, title, w / 2, h * 0.075, 20, ink);
  const gap = (h * (title ? 0.87 : 1)) / rows.length;
  for (const { kind, label, x, y } of fittingsOf(rows, title !== undefined)) {
    if (kind === 'b' || kind === 'p') continue;
    const columns = rows[0]!.split('|').length;
    const size = Math.min(17, gap * 0.26, (w / columns / Math.max(3, label.length)) * 1.45);
    text(pen, label, x * w, y * h - gap * 0.43, size, ink);
    if (kind === 'k') for (let i = -3; i <= 3; i++) {
      const [sin, cos] = [Math.sin(i * 0.7), Math.cos(i * 0.7)];
      const r = Math.min(gap * 0.3, 26);
      line(pen, ink, 2, x * w + r * sin, y * h - r * cos, x * w + r * 1.16 * sin, y * h - r * 1.16 * cos);
    }
  }
}

export type LeverKind = 'gear' | 'flaps';
const LEVER_MARKS: Record<LeverKind, { name: string; marks: readonly [number, string][] }> = {
  gear: { name: 'GEAR', marks: [[1, 'UP'], [0, 'DN']] },
  flaps: { name: 'FLAP', marks: [[1, 'UP'], [0.5, ''], [0, 'DN']] },
};
/** How much of a plate the levers travel, about its middle. */
export const LEVER_TRAVEL = 0.58;

/** The slots and marks under a row of levers. */
export function drawQuadrant(pen: Pen, w: number, h: number, levers: readonly LeverKind[], paint?: string): void {
  plate(pen, w, h, paint);
  pen.textBaseline = 'middle';
  levers.forEach((kind, i) => {
    const { name, marks } = LEVER_MARKS[kind];
    const lane = w / levers.length;
    const x = (i + 0.5) * lane;
    pen.fillStyle = '#080a0b';
    pen.fillRect(x - 5, h * (0.5 - LEVER_TRAVEL / 2) - 8, 10, h * LEVER_TRAVEL + 16);
    const size = Math.min(22, (lane / name.length) * 1.5);
    text(pen, name, x, h * 0.93, size, ink);
    for (const [at, mark] of marks) {
      const y = h * (0.5 + LEVER_TRAVEL / 2 - at * LEVER_TRAVEL);
      line(pen, ink, 2, x + 8, y, x + 8 + lane * 0.12, y);
      if (mark) text(pen, mark, x - 8, y, size * 0.8, ink, 'right');
    }
  });
}

/** The slots of a throttle in a console, with its marks, or the strip above one on a wall. */
export function drawThrottleTrack(pen: Pen, w: number, h: number, kind: 'one' | 'two' | 'wall'): void {
  plate(pen, w, h);
  pen.textBaseline = 'middle';
  if (kind === 'wall') {
    // Read from the seat, looking left, with the nose to the right.
    pen.translate(w / 2, h / 2);
    pen.rotate(-Math.PI / 2);
    for (const [at, mark] of [[-0.32, 'IDLE'], [0.1, 'MIL'], [0.36, 'AFTERB']] as const) text(pen, mark, at * h, 0, w * 0.42, ink);
    pen.setTransform(1, 0, 0, 1, 0, 0);
    return;
  }
  pen.fillStyle = '#080a0b';
  for (const x of kind === 'two' ? [0.32, 0.655] : [0.5]) pen.fillRect(w * x - 13, h * 0.12, 26, h * 0.76);
  const side = kind === 'two' ? 0.88 : 0.8;
  for (const [y, mark] of [[0.8, 'IDLE'], [0.33, 'MIL'], [0.2, 'AB']] as const) text(pen, mark, w * side, h * y, Math.min(24, w * 0.09), ink);
}

/** A white card on the left wall: what to do for a take-off and a landing. */
export function drawCard(pen: Pen, w: number, h: number): void {
  pen.fillStyle = '#e4e6e0';
  pen.fillRect(0, 0, w, h);
  pen.textBaseline = 'middle';
  pen.translate(w / 2, h / 2);
  pen.rotate(-Math.PI / 2);
  const [wide, high] = [h, w];
  const size = high * 0.082;
  const block = (top: number, color: string, title: string, lines: readonly string[]): void => {
    pen.fillStyle = color;
    pen.fillRect(-wide * 0.46, top * high, wide * 0.92, size * 1.5);
    text(pen, title, -wide * 0.43, top * high + size * 0.8, size, '#ffffff', 'left');
    lines.forEach((item, i) => text(pen, item, -wide * 0.43, top * high + size * (2.4 + i * 1.3), size * 0.9, '#22282a', 'left'));
  };
  block(-0.46, '#2f8f4a', 'TAKE-OFF', ['THROTTLE MAX', 'GEAR UP']);
  block(0.0, '#c2412d', 'LANDING', ['GEAR DOWN', 'THROTTLE LOW', 'BRAKE ON RUNWAY']);
  pen.setTransform(1, 0, 0, 1, 0, 0);
}
