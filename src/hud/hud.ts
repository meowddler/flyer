import { type PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { indicatedAirspeed } from '../sim/atmosphere';
import type { FlightState } from '../sim/flight';
import { onPane, type PaneSpec } from '../render/instruments';

const GREEN = '#8dffa8';
const AMBER = '#ffc861';
const RED = '#ff6257';
const SHADE = 'rgba(4, 18, 12, 0.45)';
const FONT = 'ui-monospace, "Cascadia Mono", Consolas, monospace';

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
  glass: PaneSpec | null;
  steerKey: string;
  /** The point being tracked. */
  target: { name: string; position: Vector3; distance: number } | null;
  cameraName: string;
  /** Height of the aircraft origin when standing on its wheels, m. */
  parkedHeight: number;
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

/** Whether something that flashes is lit now. */
const lit = (time: number): boolean => time % 0.4 < 0.27;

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
      knots: Math.round(indicatedAirspeed(flight.airspeed, flight.position.y) * KNOTS),
      feet: Math.round(Math.max(0, flight.position.y - frame.parkedHeight) * FEET),
      words: statusWords(frame),
    };
    if (now - this.throttleMoved < NOTICE) {
      reading.words.unshift(frame.throttle > frame.afterburnerThreshold ? 'AFTERBURNER' : `THROTTLE ${Math.round(frame.throttle * 100)}%`);
    }
    const glassInView = frame.glass !== null && this.onGlass(frame.glass, frame, reading);
    if (!frame.seated) this.outside(frame, reading);

    const cx = this.width / 2;
    const cy = this.height / 2;
    if (frame.target) this.targetMark(frame.target, frame.camera);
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
    if (frame.withJet) {
      const { x, y, z } = flight.velocity;
      const nose = this.v.set(0, 0, -1).applyQuaternion(frame.orientation);
      // Standing still it has no path, so the icon rests on the nose.
      const at = flight.airspeed > 5 ? this.project(x, y, z, frame.camera) : this.project(nose.x, nose.y, nose.z, frame.camera);
      if (at) this.pathMarker(at, s * 1.25);
    }
    if (words.length) this.text(words.join('   '), cx, height - 104 * s, 14, 'center', AMBER);
  }

  /** The full display, on the glass. Nothing of it shows past the edges, or when the pilot looks away. Returns whether its middle is in view. */
  private onGlass(pane: PaneSpec, frame: HudFrame, { knots, feet, words }: Readout): boolean {
    const { ctx } = this;
    const { flight, camera, orientation } = frame;
    const at = (across: number, up: number): { x: number; y: number } | null => {
      const { x, y, z } = onPane(pane, across, up).applyQuaternion(orientation);
      return this.project(x, y, z, camera);
    };
    const corners = [at(-1, 0), at(1, 0), at(1, 1), at(-1, 1)];
    const [middle, right, foot] = [at(0, 0.5), at(1, 0.5), at(0, 0)];
    if (!middle || !right || !foot || corners.includes(null)) return false;
    const outer = this.scale;
    ctx.save();
    ctx.beginPath();
    for (const corner of corners) ctx.lineTo(corner!.x, corner!.y);
    ctx.clip();

    // A hundred units from the middle of the glass to its side.
    const unit = Math.hypot(right.x - middle.x, right.y - middle.y) / 100;
    const half = (100 * pane.height) / pane.width;
    this.scale = unit;
    const forward = this.v.set(0, 0, -1).applyQuaternion(orientation);
    const { heading, pitch } = headingAndPitch(forward);
    const nose = this.project(forward.x, forward.y, forward.z, camera);
    if (nose) {
      // The angles stop short of the heading scale.
      ctx.save();
      ctx.beginPath();
      for (const corner of [corners[0], corners[1], at(1, 0.83), at(-1, 0.83)]) if (corner) ctx.lineTo(corner.x, corner.y);
      ctx.clip();
      this.ladder(nose, pitch, camera);
      ctx.restore();
      if (flight.gear > 0 && !flight.onGround) this.approachLine(nose, pitch, camera);
      this.noseMark(nose);
    }
    if (flight.airspeed > 5) {
      const path = this.project(flight.velocity.x, flight.velocity.y, flight.velocity.z, camera);
      if (path) this.pathMarker(path, unit * 0.62);
    }

    // The figures stay put on the glass, whichever way the pilot looks.
    ctx.transform((right.x - middle.x) / 100, (right.y - middle.y) / 100, (foot.x - middle.x) / half, (foot.y - middle.y) / half, middle.x, middle.y);
    this.scale = 1;
    // Level with the nose, where the eye already is.
    const level = Math.max(-half * 0.45, half - (-pane.at[1] / pane.height) * 2 * half) + 4;
    this.headingTape(0, -half + 17, heading);
    this.readout(-72, level, String(knots), flight.stalled ? RED : GREEN);
    this.readout(71, level, feet.toLocaleString('en-US'), GREEN);
    const alpha = flight.alpha * DEG;
    const line = (i: number): number => level + 19 + i * 12;
    this.text(`α ${alpha.toFixed(1)}`, -92, line(0), 9.5, 'left', flight.stalled ? RED : alpha > frame.relaxedAlphaDeg ? AMBER : GREEN);
    this.text(`M ${flight.mach.toFixed(2)}`, -92, line(1), 9.5, 'left');
    this.text(`G ${flight.g.toFixed(1)}`, -92, line(2), 9.5, 'left', flight.g > frame.maxG - 0.7 ? AMBER : GREEN);
    const climb = Math.round((flight.velocity.y * FEET * 60) / 100) * 100;
    this.text(`${climb < 0 ? '-' : '+'}${Math.abs(climb)}`, 92, line(0), 9.5, 'right');
    if (feet < 500 && !flight.onGround) this.text(`R ${feet}`, 92, line(1), 9.5, 'right');
    // Under the nose mark: with the nose this high the path marker is far below, so the place is free.
    const warning = wingWarning(flight, frame.relaxedAlphaDeg, true);
    if (warning === 'HIGH AOA') this.plate(warning, level + 29, 10.5, 34, AMBER);
    else if (warning && lit(flight.time)) this.plate(warning, level + 29, 17, 34, RED);
    words.forEach((word, i) => this.text(word, 0, half - 9 - i * 11, 9, 'center', AMBER));
    ctx.restore();
    this.scale = outer;
    return middle.x > 0 && middle.x < this.width && middle.y > 0 && middle.y < this.height;
  }

  /** A warning in a box on the glass, with nothing drawn through it. */
  private plate(value: string, y: number, size: number, half: number, color: string): void {
    this.ctx.clearRect(-half, y - 11, half * 2, 22);
    this.stroke(() => this.ctx.rect(-half, y - 11, half * 2, 22), color, 1);
    this.text(value, 0, y + 0.5, size, 'center', color);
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

  private ladder(nose: { x: number; y: number }, pitch: number, camera: PerspectiveCamera): void {
    const { ctx, scale: s } = this;
    // World up as it appears on screen gives the bank angle.
    const up = this.v.set(0, 1, 0).applyQuaternion(this.inverse.copy(camera.quaternion).invert());
    const bank = Math.atan2(up.x, up.y);
    const f = this.focal(camera);
    ctx.save();
    ctx.translate(nose.x, nose.y);
    ctx.rotate(bank);
    const reach = 150 * s;
    for (let mark = Math.ceil((pitch - 30) / 5) * 5; mark <= pitch + 30; mark += 5) {
      if (Math.abs(mark) > 90) continue;
      const y = -Math.tan((mark - pitch) / DEG) * f;
      if (Math.abs(y) > reach) continue;
      const gap = 15 * s;
      const outer = (mark === 0 ? 46 : 34) * s;
      const tick = mark === 0 ? 0 : (mark > 0 ? 4 : -4) * s;
      this.stroke(() => {
        for (const d of [-1, 1]) {
          ctx.moveTo(d * gap, y);
          ctx.lineTo(d * outer, y);
          ctx.lineTo(d * outer, y + tick);
        }
      }, GREEN, 1, mark < 0 ? [4 * s, 3 * s] : []);
      if (mark !== 0) {
        this.text(`${Math.abs(mark)}`, outer + 7 * s, y, 7.5, 'center');
        this.text(`${Math.abs(mark)}`, -outer - 7 * s, y, 7.5, 'center');
      }
    }
    ctx.restore();
  }

  /** Three degrees down: put this line on the start of the runway and fly the path marker along it. */
  private approachLine(nose: { x: number; y: number }, pitch: number, camera: PerspectiveCamera): void {
    const { ctx, scale: s } = this;
    const up = this.v.set(0, 1, 0).applyQuaternion(this.inverse.copy(camera.quaternion).invert());
    const y = -Math.tan((-3 - pitch) / DEG) * this.focal(camera);
    ctx.save();
    ctx.translate(nose.x, nose.y);
    ctx.rotate(Math.atan2(up.x, up.y));
    this.stroke(() => {
      for (const d of [-1, 1]) {
        ctx.moveTo(d * 12 * s, y);
        ctx.lineTo(d * 38 * s, y);
      }
    }, AMBER, 1, [2 * s, 3 * s]);
    this.text('3°', 46 * s, y, 7.5, 'center', AMBER);
    ctx.restore();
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

  private noseMark({ x, y }: { x: number; y: number }): void {
    const { ctx, scale: s } = this;
    this.stroke(() => {
      ctx.moveTo(x - 8 * s, y);
      ctx.lineTo(x - 3.5 * s, y + 3.5 * s);
      ctx.lineTo(x, y);
      ctx.lineTo(x + 3.5 * s, y + 3.5 * s);
      ctx.lineTo(x + 8 * s, y);
    }, GREEN, 1);
  }

  /** The small aircraft that shows where the jet is really going. */
  private pathMarker({ x, y }: { x: number; y: number }, s: number): void {
    const { ctx } = this;
    this.stroke(() => {
      ctx.moveTo(x + 7 * s, y);
      ctx.arc(x, y, 7 * s, 0, Math.PI * 2);
      ctx.moveTo(x - 7 * s, y);
      ctx.lineTo(x - 18 * s, y);
      ctx.moveTo(x + 7 * s, y);
      ctx.lineTo(x + 18 * s, y);
      ctx.moveTo(x, y - 7 * s);
      ctx.lineTo(x, y - 14 * s);
    });
  }

  private readout(x: number, y: number, value: string, color: string): void {
    this.stroke(() => this.ctx.rect(x - 25, y - 8.5, 50, 17), color, 1);
    this.text(value, x, y + 0.5, 12.5, 'center', color);
  }

  private headingTape(cx: number, y: number, heading: number): void {
    const { ctx } = this;
    const perDegree = 2.5;
    const range = 16;
    this.stroke(() => {
      for (let d = Math.ceil((heading - range) / 5) * 5; d <= heading + range; d += 5) {
        const x = cx + (d - heading) * perDegree;
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + (d % 10 === 0 ? 5 : 3));
      }
      ctx.moveTo(cx - 3, y + 11);
      ctx.lineTo(cx, y + 7);
      ctx.lineTo(cx + 3, y + 11);
    }, GREEN, 1);
    const names: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
    for (let d = Math.ceil((heading - range) / 10) * 10; d <= heading + range; d += 10) {
      const h = (d + 360) % 360;
      this.text(names[h] ?? String(h / 10).padStart(2, '0'), cx + (d - heading) * perDegree, y - 6, 8.5, 'center');
    }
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
      this.text('CRASHED', cx, cy - 120 * s, 40, 'center', RED);
      this.text(flight.crashReason, cx, cy - 84 * s, 18, 'center', RED);
      this.text('Starting again. Backspace skips the wait.', cx, cy - 56 * s, 15, 'center');
      return;
    }
    const blink = lit(flight.time);
    const height = flight.position.y - frame.parkedHeight;
    // A normal approach also meets the ground in seconds, so with the wheels down only a hard one warns.
    const tooFast = flight.gear < 1 || flight.velocity.y < -frame.maxSinkRate * 1.5;
    const lowAndSlow = height < 250 && flight.airspeed < 110 && flight.velocity.y < -1;
    if (blink && !frame.gearDown && lowAndSlow) this.text('GEAR UP', cx, cy - 150 * s, 30, 'center', RED);
    else if (blink && !flight.onGround && tooFast && timeToGround(height, flight.velocity.y) < 4) {
      this.text('PULL UP', cx, cy - 150 * s, 30, 'center', RED);
    }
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
    ctx.strokeStyle = SHADE;
    ctx.lineWidth = (width + 2) * scale;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width * scale;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private text(value: string, x: number, y: number, size: number, align: CanvasTextAlign, color = GREEN): void {
    const { ctx, scale } = this;
    ctx.font = `600 ${size * scale}px ${FONT}`;
    ctx.textAlign = align;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3 * scale;
    ctx.strokeStyle = SHADE;
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }
}
