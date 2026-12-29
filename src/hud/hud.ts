import { type PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { indicatedAirspeed } from '../sim/atmosphere';
import type { FlightState } from '../sim/flight';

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
  /** False when the camera stands apart from the jet, where a pitch ladder means nothing. */
  withJet: boolean;
  steerKey: string;
  /** The point being tracked. */
  target: { name: string; position: Vector3; distance: number } | null;
  cameraName: string;
  /** Height of the aircraft origin when standing on its wheels, m. */
  parkedHeight: number;
  maxSinkRate: number;
  gearDown: boolean;
  wheelsBraked: boolean;
  /** G was just pressed with weight on the wheels. */
  gearRefused: boolean;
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

/** Flight instruments on a 2D canvas over the 3D view. */
export class Hud {
  private readonly ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private ratio = 1;
  private scale = 1;
  private readonly v = new Vector3();
  private readonly inverse = new Quaternion();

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

    const forward = this.v.set(0, 0, -1).applyQuaternion(frame.orientation);
    const { heading, pitch } = headingAndPitch(forward);
    const nose = !frame.withJet ? null : this.project(forward.x, forward.y, forward.z, frame.camera);
    if (nose) this.ladder(nose, pitch, frame.camera);
    if (nose && flight.gear > 0 && !flight.onGround) this.approachLine(nose, pitch, frame.camera);
    if (nose) this.noseMark(nose);
    if (flight.airspeed > 5 && frame.withJet) {
      const { x, y, z } = flight.velocity;
      const path = this.project(x, y, z, frame.camera);
      if (path) this.pathMarker(path);
    }

    const cx = this.width / 2;
    const cy = this.height / 2;
    const side = Math.min(this.width * 0.34, 330 * s);
    const knots = indicatedAirspeed(flight.airspeed, flight.position.y) * KNOTS;
    const height = Math.max(0, flight.position.y - frame.parkedHeight) * FEET;
    this.readout(cx - side, cy, Math.round(knots).toString(), 'KIAS', flight.stalled ? RED : GREEN);
    this.readout(cx + side, cy, Math.round(height).toLocaleString('en-US'), 'FT', GREEN);
    const climb = Math.round((flight.velocity.y * FEET * 60) / 100) * 100;
    this.text(`${climb < 0 ? '-' : '+'}${Math.abs(climb)} FPM`, cx + side, cy + 34 * s, 13, 'center');

    const left = cx - side;
    const alpha = flight.alpha * DEG;
    this.text(`M ${flight.mach.toFixed(2)}`, left, cy + 34 * s, 13, 'center');
    this.text(`G ${flight.g.toFixed(1)}`, left, cy + 62 * s, 17, 'center', flight.g > frame.maxG - 0.7 ? AMBER : GREEN);
    this.text(`AOA ${Math.round(alpha) || 0}°`, left, cy + 84 * s, 15, 'center', flight.stalled ? RED : alpha > frame.relaxedAlphaDeg ? AMBER : GREEN);

    if (flight.speedBrake > 0) {
      const opening = flight.speedBrake < 1 ? ` ${Math.round(flight.speedBrake * 100)}%` : '';
      this.text(`SPD BRK${opening}`, left, cy + 110 * s, 15, 'center', AMBER);
    }

    if (height < 500 && !flight.onGround) this.text(`HEIGHT ${Math.round(height)}`, cx + side, cy + 62 * s, 15, 'center');
    const moving = flight.gear > 0 && flight.gear < 1;
    if (flight.gear > 0) this.text(moving ? (frame.gearDown ? 'GEAR ▼' : 'GEAR ▲') : 'GEAR DOWN', left, cy + 134 * s, 15, 'center', moving ? AMBER : GREEN);
    if (flight.flaps > 0) this.text(`FLAPS ${Math.round(flight.flaps * 100)}%`, left, cy + 156 * s, 13, 'center');
    if (frame.wheelsBraked) this.text('WHEEL BRAKES', left, cy + 178 * s, 13, 'center', AMBER);

    this.headingTape(cx, 34 * s, heading);
    this.throttleBar(left - 74 * s, cy, frame);
    if (frame.target) this.targetMark(frame.target, frame.camera);
    if (frame.mouse) this.stickBox(cx, this.height - 62 * s, frame.mouse, frame.steerKey);
    this.warnings(cx, cy, flight, frame);
    this.text(frame.cameraName, 18 * s, this.height - 20 * s, 12, 'left');
    if (frame.stats) this.text(frame.stats, 18 * s, 20 * s, 12, 'left');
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
    const reach = 215 * s;
    for (let mark = Math.ceil((pitch - 40) / 10) * 10; mark <= pitch + 40; mark += 10) {
      if (Math.abs(mark) > 90) continue;
      const y = -Math.tan((mark - pitch) / DEG) * f;
      if (Math.abs(y) > reach) continue;
      const gap = 52 * s;
      const outer = mark === 0 ? 190 * s : 112 * s;
      const tick = mark === 0 ? 0 : (mark > 0 ? 8 : -8) * s;
      const alpha = 1 - 0.7 * (Math.abs(y) / reach) ** 2;
      ctx.globalAlpha = alpha;
      this.stroke(() => {
        for (const d of [-1, 1]) {
          ctx.moveTo(d * gap, y);
          ctx.lineTo(d * outer, y);
          ctx.lineTo(d * outer, y + tick);
        }
      }, GREEN, 1.5, mark < 0 ? [7 * s, 5 * s] : []);
      if (mark !== 0) {
        this.text(`${mark}`, outer + 18 * s, y, 12, 'center');
        this.text(`${mark}`, -outer - 18 * s, y, 12, 'center');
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
        ctx.moveTo(d * 40 * s, y);
        ctx.lineTo(d * 130 * s, y);
      }
    }, AMBER, 1.5, [3 * s, 5 * s]);
    this.text('3°', 146 * s, y, 12, 'center', AMBER);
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
      ctx.moveTo(x - 14 * s, y);
      ctx.lineTo(x - 6 * s, y + 6 * s);
      ctx.lineTo(x, y);
      ctx.lineTo(x + 6 * s, y + 6 * s);
      ctx.lineTo(x + 14 * s, y);
    });
  }

  private pathMarker({ x, y }: { x: number; y: number }): void {
    const { ctx, scale: s } = this;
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

  private readout(x: number, y: number, value: string, unit: string, color: string): void {
    const { ctx, scale: s } = this;
    const w = 88 * s;
    const h = 32 * s;
    ctx.fillStyle = SHADE;
    ctx.fillRect(x - w / 2, y - h / 2, w, h);
    this.stroke(() => ctx.rect(x - w / 2, y - h / 2, w, h), color);
    this.text(value, x, y + s, 20, 'center', color);
    this.text(unit, x, y - 27 * s, 12, 'center');
  }

  private headingTape(cx: number, y: number, heading: number): void {
    const { ctx, scale: s } = this;
    const perDegree = 5 * s;
    const range = 32;
    this.stroke(() => {
      for (let d = Math.ceil((heading - range) / 5) * 5; d <= heading + range; d += 5) {
        const x = cx + (d - heading) * perDegree;
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + (d % 10 === 0 ? 9 : 5) * s);
      }
      ctx.moveTo(cx - 6 * s, y + 20 * s);
      ctx.lineTo(cx, y + 12 * s);
      ctx.lineTo(cx + 6 * s, y + 20 * s);
    });
    const names: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
    for (let d = Math.ceil((heading - range) / 10) * 10; d <= heading + range; d += 10) {
      const h = (d + 360) % 360;
      this.text(names[h] ?? String(h / 10).padStart(2, '0'), cx + (d - heading) * perDegree, y - 11 * s, 12, 'center');
    }
    this.text(String(Math.round(heading) % 360).padStart(3, '0'), cx, y + 32 * s, 15, 'center');
  }

  private throttleBar(x: number, cy: number, frame: HudFrame): void {
    const { ctx, scale: s } = this;
    const h = 130 * s;
    const w = 9 * s;
    const top = cy - h / 2;
    const burning = frame.flight.afterburner > 0.02;
    ctx.fillStyle = SHADE;
    ctx.fillRect(x, top, w, h);
    ctx.fillStyle = burning ? AMBER : GREEN;
    ctx.fillRect(x, top + h * (1 - frame.flight.power), w, h * frame.flight.power);
    this.stroke(() => {
      ctx.rect(x, top, w, h);
      const lever = top + h * (1 - frame.throttle);
      ctx.moveTo(x - 9 * s, lever);
      ctx.lineTo(x - 2 * s, lever);
      const burner = top + h * (1 - frame.afterburnerThreshold);
      ctx.moveTo(x + w, burner);
      ctx.lineTo(x + w + 5 * s, burner);
    });
    this.text(burning ? 'AB' : `${Math.round(frame.throttle * 100)}%`, x + w / 2, top + h + 15 * s, 13, 'center', burning ? AMBER : GREEN);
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

  private warnings(cx: number, cy: number, flight: FlightState, frame: HudFrame): void {
    const s = this.scale;
    if (flight.crashed) {
      this.text('CRASHED', cx, cy - 120 * s, 40, 'center', RED);
      this.text(flight.crashReason, cx, cy - 84 * s, 18, 'center', RED);
      this.text('Starting again. Backspace skips the wait.', cx, cy - 56 * s, 15, 'center');
      return;
    }
    const blink = flight.time % 0.4 < 0.27;
    const height = flight.position.y - frame.parkedHeight;
    // A normal approach also meets the ground in seconds, so with the wheels down only a hard one warns.
    const tooFast = flight.gear < 1 || flight.velocity.y < -frame.maxSinkRate * 1.5;
    const lowAndSlow = height < 250 && flight.airspeed < 110 && flight.velocity.y < -1;
    if (blink && !frame.gearDown && lowAndSlow) this.text('GEAR UP', cx, cy - 150 * s, 30, 'center', RED);
    else if (blink && !flight.onGround && tooFast && timeToGround(height, flight.velocity.y) < 4) {
      this.text('PULL UP', cx, cy - 150 * s, 30, 'center', RED);
    }
    if (frame.gearRefused) this.text('GEAR LOCKED ON THE GROUND', cx, cy - 116 * s, 15, 'center', AMBER);
    const landing = flight.touchdown;
    if (landing && flight.time - landing.time < 7) {
      const grade = landingGrade(landing.sinkRate, frame.maxSinkRate);
      const knots = Math.round(landing.airspeed * KNOTS);
      this.text(`${grade} LANDING`, cx, cy - 90 * s, 20, 'center', grade === 'HARD' ? AMBER : GREEN);
      this.text(`${Math.round(landing.sinkRate * FEET * 60)} FPM  ${knots} KT`, cx, cy - 64 * s, 14, 'center');
    }
    if (blink && flight.stalled) this.text('STALL', cx, cy + 130 * s, 30, 'center', RED);
    else if (!flight.stalled && flight.alpha * DEG > frame.relaxedAlphaDeg + 1) this.text('HIGH AOA', cx, cy + 130 * s, 18, 'center', AMBER);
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
