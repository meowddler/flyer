import {
  AMBER, bar, COLORS, type Draw, drawTrack, GREEN, heading3, horizon, jetMark, line, nearestOf, type Page, powerText, RED, ring, rose, speedColor, text, WHITE, wings,
} from './screens';
import { DIALS, drawChart, lamps, radarPage, range, statesOf, window } from './page-parts';
import { RADAR_REACH, scaleFor } from './readings';

/*
 * The F/A-18E's pages, after Navy photographs: green on black, a round attitude ball with its readings in boxes above, the map in the middle, the engine
 * display with its segments at the lower left, and a touch panel with a keypad under the head-up display. The keypad is for show.
 */
const LINE = '#35c266';
const FAINT = '#1a5c34';

const flight: Draw = (pen, w, h, reading) => {
  const [x, y, r] = [w / 2, h * 0.515, h * 0.315];
  pen.save();
  pen.beginPath();
  pen.arc(x, y, r, 0, 7);
  pen.clip();
  horizon(pen, x, y, r, reading, 10, '#2f86bf', '#80532b');
  pen.restore();
  ring(pen, LINE, h * 0.01, x, y, r);
  for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    // Bank marks round the foot of the ball.
    const [sin, cos] = [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)];
    line(pen, WHITE, h * 0.008, x + r * 1.03 * sin, y + r * 1.03 * cos, x + r * (a % 30 ? 1.08 : 1.13) * sin, y + r * (a % 30 ? 1.08 : 1.13) * cos);
  }
  const roll = (reading.roll * Math.PI) / 180;
  line(pen, AMBER, h * 0.022, x + r * 0.82 * Math.sin(roll), y + r * 0.82 * Math.cos(roll), x + r * 0.98 * Math.sin(roll), y + r * 0.98 * Math.cos(roll));
  wings(pen, x, y, r);
  window(pen, LINE, w * 0.01, h * 0.015, w * 0.27, h * 0.135, String(Math.round(reading.knots)), speedColor(reading));
  window(pen, LINE, w * 0.7, h * 0.015, w * 0.29, h * 0.135, String(Math.round(reading.feet / 10) * 10), WHITE);
  text(pen, heading3(reading.heading), x, h * 0.085, h * 0.115, GREEN);
  text(pen, `M${reading.mach.toFixed(2)}`, w * 0.02, h * 0.93, h * 0.1, GREEN, 'left');
  text(pen, `α${reading.alpha.toFixed(0)}`, w * 0.03, h * 0.81, h * 0.09, reading.stalled ? RED : GREEN, 'left');
  text(pen, `${reading.g.toFixed(1)}G`, w * 0.98, h * 0.93, h * 0.1, reading.g > reading.maxG - 0.7 ? AMBER : GREEN, 'right');
};

/** The land under a green compass, with the runways and the enemy on it. */
const map: Draw = (pen, w, h, reading) => {
  const { heading, tracks } = reading;
  const [x, y, r] = [w / 2, h * 0.54, h * 0.41];
  const scale = tracks.length ? scaleFor(tracks) : RADAR_REACH;
  drawChart(pen, x, y, r / scale, reading, 0.62);
  ring(pen, 'rgba(4, 20, 10, 0.6)', h * 0.1, x, y, r * 0.88);
  ring(pen, LINE, h * 0.009, x, y, r);
  rose(pen, x, y, r, heading, h * 0.085);
  for (const track of tracks) {
    // Beyond the edge it waits on the rim, to show which way to go.
    const out = Math.min(1, track.range / scale) * r;
    drawTrack(pen, track, x + out * Math.sin(track.bearing), y - out * Math.cos(track.bearing), h * 0.045, r / scale);
  }
  jetMark(pen, x, y, h * 0.06, WHITE);
  pen.fillStyle = 'rgba(3, 12, 7, 0.75)';
  pen.fillRect(0, 0, w, h * 0.115);
  text(pen, heading3(heading), x, h * 0.06, h * 0.1, WHITE);
  text(pen, `${scale}NM`, w * 0.02, h * 0.06, h * 0.08, GREEN, 'left');
  const nearest = nearestOf(tracks);
  if (nearest) text(pen, range(nearest), w * 0.98, h * 0.06, h * 0.085, COLORS[nearest.kind], 'right');
};

/** Both engines in segments, and what is out. */
const strip: Draw = (pen, w, h, reading) => {
  const hot = reading.afterburner > 0.02;
  text(pen, 'RPM', w * 0.03, h * 0.15, h * 0.16, LINE, 'left');
  text(pen, powerText(reading), w * 0.42, h * 0.17, h * 0.25, hot ? AMBER : WHITE, 'right');
  for (const row of [0, 1]) {
    for (let i = 0; i < 12; i++) bar(pen, w * (0.47 + i * 0.0425), h * (0.06 + row * 0.12), w * 0.034, h * 0.095, reading.power * 12 > i ? 1 : 0, i > 9 ? AMBER : GREEN);
  }
  line(pen, FAINT, h * 0.012, 0, h * 0.33, w, h * 0.33);
  statesOf(reading, LINE).forEach(([name, state, color], i) => {
    text(pen, name, w * 0.03, h * (0.45 + i * 0.21), h * 0.17, LINE, 'left');
    text(pen, state, w * (reading.stores ? 0.56 : 0.97), h * (0.45 + i * 0.21), h * 0.19, color, 'right');
  });
  if (!reading.stores) return;
  line(pen, FAINT, h * 0.012, w * 0.6, h * 0.35, w * 0.6, h * 0.98);
  const { rounds, missiles, flares } = reading.stores;
  for (const [i, name, left] of [[0, 'MSL', missiles], [1, 'GUN', rounds], [2, 'FLR', flares]] as const) {
    text(pen, name, w * 0.63, h * (0.45 + i * 0.21), h * 0.15, LINE, 'left');
    text(pen, String(left), w * 0.98, h * (0.45 + i * 0.21), h * 0.19, left ? WHITE : RED, 'right');
  }
};

/** The touch panel: a keypad on the left, and on the right the four readings a pilot asks for most. */
const upfront: Draw = (pen, w, h, { knots, feet, heading, mach, stalled }) => {
  const edge = w * 0.4;
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'ENT'].forEach((key, i) => {
    const [x, y] = [(i % 3) * (edge / 3), Math.floor(i / 3) * h * 0.25];
    pen.strokeStyle = LINE;
    pen.lineWidth = h * 0.012;
    pen.strokeRect(x + w * 0.008, y + h * 0.02, edge / 3 - w * 0.016, h * 0.21);
    text(pen, key, x + edge / 6, y + h * 0.13, h * (key.length > 1 ? 0.075 : 0.125), GREEN);
  });
  ([['SPD', String(Math.round(knots)), stalled ? RED : WHITE], ['ALT', String(Math.round(feet / 10) * 10), WHITE], ['HDG', heading3(heading), WHITE], ['M', mach.toFixed(2), WHITE]] as const)
    .forEach(([name, value, color], i) => {
      const y = i * h * 0.25;
      pen.strokeStyle = LINE;
      pen.strokeRect(edge + w * 0.012, y + h * 0.02, w - edge - w * 0.02, h * 0.21);
      text(pen, name, edge + w * 0.03, y + h * 0.13, h * 0.095, GREEN, 'left');
      text(pen, value, w * 0.975, y + h * 0.13, h * 0.18, color, 'right');
    });
};

export const HORNET_PAGES: Partial<Record<Page, Draw>> = {
  ...DIALS, flight, map, upfront, 'engine-strip': strip, warning: lamps,
  radar: radarPage({ title: 'RDR', line: LINE, faint: FAINT, square: true }),
};
