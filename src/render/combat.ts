import {
  AdditiveBlending, BoxGeometry, Color, DynamicDrawUsage, IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial, Quaternion,
  type Scene, Vector3,
} from 'three';
import type { Combat } from '../sim/combat';
import type { Vec3 } from '../sim/math';

const PUFFS = 160;
/** Length of the streak a round leaves, m. */
const STREAK = 16;
const AHEAD = new Vector3(0, 0, -1);

interface Puff { age: number; life: number; size: number; glows: boolean; position: Vector3; velocity: Vector3 }

/** Rounds, sparks, smoke and explosions. All of one kind are drawn together, and nothing is made while playing. */
export class CombatEffects {
  private readonly streaks: InstancedMesh;
  private readonly smoke: InstancedMesh;
  private readonly fire: InstancedMesh;
  private readonly puffs: Puff[] = Array.from({ length: PUFFS }, () => ({ age: 1, life: 0, size: 0, glows: false, position: new Vector3(), velocity: new Vector3() }));
  private next = 0;
  private trail = 0;
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly still = new Quaternion();
  private readonly at = new Vector3();
  private readonly way = new Vector3();
  private readonly size = new Vector3();

  constructor(scene: Scene, rounds: number) {
    const glow = (color: Color): MeshBasicMaterial => new MeshBasicMaterial({ color, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false });
    this.streaks = new InstancedMesh(new BoxGeometry(0.09, 0.09, STREAK), glow(new Color(1, 0.75, 0.3)), rounds);
    this.smoke = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshLambertMaterial({ color: 0x6b6763 }), PUFFS);
    this.fire = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshBasicMaterial({ color: 0xff9838, fog: false }), PUFFS);
    for (const mesh of [this.streaks, this.smoke, this.fire]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      // They are all over the sky, so one box round them means nothing.
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
    }
  }

  clear(): void {
    for (const puff of this.puffs) puff.life = 0;
    this.streaks.count = this.smoke.count = this.fire.count = 0;
  }

  /** `late` is how far this frame lags the latest step, s. `smoking` is where a damaged jet trails smoke, if one does. */
  update(combat: Combat, late: number, dt: number, smoking: Vector3 | null): void {
    for (const { kind, position } of combat.events.splice(0)) {
      if (kind === 'down') this.explode(position);
      else for (let i = 0; i < 4; i++) this.puff(position, 0.35, kind === 'hit' ? 1.6 : 1, kind === 'hit', 14, i);
    }
    this.trail += dt;
    if (smoking && this.trail > 0.05) {
      this.trail = 0;
      this.puff(smoking, 1.4, 2.2, false, 2, this.next);
    }
    let count = 0;
    for (const { live, position, velocity } of combat.rounds) {
      if (!live) continue;
      this.way.copy(velocity);
      this.at.copy(position).addScaledVector(this.way, -late);
      this.turn.setFromUnitVectors(AHEAD, this.way.normalize());
      this.streaks.setMatrixAt(count++, this.matrix.compose(this.at, this.turn, this.size.setScalar(1)));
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
      this.matrix.compose(puff.position, this.still, this.size.setScalar(Math.max(size, 1e-3)));
      if (puff.glows) this.fire.setMatrixAt(bright++, this.matrix);
      else this.smoke.setMatrixAt(dark++, this.matrix);
    }
    this.smoke.count = dark;
    this.fire.count = bright;
    for (const mesh of [this.streaks, this.smoke, this.fire]) mesh.instanceMatrix.needsUpdate = true;
  }

  private explode(position: Vec3): void {
    for (let i = 0; i < 14; i++) this.puff(position, 0.6 + 0.07 * i, 11, true, 34, i);
    for (let i = 0; i < 22; i++) this.puff(position, 1.8 + 0.09 * i, 9, false, 26, i);
  }

  /** `n` sets the direction: each lies a golden angle from the last, so they spread evenly. */
  private puff(from: Vec3, life: number, size: number, glows: boolean, speed: number, n: number): void {
    const puff = this.puffs[this.next]!;
    this.next = (this.next + 1) % PUFFS;
    const [up, round] = [1 - 2 * ((n * 0.618 + 0.3) % 1), n * 2.4];
    const wide = Math.sqrt(1 - up * up);
    puff.position.copy(from);
    puff.velocity.set(Math.cos(round) * wide, up, Math.sin(round) * wide).multiplyScalar(speed * (0.5 + 0.5 * ((n * 0.37) % 1)));
    Object.assign(puff, { age: 0, life, size: size * (0.7 + 0.5 * ((n * 0.71) % 1)), glows });
  }
}
