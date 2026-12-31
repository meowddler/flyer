import {
  AMBER, bar, dialFace, type Draw, GREEN, heading3, horizon, jetMark, line, nearestOf, type Page, powerText, RED, ring, rose, settled, speedColor, TAU, text, WHITE, wings,
} from './screens';
import { DIALS, lamps, radarPage, swing, window } from './page-parts';

/*
 * The Su-30MKI's pages, after photographs of its front cockpit: thin green drawing on black, and a round horizon with flat sides.
 * What they say is the same as in the other jets, and as large: a screen is about 150 pixels wide in flight.
 */
const LINE = '#2fae5c';
const FAINT = '#17603a';
const SKY = '#38a9b4';
const EARTH = '#8a5527';
const RAD = Math.PI / 180;

const flight: Draw = (pen, w, h, reading) => {
  const [x, y, r] = [w / 2, h * 0.47, h * 0.3];
  // The horizon is a disc with its sides cut off.
  pen.save();
  pen.beginPath();
  pen.arc(x, y, r, 0, TAU);
  pen.clip();
  pen.beginPath();
  pen.rect(x - r * 0.82, y - r, r * 1.64, r * 2);
  pen.clip();
  horizon(pen, x, y, r, reading, 10, SKY, EARTH);
  pen.restore();
  wings(pen, x, y, r);
  // Bank: marks on the disc's edge, and a pointer that stays with the sky.
  for (const a of [-60, -30, 0, 30, 60]) {
    const [sin, cos] = [Math.sin(a * RAD), Math.cos(a * RAD)];
    line(pen, WHITE, h * 0.008, x + r * 1.03 * sin, y - r * 1.03 * cos, x + r * 1.13 * sin, y - r * 1.13 * cos);
  }
  pen.save();
  pen.translate(x, y);
  pen.rotate(-reading.roll * RAD);
  pen.fillStyle = AMBER;
  pen.beginPath();
  for (const [a, b] of [[0, -0.98], [-0.09, -0.82], [0.09, -0.82]] as const) pen.lineTo(a * r, b * r);
  pen.fill();
  pen.restore();
  window(pen, LINE, w * 0.36, h * 0.015, w * 0.28, h * 0.115, heading3(reading.heading), WHITE);
  window(pen, LINE, w * 0.01, h * 0.4, w * 0.245, h * 0.14, String(Math.round(reading.knots)), speedColor(reading));
  window(pen, LINE, w * 0.715, h * 0.4, w * 0.275, h * 0.14, String(Math.round(reading.feet / 10) * 10), WHITE);
  text(pen, 'KT', w * 0.02, h * 0.345, h * 0.075, GREEN, 'left');
  text(pen, 'FT', w * 0.98, h * 0.345, h * 0.075, GREEN, 'right');
  line(pen, FAINT, h * 0.008, 0, h * 0.835, w, h * 0.835);
  text(pen, `M${reading.mach.toFixed(2)}`, w * 0.02, h * 0.92, h * 0.105, GREEN, 'left');
  text(pen, `α${reading.alpha.toFixed(0)}`, w * 0.53, h * 0.92, h * 0.105, reading.stalled ? RED : GREEN);
  text(pen, `${reading.g.toFixed(1)}G`, w * 0.98, h * 0.92, h * 0.105, reading.g > reading.maxG - 0.7 ? AMBER : GREEN, 'right');
};

/** Both engines, and below them what is out. */
const engine: Draw = (pen, w, h, reading) => {
  const { power, throttle, afterburner, gear, flaps, speedBrake } = reading;
  const hot = afterburner > 0.02;
  const [from, sweep] = [Math.PI * 0.75, Math.PI * 1.5];
  for (const [side, name] of [[0.27, 'L'], [0.73, 'R']] as const) {
    const [x, y, r] = [w * side, h * 0.245, h * 0.185];
    ring(pen, FAINT, h * 0.012, x, y, r, from, from + sweep);
    for (let i = 0; i <= 10; i += 2) {
      const a = from + (sweep * i) / 10;
      line(pen, i > 8 ? RED : LINE, h * 0.011, x + r * Math.cos(a), y + r * Math.sin(a), x + r * 0.84 * Math.cos(a), y + r * 0.84 * Math.sin(a));
    }
    ring(pen, hot ? AMBER : GREEN, h * 0.028, x, y, r * 1.08, from, from + sweep * Math.max(0.001, Math.min(1, power)));
    text(pen, powerText(reading), x, y, h * 0.125, hot ? AMBER : WHITE);
    text(pen, name, x, y + r * 0.84, h * 0.08, GREEN);
  }
  for (const [y, name, share, color] of [[0.5, 'THR', throttle, throttle > 0.9 ? AMBER : GREEN], [0.585, 'AB', afterburner, AMBER]] as const) {
    text(pen, name, w * 0.02, h * y, h * 0.075, GREEN, 'left');
    bar(pen, w * 0.2, h * (y - 0.025), w * 0.78, h * 0.05, share, color);
  }
  line(pen, FAINT, h * 0.008, 0, h * 0.65, w, h * 0.65);
  const rows: [string, [string, string]][] = [
    ['GEAR', settled(gear, 'DOWN', 'UP')], ['FLAPS', settled(flaps, 'OUT', 'IN')], ['BRAKE', speedBrake > 0 ? ['OPEN', AMBER] : ['SHUT', LINE]],
  ];
  rows.forEach(([name, [state, color]], i) => {
    const row = h * (0.72 + i * 0.108);
    text(pen, name, w * 0.02, row, h * 0.095, WHITE, 'left');
    text(pen, state, w * 0.98, row, h * 0.095, color, 'right');
  });
};

/** The two lines in the window of the keypad unit. */
const upfront: Draw = (pen, w, h, { knots, feet, heading, mach, stalled }) => {
  const cells: [string, string, string][] = [
    ['SPD', String(Math.round(knots)), stalled ? RED : GREEN], ['ALT', String(Math.round(feet / 10) * 10), GREEN], ['HDG', heading3(heading), GREEN], ['M', mach.toFixed(2), GREEN],
  ];
  cells.forEach(([name, value, color], i) => {
    const [x, y] = [(i % 2) * w * 0.5, h * (i < 2 ? 0.28 : 0.75)];
    text(pen, name, x + w * 0.02, y, h * 0.27, LINE, 'left');
    text(pen, value, x + w * 0.47, y, h * 0.42, color, 'right');
  });
};

/** Both scales of the real one: angle of attack on the left with the needle, G in the window. */
const alpha: Draw = (pen, w, _, { alpha: angle, g, maxG }) => {
  const turn = (v: number): number => -Math.PI * 0.8 + (Math.PI * 1.35 * (Math.max(-10, Math.min(40, v)) + 10)) / 50;
  dialFace(pen, w, 'α', -10, 40, 5, 10, turn, angle, String);
  text(pen, `${g.toFixed(1)}G`, w * 0.6, w * 0.76, w * 0.13, g > maxG - 0.7 ? AMBER : WHITE);
};

export const SUKHOI_PAGES: Partial<Record<Page, Draw>> = {
  flight, engine, upfront, alpha, warning: lamps,
  radar: radarPage({ title: 'RADAR', line: LINE, faint: FAINT }),
  ...DIALS,
  g: (pen, w, _, { g }) => dialFace(pen, w, 'G', -4, 10, 1, 2, swing(-4, 10), g, String),
  rpm: (pen, w, _, reading) => {
    dialFace(pen, w, '%', 0, 100, 10, 20, swing(0, 100), reading.power * 100, String);
    text(pen, powerText(reading), w / 2, w * 0.78, w * 0.15, reading.afterburner > 0.02 ? AMBER : WHITE);
  },
  compass: (pen, w, _, { heading, tracks }) => {
    rose(pen, w / 2, w / 2, w * 0.47, heading, w * 0.14);
    for (let a = 0; a < 360; a += 10) {
      if (a % 30 === 0) continue;
      const [sin, cos] = [Math.sin((a - heading) * RAD), Math.cos((a - heading) * RAD)];
      line(pen, WHITE, w * 0.008, w / 2 + w * 0.47 * sin, w / 2 - w * 0.47 * cos, w / 2 + w * 0.44 * sin, w / 2 - w * 0.44 * cos);
    }
    // The thin needle of the real one shows the way to the runway.
    const home = nearestOf(tracks.filter((t) => t.kind === 'runway'));
    if (home) {
      const [sin, cos] = [Math.sin(home.bearing), Math.cos(home.bearing)];
      line(pen, AMBER, w * 0.02, w / 2 + w * 0.17 * sin, w / 2 - w * 0.17 * cos, w / 2 + w * 0.3 * sin, w / 2 - w * 0.3 * cos);
    }
    jetMark(pen, w / 2, w / 2, w * 0.1, WHITE);
  },
};
