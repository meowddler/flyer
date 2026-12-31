import { MAP } from '../sim/terrain';
import { MAP_SPAN } from './map-picture';
import type { Reading, Track } from './readings';
import { RADAR_REACH, scaleFor } from './readings';
import { AMBER, CYAN, dialFace, type Draw, drawTrack, FONT, GREEN, heading3, jetMark, line, nearestOf, type Page, type Pen, RED, ring, settled, TAU, text, WHITE } from './screens';

/* Parts of pages that several jets share, each in its own colours. */
const RAD = Math.PI / 180;

export const range = (track: Track): string => (track.range < 10 ? track.range.toFixed(1) : String(Math.round(track.range)));

/** A figure in a box, with its name above it. */
export function window(pen: Pen, edge: string, x: number, y: number, w: number, h: number, value: string, color: string): void {
  pen.fillStyle = '#04100a';
  pen.fillRect(x, y, w, h);
  pen.strokeStyle = edge;
  pen.lineWidth = Math.max(1.5, h * 0.05);
  pen.strokeRect(x, y, w, h);
  text(pen, value, x + w / 2, y + h * 0.54, h * 0.74, color);
}

export interface RadarStyle {
  title: string;
  line: string;
  faint: string;
  back?: string;
  /** Set in a square, as on the F/A-18's displays. */
  square?: boolean;
  /** With a compass round it, as on the Tejas's. */
  bearings?: boolean;
}

/** All the way round, nose up. A missile on its way, or a jet that is locking on, lights up the side of the rim it comes from. */
export const radarPage = ({ title, line: LINE, faint: FAINT, back, square = false, bearings = false }: RadarStyle): Draw => (pen, w, h, { tracks, time, heading, warning }) => {
  if (back) {
    pen.fillStyle = back;
    pen.fillRect(0, 0, w, h);
  }
  const seen = tracks.filter((t) => t.onRadar);
  const jets = seen.filter((t) => t.kind === 'enemy' || t.kind === 'friend');
  const scale = seen.length ? scaleFor(jets.length ? jets : seen) : RADAR_REACH;
  const [x, y, r] = [w / 2, h * 0.5, Math.min(w * 0.4, h * 0.37) * (bearings ? 0.9 : 1)];
  const at = (bearing: number, out: number): [number, number] => [x + out * Math.sin(bearing), y - out * Math.cos(bearing)];
  // The beam, with its glow behind it.
  const beam = ((time / 2.4) % 1) * TAU;
  for (let i = 0; i < 14; i++) {
    pen.globalAlpha = 0.26 * (1 - i / 14) ** 1.5;
    pen.fillStyle = GREEN;
    pen.beginPath();
    pen.moveTo(x, y);
    pen.arc(x, y, r, beam - (i + 1) * 0.055 - Math.PI / 2, beam - i * 0.055 - Math.PI / 2 + 0.004);
    pen.fill();
  }
  pen.globalAlpha = 1;
  line(pen, GREEN, h * 0.009, x, y, ...at(beam, r));
  ring(pen, FAINT, h * 0.007, x, y, r / 2);
  ring(pen, LINE, h * 0.01, x, y, r);
  for (let i = 0; i < 12; i++) line(pen, i % 3 ? FAINT : LINE, h * 0.009, ...at((i * TAU) / 12, r * (i % 3 ? 0.93 : 0.87)), ...at((i * TAU) / 12, r));
  if (bearings) {
    // The compass turns about the picture, with its marks outside.
    for (let mark = 0; mark < 360; mark += 10) {
      const a = (mark - heading) * RAD;
      line(pen, LINE, h * 0.008, ...at(a, r), ...at(a, r * (mark % 30 ? 1.05 : 1.09)));
      if (mark % 90 === 0) text(pen, 'NESW'[mark / 90]!, ...at(a, r * 1.2), h * 0.07, mark ? GREEN : AMBER);
    }
  }
  if (square) {
    // A box round the picture, marked at its middle and quarters.
    pen.strokeStyle = LINE;
    pen.lineWidth = h * 0.008;
    pen.strokeRect(x - r * 1.12, y - r * 1.12, r * 2.24, r * 2.24);
    for (const q of [-0.5, 0, 0.5]) for (const s of [-1, 1]) {
      line(pen, LINE, h * 0.012, x + s * r * 1.12, y + q * r * 2, x + s * r * 1.04, y + q * r * 2);
      line(pen, LINE, h * 0.012, x + q * r * 2, y + s * r * 1.12, x + q * r * 2, y + s * r * 1.04);
    }
  }
  const threats = warning === 'missile' ? seen.filter((t) => t.kind === 'missile') : warning ? seen.filter((t) => t.kind === 'enemy') : [];
  const lit = warning === 'locking' ? time % 0.6 < 0.35 : time % 0.24 < 0.14;
  const alarm = warning === 'locking' ? AMBER : RED;
  for (const { bearing } of threats) {
    if (!lit) break;
    ring(pen, alarm, h * 0.05, x, y, r * 1.06, bearing - Math.PI / 2 - 0.3, bearing - Math.PI / 2 + 0.3);
    if (warning === 'missile') line(pen, alarm, h * 0.012, ...at(bearing, r * 0.12), ...at(bearing, r));
  }
  for (const track of seen) {
    const [a, b] = at(track.bearing, Math.min(1, track.range / scale) * r);
    drawTrack(pen, track, a, b, h * (track.kind === 'missile' ? 0.055 : 0.048), r / scale);
  }
  jetMark(pen, x, y, h * 0.045, WHITE);
  text(pen, title, w * 0.02, h * 0.055, h * 0.085, GREEN, 'left');
  text(pen, `${scale}NM`, w * 0.98, h * 0.055, h * 0.085, GREEN, 'right');
  if (warning && lit) {
    // Across the foot, where nothing else is lost by it.
    pen.fillStyle = alarm;
    pen.fillRect(0, h * 0.895, w, h * 0.105);
    const near = nearestOf(threats);
    const what = warning === 'missile' ? 'MISSILE' : warning === 'locking' ? 'LOCKING' : 'LOCKED ON';
    text(pen, near ? `${what} ${range(near)}` : what, w / 2, h * 0.952, h * 0.095, '#120604');
    return;
  }
  text(pen, heading3(heading), w * 0.02, h * 0.95, h * 0.085, WHITE, 'left');
  const nearest = nearestOf(jets.length ? jets : seen);
  if (nearest) text(pen, range(nearest), w * 0.98, h * 0.95, h * 0.085, nearest.kind === 'enemy' ? RED : nearest.kind === 'runway' ? CYAN : GREEN, 'right');
};

/** Three lamps behind coloured glass. Their words can be read when they are dark, as on a real one. */
export const lamps: Draw = (pen, w, h, { warning: state, time }) => {
  const blink = state === 'locking' ? time % 0.6 < 0.35 : time % 0.24 < 0.14;
  const color = state === null || !blink ? null : state === 'locking' ? AMBER : RED;
  const lamp = (x: number, wide: number, label: string): void => {
    const [left, top, across, high] = [x + h * 0.05, h * 0.08, wide - h * 0.1, h * 0.84];
    const glow = pen.createLinearGradient(0, top, 0, top + high);
    glow.addColorStop(0, color ? '#fff1d8' : '#3a2420');
    glow.addColorStop(0.3, color ?? '#241412');
    glow.addColorStop(1, color ?? '#160c0b');
    pen.fillStyle = glow;
    pen.fillRect(left, top, across, high);
    text(pen, label, x + wide / 2, h * 0.53, h * 0.5, color ? '#1a0604' : '#8a5a52');
  };
  lamp(0, w * 0.17, '!');
  lamp(w * 0.17, w * 0.66, state === 'missile' ? 'MISSILE' : 'LOCK ON');
  lamp(w * 0.83, w * 0.17, '!');
};

export const swing = (low: number, high: number) => (v: number): number => -Math.PI * 0.75 + (Math.PI * 1.5 * (Math.max(low, Math.min(high, v)) - low)) / (high - low);

/** A figure in a small window at the foot of a dial. */
function drum(pen: Pen, w: number, value: string): void {
  pen.font = `700 ${w * 0.13}px ${FONT}`;
  const wide = pen.measureText(value).width + w * 0.05;
  pen.fillStyle = '#000';
  pen.fillRect(w / 2 - wide / 2, w * 0.68, wide, w * 0.15);
  pen.strokeStyle = '#59605f';
  pen.lineWidth = w * 0.01;
  pen.strokeRect(w / 2 - wide / 2, w * 0.68, wide, w * 0.15);
  text(pen, value, w / 2, w * 0.76, w * 0.13, WHITE);
}

/** Standby dials with fine marks and a drum of figures. */
export const DIALS = {
  airspeed: (pen, w, _, { knots }) => {
    dialFace(pen, w, 'KT', 0, 800, 50, 100, swing(0, 800), knots, (v) => (v % 200 ? '' : String(v / 100)));
    drum(pen, w, String(Math.round(knots)));
  },
  altitude: (pen, w, _, { feet }) => {
    dialFace(pen, w, 'FT', 0, 950, 50, 100, (v) => (v / 1000) * TAU, feet, (v) => (v % 200 ? '' : String(v / 100)));
    drum(pen, w, String(Math.round(feet / 10) * 10));
  },
  climb: (pen, w, _, { feetPerMinute }) =>
    dialFace(pen, w, '', -30, 30, 5, 10, (v) => -Math.PI / 2 + (Math.max(-32, Math.min(32, v)) / 32) * Math.PI * 0.8, feetPerMinute / 1000, (v) => (v % 20 ? '' : String(Math.abs(v)))),
} satisfies Partial<Record<Page, Draw>>;

/** The land from above, painted once for the map page. The cockpits' moving maps are pieces of it. */
let chart: HTMLCanvasElement | null = null;
export const useChart = (picture: HTMLCanvasElement): void => { chart = picture; };

/** What is out or left, in rows: a name and how it is. */
export const statesOf = ({ gear, flaps, speedBrake }: Reading, quiet: string): [string, string, string][] => [
  ['GEAR', ...settled(gear, 'DOWN', 'UP', quiet)], ['FLAPS', ...settled(flaps, 'OUT', 'IN', quiet)], ['BRAKE', ...(speedBrake > 0 ? ['OPEN', AMBER] as const : ['SHUT', quiet] as const)],
];

/** The land about the jet with the nose up, dimmed so that what is drawn on it stands out. */
export function drawChart(pen: Pen, x: number, y: number, milesToPixels: number, { heading, east, south }: Reading, bright: number): void {
  if (!chart) return;
  const perMetre = milesToPixels / 1852;
  const scale = (MAP_SPAN / chart.width) * perMetre;
  pen.save();
  pen.translate(x, y);
  pen.rotate(-heading * RAD);
  pen.scale(scale, scale);
  pen.globalAlpha = bright;
  pen.drawImage(chart, (-(east - MAP.x) / MAP_SPAN - 0.5) * chart.width, (-(south - MAP.z) / MAP_SPAN - 0.5) * chart.width);
  pen.restore();
}

/** What the glass over a page adds: a dark edge, and light from the canopy across its top corner. Drawn on the page, so it costs nothing in the picture. */
export function glaze(pen: Pen, w: number, h: number, round: boolean): void {
  const sheen = pen.createLinearGradient(0, 0, w * 0.75, h);
  sheen.addColorStop(0, 'rgba(170, 215, 225, 0.17)');
  sheen.addColorStop(0.34, 'rgba(170, 215, 225, 0.07)');
  sheen.addColorStop(0.345, 'rgba(170, 215, 225, 0.015)');
  sheen.addColorStop(1, 'rgba(170, 215, 225, 0)');
  pen.fillStyle = sheen;
  pen.fillRect(0, 0, w, h);
  if (!round) return;
  const rim = pen.createRadialGradient(w / 2, h / 2, w * 0.4, w / 2, h / 2, w * 0.5);
  rim.addColorStop(0, 'rgba(0, 0, 0, 0)');
  rim.addColorStop(1, 'rgba(0, 0, 0, 0.75)');
  pen.fillStyle = rim;
  pen.fillRect(0, 0, w, h);
}
