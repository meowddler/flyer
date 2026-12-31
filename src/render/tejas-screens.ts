import {
  AMBER, bar, type Draw, gauge, GREEN, heading3, horizon, jetMark, line, nearestOf, type Page, type Pen, powerText, RED, rose, speedColor, text, WHITE, wings,
} from './screens';
import { lamps, radarPage, range, statesOf } from './page-parts';

/*
 * The Tejas Mk1's pages, after photographs of its cockpit and of its display unit: white words and a green rose on dark blue, a full-screen horizon with scales
 * at its sides, small square standby displays, and a control panel with dark letters on yellow-green.
 */
const LINE = '#3fd06f';
const FAINT = '#1c6a63';
const NIGHT = '#061233';
export const TEJAS_FONT = 'Bahnschrift, "DIN Alternate", Arial, sans-serif';

/** A scale that slides past a pointer, for speed and height. */
function tape(pen: Pen, x: number, w: number, h: number, value: number, step: number, names: (v: number) => string, right: boolean): void {
  const [top, foot, middle] = [h * 0.15, h * 0.85, h * 0.5];
  const space = h * 0.14;
  pen.save();
  pen.beginPath();
  pen.rect(x, top, w, foot - top);
  pen.clip();
  pen.fillStyle = 'rgba(4, 12, 34, 0.55)';
  pen.fillRect(x, top, w, foot - top);
  const inner = right ? x : x + w;
  for (let mark = Math.ceil(value / step - 3) * step; mark <= value + 3 * step; mark += step) {
    if (mark < 0) continue;
    const y = middle - ((mark - value) / step) * space;
    line(pen, WHITE, h * 0.008, inner, y, inner + (right ? 1 : -1) * w * 0.16, y);
    text(pen, names(mark), right ? x + w * 0.94 : x + w * 0.76, y, h * 0.062, '#c9d6e6', 'right');
  }
  pen.restore();
}

const boxed = (pen: Pen, x: number, y: number, w: number, h: number, value: string, color: string): void => {
  pen.fillStyle = '#02060f';
  pen.fillRect(x, y, w, h);
  pen.strokeStyle = WHITE;
  pen.lineWidth = h * 0.06;
  pen.strokeRect(x, y, w, h);
  text(pen, value, x + w / 2, y + h * 0.55, h * 0.86, color);
};

const flight: Draw = (pen, w, h, reading) => {
  horizon(pen, w / 2, h / 2, h * 0.4, reading, 10, '#2a78c8', '#7a4f28');
  wings(pen, w / 2, h / 2, h * 0.4);
  tape(pen, 0, w * 0.24, h, reading.knots, 50, String, false);
  tape(pen, w * 0.74, w * 0.26, h, reading.feet, 500, (v) => String(v), true);
  boxed(pen, w * 0.005, h * 0.43, w * 0.235, h * 0.14, String(Math.round(reading.knots)), speedColor(reading));
  boxed(pen, w * 0.725, h * 0.43, w * 0.27, h * 0.14, String(Math.round(reading.feet / 10) * 10), WHITE);
  pen.fillStyle = 'rgba(4, 12, 34, 0.85)';
  pen.fillRect(0, 0, w, h * 0.15);
  pen.fillRect(0, h * 0.85, w, h * 0.15);
  // Heading on a sliding scale.
  for (let mark = Math.ceil((reading.heading - 28) / 10) * 10; mark <= reading.heading + 28; mark += 10) {
    const x = w / 2 + (mark - reading.heading) * w * 0.0125;
    line(pen, WHITE, h * 0.008, x, h * 0.15, x, h * (mark % 30 ? 0.125 : 0.11));
  }
  text(pen, heading3(reading.heading), w / 2, h * 0.062, h * 0.115, GREEN);
  text(pen, `M ${reading.mach.toFixed(2)}`, w * 0.03, h * 0.935, h * 0.1, GREEN, 'left');
  text(pen, `${reading.g.toFixed(1)} G`, w * 0.97, h * 0.935, h * 0.1, reading.g > reading.maxG - 0.7 ? AMBER : GREEN, 'right');
};

/** The jet from above, right half, nose up: a cranked delta. */
const SHAPE: readonly (readonly [number, number])[] = [[0, -1], [0.06, -0.78], [0.1, -0.42], [0.2, -0.3], [0.3, -0.02], [0.72, 0.52], [0.72, 0.62], [0.16, 0.66], [0.12, 0.86], [0, 0.88]];

/** Aircraft systems: the engine on the left, on the right the jet with what is out lit up on it, and what is left to shoot. */
const systems: Draw = (pen, w, h, reading) => {
  pen.fillStyle = NIGHT;
  pen.fillRect(0, 0, w, h);
  const { power, throttle, afterburner, gear, flaps, speedBrake, stores } = reading;
  const hot = afterburner > 0.02;
  text(pen, 'ENG', w * 0.03, h * 0.065, h * 0.08, WHITE, 'left');
  text(pen, 'SYS', w * 0.97, h * 0.065, h * 0.08, WHITE, 'right');
  const [x, y, r] = [w * 0.25, h * 0.31, h * 0.2];
  gauge(pen, x, y, r, power, hot ? AMBER : LINE);
  text(pen, powerText(reading), x, y + r * 0.02, h * 0.13, hot ? AMBER : WHITE);
  text(pen, 'RPM %', x, y + r * 0.78, h * 0.062, LINE);
  for (const [i, name, share, color] of [[0, 'THR', throttle, throttle > 0.9 ? AMBER : LINE], [1, 'AB', afterburner, AMBER]] as const) {
    text(pen, name, w * 0.03, h * (0.57 + i * 0.08), h * 0.066, WHITE, 'left');
    bar(pen, w * 0.18, h * (0.55 + i * 0.08), w * 0.27, h * 0.045, share, color);
  }
  const [a, b, size] = [w * 0.74, h * 0.37, h * 0.29];
  pen.strokeStyle = LINE;
  pen.fillStyle = '#0b2450';
  pen.lineWidth = h * 0.009;
  pen.beginPath();
  for (const [i, k] of SHAPE) pen.lineTo(a + i * size, b + k * size);
  for (const [i, k] of [...SHAPE].reverse()) pen.lineTo(a - i * size, b + k * size);
  pen.closePath();
  pen.fill();
  pen.stroke();
  const wheel = gear >= 1 ? GREEN : gear > 0 ? AMBER : '#274468';
  for (const [i, k] of [[0, -0.5], [-0.17, 0.2], [0.17, 0.2]] as const) {
    pen.fillStyle = wheel;
    pen.beginPath();
    pen.arc(a + i * size, b + k * size, h * 0.02, 0, 7);
    pen.fill();
  }
  for (const side of [-1, 1]) {
    line(pen, flaps > 0 ? GREEN : '#274468', h * 0.022, a + side * size * 0.24, b + size * 0.59, a + side * size * 0.64, b + size * 0.57);
    line(pen, speedBrake > 0 ? AMBER : '#274468', h * 0.024, a + side * size * 0.07, b + size * 0.5, a + side * size * 0.07, b + size * 0.72);
  }
  line(pen, FAINT, h * 0.008, 0, h * 0.7, w, h * 0.7);
  statesOf(reading, '#9fb3cc').forEach(([name, state, color], i) => {
    text(pen, name, w * 0.03, h * (0.765 + i * 0.09), h * 0.078, WHITE, 'left');
    text(pen, state, w * 0.52, h * (0.765 + i * 0.09), h * 0.082, color, 'right');
  });
  if (stores) for (const [i, name, left] of [[0, 'MSL', stores.missiles], [1, 'GUN', stores.rounds], [2, 'FLR', stores.flares]] as const) {
    text(pen, name, w * 0.6, h * (0.765 + i * 0.09), h * 0.078, WHITE, 'left');
    text(pen, String(left), w * 0.97, h * (0.765 + i * 0.09), h * 0.082, left ? GREEN : RED, 'right');
  }
};

/** Dark letters on a yellow-green window, as on the real control panel. */
const upfront: Draw = (pen, w, h, { knots, feet, heading, mach, time, stalled }) => {
  const light = pen.createLinearGradient(0, 0, 0, h);
  light.addColorStop(0, '#d3da3c');
  light.addColorStop(1, '#a9b41f');
  pen.fillStyle = light;
  pen.fillRect(0, 0, w, h);
  const ink = '#1c2405';
  const clock = `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;
  [['SPD', String(Math.round(knots))], ['ALT', String(Math.round(feet / 10) * 10)], ['HDG', heading3(heading)], ['M', mach.toFixed(2)], ['TIME', clock]].forEach(([name, value], i) => {
    const y = h * (0.12 + i * 0.19);
    text(pen, name!, w * 0.05, y, h * 0.13, ink, 'left');
    text(pen, value!, w * 0.95, y, h * 0.18, i === 0 && stalled ? '#8f1408' : ink, 'right');
  });
};

/** Standby attitude with speed and height under it. */
const attitude: Draw = (pen, w, h, reading) => {
  horizon(pen, w / 2, h * 0.4, h * 0.4, reading, 10, '#3189d6', '#a2552a');
  wings(pen, w / 2, h * 0.4, h * 0.4);
  pen.fillStyle = '#04070c';
  pen.fillRect(0, h * 0.76, w, h * 0.24);
  text(pen, String(Math.round(reading.knots)), w * 0.04, h * 0.885, h * 0.19, speedColor(reading), 'left');
  text(pen, String(Math.round(reading.feet / 10) * 10), w * 0.96, h * 0.885, h * 0.19, GREEN, 'right');
};

/** Standby compass, with a needle and the miles to the nearest runway. */
const compass: Draw = (pen, w, h, { heading, tracks }) => {
  rose(pen, w / 2, h * 0.47, w * 0.42, heading, w * 0.14);
  const home = nearestOf(tracks.filter((t) => t.kind === 'runway'));
  if (home) {
    const [sin, cos] = [Math.sin(home.bearing), Math.cos(home.bearing)];
    line(pen, AMBER, w * 0.025, w / 2 + w * 0.14 * sin, h * 0.47 - w * 0.14 * cos, w / 2 + w * 0.27 * sin, h * 0.47 - w * 0.27 * cos);
    text(pen, `RWY ${range(home)}`, w * 0.96, h * 0.93, h * 0.13, AMBER, 'right');
  }
  jetMark(pen, w / 2, h * 0.47, w * 0.09, WHITE);
};

export const TEJAS_PAGES: Partial<Record<Page, Draw>> = {
  flight, engine: systems, upfront, attitude, compass, warning: lamps,
  radar: radarPage({ title: 'RDR', line: LINE, faint: FAINT, back: NIGHT, bearings: true }),
};
