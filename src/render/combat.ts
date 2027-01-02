import {
  AdditiveBlending, BoxGeometry, CanvasTexture, Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion,
  type Scene, TetrahedronGeometry, Vector3,
} from 'three';
import { type Combat, type CombatEvent, GUN } from '../sim/combat';
import type { MissileSpec } from '../sim/missile';
import type { Vec3 } from '../sim/math';
import type { Palette } from './haze';
import { sendUsed } from './parts';
import { type Puff, Puffs } from './puffs';

/** Metres between the puffs that a flare, a missile, a burning jet and a flying piece of one leave. */
const APART = { flare: 1.6, missile: 1.9, jet: 1.9, piece: 1.1 } as const;
/** Pieces of jets in the air at one time, and how many one leaves. */
const PIECES = 48;
const BROKEN = 11;
/** Blasts that flash at one time, and how long each does, s. */
const BLASTS = 6;
const BLAST_TIME = 0.28;
/** Glows at the guns: two for each of two jets, and the glow round them in the dark. */
const FLASHES = 6;
/** How long a flash lasts after a round, s. */
const FLASH_TIME = 0.06;
/** Length of the streak a round leaves, m. */
const STREAK = 16;
const AHEAD = new Vector3(0, 0, -1);
const STILL: Vec3 = { x: 0, y: 0, z: 0 };

/** A gun, as it is drawn in this frame. */
export interface Muzzle { position: Vector3; facing: Quaternion; sinceShot: number }

/** What leaves smoke: what it is, where it is now and how fast it goes. */
export interface Smoking { from: object; position: Vec3; velocity: Vec3 }

/** A piece of a jet that flies on, burning. */
interface Piece { live: boolean; age: number; size: number; heat: number; position: Vector3; velocity: Vector3; axis: Vector3; spin: number }

/** A round spot that fades out to its edge. */
function softSpot(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const pen = canvas.getContext('2d')!;
  const fade = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, strength] of [[0, 1], [0.35, 0.75], [0.7, 0.22], [1, 0]] as const) fade.addColorStop(at, `rgba(255, 255, 255, ${strength})`);
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

/** Rounds, sparks, smoke and explosions. All of one kind are drawn together, and nothing is made while playing. */
export class CombatEffects {
  private readonly streaks: InstancedMesh;
  /** Glows: at the guns, the flares, the missiles and in the middle of a blast. */
  private readonly fire: InstancedMesh;
  private readonly puffs: Puffs;
  private readonly chunks: InstancedMesh;
  private readonly pieces: Piece[] = Array.from({ length: PIECES }, () => ({ live: false, age: 0, size: 0, heat: 0, position: new Vector3(), velocity: new Vector3(), axis: new Vector3(), spin: 0 }));
  private nextPiece = 0;
  private readonly blasts = Array.from({ length: BLASTS }, () => ({ age: 1, size: 1, position: new Vector3() }));
  private nextBlast = 0;
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly at = new Vector3();
  private readonly way = new Vector3();
  private readonly size = new Vector3();
  private readonly ours = new Color(1, 0.75, 0.3);
  private readonly flame = new Color(1, 0.9, 0.7);
  private readonly heat = new Color();
  private readonly theirs = new Color(1, 0.25, 0.12);
  /** How far along its way each thing left its last puff, m ago. */
  private readonly since = new WeakMap<object, number>();
  private readonly place = new Vector3();
  private readonly drift = new Vector3();
  private readonly made: Puff = { at: new Vector3(), velocity: new Vector3(), life: 1, from: 1, to: 1, pale: 0, heat: 0, thick: 1, drag: 1.2, rise: 0, slow: 0.03 };

  constructor(scene: Scene, palette: Palette, private readonly ground: (x: number, z: number) => number, rounds: number, private readonly missile: MissileSpec, flares: number, private readonly flareLife: number) {
    const soft = softSpot();
    const glow = (color: Color, map: CanvasTexture | null = null): MeshBasicMaterial => new MeshBasicMaterial({ color, map, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false });
    this.streaks = new InstancedMesh(new BoxGeometry(0.09, 0.09, STREAK), glow(new Color(1, 1, 1)), rounds + missile.count * 2);
    this.fire = new InstancedMesh(new PlaneGeometry(2.6, 2.6), glow(new Color(1, 1, 1), soft), FLASHES + flares * 3 + missile.count * 4 + BLASTS * 2);
    this.chunks = new InstancedMesh(new TetrahedronGeometry(1).scale(1, 0.25, 0.7), new MeshLambertMaterial({ color: 0x35383b }), PIECES);
    this.chunks.instanceMatrix.setUsage(DynamicDrawUsage);
    this.chunks.frustumCulled = false;
    this.chunks.count = 0;
    this.puffs = new Puffs(palette);
    scene.add(this.chunks, this.puffs.mesh);
    // A glow shines through the smoke round it.
    this.fire.renderOrder = 1;
    for (const mesh of [this.streaks, this.fire]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      // They are all over the sky, so one box round them means nothing.
      mesh.frustumCulled = false;
      // Colours from the start: with the first shot a new shader would have to be made, in the middle of the fight.
      mesh.setColorAt(0, this.ours);
      mesh.instanceColor!.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      scene.add(mesh);
    }
  }

  clear(): void {
    this.puffs.clear();
    for (const piece of this.pieces) piece.live = false;
    for (const blast of this.blasts) blast.age = BLAST_TIME;
    this.streaks.count = this.chunks.count = this.fire.count = 0;
  }

  /** `late` is how far this frame lags the latest step, s. `smoking` is where damaged jets trail smoke. `night` is 0 by day and 1 when the lamps are on. */
  update(combat: Combat, events: readonly CombatEvent[], late: number, dt: number, smoking: readonly Smoking[], muzzles: readonly Muzzle[], camera: Quaternion, night: number): void {
    for (const { kind, position } of events) {
      if (kind === 'flare') continue;
      if (kind === 'down') this.explode(position, this.speedAt(combat, position));
      else if (kind === 'blast') this.explode(position, this.speedAt(combat, position), 0.5);
      else if (kind === 'hit') this.puff(position, { life: 0.5, from: 0.5, to: 2, heat: 1, thick: 0.8, drag: 6 }, this.speedAt(combat, position), 9);
      else this.puff(position, { life: 1.3, from: 0.6, to: 3.6, pale: 0.55, thick: 0.6, drag: 3 }, STILL, 9);
    }
    if (dt > 0) for (const { from, position, velocity } of smoking) this.trail(from, position, velocity, dt, APART.jet, { life: 3.4, from: 1.8, to: 8, pale: 0.08, thick: 0.45, rise: 0.8 });
    let count = 0;
    for (const { live, hostile, tracer, age, position, velocity, way } of combat.rounds) {
      // The streak grows out of the gun: it never reaches back past it, into the jet.
      const long = Math.min(STREAK, (age - late) * GUN.speed);
      if (!live || !tracer || long <= 0) continue;
      this.at.copy(position).addScaledVector(this.way.copy(velocity), -late).addScaledVector(this.way.copy(way), -long / 2);
      this.turn.setFromUnitVectors(AHEAD, this.way);
      this.streaks.setColorAt(count, hostile ? this.theirs : this.ours);
      this.streaks.setMatrixAt(count++, this.matrix.compose(this.at, this.turn, this.size.set(1, 1, long / STREAK)));
    }
    let bright = 0;
    for (const missile of [...combat.mine.missiles, ...combat.theirs.missiles]) {
      const { live, age, position, velocity } = missile;
      if (!live) continue;
      this.at.copy(position).addScaledVector(this.way.copy(velocity), -late);
      this.turn.setFromUnitVectors(AHEAD, this.way.normalize());
      if (age >= this.missile.burn) continue;
      // The flame stands at its tail. Two puffs a time leave no gaps in the trail at this speed.
      this.at.addScaledVector(this.way, -2.6);
      this.streaks.setColorAt(count, this.flame);
      this.streaks.setMatrixAt(count++, this.matrix.compose(this.at, this.turn, this.size.set(3, 3, 0.13)));
      // White hot where it leaves, in a wide orange glow.
      for (const [size, r, g, b] of [[2.1, 0.5, 0.2, 0.06], [0.8, 2.2, 1.7, 1.2]] as const) this.glow(bright++, this.at, camera, size * (0.94 + 0.06 * Math.sin(age * 211)), r, g, b);
      if (dt > 0) this.trail(missile, this.at, velocity, Math.min(dt, age), APART.missile, { life: 5, from: 1.5, to: 7, pale: 0.9, thick: 0.5 });
    }
    const flares = [combat.myFlares, combat.theirFlares].flatMap((side) => side?.flares.filter((f) => f.live) ?? []);
    if (dt > 0) for (const flare of flares) {
      const { age, position, velocity } = flare;
      this.trail(flare, this.at.copy(position).addScaledVector(this.way.copy(velocity), -late), velocity, Math.min(dt, age), APART.flare, { life: 2.2, from: 0.9, to: 3.2, pale: 0.95, thick: 0.5 });
    }
    this.streaks.count = count;
    this.fly(dt);
    this.puffs.step(dt);
    for (const blast of this.blasts) {
      if (blast.age >= BLAST_TIME) continue;
      const left = 1 - blast.age / BLAST_TIME;
      blast.age += dt;
      this.glow(bright++, blast.position, camera, blast.size * (9 - 3 * left), 1.7 * left * left, 0.9 * left * left, 0.4 * left * left);
      this.glow(bright++, blast.position, camera, blast.size * 3.4, 3 * left, 2.6 * left, 2 * left);
    }
    for (const { position, facing, sinceShot } of muzzles) {
      if (sinceShot > FLASH_TIME) continue;
      // It flickers with every round. Above 1 the middle is white hot.
      const strength = 1 - 0.6 * sinceShot / FLASH_TIME;
      // The same flash looks far brighter to an eye used to the dark, and lights up the air round it.
      const power = strength * (1.2 + 0.8 * night);
      const spread = 1 + 0.3 * night;
      for (const [ahead, size, r, g, b] of [[0.15, 0.36 * spread, 1, 0.75, 0.36], [0.75, 0.23 * spread, 1, 0.75, 0.36], [0.45, 1.15 * night, 0.2, 0.1, 0.035]] as const) {
        if (!size) continue;
        this.at.copy(AHEAD).applyQuaternion(facing).multiplyScalar(ahead).add(position);
        this.fire.setColorAt(bright, this.heat.setRGB(r * power, g * power, b * power));
        this.fire.setMatrixAt(bright++, this.matrix.compose(this.at, camera, this.size.setScalar(size * strength)));
      }
    }
    for (const { age, position, velocity } of flares) {
      this.at.copy(position).addScaledVector(this.way.copy(velocity), -late);
      // White hot in a wide warm glow, flickering, and gone out at the end.
      const strength = Math.min(1, age * 12, (this.flareLife - age) * 2.5) * (0.85 + 0.15 * Math.sin(age * 90));
      for (const [size, r, g, b] of [[5, 0.09, 0.035, 0.012], [1.7, 0.5, 0.23, 0.07], [0.6, 2.4, 2.1, 1.7]] as const) {
        this.fire.setColorAt(bright, this.heat.setRGB(r * strength, g * strength, b * strength));
        this.fire.setMatrixAt(bright++, this.matrix.compose(this.at, camera, this.size.setScalar(Math.max(1e-3, size * strength))));
      }
    }
    this.fire.count = bright;
    for (const mesh of [this.streaks, this.fire, this.chunks]) sendUsed(mesh);
  }

  private glow(n: number, at: Vector3, camera: Quaternion, size: number, r: number, g: number, b: number): void {
    this.fire.setColorAt(n, this.heat.setRGB(r, g, b));
    this.fire.setMatrixAt(n, this.matrix.compose(at, camera, this.size.setScalar(Math.max(1e-3, size))));
  }

  /** How fast the jet there was going: what is left of it goes on that way. */
  private speedAt({ me, foe }: Combat, at: Vec3): Vec3 {
    const [mine, theirs] = [me, foe].map(({ sim: { flight } }) => Math.hypot(flight.position.x - at.x, flight.position.y - at.y, flight.position.z - at.z));
    return Math.min(mine!, theirs!) > 60 ? STILL : (mine! < theirs! ? me : foe).sim.flight.velocity;
  }

  private explode(position: Vec3, speed: Vec3, size = 1): void {
    const blast = this.blasts[this.nextBlast]!;
    this.nextBlast = (this.nextBlast + 1) % BLASTS;
    blast.position.copy(position);
    Object.assign(blast, { age: 0, size });
    const any = Math.random;
    // Fuel burning in a ball that rolls outwards, slows down at once and turns to soot, and soot that hangs in the sky.
    for (let i = 0; i < 34; i++) this.puff(position, { life: (1.5 + 2 * any()) * (0.6 + 0.4 * size), from: 5 * size, to: (12 + 9 * any()) * size, heat: 0.85 + 0.35 * any(), thick: 0.9, drag: 2.8, rise: 1.5 }, speed, 46 * size);
    for (let i = 0; i < 18; i++) this.puff(position, { life: (4.5 + 4.5 * any()) * (0.5 + 0.5 * size), from: 5 * size, to: (17 + 11 * any()) * size, heat: 0, thick: 0.6, drag: 2.6, rise: 2, slow: 0.22 }, speed, 34 * size);
    if (size < 1) return;
    for (let i = 0; i < BROKEN; i++) {
      const piece = this.pieces[this.nextPiece]!;
      this.nextPiece = (this.nextPiece + 1) % PIECES;
      piece.position.copy(position);
      this.scatter(piece.velocity, 25 + 70 * any()).addScaledVector(this.way.copy(speed), 0.75);
      this.scatter(piece.axis, 1);
      Object.assign(piece, { live: true, age: 0, size: 0.35 + 1.1 * any() ** 2, heat: Math.max(0, 1.7 * any() - 0.8), spin: 4 + 14 * any() });
    }
  }

  /** The pieces fall, tumbling and smoking, until they reach the ground. */
  private fly(dt: number): void {
    let count = 0;
    for (const piece of this.pieces) {
      if (!piece.live) continue;
      piece.age += dt;
      piece.velocity.multiplyScalar(Math.exp(-0.45 * dt)).y -= 9.81 * dt;
      piece.position.addScaledVector(piece.velocity, dt);
      piece.live = piece.age < 14 && piece.position.y > this.ground(piece.position.x, piece.position.z);
      if (!piece.live) continue;
      const burns = piece.heat - piece.age * 0.3;
      if (dt > 0 && burns > 0) this.trail(piece, piece.position, piece.velocity, dt, APART.piece, { life: 1.2 + 1.5 * burns, from: 1.2 + 0.5 * piece.size, to: 2.6 + 1.8 * piece.size, heat: Math.min(0.75, burns + 0.15), thick: 0.5 * Math.min(1, burns * 2), pale: 0.05 });
      this.chunks.setMatrixAt(count++, this.matrix.compose(piece.position, this.turn.setFromAxisAngle(piece.axis, piece.age * piece.spin), this.size.setScalar(piece.size)));
    }
    this.chunks.count = count;
  }

  /** Puffs evenly along the way since the last picture, however many pictures there are in a second. */
  private trail(from: object, position: Vec3, velocity: Vec3, dt: number, apart: number, look: Partial<Puff>): void {
    const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    let back = Math.min((this.since.get(from) ?? 0) + speed * dt, 60 * apart);
    for (; back >= apart; back -= apart) this.puff(this.place.copy(position).addScaledVector(this.drift.copy(velocity), -(back - apart) / speed), look, STILL, 0.9);
    this.since.set(from, back);
  }

  /** One puff that leaves `at` in any direction with up to this much `speed`, carried along by what it came from. */
  private puff(at: Vec3, look: Partial<Puff>, carried: Vec3, speed: number): void {
    this.scatter(this.made.velocity, speed * Math.cbrt(Math.random())).add(this.drift.copy(carried));
    this.made.at.copy(at);
    this.puffs.add({ ...this.made, ...look });
  }

  private scatter(out: Vector3, length: number): Vector3 {
    const [up, round] = [1 - 2 * Math.random(), Math.PI * 2 * Math.random()];
    const wide = Math.sqrt(1 - up * up);
    return out.set(Math.cos(round) * wide, up, Math.sin(round) * wide).multiplyScalar(length);
  }
}
