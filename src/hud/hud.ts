import { type PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { Warning } from '../sim/combat';
import type { FlightState } from '../sim/flight';
import type { Point } from '../sim/aircraft';
import { HUD_STYLES, type HudStyle } from './hud-styles';
import { below, type GlassLayout, inside, layOut, meetsReadings, type Outline, outlineOf, type Spot } from './glass';

const GREEN = '#8dffa8';
const AMBER = '#ffc861';
const RED = '#ff6257';
const SHADE = 'rgba(4, 18, 12, 0.45)';
const FONT = 'ui-monospace, "Cascadia Mono", Consolas, monospace';
/** Even strokes and square curves, as on a real head-up display. */
const FINE_FONT = 'Bahnschrift, "DIN Alternate", "Roboto Mono", ui-monospace, monospace';
const GLOW = 'rgba(70, 255, 150, 0.2)';
const FINE_SHADE = 'rgba(2, 22, 14, 0.62)';

export const KNOTS = 1.943844;
export const FEET = 3.28084;
const DEG = 180 / Math.PI;

export interface HudFrame {
  flight: FlightState;
  /** Interpolated for this frame. */
  orientation: Quaternion;
  camera: PerspectiveCamera;
  throttle: number;
  afterburnerThreshold: number;
  relaxedAlphaDeg: number;
  maxG: number;
  mouse: { x: number; y: number; held: boolean } | null;
  /** False when the camera stands apart from the jet, where the path marker means nothing. */
  withJet: boolean;
  /** The view from the pilot's seat, and the glass there that the full display is drawn on. */
  seated: boolean;
  glass: readonly Point[] | null;
  /** How the display on this jet's glass looks. */
  style?: HudStyle;
  /** The game is stopped, so nothing blinks. */
  paused: boolean;
  steerKey: string;
  /** The point being tracked. */
  target: { name: string; position: Vector3; distance: number } | null;
  cameraName: string;
  /** The gun, and the jet to use it on while there is one. */
  gun: {
    ammo: number;
    /** Seconds since the gun last fired, and since a round last hit. */
    sinceShot: number;
    sinceHit: number;
    /** The player's own jet: seconds since a round hit it, and points left of 100. */
    sinceHurt: number;
    health: number;
    /** The enemy is behind, close and pointing this way. */
    chased: boolean;
    /** What its missiles are doing, and how far off the nearest one in the air is, m. */
    warning: Warning;
    incoming: number;
    /** Which side that one comes from, rad: 0 ahead, a quarter turn to the right, half a turn behind. */
    from: number;
    kills: number;
    /** Just shot down. */
    down: boolean;
    enemy: { name: string; position: Vector3; distance: number; health: number } | null;
    /** While in reach: where to put the nose, and where the nose is at that distance. */
    aim: { circle: Vector3; nose: Vector3 } | null;
    /** Homing missiles left, whether one is locked on, where the square that looks for the enemy is, and seconds since the key was pressed in vain. */
    missiles: { left: number; locked: boolean; square: Vector3 | null; key: string; sinceRefused: number };
    /** Bursts left, and seconds since the last one and since one was asked for in vain. */
    flares: { left: number; key: string; sinceBurst: number; sinceRefused: number };
  } | null;
  /** Height of the aircraft origin when standing on its wheels, m. */
  parkedHeight: number;
  /** Height of the land below, m, and seconds until the jet flies into any land ahead. */
  land?: number;
  impact?: number;
  maxSinkRate: number;
  gearDown: boolean;
  wheelsBraked: boolean;
  /** Why the gear has just refused to move, or moved by itself. */
  gearNote: string | null;
  stats: string | null;
}

/** Heading 0..360 clockwise from north, and pitch, both in degrees. */
export function headingAndPitch(forward: { x: number; y: number; z: number }): { heading: number; pitch: number } {
  return {
    heading: (Math.atan2(forward.x, -forward.z) * DEG + 360) % 360,
    pitch: Math.asin(Math.max(-1, Math.min(1, forward.y))) * DEG,
  };
}

/** Seconds until the ground at the current sink rate, or Infinity. */
export function timeToGround(altitude: number, verticalSpeed: number): number {
  return verticalSpeed < -1 ? altitude / -verticalSpeed : Infinity;
}

/** How a touchdown felt, by sink rate as a share of what the gear survives. */
export function landingGrade(sinkRate: number, maxSinkRate: number): string {
  const share = sinkRate / maxSinkRate;
  return share < 0.25 ? 'SMOOTH' : share < 0.5 ? 'GOOD' : share < 0.75 ? 'FIRM' : 'HARD';
}

/** What is worth a word because it is out, moving or held. Nothing when the jet is clean. */
export function statusWords({ flight, gearDown, wheelsBraked }: Pick<HudFrame, 'gearDown' | 'wheelsBraked'> & {
  flight: Pick<FlightState, 'gear' | 'speedBrake' | 'onGround'>;
}): string[] {
  const words: string[] = [];
  if (flight.gear > 0 && flight.gear < 1) words.push(gearDown ? 'GEAR ▼' : 'GEAR ▲');
  else if (flight.gear === 1 && !flight.onGround) words.push('GEAR DOWN');
  if (wheelsBraked) words.push('WHEEL BRAKES');
  else if (flight.speedBrake > 0) words.push('AIR BRAKE');
  return words;
}

/** What to say about the wing, if anything. From outside only the stall is shown. */
export function wingWarning({ alpha, stalled }: Pick<FlightState, 'alpha' | 'stalled'>, relaxedAlphaDeg: number, onGlass: boolean): 'STALL' | 'HIGH AOA' | null {
  if (stalled) return 'STALL';
  return onGlass && alpha * DEG > relaxedAlphaDeg + 1 ? 'HIGH AOA' : null;
}

/** What to shout about the ground, if anything. */
export function groundWarning(flight: Pick<FlightState, 'position' | 'velocity' | 'airspeed' | 'gear' | 'onGround' | 'crashed'>, { parkedHeight, maxSinkRate, gearDown, land = 0, impact = Infinity }: Pick<HudFrame, 'parkedHeight' | 'maxSinkRate' | 'gearDown' | 'land' | 'impact'>): 'GEAR UP' | 'PULL UP' | null {
  if (flight.crashed) return null;
  const height = flight.position.y - parkedHeight - land;
  if (!gearDown && height < 250 && flight.airspeed < 110 && flight.velocity.y < -1) return 'GEAR UP';
  // A normal approach also meets the ground in seconds, so with the wheels down only a hard one warns.
  const tooFast = flight.gear < 1 || flight.velocity.y < -maxSinkRate * 1.5;
  return !flight.onGround && tooFast && Math.min(timeToGround(height, flight.velocity.y), impact) < 4 ? 'PULL UP' : null;
}

/** Which way a thing lies from a jet, seen from above as on the radar, rad: 0 ahead, positive to the right. */
export function bearingTo(at: Vector3, facing: Quaternion, thing: { x: number; z: number }): number {
  const nose = new Vector3(0, 0, -1).applyQuaternion(facing);
  const [x, z] = [thing.x - at.x, thing.z - at.z];
  return Math.atan2(nose.x * z - nose.z * x, nose.x * x + nose.z * z);
}

/** Whether something that flashes is lit now. */
const lit = ({ flight, paused }: Pick<HudFrame, 'flight' | 'paused'>): boolean => paused || flight.time % 0.4 < 0.27;

interface Readout { knots: number; feet: number; words: string[] }

/** Seconds that a changed throttle or camera stays named. */
const NOTICE = 1.6;

/**
 * The display over the 3D view. From outside it is only speed, height and where the jet is going, as in an arcade game. From the seat
 * it is a real head-up display: drawn on the jet's own glass, with angles that match the world behind it.
 */
export class Hud {
  private readonly ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private ratio = 1;
  private scale = 1;
  private readonly v = new Vector3();
  private readonly inverse = new Quaternion();
  /** Drawing on glass: finer letters and lines with a soft glow, like light. */
  private fine = false;
  private throttle = 0;
  private throttleMoved = -Infinity;
  private camera = '';
  private cameraMoved = -Infinity;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(width: number, height: number, ratio: number): void {
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.scale = Math.max(0.7, Math.min(1.5, Math.min(height / 800, width / 1000)));
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
  }

  draw(frame: HudFrame): void {
    const { ctx, scale: s } = this;
    const { flight } = frame;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.lineCap = 'round';
    ctx.textBaseline = 'middle';

    const now = performance.now() / 1000;
    if (Math.abs(frame.throttle - this.throttle) > 0.004) [this.throttle, this.throttleMoved] = [frame.throttle, now];
    if (frame.cameraName !== this.camera) [this.camera, this.cameraMoved] = [frame.cameraName, now];
    const reading: Readout = {
      knots: Math.round(flight.airspeed * KNOTS),
      feet: Math.round(Math.max(0, flight.position.y - frame.parkedHeight) * FEET),
      words: statusWords(frame),
    };
    if (now - this.throttleMoved < NOTICE) {
      reading.words.unshift(frame.throttle > frame.afterburnerThreshold ? 'AFTERBURNER' : `THROTTLE ${Math.round(frame.throttle * 100)}%`);
    }
    if (frame.gun && (frame.gun.sinceShot < NOTICE || frame.gun.ammo === 0)) reading.words.unshift(frame.gun.ammo ? `GUN ${frame.gun.ammo}` : 'GUN EMPTY');
    if (frame.gun && frame.gun.missiles.sinceRefused < NOTICE) reading.words.unshift(frame.gun.missiles.left ? 'NO LOCK' : 'NO MISSILES');
    if (frame.gun && Math.min(frame.gun.flares.sinceBurst, frame.gun.flares.sinceRefused) < NOTICE) reading.words.unshift(frame.gun.flares.left || frame.gun.flares.sinceBurst < NOTICE ? `FLARES ${frame.gun.flares.left}` : 'NO FLARES');
    if (frame.gun?.missiles.locked) reading.words.unshift(`MISSILES ${frame.gun.missiles.left}`);
    if (frame.gun && frame.gun.health < 100) reading.words.push(`DAMAGE ${Math.ceil(100 - frame.gun.health)}%`);
    const glassInView = frame.glass !== null && this.onGlass(frame.glass, frame, reading);
    if (!frame.seated) this.outside(frame, reading);

    const cx = this.width / 2;
    const cy = this.height / 2;
    if (frame.target) this.targetMark(frame.target, frame.camera);
    if (frame.gun) this.gunSight(frame.gun, frame);
    if (frame.mouse) this.stickBox(cx, this.height - 62 * s, frame.mouse, frame.steerKey);
    this.warnings(cx, cy, flight, frame, glassInView);
    if (now - this.cameraMoved < NOTICE) this.text(frame.cameraName, 18 * s, this.height - 20 * s, 12, 'left');
    if (frame.stats) this.text(frame.stats, 18 * s, 20 * s, 12, 'left');
  }

  /** Speed on the left, height on the right, and between them where the jet is going. */
  private outside(frame: HudFrame, { knots, feet, words }: Readout): void {
    const { ctx, scale: s, height } = this;
    const { flight } = frame;
    const [cx, cy] = [this.width / 2, height / 2];
    const side = Math.min(this.width * 0.32, 300 * s);
    for (const [d, value, unit, color] of [
      [-1, String(knots), 'KNOTS', flight.stalled ? RED : GREEN], [1, feet.toLocaleString('en-US'), 'FEET', GREEN],
    ] as const) {
      const x = cx + d * side;
      this.stroke(() => {
        ctx.moveTo(x - d * 8 * s, cy - 24 * s);
        ctx.lineTo(x, cy - 24 * s);
        ctx.lineTo(x, cy + 24 * s);
        ctx.lineTo(x - d * 8 * s, cy + 24 * s);
      }, color);
      const align = d < 0 ? 'right' : 'left';
      this.text(value, x + d * 12 * s, cy - 5 * s, 28, align, color);
      this.text(unit, x + d * 12 * s, cy + 17 * s, 12, align, color);
    }
    this.text(`MACH ${flight.mach.toFixed(2)}`, cx - side - 12 * s, cy + 36 * s, 14, 'right', GREEN);
    if (frame.withJet) {
      const { x, y, z } = flight.velocity;
      const nose = this.v.set(0, 0, -1).applyQuaternion(frame.orientation);
      // Standing still it has no path, so the icon rests on the nose.
      const at = flight.airspeed > 5 ? this.project(x, y, z, frame.camera) : this.project(nose.x, nose.y, nose.z, frame.camera);
      if (at) this.pathMarker(at, s * 1.25);
    }
    if (words.length) this.text(words.join('   '), cx, height - 104 * s, 14, 'center', AMBER);
  }

  /**
   * The full display, on the glass. Everything is a direction from the pilot's eye, put on the screen by the camera, so it matches the
   * world and stays on the glass whichever way the pilot looks. Lengths are in thousandths of the distance ahead, as in `glass.ts`.
   * Returns whether the middle of the glass is in view.
   */
  private onGlass(corners: readonly Point[], frame: HudFrame, { knots, feet, words }: Readout): boolean {
    const { ctx } = this;
    const { flight, camera, orientation } = frame;
    const outline = outlineOf(corners);
    const onScreen = corners.map(([x, y, z]) => {
      const v = new Vector3(x, y, z).applyQuaternion(orientation);
      return this.project(v.x, v.y, v.z, camera);
    });
    if (onScreen.includes(null)) return false;
    const outer = this.scale;
    ctx.save();
    ctx.beginPath();
    for (const corner of onScreen) ctx.lineTo(corner!.x, corner!.y);
    ctx.clip();

    const style = frame.style ?? HUD_STYLES.hornet;
    const fit = layOut(outline, this.focal(camera) / 1000, { raise: style.raise, gap: style.ladder.gap });
    const { unit, box, lines, small } = fit;
    // Lines are given in units of the glass from here on.
    this.scale = unit;
    this.fine = true;
    const free = below(outline, fit.tape.foot);
    this.ladder(fit, free, frame, style, words);
    const [right, up] = [new Vector3(1, 0, 0).applyQuaternion(orientation), new Vector3(0, 1, 0).applyQuaternion(orientation)];
    const ahead = new Vector3(0, 0, -1).applyQuaternion(orientation);
    this.facing(ahead, right, up, camera, () => this.noseMark(style.nose));
    if (flight.airspeed > 5) {
      const { x, y, z } = flight.velocity;
      const s = unit * 0.62;
      const path = new Vector3(x, y, z).normalize();
      const at = this.spotOf(path, orientation);
      const fits = at && [[-19, 0], [19, 0], [0, 15], [0, -8]].every(([a, b]) => inside(free, { x: at.x + a! * s, y: at.y + b! * s }));
      if (fits) this.facing(path, right, up, camera, () => this.pathMarker({ x: 0, y: 0 }, s, style.path));
    }

    /** Draw round one place on the glass. */
    const at = (x: number, y: number, draw: () => void): void =>
      this.facing(ahead.clone().addScaledVector(right, x / 1000).addScaledVector(up, y / 1000), right, up, camera, draw);
    const say = (value: string, x: number, y: number, size: number, align: CanvasTextAlign, color = GREEN): void =>
      at(x, y, () => this.text(value, 0, 0, size / unit, align, color));

    this.headingTape(fit, headingAndPitch(ahead).heading, at, style.caret);
    const middle = box.outer - box.width / 2;
    at(-middle, box.y, () => this.readout(fit, String(knots), flight.stalled ? RED : GREEN, style.boxes === 'brackets' ? 'brackets' : 'box'));
    at(middle, box.y, () => this.readout(fit, feet.toLocaleString('en-US'), GREEN, style.boxes === 'both' ? 'box' : style.boxes === 'speed' ? 'none' : 'brackets', style.smallFeet));
    const alpha = flight.alpha * DEG;
    const rows = {
      alpha: [`${style.alpha} ${alpha.toFixed(1)}`, flight.stalled ? RED : alpha > frame.relaxedAlphaDeg ? AMBER : GREEN],
      mach: [`${style.mach}${flight.mach.toFixed(2)}`, GREEN],
      g: [`G ${flight.g.toFixed(1)}`, flight.g > frame.maxG - 0.7 ? AMBER : GREEN],
    } as const;
    style.rows.forEach((row, i) => say(rows[row][0], -box.outer, lines[i]!, small, 'left', rows[row][1]));
    const climb = Math.round((flight.velocity.y * FEET * 60) / 100) * 100;
    say(`${climb < 0 ? '-' : '+'}${Math.abs(climb)}`, box.outer, lines[0]!, small, 'right');
    // Over the land below, not over the airbase.
    const over = Math.round(Math.max(0, flight.position.y - frame.parkedHeight - (frame.land ?? 0)) * FEET);
    if (over < 500 && !flight.onGround) say(`R ${over}`, box.outer, lines[1]!, small, 'right');
    // Under the nose mark: with the nose this high the path marker is far below, so the place is free.
    const warning = wingWarning(flight, frame.relaxedAlphaDeg, true);
    const missile = frame.gun?.warning === 'missile' && warning !== 'STALL';
    if (missile) {
      if (lit(frame)) at(0, fit.warning, () => this.plate('MISSILE', 14, 34, RED));
    } else if (warning === 'HIGH AOA') at(0, fit.warning, () => this.plate(warning, 10.5, 34, AMBER));
    else if (warning && lit(frame)) at(0, fit.warning, () => this.plate(warning, 17, 34, RED));
    words.forEach((word, i) => say(word, 0, fit.words.y + i * fit.words.step, small, 'center', AMBER));
    ctx.restore();
    this.fine = false;
    this.scale = outer;
    const eye = this.project(ahead.x, ahead.y, ahead.z, camera);
    return eye !== null && eye.x > 0 && eye.x < this.width && eye.y > 0 && eye.y < this.height;
  }

  /** Where a world direction meets the glass, or null behind the pilot. */
  private spotOf(direction: Vector3, orientation: Quaternion): Spot | null {
    const { x, y, z } = this.v.copy(direction).applyQuaternion(this.inverse.copy(orientation).invert());
    return z < -0.05 ? { x: (-1000 * x) / z, y: (-1000 * y) / z } : null;
  }

  /** Draw at a direction, with x along `right` and y against `up`, just as the camera shows them there. */
  private facing(direction: Vector3, right: Vector3, up: Vector3, camera: PerspectiveCamera, draw: () => void): void {
    const { ctx } = this;
    const [d, step] = [direction, 0.001];
    const middle = this.project(d.x, d.y, d.z, camera);
    const across = this.project(d.x + right.x * step, d.y + right.y * step, d.z + right.z * step, camera);
    const over = this.project(d.x + up.x * step, d.y + up.y * step, d.z + up.z * step, camera);
    if (!middle || !across || !over) return;
    ctx.save();
    ctx.transform(across.x - middle.x, across.y - middle.y, middle.x - over.x, middle.y - over.y, middle.x, middle.y);
    draw();
    ctx.restore();
  }

  /** A warning in a box on the glass, with nothing drawn through it. */
  private plate(value: string, size: number, half: number, color: string): void {
    const s = this.scale;
    this.ctx.clearRect(-half * s, -11 * s, half * 2 * s, 22 * s);
    this.stroke(() => this.ctx.rect(-half * s, -11 * s, half * 2 * s, 22 * s), color, 1);
    this.text(value, 0, 0.5 * s, size, 'center', color);
  }

  /** Screen point of a world direction, or null when it is behind the camera. */
  private project(x: number, y: number, z: number, camera: PerspectiveCamera): { x: number; y: number } | null {
    const v = this.v.set(x, y, z).applyQuaternion(this.inverse.copy(camera.quaternion).invert());
    if (v.z > -0.05 * v.length()) return null;
    const f = this.focal(camera);
    return { x: this.width / 2 - (v.x / v.z) * f, y: this.height / 2 + (v.y / v.z) * f };
  }

  /** Pixels per unit of slope at the screen centre. */
  private focal(camera: PerspectiveCamera): number {
    return this.height / 2 / Math.tan(camera.fov / DEG / 2);
  }

  /**
   * The pitch lines, each at its true angle in the world. One that does not fit in `free` whole, with its numbers, or would run through
   * the readings, is left out.
   * With the wheels down a line shows three degrees down: put it on the start of the runway and fly the path marker along it.
   */
  private ladder(fit: GlassLayout, free: Outline, { flight, orientation, camera }: HudFrame, { ladder }: HudStyle, words: readonly string[]): void {
    const { ctx } = this;
    const { unit, rung } = fit;
    const ahead = new Vector3(0, 0, -1).applyQuaternion(orientation);
    const { pitch } = headingAndPitch(ahead);
    const right = new Vector3(-ahead.z, 0, ahead.x);
    // Straight up or down there is no heading, so the wings give one.
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0).applyQuaternion(orientation).setY(0);
    right.normalize();
    const level = new Vector3(right.z, 0, -right.x);
    // The messages at the foot of the glass keep a clear place too, but the line for landing is worth more.
    const messages = fit.words.y + (words.length - 1) * fit.words.step + fit.small;
    const width = Math.max(0, ...words.map((word) => 0.36 * fit.small * word.length));
    const underWords = ({ x, y }: Spot): boolean => y < messages && Math.abs(x) < width + 2 * unit;
    const line = (degrees: number, gap: number, outer: number, tick: number, label: string, color: string, dash: number[]): boolean => {
      const [sin, cos] = [Math.sin(degrees / DEG), Math.cos(degrees / DEG)];
      const middle = level.clone().multiplyScalar(cos).setY(sin);
      const up = level.clone().multiplyScalar(-sin).setY(cos);
      const { letters } = rung;
      // On some, a line far from the horizon leans towards it, half as steep as its angle.
      const lean = ladder.lean && label && degrees !== -3 ? Math.sign(degrees) * Math.tan(Math.min(Math.abs(degrees), 50) / 2 / DEG) : 0;
      const drop = (x: number): number => lean * Math.max(0, Math.abs(x) - gap);
      const beside = outer + 3 * unit + 0.6 * letters;
      const far = label ? beside + 0.6 * letters : outer;
      const tall = label ? 0.55 * letters : unit;
      const spot = (x: number, y: number): Spot | null =>
        this.spotOf(middle.clone().addScaledVector(right, x / 1000).addScaledVector(up, y / 1000), orientation);
      const fits = [-far, far].every((x) => [-tall, tall, -tick].every((y) => {
        const at = spot(x, y - drop(x));
        return at !== null && inside(free, at);
      }));
      if (!fits) return false;
      if (label && [-1, 1].some((d) => [-tall, 0, tall].some((y) => meetsReadings(fit, spot(d * gap, y)!, spot(d * far, y - drop(far))!) || (words.length > 0 && degrees !== -3 && (underWords(spot(d * gap, y)!) || underWords(spot(d * beside, y)!)))))) return false;
      this.facing(middle, right, up, camera, () => {
        this.stroke(() => {
          for (const d of [-1, 1]) {
            ctx.moveTo(d * gap, 0);
            if (tick && ladder.tick === 'inner') {
              ctx.lineTo(d * gap, tick);
              ctx.moveTo(d * gap, 0);
            }
            ctx.lineTo(d * outer, drop(outer));
            if (tick && ladder.tick === 'outer') ctx.lineTo(d * outer, drop(outer) + tick);
          }
        }, color, 1, dash);
        if (label) for (const d of [-1, 1]) this.text(label, d * beside, drop(beside), letters / unit, 'center', color);
      });
      return true;
    };
    for (let mark = Math.ceil((pitch - 30) / 5) * 5; mark <= pitch + 30; mark += 5) {
      if (Math.abs(mark) > 90) continue;
      // The horizon matters most, so it gets shorter before it goes.
      if (mark === 0) [1, 0.8, 0.6].some((part) => line(0, rung.gap, rung.horizon * part, 0, '', GREEN, []));
      else line(mark, rung.gap, rung.outer, Math.sign(mark) * 4 * unit, `${Math.abs(mark)}`, GREEN, mark < 0 ? [4 * unit, 3 * unit] : []);
    }
    if (flight.gear > 0 && !flight.onGround) line(-3, rung.gap, rung.outer, 0, '3°', AMBER, [2 * unit, 3 * unit]);
  }

  /** Screen point of a place in the world, or null behind the camera. */
  private place(point: Vector3, camera: PerspectiveCamera): { x: number; y: number } | null {
    return this.project(point.x - camera.position.x, point.y - camera.position.y, point.z - camera.position.z, camera);
  }

  /** A frame and a health bar on the enemy; in reach, a circle to fly the cross onto. */
  private gunSight({ enemy, aim, missiles, flares, sinceHit, sinceHurt, chased, warning, incoming, from, down, kills }: NonNullable<HudFrame['gun']>, { camera, flight, glass, orientation, seated, paused }: HudFrame): void {
    const { ctx, scale: s } = this;
    if (flight.crashed) return;
    if (down) this.text(`ENEMY DOWN   ${kills}`, this.width / 2, this.height / 2 - 170 * s, 26, 'center', AMBER);
    if (sinceHurt < 0.35) {
      // A red edge round the screen, fading.
      const edge = ctx.createRadialGradient(this.width / 2, this.height / 2, this.height * 0.45, this.width / 2, this.height / 2, this.width * 0.62);
      edge.addColorStop(0, 'rgba(255, 40, 30, 0)');
      edge.addColorStop(1, `rgba(255, 40, 30, ${0.55 * (1 - sinceHurt / 0.35)})`);
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, this.width, this.height);
    }
    if (warning === 'missile') {
      // Round the middle of the view. From the seat it stays above the panel, clear of the radar.
      const [side, over, under] = seated ? [165, 165, 72] : [190, 190, 178];
      ctx.save();
      ctx.translate(this.width / 2 + Math.sin(from) * side * s, this.height / 2 - Math.cos(from) * (Math.cos(from) > 0 ? over : under) * s);
      ctx.rotate(from);
      ctx.beginPath();
      for (const [x, y] of [[0, -16], [15, 10], [0, 3], [-15, 10]] as const) ctx.lineTo(x * s, y * s);
      ctx.closePath();
      ctx.fillStyle = RED;
      ctx.strokeStyle = SHADE;
      ctx.lineWidth = 2 * s;
      ctx.stroke();
      ctx.fill();
      ctx.restore();
    }
    // From the seat, lamps on the panel say it.
    const threat = seated || warning === null || warning === 'locking' ? null : warning === 'missile' ? `INCOMING MISSILE   ${Math.round(incoming / 100) / 10} KM` : 'ENEMY LOCK ON';
    if (threat) {
      if (paused || flight.time % 0.3 < 0.2) this.text(threat, this.width / 2, this.height / 2 + 222 * s, 24, 'center', RED);
      if (warning === 'missile' && flares.left > 0) this.text(`PRESS ${flares.key} FOR FLARES`, this.width / 2, this.height / 2 + 246 * s, 14, 'center', AMBER);
    } else if (chased && !down && flight.time % 0.6 < 0.4) this.text('BEHIND YOU', this.width / 2, this.height / 2 + 130 * s, 20, 'center', RED);
    const at = enemy && this.place(enemy.position, camera);
    if (enemy && at) {
      // It grows with the jet, so that it never covers it.
      const r = Math.max(13 * s, (9 / Math.max(enemy.distance, 20)) * this.focal(camera));
      const color = sinceHit < 0.15 ? AMBER : RED;
      this.stroke(() => {
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          ctx.moveTo(at.x + a * r, at.y + b * r * 0.5);
          ctx.lineTo(at.x + a * r, at.y + b * r);
          ctx.lineTo(at.x + a * r * 0.5, at.y + b * r);
        }
      }, color);
      const { distance } = enemy;
      this.text(distance < 1852 ? `${Math.round(distance / 10) * 10} M` : `${(distance / 1852).toFixed(1)} NM`, at.x, at.y + r + 11 * s, 12, 'center', color);
      if (enemy.health < 100) {
        ctx.fillStyle = SHADE;
        ctx.fillRect(at.x - 18 * s, at.y - r - 9 * s, 36 * s, 4 * s);
        ctx.fillStyle = color;
        ctx.fillRect(at.x - 18 * s, at.y - r - 9 * s, 0.36 * enemy.health * s, 4 * s);
      }
    }
    const place = missiles.square && this.place(missiles.square, camera);
    if (enemy && place) {
      // The seeker sees more than the screen shows: outside it, the square waits at the edge.
      const edge = 60 * s;
      const square = { x: Math.max(edge, Math.min(this.width - edge, place.x)), y: Math.max(edge, Math.min(this.height - edge, place.y)) };
      const frame = Math.max(13 * s, (9 / Math.max(enemy.distance, 20)) * this.focal(camera));
      const r = missiles.locked ? frame + 4 * s : 9 * s;
      this.stroke(() => ctx.rect(square.x - r, square.y - r, 2 * r, 2 * r), AMBER, missiles.locked ? 2.5 : 1.8);
      // Below the distance.
      if (missiles.locked) this.text(`MISSILE LOCK   ${missiles.key}`, square.x, square.y + frame + 29 * s, 14, 'center', AMBER);
    }
    if (!aim) return;
    const [circle, nose] = [this.place(aim.circle, camera), this.place(aim.nose, camera)];
    if (!circle || !nose) return;
    ctx.save();
    this.fine = glass !== null;
    if (glass) {
      // From the seat, the sight is part of the display on the glass.
      const corners = glass.map(([x, y, z]) => {
        const v = new Vector3(x, y, z).applyQuaternion(orientation);
        return this.project(v.x, v.y, v.z, camera);
      });
      ctx.beginPath();
      if (!corners.includes(null)) for (const corner of corners) ctx.lineTo(corner!.x, corner!.y);
      ctx.clip();
    }
    const near = Math.hypot(circle.x - nose.x, circle.y - nose.y) < 14 * s;
    this.stroke(() => {
      ctx.moveTo(circle.x + 18 * s, circle.y);
      ctx.arc(circle.x, circle.y, 18 * s, 0, Math.PI * 2);
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        ctx.moveTo(nose.x + a * 7 * s, nose.y + b * 7 * s);
        ctx.lineTo(nose.x + a * 13 * s, nose.y + b * 13 * s);
      }
    }, near ? AMBER : GREEN, 1.5);
    ctx.restore();
    this.fine = false;
  }

  /** A box on the target, or an arrow pointing to it when it is out of view. */
  private targetMark(target: { name: string; position: Vector3; distance: number }, camera: PerspectiveCamera): void {
    const { ctx, scale: s } = this;
    const miles = target.distance / 1852;
    const label = `${target.name} ${miles < 10 ? miles.toFixed(1) : Math.round(miles)} NM`;
    const v = this.v.copy(target.position).sub(camera.position).applyQuaternion(this.inverse.copy(camera.quaternion).invert());
    const f = this.focal(camera);
    const x = this.width / 2 - (v.x / v.z) * f;
    const y = this.height / 2 + (v.y / v.z) * f;
    const edge = 40 * s;
    if (v.z < 0 && x > edge && x < this.width - edge && y > edge && y < this.height - edge) {
      // The gun sight already frames the enemy.
      if (target.name === 'ENEMY') return;
      const r = 13 * s;
      this.stroke(() => ctx.rect(x - r, y - r, 2 * r, 2 * r), AMBER);
      this.text(label, x, y - r - 12 * s, 13, 'center', AMBER);
      return;
    }
    const angle = Math.atan2(-v.y, v.x);
    const reach = Math.min(this.width, this.height) * 0.3;
    ctx.save();
    ctx.translate(this.width / 2 + Math.cos(angle) * reach, this.height / 2 + Math.sin(angle) * reach);
    this.text(label, 0, 26 * s, 13, 'center', AMBER);
    ctx.rotate(angle);
    this.stroke(() => {
      ctx.moveTo(-10 * s, -9 * s);
      ctx.lineTo(8 * s, 0);
      ctx.lineTo(-10 * s, 9 * s);
    }, AMBER, 2.5);
    ctx.restore();
  }

  /** Where the nose points. */
  private noseMark(kind: HudStyle['nose']): void {
    const { ctx, scale: s } = this;
    this.stroke(() => {
      if (kind === 'w') for (const [x, y] of [[-8, 0], [-3.5, 3.5], [0, 0], [3.5, 3.5], [8, 0]] as const) (x === -8 ? ctx.moveTo(x * s, y * s) : ctx.lineTo(x * s, y * s));
      else if (kind === 'cross') for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        ctx.moveTo(a * 2.5 * s, b * 2.5 * s);
        ctx.lineTo(a * 7 * s, b * 7 * s);
      } else for (const d of [-1, 1]) {
        ctx.moveTo(d * 13 * s, -3.5 * s);
        ctx.lineTo(d * 9 * s, 0);
        ctx.lineTo(d * 13 * s, 3.5 * s);
      }
    }, GREEN, 1);
  }

  /** The small aircraft that shows where the jet is really going. */
  private pathMarker({ x, y }: { x: number; y: number }, s: number, kind: HudStyle['path'] = 'fin'): void {
    const { ctx } = this;
    this.stroke(() => {
      ctx.moveTo(x + 7 * s, y);
      ctx.arc(x, y, 7 * s, 0, Math.PI * 2);
      if (kind === 'dot') {
        ctx.moveTo(x + 1.2 * s, y);
        ctx.arc(x, y, 1.2 * s, 0, Math.PI * 2);
      }
      ctx.moveTo(x - 7 * s, y);
      ctx.lineTo(x - 18 * s, y);
      ctx.moveTo(x + 7 * s, y);
      ctx.lineTo(x + 18 * s, y);
      if (kind === 'dot') return;
      ctx.moveTo(x, y - 7 * s);
      ctx.lineTo(x, y - 14 * s);
    });
  }

  private readout({ box, large, unit }: GlassLayout, value: string, color: string, edge: 'box' | 'brackets' | 'none', smallEnd = false): void {
    const { ctx } = this;
    const [x, y, w, h] = [-box.width / 2, -box.height / 2, box.width, box.height];
    // No pitch line shows through the figures.
    ctx.clearRect(x, y, w, h);
    if (edge === 'box') this.stroke(() => ctx.rect(x, y, w, h), color, 1);
    else if (edge === 'brackets') this.stroke(() => {
      for (const d of [-1, 1]) {
        ctx.moveTo(d * x + d * 3 * unit, y);
        ctx.lineTo(d * x, y);
        ctx.lineTo(d * x, y + h);
        ctx.lineTo(d * x + d * 3 * unit, y + h);
      }
    }, color, 1);
    if (!smallEnd || value.length < 3) {
      this.text(value, 0, 0.5 * unit, large / unit, 'center', color);
      return;
    }
    // Hundreds of feet large, the rest small beside them.
    const [big, rest] = [value.slice(0, -2), value.slice(-2)];
    this.text(rest, w / 2 - unit, 0.5 * unit + 0.13 * large, (large / unit) * 0.74, 'right', color);
    this.text(big, w / 2 - unit - 1.0 * large, 0.5 * unit, (large / unit) * 1.08, 'right', color);
  }

  /** The heading scale. Marks and names that would pass its ends are left out. */
  private headingTape({ tape, unit }: GlassLayout, heading: number, at: (x: number, y: number, draw: () => void) => void, caret: HudStyle['caret']): void {
    const { ctx } = this;
    const { perDegree, letters, reach } = tape;
    const range = reach / perDegree;
    const top = 0.7 * letters;
    at(0, tape.y, () => {
      this.stroke(() => {
        for (let d = Math.ceil((heading - range) / 5) * 5; d <= heading + range; d += 5) {
          const x = (d - heading) * perDegree;
          if (Math.abs(x) > reach - unit) continue;
          ctx.moveTo(x, top);
          ctx.lineTo(x, top + (d % 10 === 0 ? 5 : 3) * unit);
        }
        if (caret === 'bar') {
          ctx.moveTo(0, top + 6 * unit);
          ctx.lineTo(0, top + 10 * unit);
          return;
        }
        ctx.moveTo(-3 * unit, top + 10 * unit);
        ctx.lineTo(0, top + 6.5 * unit);
        ctx.lineTo(3 * unit, top + 10 * unit);
        if (caret === 'triangle') ctx.lineTo(-3 * unit, top + 10 * unit);
      }, GREEN, 1);
      const names: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      for (let d = Math.ceil((heading - range) / 10) * 10; d <= heading + range; d += 10) {
        const x = (d - heading) * perDegree;
        const h = (d + 360) % 360;
        const name = names[h] ?? String(h / 10).padStart(2, '0');
        if (Math.abs(x) + 0.3 * letters * name.length <= reach) this.text(name, x, 0, letters / unit, 'center');
      }
    });
  }

  private stickBox(cx: number, cy: number, mouse: { x: number; y: number; held: boolean }, key: string): void {
    const { ctx, scale: s } = this;
    if (!mouse.held) {
      this.text(`HOLD ${key.toUpperCase()} TO STEER`, cx, cy, 12, 'center');
      return;
    }
    const r = 34 * s;
    this.stroke(() => {
      ctx.moveTo(cx + r, cy);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.moveTo(cx - 4 * s, cy);
      ctx.lineTo(cx + 4 * s, cy);
      ctx.moveTo(cx, cy - 4 * s);
      ctx.lineTo(cx, cy + 4 * s);
    }, 'rgba(141, 255, 168, 0.6)', 1);
    ctx.fillStyle = GREEN;
    ctx.beginPath();
    ctx.arc(cx + mouse.x * r, cy + mouse.y * r, 4 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  private warnings(cx: number, cy: number, flight: FlightState, frame: HudFrame, glassInView: boolean): void {
    const s = this.scale;
    if (flight.crashed) {
      this.text(flight.crashReason === 'SHOT DOWN' ? 'SHOT DOWN' : 'CRASHED', cx, cy - 120 * s, 40, 'center', RED);
      if (flight.crashReason !== 'SHOT DOWN') this.text(flight.crashReason, cx, cy - 84 * s, 18, 'center', RED);
      this.text('Starting again. Backspace skips the wait.', cx, cy - 56 * s, 15, 'center');
      return;
    }
    const blink = lit(frame);
    const ground = groundWarning(flight, frame);
    if (blink && ground) this.text(ground, cx, cy - 150 * s, 30, 'center', RED);
    if (frame.gearNote) this.text(frame.gearNote, cx, cy - 116 * s, 15, 'center', AMBER);
    const landing = flight.touchdown;
    if (landing && flight.time - landing.time < 7) {
      const grade = landingGrade(landing.sinkRate, frame.maxSinkRate);
      const knots = Math.round(landing.airspeed * KNOTS);
      this.text(`${grade} LANDING`, cx, cy - 90 * s, 20, 'center', grade === 'HARD' ? AMBER : GREEN);
      this.text(`${Math.round(landing.sinkRate * FEET * 60)} FPM  ${knots} KT`, cx, cy - 64 * s, 14, 'center');
    }
    // Between the speed and the height, clear of the jet. The glass has its own, unless the pilot is looking elsewhere.
    const warning = glassInView ? null : wingWarning(flight, frame.relaxedAlphaDeg, false);
    if (blink && warning) this.text(warning, cx, cy - 74 * s, 28, 'center', RED);
  }

  /** Stroke a path over a dark underlay, so it reads against sky and ground. */
  private stroke(path: () => void, color = GREEN, width = 1.5, dash: number[] = []): void {
    const { ctx, scale } = this;
    ctx.beginPath();
    path();
    ctx.setLineDash(dash);
    if (this.fine) {
      // Light spreads a little in the glass. The thin dark edge keeps it readable against snow and cloud.
      if (color === GREEN) {
        ctx.strokeStyle = GLOW;
        ctx.lineWidth = (width + 2) * scale;
        ctx.stroke();
      }
    }
    ctx.strokeStyle = this.fine ? FINE_SHADE : SHADE;
    ctx.lineWidth = (width + (this.fine ? 1.3 : 2)) * scale;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width * scale;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private text(value: string, x: number, y: number, size: number, align: CanvasTextAlign, color = GREEN): void {
    const { ctx, scale, fine } = this;
    ctx.font = fine ? `600 ${size * scale * 1.18}px ${FINE_FONT}` : `600 ${size * scale}px ${FONT}`;
    ctx.textAlign = align;
    ctx.lineJoin = 'round';
    if (fine && color === GREEN) {
      ctx.lineWidth = 3 * scale;
      ctx.strokeStyle = GLOW;
      ctx.strokeText(value, x, y);
    }
    ctx.lineWidth = (fine ? 2.2 : 3) * scale;
    ctx.strokeStyle = fine ? FINE_SHADE : SHADE;
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }
}
