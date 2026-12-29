import { Ace, type Level, SKILLS } from './ace';
import type { AircraftSpec } from './aircraft';
import { inBuilding } from './airfield';
import { Drone } from './drone';
import type { FlightInputs, FlightState, Spawn } from './flight';
import { addScaled, copyVec, length, normalize, rotate, type Vec3, vec3 } from './math';
import { Simulation, STEP } from './simulation';

/** One gun for every jet, so that no jet is chosen for its gun. Nearly as fast as an F-16's M61 (100 rounds a second), with more rounds. */
export const GUN = {
  /** Added to the jet's own speed, m/s. */
  speed: 900,
  /** Rounds a second. */
  rate: 75,
  rounds: 1500,
  /** Seconds a round flies. */
  life: 1.7,
  /** How fast rounds fall, m/s². */
  drop: 9.81,
  /** Rounds cross the line of the nose this far ahead, m. */
  meet: 600,
  /** Of a jet's 100 points, for the player's rounds: about half a second of hits brings a jet down. The enemy's do less: see `SKILLS`. */
  damage: 2.5,
  /** One round in so many can be seen, or the streaks would join into one line. */
  tracer: 3,
} as const;
/** Rounds in the air at once, from two jets. */
export const MOST_ROUNDS = 2 * (Math.ceil(GUN.rate * GUN.life) + 1);
/** A round this near a jet's middle hits it, m: forgiving. */
const HIT_RADIUS = 9;
/** Two jets this near have run into each other, m. */
const TOUCH_RADIUS = 11;
const FULL_HEALTH = 100;
/** The next opponent appears this far ahead of the player, and never lower than this, m. A fighting one comes from farther off, head on. */
const AHEAD = 2500;
const HEAD_ON = 4500;
const ASIDE = 700;
const LOWEST = 900;
/** One left this far behind is brought back, m. */
const LOST = 25_000;
/** The enemy leaves the player alone on the ground, and until this long after passing this height, s and m. */
const PEACE_TIME = 6;
const PEACE_HEIGHT = 150;

export interface Round {
  live: boolean;
  /** Fired by the enemy. */
  hostile: boolean;
  /** Leaves a streak. */
  tracer: boolean;
  age: number;
  position: Vec3;
  velocity: Vec3;
  /** Which way it leaves the jet that fired it, as seen from that jet. */
  way: Vec3;
}

export interface CombatEvent {
  kind: 'hit' | 'down' | 'ground';
  position: Vec3;
}

/** One side of the fight. */
export interface Fighter {
  readonly sim: Simulation;
  health: number;
  ammo: number;
  damage: number;
  /** Seconds since its last round left, and since it was last hit. */
  sinceShot: number;
  sinceHurt: number;
  wait: number;
  spawns: number;
}

/** The player, one opponent and what their rounds do. Runs in fixed steps, like the flight. */
export class Combat {
  readonly rounds: Round[] = Array.from({ length: MOST_ROUNDS }, () => ({ live: false, hostile: false, tracer: false, age: 0, position: vec3(), velocity: vec3(), way: vec3() }));
  /** What has happened since the list was last emptied, for the effects. Old news is dropped. */
  readonly events: CombatEvent[] = [];
  readonly me: Fighter;
  readonly foe: Fighter;
  kills = 0;
  losses = 0;
  private drone!: Drone;
  private ace: Ace | null = null;
  /** Seconds the player has been up and away. */
  private aloft = 0;

  constructor(player: Simulation, enemy: AircraftSpec, private level: Level = 'practice') {
    this.me = fighter(player);
    this.foe = fighter(new Simulation(enemy, this.spawnAhead(player), player.field));
    this.renew();
  }

  get enemy(): Simulation {
    return this.foe.sim;
  }

  /** What the enemy is doing now. */
  get mood(): string {
    return this.ace && this.aloft > PEACE_TIME ? this.ace.mood : 'practice';
  }

  /** The enemy is behind the player, near, and pointing at it. */
  get chased(): boolean {
    const [me, foe] = [this.me.sim.flight, this.foe.sim.flight];
    if (!this.ace || this.aloft <= PEACE_TIME || me.crashed || foe.crashed) return false;
    const away = addScaled(copyVec(vec3(), foe.position), me.position, -1);
    const distance = length(away);
    const facing = (f: FlightState): number => {
      const nose = rotate(vec3(), f.orientation, vec3(0, 0, -1));
      return (nose.x * away.x + nose.y * away.y + nose.z * away.z) / Math.max(1, distance);
    };
    return distance < 1200 && facing(me) < -0.3 && facing(foe) < -0.9;
  }

  /** Meet another kind of opponent. */
  setLevel(level: Level): void {
    if (level === this.level) return;
    this.level = level;
    this.kills = this.losses = 0;
    this.enemy.spawn = this.spawnAhead(this.me.sim);
    this.enemy.respawn();
    this.renew();
  }

  /** Advance one fixed step, after the player's own. */
  step(firing: boolean): void {
    const { me, foe, enemy } = this;
    const player = me.sim;
    if (player.spawnCount !== me.spawns) this.restart();
    const lost = apart(enemy.flight, player.flight) > LOST;
    if (enemy.flight.crashed || lost) enemy.spawn = this.spawnAhead(player);
    if (lost && !enemy.flight.crashed) enemy.respawn();
    const { flight } = player;
    this.aloft = flight.onGround || flight.crashed ? 0 : this.aloft > 0 || flight.position.y > PEACE_HEIGHT ? this.aloft + STEP : 0;
    enemy.step(this.fly());
    if (enemy.spawnCount !== foe.spawns) this.renew();

    for (const side of [me, foe]) {
      // What is left of a step counts towards the next round, so that the rate is right although it does not fit the steps.
      side.wait = Math.max(-STEP / 2, side.wait - STEP);
      side.sinceShot += STEP;
      side.sinceHurt += STEP;
    }
    if (firing) this.fire(me);
    if (this.ace?.firing && this.mood !== 'practice') this.fire(foe);
    for (const round of this.rounds) if (round.live) this.move(round);

    if (!enemy.flight.crashed && !flight.crashed && apart(enemy.flight, flight) < TOUCH_RADIUS) {
      this.destroy(flight, 'HIT THE OTHER JET');
      this.destroy(enemy.flight, 'HIT THE OTHER JET');
    }
  }

  /** What the enemy's pilot does. Until the player is ready, or when it is down, the pilot only flies its routine. */
  private fly(): FlightInputs {
    const { enemy } = this;
    if (this.ace && this.aloft > PEACE_TIME) return this.ace.next(enemy.flight, this.me.sim.flight, STEP);
    return this.drone.next(enemy.flight, STEP);
  }

  private restart(): void {
    refill(this.me);
    this.aloft = 0;
    for (const round of this.rounds) round.live = false;
    this.enemy.spawn = this.spawnAhead(this.me.sim);
    this.enemy.respawn();
    this.renew();
  }

  /** A fresh enemy. */
  private renew(): void {
    const { foe, level } = this;
    refill(foe);
    this.drone = new Drone(foe.sim.spawn.position.y);
    this.ace = level === 'practice' ? null : new Ace(level, foe.sim.spec, aimPoint);
    foe.damage = level === 'practice' ? 0 : SKILLS[level].damage;
  }

  private spawnAhead(player: Simulation): Spawn {
    const { position: p, orientation } = player.flight;
    const nose = rotate(vec3(), orientation, vec3(0, 0, -1));
    const heading = Math.atan2(nose.x, -nose.z);
    // The easy ones start with their back to the player.
    const headOn = this.level === 'normal' || this.level === 'hard';
    const [ahead, aside] = headOn ? [HEAD_ON, ASIDE] : [AHEAD, 0];
    const [x, z] = [Math.sin(heading), -Math.cos(heading)];
    return {
      position: vec3(p.x + x * ahead - z * aside, Math.max(LOWEST, p.y + 100), p.z + z * ahead + x * aside),
      heading: headOn ? heading + Math.PI : heading, airspeed: 180, throttle: 0.6,
    };
  }

  private fire(side: Fighter): void {
    const { flight, spec } = side.sim;
    if (side.ammo <= 0 || side.wait >= STEP / 2 || flight.crashed) return;
    const round = this.rounds.find((r) => !r.live);
    if (!round) return;
    const [x, y, z] = spec.gunPort;
    addScaled(copyVec(round.position, flight.position), rotate(vec3(), flight.orientation, vec3(x, y, z)), 1);
    // It flies for the whole of this step, in which the jet has already moved.
    addScaled(round.position, flight.velocity, -STEP);
    const way = normalize(rotate(vec3(), flight.orientation, vec3(-x, -y, -GUN.meet - z)));
    copyVec(round.way, way);
    addScaled(copyVec(round.velocity, flight.velocity), way, GUN.speed);
    round.age = 0;
    round.live = true;
    round.hostile = side === this.foe;
    round.tracer = side.ammo % GUN.tracer === 0;
    side.ammo--;
    side.wait += 1 / GUN.rate;
    side.sinceShot = 0;
  }

  private move(round: Round): void {
    const from = copyVec(vec3(), round.position);
    round.velocity.y -= GUN.drop * STEP;
    addScaled(round.position, round.velocity, STEP);
    round.age += STEP;
    if (round.age > GUN.life) round.live = false;
    const { x, y, z } = round.position;
    const [shooter, other] = round.hostile ? [this.foe, this.me] : [this.me, this.foe];
    const { flight, previousPosition } = other.sim;
    if (y < 0 || inBuilding(this.me.sim.field, x, y, z)) {
      round.live = false;
      this.tell('ground', vec3(x, Math.max(0, y), z));
    } else if (!flight.crashed && passes(from, round.position, previousPosition, flight.position) < HIT_RADIUS) {
      round.live = false;
      other.health = Math.max(0, other.health - shooter.damage);
      other.sinceHurt = 0;
      if (other.health > 0) this.tell('hit', flight.position);
      else {
        this.destroy(flight, 'SHOT DOWN');
        if (round.hostile) this.losses++;
        else {
          this.kills++;
          this.me.ammo = GUN.rounds;
          this.me.health = FULL_HEALTH;
        }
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

const fighter = (sim: Simulation): Fighter =>
  ({ sim, health: FULL_HEALTH, ammo: GUN.rounds, damage: GUN.damage, sinceShot: Infinity, sinceHurt: Infinity, wait: 0, spawns: sim.spawnCount });

function refill(side: Fighter): void {
  Object.assign(side, { health: FULL_HEALTH, ammo: GUN.rounds, sinceShot: Infinity, sinceHurt: Infinity, wait: 0, spawns: side.sim.spawnCount });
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
