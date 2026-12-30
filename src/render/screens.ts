import { type Reading, RADAR_REACH, scaleFor, type Track } from './readings';

/* The pages of the cockpit's screens and dials, drawn on 2D canvases. Everything is large: a screen is about 150 pixels wide in flight. */

export type Page = 'flight' | 'radar' | 'map' | 'engine' | 'engine-strip' | 'upfront'
  | 'warning' | 'speed' | 'height' | 'attitude' | 'airspeed' | 'altitude' | 'climb' | 'compass' | 'alpha' | 'g' | 'rpm' | 'gear';

type Pen = CanvasRenderingContext2D;
type Draw = (pen: Pen, w: number, h: number, reading: Reading) => void;

const GREEN = '#6dff93';
const DIM = '#2f8a4c';
const WHITE = '#eef4f2';
const AMBER = '#ffc04d';
const RED = '#ff5d50';
const CYAN = '#6fd6ff';
const SKY = '#2c7fc4';
const EARTH = '#7d5630';
const FONT = 'ui-monospace, "Cascadia Mono", Consolas, monospace';
const TAU = Math.PI * 2;
/** Seconds from one blink of MISSILE to the next. */
const BLINK = 0.5;
const RAD = Math.PI / 180;

export function drawPage(page: Page, pen: Pen, w: number, h: number, reading: Reading): void {
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.fillStyle = '#050908';
  pen.fillRect(0, 0, w, h);
  pen.lineCap = 'butt';
  pen.textBaseline = 'middle';
  // The biggest screen beside the radar calls out a missile, and shows its own page between the blinks.
  if (page === 'flight' && reading.warning === 'missile' && reading.time % BLINK < BLINK * 0.6) {
    pen.fillStyle = RED;
    pen.fillRect(0, 0, w, h);
    text(pen, 'MISSILE', w / 2, h / 2, Math.min(h * 0.4, w * 0.21), '#120604');
  } else PAGES[page](pen, w, h, reading);
}

function text(pen: Pen, value: string, x: number, y: number, size: number, color = GREEN, align: CanvasTextAlign = 'center'): void {
  pen.font = `700 ${size}px ${FONT}`;
  pen.textAlign = align;
  pen.fillStyle = color;
  pen.fillText(value, x, y);
}

function line(pen: Pen, color: string, width: number, ...points: number[]): void {
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.beginPath();
  for (let i = 0; i < points.length; i += 2) pen.lineTo(points[i]!, points[i + 1]!);
  pen.stroke();
}

function ring(pen: Pen, color: string, width: number, x: number, y: number, r: number, from = 0, to = TAU): void {
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.beginPath();
  pen.arc(x, y, r, from, to);
  pen.stroke();
}

/** Sky and earth, turned and slid behind a fixed jet. */
function horizon(pen: Pen, x: number, y: number, r: number, { pitch, roll }: Reading, step: number): void {
  const scale = r / 30;
  pen.save();
  pen.translate(x, y);
  pen.rotate(-roll * RAD);
  pen.translate(0, pitch * scale);
  const far = r * 12;
  pen.fillStyle = SKY;
  pen.fillRect(-far, -far, far * 2, far);
  pen.fillStyle = EARTH;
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

function wings(pen: Pen, x: number, y: number, r: number): void {
  line(pen, AMBER, r * 0.06, x - r * 0.62, y, x - r * 0.24, y, x - r * 0.24, y + r * 0.1);
  line(pen, AMBER, r * 0.06, x + r * 0.62, y, x + r * 0.24, y, x + r * 0.24, y + r * 0.1);
  pen.fillStyle = AMBER;
  pen.fillRect(x - r * 0.035, y - r * 0.035, r * 0.07, r * 0.07);
}

const speedColor = ({ stalled }: Reading): string => (stalled ? RED : WHITE);
const heading3 = (heading: number): string => String(Math.round(heading) % 360).padStart(3, '0');

const flight: Draw = (pen, w, h, reading) => {
  horizon(pen, w / 2, h / 2, h * 0.5, reading, 10);
  wings(pen, w / 2, h / 2, h * 0.5);
  pen.fillStyle = 'rgba(3, 8, 10, 0.72)';
  pen.fillRect(0, 0, w, h * 0.15);
  pen.fillRect(0, h * 0.41, w * 0.25, h * 0.18);
  pen.fillRect(w * 0.69, h * 0.41, w * 0.31, h * 0.18);
  pen.fillRect(0, h * 0.86, w, h * 0.14);
  text(pen, heading3(reading.heading), w / 2, h * 0.08, h * 0.13, WHITE);
  text(pen, String(Math.round(reading.knots)), w * 0.125, h * 0.5, h * 0.125, speedColor(reading));
  text(pen, String(Math.round(reading.feet / 10) * 10), w * 0.845, h * 0.5, h * 0.105, WHITE);
  text(pen, `M${reading.mach.toFixed(2)}`, w * 0.03, h * 0.93, h * 0.1, GREEN, 'left');
  text(pen, `${reading.g.toFixed(1)}G`, w * 0.97, h * 0.93, h * 0.1, reading.g > reading.maxG - 0.7 ? AMBER : GREEN, 'right');
};

const COLORS: Record<Track['kind'], string> = { runway: CYAN, enemy: RED, friend: GREEN, missile: AMBER };

function drawTrack(pen: Pen, track: Track, x: number, y: number, size: number, milesToPixels: number): void {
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

/** All the way round, seen from above with the nose up: what is behind the jet is below its mark. */
const radar: Draw = (pen, w, h, { tracks, time, heading }) => {
  const seen = tracks.filter((t) => t.onRadar);
  const jets = seen.filter((t) => t.kind === 'enemy' || t.kind === 'friend');
  // Other jets set the scale. The runway, which may be near, waits on the rim when it does not fit.
  const scale = seen.length ? scaleFor(jets.length ? jets : seen) : RADAR_REACH;
  const [x, y, r] = [w / 2, h * 0.53, Math.min(w * 0.46, h * 0.41)];
  pen.fillStyle = '#06170d';
  pen.beginPath();
  pen.arc(x, y, r, 0, TAU);
  pen.fill();
  for (const share of [1 / 3, 2 / 3, 1]) ring(pen, DIM, h * 0.008, x, y, r * share);
  line(pen, DIM, h * 0.008, x, y - r, x, y + r);
  line(pen, DIM, h * 0.008, x - r, y, x + r, y);
  // The beam goes round, and leaves a glow behind it.
  const beam = ((time / 2.4) % 1) * TAU;
  for (let i = 0; i < 6; i++) {
    const angle = beam - i * 0.06;
    pen.globalAlpha = 1 - i * 0.16;
    line(pen, GREEN, h * 0.012, x, y, x + r * Math.sin(angle), y - r * Math.cos(angle));
  }
  pen.globalAlpha = 1;
  for (const track of seen) {
    const out = Math.min(1, track.range / scale) * r;
    drawTrack(pen, track, x + out * Math.sin(track.bearing), y - out * Math.cos(track.bearing), h * 0.045, r / scale);
  }
  jetMark(pen, x, y, h * 0.045, AMBER);
  text(pen, 'RADAR', w * 0.02, h * 0.06, h * 0.09, GREEN, 'left');
  text(pen, `${scale}NM`, w * 0.98, h * 0.06, h * 0.09, GREEN, 'right');
  text(pen, heading3(heading), w * 0.02, h * 0.95, h * 0.09, WHITE, 'left');
  const nearest = nearestOf(jets.length ? jets : seen);
  if (nearest) text(pen, nearest.range.toFixed(1), w * 0.98, h * 0.95, h * 0.09, COLORS[nearest.kind], 'right');
};

const nearestOf = (tracks: readonly Track[]): Track | undefined =>
  tracks.reduce<Track | undefined>((best, t) => (!best || t.range < best.range ? t : best), undefined);

function rose(pen: Pen, x: number, y: number, r: number, heading: number, letters: number): void {
  for (let angle = 0; angle < 360; angle += 30) {
    const a = (angle - heading) * RAD;
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    line(pen, WHITE, r * 0.03, x + r * sin, y - r * cos, x + r * 0.9 * sin, y - r * 0.9 * cos);
    if (angle % 90 === 0) text(pen, 'NESW'[angle / 90]!, x + r * 0.74 * sin, y - r * 0.74 * cos, letters, angle === 0 ? AMBER : WHITE);
  }
}

function jetMark(pen: Pen, x: number, y: number, size: number, color: string): void {
  line(pen, color, size * 0.22, x, y - size, x, y + size * 0.9);
  line(pen, color, size * 0.22, x - size * 0.8, y + size * 0.1, x + size * 0.8, y + size * 0.1);
  line(pen, color, size * 0.18, x - size * 0.35, y + size * 0.8, x + size * 0.35, y + size * 0.8);
}

/** Seen from above, with the nose up. */
const map: Draw = (pen, w, h, { heading, tracks }) => {
  const [x, y, r] = [w / 2, h * 0.54, Math.min(w, h) * 0.42];
  const scale = tracks.length ? scaleFor(tracks) : RADAR_REACH;
  ring(pen, DIM, h * 0.008, x, y, r);
  ring(pen, DIM, h * 0.008, x, y, r / 2);
  rose(pen, x, y, r, heading, h * 0.09);
  for (const track of tracks) {
    // Beyond the edge it waits on the rim, to show which way to go.
    const out = Math.min(1, track.range / scale) * r;
    drawTrack(pen, track, x + out * Math.sin(track.bearing), y - out * Math.cos(track.bearing), h * 0.04, r / scale);
  }
  jetMark(pen, x, y, h * 0.06, AMBER);
  text(pen, heading3(heading), x, h * 0.055, h * 0.1, WHITE);
  text(pen, `${scale}NM`, w * 0.02, h * 0.055, h * 0.08, GREEN, 'left');
  const nearest = nearestOf(tracks);
  if (nearest) text(pen, nearest.range.toFixed(1), w * 0.98, h * 0.055, h * 0.08, COLORS[nearest.kind], 'right');
};

const powerText = ({ afterburner, power }: Reading): string => (afterburner > 0.02 ? 'AB' : `${Math.round(power * 100)}`);

function bar(pen: Pen, x: number, y: number, w: number, h: number, share: number, color: string): void {
  pen.fillStyle = '#17241c';
  pen.fillRect(x, y, w, h);
  pen.fillStyle = color;
  pen.fillRect(x, y, w * Math.max(0, Math.min(1, share)), h);
}

const settled = (share: number, on: string, off: string): [string, string] =>
  (share <= 0 ? [off, DIM] : share >= 1 ? [on, GREEN] : ['MOVING', AMBER]);

const engine: Draw = (pen, w, h, reading) => {
  const { power, throttle, afterburner, gear, flaps, speedBrake } = reading;
  const [x, y, r] = [w * 0.3, h * 0.3, h * 0.24];
  gauge(pen, x, y, r, power, afterburner > 0.02 ? AMBER : GREEN);
  text(pen, powerText(reading), x, y + r * 0.1, h * 0.14, afterburner > 0.02 ? AMBER : WHITE);
  text(pen, 'PWR %', x, y + r * 0.82, h * 0.075, DIM);
  text(pen, 'THR', w * 0.62, h * 0.12, h * 0.085, DIM, 'left');
  bar(pen, w * 0.62, h * 0.18, w * 0.34, h * 0.06, throttle, throttle > 0.9 ? AMBER : GREEN);
  text(pen, 'AFTERB', w * 0.62, h * 0.34, h * 0.085, DIM, 'left');
  bar(pen, w * 0.62, h * 0.4, w * 0.34, h * 0.06, afterburner, AMBER);
  const rows: [string, [string, string]][] = [
    ['GEAR', settled(gear, 'DOWN', 'UP')], ['FLAPS', settled(flaps, 'OUT', 'IN')], ['BRAKE', speedBrake > 0 ? ['OPEN', AMBER] : ['SHUT', DIM]],
  ];
  rows.forEach(([name, [state, color]], i) => {
    const row = h * (0.65 + i * 0.135);
    text(pen, name, w * 0.06, row, h * 0.105, WHITE, 'left');
    text(pen, state, w * 0.94, row, h * 0.105, color, 'right');
  });
};

/** Engine and gear in a low, wide display. */
const strip: Draw = (pen, w, h, reading) => {
  const [gear, gearColor] = settled(reading.gear, 'DOWN', 'UP');
  text(pen, 'PWR', w * 0.04, h * 0.2, h * 0.2, DIM, 'left');
  text(pen, powerText(reading), w * 0.48, h * 0.2, h * 0.28, reading.afterburner > 0.02 ? AMBER : WHITE, 'right');
  bar(pen, w * 0.55, h * 0.12, w * 0.41, h * 0.16, reading.power, reading.afterburner > 0.02 ? AMBER : GREEN);
  text(pen, 'GEAR', w * 0.04, h * 0.52, h * 0.2, DIM, 'left');
  text(pen, gear, w * 0.96, h * 0.52, h * 0.24, gearColor, 'right');
  text(pen, 'BRAKE', w * 0.04, h * 0.82, h * 0.2, DIM, 'left');
  text(pen, reading.speedBrake > 0 ? 'OPEN' : 'SHUT', w * 0.96, h * 0.82, h * 0.24, reading.speedBrake > 0 ? AMBER : DIM, 'right');
};

const clock = (time: number): string => `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(Math.floor(time % 60)).padStart(2, '0')}`;

/** The panel under the head-up display. */
const upfront: Draw = (pen, w, h, { knots, feet, heading, time, stalled }) => {
  const cells: [string, string, string][] = [
    ['SPD', String(Math.round(knots)), stalled ? RED : WHITE], ['ALT', String(Math.round(feet / 10) * 10), WHITE],
    ['HDG', heading3(heading), WHITE], ['TIME', clock(time), WHITE],
  ];
  cells.forEach(([name, value, color], i) => {
    const [x, y] = [(i % 2) * w * 0.5, Math.floor(i / 2) * h * 0.5];
    pen.strokeStyle = DIM;
    pen.lineWidth = h * 0.015;
    pen.strokeRect(x + w * 0.012, y + h * 0.025, w * 0.476, h * 0.45);
    text(pen, name, x + w * 0.035, y + h * 0.13, h * 0.13, GREEN, 'left');
    text(pen, value, x + w * 0.465, y + h * 0.31, h * 0.25, color, 'right');
  });
};

/** A round scale from lower left to lower right, filled up to `share`. */
function gauge(pen: Pen, x: number, y: number, r: number, share: number, color: string): void {
  const [from, sweep] = [Math.PI * 0.8, Math.PI * 1.4];
  ring(pen, '#22382b', r * 0.16, x, y, r * 0.88, from, from + sweep);
  ring(pen, color, r * 0.16, x, y, r * 0.88, from, from + sweep * Math.max(0.001, Math.min(1, share)));
}

function needle(pen: Pen, x: number, y: number, r: number, angle: number, length = 0.78, width = 0.07): void {
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  line(pen, WHITE, r * width, x - r * 0.16 * sin, y + r * 0.16 * cos, x + r * length * sin, y - r * length * cos);
  pen.fillStyle = '#3a4247';
  pen.beginPath();
  pen.arc(x, y, r * 0.1, 0, TAU);
  pen.fill();
}

/** A dial with a needle. `turn` is the needle's angle for a mark, from straight up. */
function dial(pen: Pen, w: number, name: string, marks: readonly [number, string][], turn: (value: number) => number, value: number, shown = ''): void {
  const [x, y, r] = [w / 2, w / 2, w * 0.48];
  for (const [mark, label] of marks) {
    const a = turn(mark);
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    line(pen, WHITE, r * 0.045, x + r * sin, y - r * cos, x + r * 0.86 * sin, y - r * 0.86 * cos);
    if (label) text(pen, label, x + r * 0.66 * sin, y - r * 0.66 * cos, r * 0.25, WHITE);
  }
  text(pen, name, x, y - r * 0.27, r * 0.19, GREEN);
  if (shown) text(pen, shown, x, y + r * 0.36, r * 0.27, AMBER);
  needle(pen, x, y, r, turn(value));
}

const swing = (low: number, high: number) => (value: number): number =>
  -Math.PI * 0.75 + Math.PI * 1.5 * Math.max(0, Math.min(1, (value - low) / (high - low)));
const marks = (from: number, to: number, step: number, label: (v: number) => string): [number, string][] =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => [from + i * step, label(from + i * step)]);

/** One large figure on a small standby screen, with another below it. */
function figure(pen: Pen, w: number, h: number, name: string, value: string, color: string, below: string): void {
  text(pen, name, w * 0.05, h * 0.15, h * 0.17, GREEN, 'left');
  text(pen, value, w * 0.95, h * 0.48, h * 0.36, color, 'right');
  line(pen, DIM, h * 0.012, w * 0.05, h * 0.71, w * 0.95, h * 0.71);
  text(pen, below, w * 0.95, h * 0.86, h * 0.19, GREEN, 'right');
}

/** Three lamps in a row: dark, blinking amber while the enemy locks on, flashing red once it has. */
const warning: Draw = (pen, w, h, { warning: state, time }) => {
  const blink = state === 'locking' ? time % 0.6 < 0.35 : time % 0.24 < 0.14;
  const color = state === null || !blink ? null : state === 'locking' ? AMBER : RED;
  const lamp = (x: number, wide: number, label: string): void => {
    pen.fillStyle = color ?? '#1a0f0d';
    pen.fillRect(x + h * 0.06, h * 0.12, wide - h * 0.12, h * 0.76);
    text(pen, label, x + wide / 2, h * 0.53, h * 0.44, color ? '#120604' : '#6b3a34');
  };
  lamp(0, w * 0.2, '!');
  lamp(w * 0.2, w * 0.6, state === 'missile' ? 'MISSILE' : 'LOCK ON');
  lamp(w * 0.8, w * 0.2, '!');
};

const PAGES: Record<Page, Draw> = {
  warning,
  speed: (pen, w, h, reading) =>
    figure(pen, w, h, 'KT', String(Math.round(reading.knots)), speedColor(reading), `M${reading.mach.toFixed(2)}`),
  height: (pen, w, h, { feet, feetPerMinute }) =>
    figure(pen, w, h, 'FT', String(Math.round(feet / 10) * 10), WHITE, `${feetPerMinute < -50 ? '-' : '+'}${Math.round(Math.abs(feetPerMinute) / 100) * 100}`),
  flight, radar, map, engine, 'engine-strip': strip, upfront,
  attitude: (pen, w, _, reading) => {
    horizon(pen, w / 2, w / 2, w * 0.5, reading, 10);
    wings(pen, w / 2, w / 2, w * 0.5);
  },
  airspeed: (pen, w, _, { knots }) => dial(pen, w, 'KT', marks(0, 800, 100, (v) => (v % 200 ? '' : String(v / 100))), swing(0, 800), knots, String(Math.round(knots))),
  // One turn of the needle is 1,000 ft.
  altitude: (pen, w, _, { feet }) =>
    dial(pen, w, 'FT', marks(0, 900, 100, (v) => (v % 200 ? '' : String(v / 100))), (v) => (v / 1000) * TAU, feet, String(Math.round(feet / 10) * 10)),
  // Thousands of feet a minute, level at nine o'clock.
  climb: (pen, w, _, { feetPerMinute }) =>
    dial(pen, w, 'CLIMB', marks(-30, 30, 10, (v) => (v % 20 ? '' : String(Math.abs(v)))), (v) => -Math.PI / 2 + (Math.max(-32, Math.min(32, v)) / 32) * Math.PI * 0.8, feetPerMinute / 1000),
  compass: (pen, w, _, { heading }) => {
    rose(pen, w / 2, w / 2, w * 0.48, heading, w * 0.15);
    jetMark(pen, w / 2, w / 2, w * 0.13, AMBER);
  },
  alpha: (pen, w, _, { alpha }) => dial(pen, w, 'AOA', marks(-10, 40, 10, String), swing(-10, 40), alpha),
  g: (pen, w, _, { g }) => dial(pen, w, 'G', marks(-4, 10, 2, String), swing(-4, 10), g),
  rpm: (pen, w, _, reading) => {
    gauge(pen, w / 2, w / 2, w * 0.46, reading.power, reading.afterburner > 0.02 ? AMBER : GREEN);
    text(pen, powerText(reading), w / 2, w * 0.5, w * 0.27, WHITE);
    text(pen, 'PWR', w / 2, w * 0.76, w * 0.14, GREEN);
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

/** Screws in the corners, and a pressed edge. */
function plate(pen: Pen, w: number, h: number): void {
  pen.fillStyle = PAINT;
  pen.fillRect(0, 0, w, h);
  pen.strokeStyle = '#14181a';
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

export function drawBoard(pen: Pen, w: number, h: number, rows: readonly string[], title?: string): void {
  plate(pen, w, h);
  pen.textBaseline = 'middle';
  if (title) text(pen, title, w / 2, h * 0.075, 20, PRINT);
  const gap = (h * (title ? 0.87 : 1)) / rows.length;
  for (const { kind, label, x, y } of fittingsOf(rows, title !== undefined)) {
    if (kind === 'b' || kind === 'p') continue;
    const columns = rows[0]!.split('|').length;
    const size = Math.min(17, gap * 0.26, (w / columns / Math.max(3, label.length)) * 1.45);
    text(pen, label, x * w, y * h - gap * 0.43, size, PRINT);
    if (kind === 'k') for (let i = -3; i <= 3; i++) {
      const [sin, cos] = [Math.sin(i * 0.7), Math.cos(i * 0.7)];
      const r = Math.min(gap * 0.3, 26);
      line(pen, PRINT, 2, x * w + r * sin, y * h - r * cos, x * w + r * 1.16 * sin, y * h - r * 1.16 * cos);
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
export function drawQuadrant(pen: Pen, w: number, h: number, levers: readonly LeverKind[]): void {
  plate(pen, w, h);
  pen.textBaseline = 'middle';
  levers.forEach((kind, i) => {
    const { name, marks } = LEVER_MARKS[kind];
    const lane = w / levers.length;
    const x = (i + 0.5) * lane;
    pen.fillStyle = '#080a0b';
    pen.fillRect(x - 5, h * (0.5 - LEVER_TRAVEL / 2) - 8, 10, h * LEVER_TRAVEL + 16);
    const size = Math.min(22, (lane / name.length) * 1.5);
    text(pen, name, x, h * 0.93, size, PRINT);
    for (const [at, mark] of marks) {
      const y = h * (0.5 + LEVER_TRAVEL / 2 - at * LEVER_TRAVEL);
      line(pen, PRINT, 2, x + 8, y, x + 8 + lane * 0.12, y);
      if (mark) text(pen, mark, x - 8, y, size * 0.8, PRINT, 'right');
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
    for (const [at, mark] of [[-0.32, 'IDLE'], [0.1, 'MIL'], [0.36, 'AFTERB']] as const) text(pen, mark, at * h, 0, w * 0.42, PRINT);
    pen.setTransform(1, 0, 0, 1, 0, 0);
    return;
  }
  pen.fillStyle = '#080a0b';
  for (const x of kind === 'two' ? [0.32, 0.655] : [0.5]) pen.fillRect(w * x - 13, h * 0.12, 26, h * 0.76);
  const side = kind === 'two' ? 0.88 : 0.8;
  for (const [y, mark] of [[0.8, 'IDLE'], [0.33, 'MIL'], [0.2, 'AB']] as const) text(pen, mark, w * side, h * y, Math.min(24, w * 0.09), PRINT);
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
