import { MAP_SIZE, MAP_SPAN } from '../render/map-picture';
import { type Airfield, fromOutpost, type Spot } from '../sim/airfield';
import { CANYONS } from '../sim/canyons';
import { type Drop, dropAt, type DropHeight } from '../sim/drop';
import { MAP } from '../sim/terrain';
import { element } from './menu';

/** Something that is somewhere now: the player or the enemy. `heading` is clockwise from north, rad. */
export interface Mark { kind: 'me' | 'enemy'; x: number; z: number; heading: number }

/** What the canyons are called, and other names on the map, km from the airbase. */
const CANYON_NAMES: Record<string, string> = {
  main: 'Main canyon', west: 'West canyon', north: 'North canyon', loop: 'Loop canyon', valley: 'Great valley', east: 'East canyon', south: 'South canyon',
};
const NAMES: readonly (readonly [text: string, x: number, z: number])[] = [
  ['AIRBASE', 1.3, 2.3], ['West mountains', -14, 1], ['North mountains', 2.5, -29], ['Snow mountains', 32, -16.5], ['The strait', 9.6, 5.4], ['Green plain', 20.5, 9.8], ['MOUNTAIN BASE', 26.5, -3.7],
];
export const canyonName = (run: number): string => CANYON_NAMES[CANYONS[run]!.name] ?? CANYONS[run]!.name;

/** From a spot on a square map `side` wide to the land, m, and back. */
export const toLand = (px: number, py: number, side: number): { x: number; z: number } =>
  ({ x: MAP.x + (px / side - 0.5) * MAP_SPAN, z: MAP.z + (py / side - 0.5) * MAP_SPAN });
export const toMap = (x: number, z: number, side: number): { px: number; py: number } =>
  ({ px: ((x - MAP.x) / MAP_SPAN + 0.5) * side, py: ((z - MAP.z) / MAP_SPAN + 0.5) * side });
const degrees = (heading: number): string => String((Math.round((heading * 180) / Math.PI / 5) * 5 + 720) % 360 || 360).padStart(3, '0');

export interface MapActions {
  drop: (drop: Drop) => void;
  back: () => void;
}

/** The whole land from above. In a free flight the player clicks where to fly from, and drags for the way to go. */
export class MapPage {
  private readonly root = element('map');
  private readonly canvas = element<HTMLCanvasElement>('map-view');
  private readonly note = element('map-note');
  private readonly go = element<HTMLButtonElement>('map-go');
  private readonly heights = [...document.querySelectorAll<HTMLInputElement>('input[name="drop-height"]')];
  /** The land from above. The cockpits' moving maps show pieces of it. */
  readonly picture = document.createElement('canvas');
  private rows = 0;
  /** The parts of each canyon that lie in the land, and not out in the sea. */
  private readonly lines: { x: number; z: number }[][];
  private marks: readonly Mark[] = [];
  private free = true;
  /** Where the player has clicked, and the way they have dragged. */
  private picked: { x: number; z: number; heading: number | null } | null = null;
  private drop: Drop | null = null;
  private held: { px: number; py: number } | null = null;

  constructor(private readonly field: Airfield, private readonly on: MapActions) {
    const wet = (x: number, z: number): boolean => field.land?.isWater(x, z) ?? false;
    this.lines = CANYONS.map(({ pieces }) => pieces.filter(({ x, z, dx, dz }) => !(wet(x + dz * 330, z - dx * 330) && wet(x - dz * 330, z + dx * 330))));
    this.picture.width = this.picture.height = MAP_SIZE;
    const { canvas } = this;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.free || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      this.held = this.at(e);
      this.picked = { ...toLand(this.held.px, this.held.py, canvas.clientWidth), heading: null };
      this.choose();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.held || !this.picked) return;
      const { px, py } = this.at(e);
      const [dx, dy] = [px - this.held.px, py - this.held.py];
      this.picked.heading = Math.hypot(dx, dy) < 10 ? null : Math.atan2(dx, -dy);
      this.choose();
    });
    const lift = (): void => { this.held = null; };
    canvas.addEventListener('pointerup', lift);
    canvas.addEventListener('pointercancel', lift);
    canvas.addEventListener('dblclick', () => this.leave());
    for (const input of this.heights) input.addEventListener('input', () => this.choose());
    this.go.addEventListener('click', () => this.leave());
    element('map-back').addEventListener('click', on.back);
    window.addEventListener('resize', () => this.draw());
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  /** `free` when the player may choose a place, and not only look. */
  show(marks: readonly Mark[], free: boolean): void {
    this.marks = marks;
    this.free = free;
    this.root.hidden = false;
    this.root.classList.toggle('look', !free);
    if (!free) this.picked = this.drop = null;
    element('map-choice').hidden = this.go.hidden = !free;
    this.choose();
    (this.drop ? this.go : element('map-back')).focus();
  }

  hide(): void {
    this.root.hidden = true;
    this.held = null;
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** A strip of the picture is ready. */
  fill(from: number, pixels: Uint8ClampedArray<ArrayBuffer>): void {
    this.picture.getContext('2d')!.putImageData(new ImageData(pixels, MAP_SIZE), 0, from);
    this.rows += pixels.length / 4 / MAP_SIZE;
    if (this.open) this.choose();
  }

  private leave(): void {
    if (this.drop) this.on.drop(this.drop);
  }

  private at(e: PointerEvent): { px: number; py: number } {
    const box = this.canvas.getBoundingClientRect();
    return { px: e.clientX - box.left, py: e.clientY - box.top };
  }

  private choose(): void {
    const { picked } = this;
    const height = (this.heights.find((h) => h.checked)?.value ?? 'low') as DropHeight;
    this.drop = picked && dropAt(this.field, picked.x, picked.z, picked.heading, height);
    this.go.disabled = !this.drop;
    if (this.rows < MAP_SIZE) this.note.textContent = 'Drawing the map.';
    else if (!this.free) this.note.textContent = 'You are the yellow arrow, the enemy is the red one. In Free flight you can start anywhere on this map.';
    else if (!this.drop) this.note.textContent = 'Click where you want to fly. Drag to choose the direction.';
    else {
      const { canyon, spawn } = this.drop;
      const place = canyon !== null ? `Inside the ${canyonName(canyon)}` : height === 'low' ? 'Low over the land' : `${height === 'medium' ? '5,000' : '16,000'} feet above the land`;
      this.note.textContent = `${place}, heading ${degrees(spawn.heading)}, ${Math.round((spawn.airspeed * 1.943844) / 10) * 10} knots.`;
    }
    this.draw();
  }

  private draw(): void {
    if (!this.open) return;
    const { canvas } = this;
    const side = canvas.clientWidth;
    const ratio = Math.min(window.devicePixelRatio, 2);
    canvas.width = canvas.height = Math.round(side * ratio);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(ratio, ratio);
    ctx.fillStyle = '#16324a';
    ctx.fillRect(0, 0, side, side);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.picture, 0, 0, side, side);
    ctx.lineCap = ctx.lineJoin = 'round';

    const chosen = this.drop?.canyon ?? null;
    this.lines.forEach((line, run) => {
      ctx.beginPath();
      for (const { x, z } of line) {
        const { px, py } = toMap(x, z, side);
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = run === chosen ? '#ffc861' : 'rgba(255, 236, 200, 0.4)';
      ctx.lineWidth = run === chosen ? 2.5 : 1.2;
      ctx.stroke();
    });
    // The bases: the wall, and the runways inside.
    const outline = (field: Airfield, place: (x: number, z: number) => Spot): void => {
      ctx.beginPath();
      for (const [x, z] of field.boundary) {
        const { px, py } = toMap(...place(x, z), side);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.lineWidth = 2;
      for (const { minX, maxX, minZ, maxZ } of field.runways) {
        const [a, b] = [toMap(...place((minX + maxX) / 2, minZ), side), toMap(...place((minX + maxX) / 2, maxZ), side)];
        ctx.beginPath();
        ctx.moveTo(a.px, a.py);
        ctx.lineTo(b.px, b.py);
        ctx.stroke();
      }
    };
    outline(this.field, (x, z) => [x, z]);
    for (const o of this.field.others ?? []) outline(o.field, (x, z) => fromOutpost(o, x, z));

    const size = side < 560 ? 10 : 13;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const write = (text: string, px: number, py: number, color: string): void => {
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(10, 18, 24, 0.75)';
      ctx.strokeText(text, px, py);
      ctx.fillStyle = color;
      ctx.fillText(text, px, py);
    };
    ctx.font = `600 ${size}px Bahnschrift, system-ui, sans-serif`;
    for (const [text, x, z] of NAMES) {
      const { px, py } = toMap(x * 1000, z * 1000, side);
      write(text, px, py, '#fff');
    }
    CANYONS.forEach(({ pieces }, run) => {
      const { x, z, dx, dz } = pieces[Math.floor(pieces.length * (LABELS[CANYONS[run]!.name] ?? 0.5))]!;
      const { px, py } = toMap(x, z, side);
      // Beside the line, along it as far as it can be read.
      ctx.save();
      ctx.translate(px, py);
      let turn = Math.atan2(dz, dx);
      if (Math.cos(turn) < 0) turn += Math.PI;
      ctx.rotate(turn);
      write(canyonName(run), 0, -size, run === chosen ? '#ffc861' : '#ffe9c4');
      ctx.restore();
    });

    for (const { kind, x, z, heading } of this.marks) this.arrow(ctx, toMap(x, z, side), heading, kind === 'me' ? '#ffd23c' : '#ff6257', 9);
    if (this.drop) {
      const { position, heading } = this.drop.spawn;
      const spot = toMap(position.x, position.z, side);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(spot.px, spot.py, 15, 0, 7);
      ctx.moveTo(spot.px + Math.sin(heading) * 15, spot.py - Math.cos(heading) * 15);
      ctx.lineTo(spot.px + Math.sin(heading) * 42, spot.py - Math.cos(heading) * 42);
      ctx.stroke();
      this.arrow(ctx, spot, heading, '#fff', 9);
    }
  }

  private arrow(ctx: CanvasRenderingContext2D, { px, py }: { px: number; py: number }, heading: number, color: string, size: number): void {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(heading);
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.7, size * 0.8);
    ctx.lineTo(0, size * 0.4);
    ctx.lineTo(-size * 0.7, size * 0.8);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.strokeStyle = '#0a1218';
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

/** Where along each canyon its name stands, as a share of its length. */
const LABELS: Record<string, number> = { main: 0.78, west: 0.62, north: 0.72, loop: 0.55, valley: 0.28, east: 0.4, south: 0.5 };
