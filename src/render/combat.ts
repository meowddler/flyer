import {
  AdditiveBlending, BoxGeometry, CanvasTexture, Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion,
  type Scene, Vector3,
} from 'three';
import { type Combat, type CombatEvent, GUN } from '../sim/combat';
import type { MissileSpec } from '../sim/missile';
import type { Vec3 } from '../sim/math';
import { ROCKET } from '../sim/rockets';
import { sendUsed } from './parts';

const PUFFS = 10000;
/** Smoke of burning jets and rockets, and the white smoke of flares. */
const [SOOT, WHITE] = [new Color(0x55514d), new Color(0xd9d6d0)];
/** Metres between the puffs a flare leaves. */
const FLARE_PUFFS = 1.3;
/** Glows at the guns: two for each of two jets, and the glow round them in the dark. */
const FLASHES = 6;
/** How long a flash lasts after a round, s. */
const FLASH_TIME = 0.06;
/** Length of the streak a round leaves, m. */
const STREAK = 16;
const AHEAD = new Vector3(0, 0, -1);

/** A gun, as it is drawn in this frame. */
export interface Muzzle { position: Vector3; facing: Quaternion; sinceShot: number }

interface Puff { age: number; life: number; size: number; glows: boolean; pale: boolean; position: Vector3; velocity: Vector3 }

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
  private readonly smoke: InstancedMesh;
  private readonly fire: InstancedMesh;
  private readonly puffs: Puff[] = Array.from({ length: PUFFS }, () => ({ age: 1, life: 0, size: 0, glows: false, pale: false, position: new Vector3(), velocity: new Vector3() }));
  private next = 0;
  private trail = 0;
  private smokeTrail = 0;
  private flareTrail = 0;
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly at = new Vector3();
  private readonly way = new Vector3();
  private readonly size = new Vector3();
  private readonly ours = new Color(1, 0.75, 0.3);
  private readonly flame = new Color(1, 0.9, 0.7);
  private readonly heat = new Color();
  private readonly theirs = new Color(1, 0.25, 0.12);

  constructor(scene: Scene, rounds: number, private readonly missile: MissileSpec, flares: number, private readonly flareLife: number) {
    const soft = softSpot();
    const glow = (color: Color, map: CanvasTexture | null = null): MeshBasicMaterial => new MeshBasicMaterial({ color, map, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false });
    this.streaks = new InstancedMesh(new BoxGeometry(0.09, 0.09, STREAK), glow(new Color(1, 1, 1)), rounds + missile.count * 2);
    this.smoke = new InstancedMesh(new PlaneGeometry(2.6, 2.6), new MeshBasicMaterial({ map: soft, transparent: true, opacity: 0.6, depthWrite: false }), PUFFS);
    this.fire = new InstancedMesh(new PlaneGeometry(2.6, 2.6), glow(new Color(1, 1, 1), soft), PUFFS + FLASHES + flares * 3);
    for (const mesh of [this.streaks, this.smoke, this.fire]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      // They are all over the sky, so one box round them means nothing.
      mesh.frustumCulled = false;
      // Colours from the start: with the first shot a new shader would have to be made, in the middle of the fight.
      mesh.setColorAt(0, SOOT);
      mesh.instanceColor!.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      scene.add(mesh);
    }
  }

  clear(): void {
    for (const puff of this.puffs) puff.life = 0;
    this.streaks.count = this.smoke.count = this.fire.count = 0;
  }

  /** `late` is how far this frame lags the latest step, s. `smoking` is where damaged jets trail smoke. `night` is 0 by day and 1 when the lamps are on. */
  update(combat: Combat, events: readonly CombatEvent[], late: number, dt: number, smoking: readonly Vector3[], muzzles: readonly Muzzle[], camera: Quaternion, night: number): void {
    for (const { kind, position } of events) {
      if (kind === 'flare') continue;
      if (kind === 'down') this.explode(position);
      else if (kind === 'blast') this.explode(position, 0.55);
      // The gun is so fast that one spark for each round is plenty.
      else this.puff(position, 0.35, kind === 'hit' ? 1.6 : 1, kind === 'hit', 14, this.next);
    }
    this.trail += dt;
    if (this.trail > 0.05) {
      this.trail = 0;
      for (const place of smoking) this.puff(place, 1.4, 2.2, false, 2, this.next);
    }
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
    this.smokeTrail += dt;
    const smokes = this.smokeTrail > 0.011;
    if (smokes) this.smokeTrail = 0;
    for (const { live, age, position, velocity, way } of combat.rockets) {
      if (!live) continue;
      const burning = age < ROCKET.burn;
      this.at.copy(position).addScaledVector(this.way.copy(velocity), -late);
      if (smokes && dt > 0) this.puff(this.at, burning ? 1.1 : 0.5, burning ? 1.5 : 0.7, false, 1.2, this.next);
      this.turn.setFromUnitVectors(AHEAD, this.way.copy(way));
      this.streaks.setColorAt(count, burning ? this.flame : this.ours);
      this.streaks.setMatrixAt(count++, this.matrix.compose(this.at, this.turn, this.size.set(burning ? 4 : 2, burning ? 4 : 2, burning ? 0.32 : 0.16)));
    }
    for (const { live, age, position, velocity } of [...combat.mine.missiles, ...combat.theirs.missiles]) {
      if (!live) continue;
      this.at.copy(position).addScaledVector(this.way.copy(velocity), -late);
      this.turn.setFromUnitVectors(AHEAD, this.way.normalize());
      if (age >= this.missile.burn) continue;
      // The flame stands at its tail. Two puffs a time leave no gaps in the trail at this speed.
      this.at.addScaledVector(this.way, -2.6);
      this.streaks.setColorAt(count, this.flame);
      this.streaks.setMatrixAt(count++, this.matrix.compose(this.at, this.turn, this.size.set(3, 3, 0.13)));
      if (smokes && dt > 0) for (const back of [0, dt / 2]) this.puff(this.at.addScaledVector(this.way.copy(velocity), -back), 2.8, 2.5, false, 0.8, this.next);
    }
    this.flareTrail += dt;
    const flares = [combat.myFlares, combat.theirFlares].flatMap((side) => side?.flares.filter((f) => f.live) ?? []);
    if (this.flareTrail > 0.015) {
      // Evenly along the way since the last time, so that the trails have no gaps.
      for (const { age, position, velocity } of flares) {
        const gone = Math.min(this.flareTrail, age) * this.way.copy(velocity).length();
        for (let back = 0; back < gone; back += FLARE_PUFFS) this.puff(this.at.copy(position).addScaledVector(this.way, -late - back / Math.max(1, this.way.length())), 1.7, 1.5, false, 0.8, this.next, true);
      }
      this.flareTrail = 0;
    }
    this.streaks.count = count;
    let [dark, bright] = [0, 0];
    for (const puff of this.puffs) {
      if (puff.age >= puff.life) continue;
      puff.age += dt;
      const t = Math.min(1, puff.age / puff.life);
      puff.position.addScaledVector(puff.velocity, dt);
      // Swells at once, then shrinks away.
      const size = puff.size * Math.min(1, 0.3 + t * 4) * (1 - t * t);
      this.matrix.compose(puff.position, camera, this.size.setScalar(Math.max(size, 1e-3)));
      if (puff.glows) {
        // It cools from yellow to dark red as it fades.
        this.fire.setColorAt(bright, this.heat.setRGB(1 - t * t, 0.55 * (1 - t) ** 1.5, 0.18 * (1 - t) ** 3));
        this.fire.setMatrixAt(bright++, this.matrix);
      } else {
        this.smoke.setColorAt(dark, puff.pale ? WHITE : SOOT);
        this.smoke.setMatrixAt(dark++, this.matrix);
      }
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
      for (const [size, r, g, b] of [[5, 0.09, 0.035, 0.012], [1.7, 0.5, 0.23, 0.07], [0.6, 1, 0.92, 0.75]] as const) {
        this.fire.setColorAt(bright, this.heat.setRGB(r * strength, g * strength, b * strength));
        this.fire.setMatrixAt(bright++, this.matrix.compose(this.at, camera, this.size.setScalar(Math.max(1e-3, size * strength))));
      }
    }
    this.smoke.count = dark;
    this.fire.count = bright;
    for (const mesh of [this.streaks, this.smoke, this.fire]) sendUsed(mesh);
  }

  private explode(position: Vec3, size = 1): void {
    for (let i = 0; i < 14; i++) this.puff(position, 0.6 + 0.07 * i, 11 * size, true, 34 * size, i);
    for (let i = 0; i < 22; i++) this.puff(position, (1.8 + 0.09 * i) * size, 9 * size, false, 26 * size, i);
  }

  /** `n` sets the direction: each lies a golden angle from the last, so they spread evenly. */
  private puff(from: Vec3, life: number, size: number, glows: boolean, speed: number, n: number, pale = false): void {
    const puff = this.puffs[this.next]!;
    this.next = (this.next + 1) % PUFFS;
    const [up, round] = [1 - 2 * ((n * 0.618 + 0.3) % 1), n * 2.4];
    const wide = Math.sqrt(1 - up * up);
    puff.position.copy(from);
    puff.velocity.set(Math.cos(round) * wide, up, Math.sin(round) * wide).multiplyScalar(speed * (0.5 + 0.5 * ((n * 0.37) % 1)));
    Object.assign(puff, { age: 0, life, size: size * (0.7 + 0.5 * ((n * 0.71) % 1)), glows, pale });
  }
}
