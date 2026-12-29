import type { AircraftSpec } from './aircraft';
import { inBuilding } from './airfield';
import { Drone } from './drone';
import type { FlightState, Spawn } from './flight';
import { addScaled, copyVec, length, normalize, rotate, type Vec3, vec3 } from './math';
import { Simulation, STEP } from './simulation';

/** One simple gun for every jet, made for play and not after a real one. */
export const GUN = {
  /** Added to the jet's own speed, m/s. */
  speed: 900,
  /** Rounds a second. */
  rate: 20,
  rounds: 400,
  /** Seconds a round flies. */
  life: 1.7,
  /** How fast rounds fall, m/s². */
  drop: 9.81,
  /** Rounds cross the line of the nose this far ahead, m. */
  meet: 600,
  /** Of a jet's 100 points. */
  damage: 10,
} as const;
/** A round this near a jet's middle hits it, m: forgiving. */
const HIT_RADIUS = 9;
/** Two jets this near have run into each other, m. */
const TOUCH_RADIUS = 11;
const FULL_HEALTH = 100;
/** The next opponent appears this far ahead of the player, and never lower than this, m. */
const AHEAD = 2500;
const LOWEST = 900;
/** One left this far behind is brought back, m. */
const LOST = 25_000;

export interface Round {
  live: boolean;
  age: number;
  position: Vec3;
  velocity: Vec3;
}

export interface CombatEvent {
  kind: 'hit' | 'down' | 'ground';
  position: Vec3;
}

/** The player's gun, one opponent and what the rounds do. Runs in fixed steps, like the flight. */
export class Combat {
  readonly rounds: Round[] = Array.from({ length: Math.ceil(GUN.rate * GUN.life) + 1 }, () => ({ live: false, age: 0, position: vec3(), velocity: vec3() }));
  /** What has happened since the list was last emptied, for the effects. Old news is dropped. */
  readonly events: CombatEvent[] = [];
  readonly enemy: Simulation;
  health = FULL_HEALTH;
  ammo: number = GUN.rounds;
  kills = 0;
  /** Seconds of flight since the last round left and since one last hit. */
  sinceShot = Infinity;
  sinceHit = Infinity;
  private wait = 0;
  private drone: Drone;
  private playerSpawns: number;
  private enemySpawns: number;

  constructor(private readonly player: Simulation, enemy: AircraftSpec) {
    this.enemy = new Simulation(enemy, this.spawnAhead(), player.field);
    this.drone = new Drone(this.enemy.spawn.position.y);
    this.playerSpawns = player.spawnCount;
    this.enemySpawns = this.enemy.spawnCount;
  }

  /** Advance one fixed step, after the player's own. */
  step(firing: boolean): void {
    const { player, enemy } = this;
    if (player.spawnCount !== this.playerSpawns) this.restart();
    if (enemy.flight.crashed || apart(enemy.flight, player.flight) > LOST) enemy.spawn = this.spawnAhead();
    if (!enemy.flight.crashed && apart(enemy.flight, player.flight) > LOST) enemy.respawn();
    enemy.step(this.drone.next(enemy.flight, STEP));
    if (enemy.spawnCount !== this.enemySpawns) this.renew();

    this.wait = Math.max(0, this.wait - STEP);
    this.sinceShot += STEP;
    this.sinceHit += STEP;
    if (firing && this.ammo > 0 && this.wait < STEP / 2 && !player.flight.crashed) this.fire();
    for (const round of this.rounds) if (round.live) this.fly(round);

    if (!enemy.flight.crashed && !player.flight.crashed && apart(enemy.flight, player.flight) < TOUCH_RADIUS) {
      this.destroy(player.flight, 'HIT THE OTHER JET');
      this.destroy(enemy.flight, 'HIT THE OTHER JET');
    }
  }

  private restart(): void {
    this.playerSpawns = this.player.spawnCount;
    this.ammo = GUN.rounds;
    this.sinceShot = this.sinceHit = Infinity;
    for (const round of this.rounds) round.live = false;
    this.enemy.spawn = this.spawnAhead();
    this.enemy.respawn();
    this.renew();
  }

  private renew(): void {
    this.enemySpawns = this.enemy.spawnCount;
    this.health = FULL_HEALTH;
    this.drone = new Drone(this.enemy.spawn.position.y);
  }

  private spawnAhead(): Spawn {
    const { position: p, orientation } = this.player.flight;
    const nose = rotate(vec3(), orientation, vec3(0, 0, -1));
    const heading = Math.atan2(nose.x, -nose.z);
    return {
      position: vec3(p.x + Math.sin(heading) * AHEAD, Math.max(LOWEST, p.y + 100), p.z - Math.cos(heading) * AHEAD), heading, airspeed: 170, throttle: 0.6,
    };
  }

  private fire(): void {
    const { flight, spec } = this.player;
    const round = this.rounds.find((r) => !r.live);
    if (!round) return;
    const [x, y, z] = spec.gunPort;
    addScaled(copyVec(round.position, flight.position), rotate(vec3(), flight.orientation, vec3(x, y, z)), 1);
    const way = normalize(rotate(vec3(), flight.orientation, vec3(-x, -y, -GUN.meet - z)));
    addScaled(copyVec(round.velocity, flight.velocity), way, GUN.speed);
    round.age = 0;
    round.live = true;
    this.ammo--;
    this.wait = 1 / GUN.rate;
    this.sinceShot = 0;
  }

  private fly(round: Round): void {
    const { enemy } = this;
    const from = copyVec(vec3(), round.position);
    round.velocity.y -= GUN.drop * STEP;
    addScaled(round.position, round.velocity, STEP);
    round.age += STEP;
    if (round.age > GUN.life) round.live = false;
    const { x, y, z } = round.position;
    if (y < 0 || inBuilding(this.player.field, x, y, z)) {
      round.live = false;
      this.tell('ground', vec3(x, Math.max(0, y), z));
    } else if (!enemy.flight.crashed && passes(from, round.position, enemy.previousPosition, enemy.flight.position) < HIT_RADIUS) {
      round.live = false;
      this.health = Math.max(0, this.health - GUN.damage);
      this.sinceHit = 0;
      if (this.health > 0) this.tell('hit', enemy.flight.position);
      else {
        this.kills++;
        this.ammo = GUN.rounds;
        this.destroy(enemy.flight, 'SHOT DOWN');
      }
    }
  }

  private destroy(flight: FlightState, reason: string): void {
    flight.crashed = true;
    flight.crashReason = reason;
    this.tell('down', flight.position);
  }

  private tell(kind: CombatEvent['kind'], position: Vec3): void {
    if (this.events.length >= 32) this.events.shift();
    this.events.push({ kind, position: copyVec(vec3(), position) });
  }
}

const apart = (a: FlightState, b: FlightState): number => length(addScaled(copyVec(vec3(), a.position), b.position, -1));

/** How near two things came while one went from `a` to `b` and the other from `c` to `d`. */
function passes(a: Vec3, b: Vec3, c: Vec3, d: Vec3): number {
  const start = addScaled(copyVec(vec3(), a), c, -1);
  const way = addScaled(addScaled(copyVec(vec3(), b), d, -1), start, -1);
  const long = way.x ** 2 + way.y ** 2 + way.z ** 2;
  const t = long > 0 ? Math.max(0, Math.min(1, -(start.x * way.x + start.y * way.y + start.z * way.z) / long)) : 0;
  return length(addScaled(start, way, t));
}

/** The circle to fly the nose onto: ahead of a jet that crosses, by as far as it moves while the rounds are on their way. */
export function aimPoint(shooter: Pick<FlightState, 'position' | 'velocity'>, target: Pick<FlightState, 'position' | 'velocity'>): { point: Vec3; time: number } {
  const away = vec3();
  let time = 0;
  for (let i = 0; i < 3; i++) {
    for (const axis of ['x', 'y', 'z'] as const) {
      away[axis] = target.position[axis] - shooter.position[axis] + (target.velocity[axis] - shooter.velocity[axis]) * time;
    }
    away.y += 0.5 * GUN.drop * time * time;
    time = length(away) / GUN.speed;
  }
  return { point: addScaled(away, shooter.position, 1), time };
}
