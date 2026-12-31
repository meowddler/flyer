import {
  AMBER, COLORS, type Draw, drawTrack, GREEN, heading3, horizon, jetMark, line, nearestOf, type Page, powerText, RED, ring, speedColor, text, WHITE, wings,
} from './screens';
import { drawChart, lamps, radarPage, range, statesOf } from './page-parts';
import { RADAR_REACH, scaleFor, type Track } from './readings';

/*
 * The Rafale's pages, after photographs taken from its seat: one large picture of the situation in the middle, with the land, a compass arc ahead of the jet and
 * everything the radar sees; a colour screen on each side of it, drawn in fine white, green and amber on black.
 */
const LINE = '#57d98a';
const FAINT = '#2b5a4c';
const BLUE = '#1d3f8f';
const RAD = Math.PI / 180;

const radar = radarPage({ title: 'RADAR', line: LINE, faint: FAINT });

/** The land with the jet low in the picture, so that most of it lies ahead. */
const situation: Draw = (pen, w, h, reading) => {
  const { heading, tracks, warning, time } = reading;
  const jets = tracks.filter((t) => t.kind === 'enemy' || t.kind === 'friend');
  const scale = tracks.length ? scaleFor(jets.length ? jets : tracks) : RADAR_REACH;
  const [x, y, r] = [w / 2, h * 0.64, h * 0.47];
  const [top, foot] = [h * 0.085, h * 0.9];
  pen.save();
  pen.beginPath();
  pen.rect(0, top, w, foot - top);
  pen.clip();
  drawChart(pen, x, y, r / scale, reading, 0.78);
  for (const share of [0.5, 1]) ring(pen, 'rgba(225, 240, 245, 0.55)', h * 0.006, x, y, r * share);
  // The compass, on the far ring.
  for (let mark = 0; mark < 360; mark += 10) {
    const a = (mark - heading) * RAD;
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    if (cos < 0.2) continue;
    line(pen, WHITE, h * 0.007, x + r * sin, y - r * cos, x + r * (mark % 30 ? 0.97 : 0.94) * sin, y - r * (mark % 30 ? 0.97 : 0.94) * cos);
    if (mark % 30 === 0) text(pen, String(mark / 10).padStart(2, '0'), x + r * 0.87 * sin, y - r * 0.87 * cos, h * 0.05, WHITE);
  }
  // The way ahead.
  line(pen, 'rgba(255, 255, 255, 0.5)', h * 0.005, x, y, x, y - r);
  const lit = warning === 'locking' ? time % 0.6 < 0.35 : time % 0.24 < 0.14;
  const alarm = warning === 'locking' ? AMBER : RED;
  const threat = (t: Track): boolean => (warning === 'missile' ? t.kind === 'missile' : warning !== null && t.kind === 'enemy');
  const size = h * 0.042;
  for (const track of tracks) {
    // What lies outside waits at the edge.
    let [a, b] = [Math.sin(track.bearing), -Math.cos(track.bearing)].map((v) => (v * track.range * r) / scale) as [number, number];
    const over = Math.max(1, Math.abs(a) / (w / 2 - size), b > 0 ? b / (foot - y - size) : -b / (y - top - size));
    [a, b] = [a / over, b / over];
    if (threat(track) && lit) line(pen, alarm, h * 0.01, x, y, x + a, y + b);
    if (track.kind === 'enemy' || track.kind === 'friend') {
      // A line shows which way it flies.
      line(pen, COLORS[track.kind], h * 0.009, x + a, y + b, x + a + size * 2.1 * Math.sin(track.heading), y + b - size * 2.1 * Math.cos(track.heading));
    }
    drawTrack(pen, track, x + a, y + b, size, r / scale);
  }
  jetMark(pen, x, y, h * 0.045, '#ffffff');
  pen.restore();
  // Blue strips above and below, as on the real one.
  pen.fillStyle = BLUE;
  pen.fillRect(0, 0, w, top);
  pen.fillRect(0, foot, w, h - foot);
  text(pen, 'MAP', w * 0.02, top * 0.54, h * 0.06, WHITE, 'left');
  text(pen, heading3(heading), x, top * 0.54, h * 0.072, WHITE);
  text(pen, `${scale} NM`, w * 0.98, top * 0.54, h * 0.06, WHITE, 'right');
  const nearest = nearestOf(jets.length ? jets : tracks.filter((t) => t.kind === 'runway'));
  if (warning && lit) {
    pen.fillStyle = alarm;
    pen.fillRect(0, foot, w, h - foot);
    const near = nearestOf(tracks.filter(threat));
    text(pen, `${warning === 'missile' ? 'MISSILE' : warning === 'locking' ? 'LOCKING' : 'LOCKED ON'}${near ? ` ${range(near)}` : ''}`, x, h * 0.952, h * 0.075, '#120604');
  } else if (nearest) {
    const bearing = (heading + nearest.bearing / RAD + 360) % 360;
    text(pen, `${nearest.kind === 'enemy' ? 'ENEMY' : nearest.kind === 'runway' ? 'RUNWAY' : 'FRIEND'}  ${heading3(bearing)}°  ${range(nearest)}`, x, h * 0.952, h * 0.064, WHITE);
  }
};

/** Both engines as tall rings that fill, what is out below them, and what is left to shoot. */
const engine: Draw = (pen, w, h, reading) => {
  const { power, throttle, afterburner, stores } = reading;
  const hot = afterburner > 0.02;
  for (const side of [0.24, 0.76]) {
    const [x, y, r] = [w * side, h * 0.255, h * 0.2];
    ring(pen, FAINT, h * 0.012, x, y, r, 0.75 * Math.PI, 2.25 * Math.PI);
    ring(pen, hot ? AMBER : LINE, h * 0.038, x, y, r * 0.93, 0.75 * Math.PI, Math.PI * (0.75 + 1.5 * Math.max(0.001, Math.min(1, power))));
    text(pen, powerText(reading), x, y, h * 0.135, hot ? AMBER : WHITE);
    text(pen, 'N %', x, y + r * 0.78, h * 0.065, LINE);
  }
  // The throttle stands between them.
  const [low, high] = [h * 0.42, h * 0.07];
  line(pen, FAINT, h * 0.03, w / 2, low, w / 2, high);
  line(pen, throttle > 0.9 ? AMBER : GREEN, h * 0.03, w / 2, low, w / 2, low - (low - high) * Math.max(0.01, throttle));
  line(pen, FAINT, h * 0.008, 0, h * 0.53, w, h * 0.53);
  const rows = statesOf(reading, LINE);
  rows.forEach(([name, state, color], i) => {
    text(pen, name, w * 0.02, h * (0.61 + i * 0.135), h * 0.082, WHITE, 'left');
    text(pen, state, w * (stores ? 0.55 : 0.98), h * (0.61 + i * 0.135), h * 0.09, color, 'right');
  });
  if (!stores) return;
  for (const [i, name, left] of [[0, 'MSL', stores.missiles], [1, 'GUN', stores.rounds], [2, 'FLR', stores.flares]] as const) {
    text(pen, name, w * 0.61, h * (0.61 + i * 0.135), h * 0.075, WHITE, 'left');
    text(pen, String(left), w * 0.99, h * (0.61 + i * 0.135), h * 0.09, left ? '#7fc8ff' : RED, 'right');
  }
};

/** Speed, heading and height in one line over a wide horizon. */
const flight: Draw = (pen, w, h, reading) => {
  const [x, y] = [w / 2, h * 0.52];
  pen.save();
  pen.beginPath();
  pen.rect(w * 0.04, h * 0.19, w * 0.92, h * 0.64);
  pen.clip();
  horizon(pen, x, y, h * 0.42, reading, 10, '#3aa0b8', '#8a7a34');
  pen.restore();
  wings(pen, x, y, h * 0.42);
  text(pen, String(Math.round(reading.knots)), w * 0.02, h * 0.095, h * 0.13, speedColor(reading), 'left');
  text(pen, heading3(reading.heading), w * 0.46, h * 0.095, h * 0.095, LINE);
  text(pen, String(Math.round(reading.feet / 10) * 10), w * 0.98, h * 0.095, h * 0.13, WHITE, 'right');
  text(pen, `M ${reading.mach.toFixed(2)}`, w * 0.02, h * 0.92, h * 0.1, LINE, 'left');
  text(pen, `${reading.g.toFixed(1)} G`, w * 0.98, h * 0.92, h * 0.1, reading.g > reading.maxG - 0.7 ? AMBER : LINE, 'right');
};

export const RAFALE_PAGES: Partial<Record<Page, Draw>> = {
  flight, engine, warning: lamps, radar: (pen, w, h, reading) => (reading.picture === 'radar' ? radar : situation)(pen, w, h, reading),
};
