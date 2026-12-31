import { Ace, type Level, SKILLS } from './ace';
import type { AircraftSpec } from './aircraft';
import { aboveLand, ARENA, inBuilding, isBuried, isClear, middleOf, spotInArena, surfaceAt } from './airfield';
import { Drone } from './drone';
import { type Flare, Flares, type FlareSpec, foolChance } from './flares';
import type { FlightInputs, FlightState, Spawn } from './flight';
import { addScaled, copyVec, length, normalize, rotate, seeded, type Vec3, vec3 } from './math';
import { createRack, type Missile, type MissileLock, type MissileSpec, type Rack, stationOf, stepMissile } from './missile';
import { createRocket, ROCKET, type Rocket, RocketSight } from './rockets';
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
/** The next opponent comes in this far from the player, m: near enough to meet soon, never on top of it. */
const [NEAREST, FARTHEST] = [3000, 7000];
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
  kind: 'hit' | 'down' | 'ground' | 'blast' | 'flare';
  position: Vec3;
}

export type Warning = 'locking' | 'locked' | 'missile' | null;

/** One side of the fight. */
export interface Fighter {
  sim: Simulation;
  health: number;
  ammo: number;
  damage: number;
  /** Seconds since its last round left, and since it was last hit. */
  sinceShot: number;
  sinceHurt: number;
  /** How many times it has been hit, ever. */
  struck: number;
  wait: number;
  spawns: number;
}

/** The player, one opponent and what their rounds do. Runs in fixed steps, like the flight. */
export class Combat {
  readonly rounds: Round[] = Array.from({ length: MOST_ROUNDS }, () => ({ live: false, hostile: false, tracer: false, age: 0, position: vec3(), velocity: vec3(), way: vec3() }));
  /** What has happened since the list was last emptied, for the effects. Old news is dropped. */
  readonly events: CombatEvent[] = [];
  /** The player's rockets in the air, how many are left, and the sight for them. */
  readonly rockets: Rocket[] = Array.from({ length: ROCKET.count }, createRocket);
  readonly sight = new RocketSight();
  rocketsLeft: number = ROCKET.count;
  private rocketWait = 0;
  /** Rockets of this salvo still to leave. */
  private salvo = 0;
  /** The homing missiles of both sides, under the same rules. */
  readonly mine: Rack;
  readonly theirs: Rack;
  /** The flares of both sides, the same for each. Null when there are none in this fight. */
  readonly myFlares: Flares | null;
  readonly theirFlares: Flares | null;
  readonly me: Fighter;
  readonly foe: Fighter;
  kills = 0;
  losses = 0;
  /** The jet the next enemy comes in. Chosen from outside, so that a fight can be repeated. Null for the same one again. */
  next: AircraftSpec | null = null;
  /** Where enemies come in. From a seed, so that the same fight can be fought again. */
  private readonly chance: () => number;
  private drone!: Drone;
  private ace: Ace | null = null;
  /** Seconds the player has been up and away. */
  private aloft = 0;

  constructor(player: Simulation, enemy: AircraftSpec, private level: Level = 'practice', private readonly missile: MissileSpec | null = null, seed = 1, private readonly flare: FlareSpec | null = null) {
    this.chance = seeded(seed);
    this.mine = createRack(missile?.count ?? 0);
    this.theirs = createRack(missile?.count ?? 0);
    this.myFlares = flare && new Flares(flare);
    this.theirFlares = flare && new Flares(flare);
    this.me = fighter(player);
    this.foe = fighter(new Simulation(enemy, this.somewhere(player), player.field));
    this.renew();
  }

  get enemy(): Simulation {
    return this.foe.sim;
  }

  /** The player's missiles in the air, how many are left, and what they are locked on to. */
  get missiles(): readonly Missile[] {
    return this.mine.missiles;
  }

  get missilesLeft(): number {
    return this.mine.left;
  }

  get lock(): MissileLock {
    return this.mine.lock;
  }

  get sinceRefused(): number {
    return this.mine.sinceRefused;
  }

  /** What the player's jet can tell about the enemy's missiles: it is being locked on to, it is locked on to, or one is on its way. */
  get warning(): Warning {
    if (this.me.sim.flight.crashed) return null;
    const { missiles, lock } = this.theirs;
    return missiles.some((m) => m.live && m.homing) ? 'missile' : lock.locked ? 'locked' : lock.hold > 0 ? 'locking' : null;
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
    this.enemy.spawn = this.somewhere(this.me.sim);
    this.enemy.respawn();
    this.renew();
  }

  /** Advance one fixed step, after the player's own. */
  step(firing: boolean, launching = false, homing = false, flaring = false): void {
    const { me, foe } = this;
    const player = me.sim;
    if (player.spawnCount !== me.spawns) this.restart();
    let { enemy } = this;
    const lost = apart(enemy.flight, player.flight) > LOST;
    // Only when it is about to come back: a search in every step of the wait made the picture stutter after each kill.
    if (enemy.returning || lost) enemy.spawn = this.somewhere(player);
    if (lost && !enemy.flight.crashed) enemy.respawn();
    const { flight } = player;
    this.aloft = flight.onGround || flight.crashed ? 0 : this.aloft > 0 || flight.position.y > PEACE_HEIGHT ? this.aloft + STEP : 0;
    // The same rules for both pilots.
    enemy.body.on = player.body.on;
    enemy.step(this.fly());
    if (enemy.spawnCount !== foe.spawns) {
      this.renew();
      enemy = this.enemy;
    }

    for (const side of [me, foe]) {
      // What is left of a step counts towards the next round, so that the rate is right although it does not fit the steps.
      side.wait = Math.max(-STEP / 2, side.wait - STEP);
      side.sinceShot += STEP;
      side.sinceHurt += STEP;
    }
    const [awake, theirs] = [player.body.out === 0, enemy.body.out === 0];
    if (firing && awake) this.fire(me);
    if (theirs && this.ace?.firing && this.mood !== 'practice') this.fire(foe);
    for (const round of this.rounds) if (round.live) this.move(round);
    this.sight.update(flight, enemy.flight, STEP);
    this.rocketWait = Math.max(0, this.rocketWait - STEP);
    if (launching && awake && this.salvo === 0 && this.rocketWait === 0) this.salvo = Math.min(ROCKET.salvo, this.rocketsLeft);
    if (this.salvo > 0) this.launch();
    for (const rocket of this.rockets) if (rocket.live) this.moveRocket(rocket);
    if (this.missile) {
      const { ace } = this;
      const hunting = ace !== null && theirs && this.mood !== 'practice' && !flight.crashed;
      this.stepFlares(this.myFlares, me, this.theirs, flaring && awake);
      this.stepFlares(this.theirFlares, foe, this.mine, theirs && (ace?.flaring ?? false));
      this.stepMissiles(this.missile, this.mine, me, foe, homing && awake, true);
      this.stepMissiles(this.missile, this.theirs, foe, me, hunting && ace.launching, hunting && ace.seeking);
    }

    if (!enemy.flight.crashed && !flight.crashed && apart(enemy.flight, flight) < TOUCH_RADIUS) {
      this.destroy(flight, 'HIT THE OTHER JET');
      this.destroy(enemy.flight, 'HIT THE OTHER JET');
    }
  }

  /** What the enemy's pilot does. Until the player is ready, or when it is down, the pilot only flies its routine. */
  private fly(): FlightInputs {
    const { enemy } = this;
    const missile = this.incoming();
    if (this.ace && (this.aloft > PEACE_TIME || missile)) return this.ace.next(enemy.flight, this.me.sim.flight, STEP, missile, this.theirs, enemy.body.load);
    return this.drone.next(enemy.flight, STEP);
  }

  /** The nearest missile after the enemy, or null. */
  private incoming(): Missile | null {
    const { position } = this.enemy.flight;
    const gap = (m: Missile): number => length(addScaled(copyVec(vec3(), m.position), position, -1));
    return this.missiles.reduce<Missile | null>((near, m) => (m.live && m.homing && (!near || gap(m) < gap(near)) ? m : near), null);
  }

  private restart(): void {
    refill(this.me);
    this.aloft = 0;
    for (const round of this.rounds) round.live = false;
    for (const rocket of this.rockets) rocket.live = false;
    for (const missile of [...this.mine.missiles, ...this.theirs.missiles]) missile.live = false;
    this.mine.left = this.mine.missiles.length;
    this.myFlares?.clear();
    this.theirFlares?.clear();
    this.rocketsLeft = ROCKET.count;
    this.rocketWait = this.salvo = 0;
    this.sight.clear();
    this.enemy.spawn = this.somewhere(this.me.sim);
    this.enemy.respawn();
    this.renew();
  }

  /** A fresh enemy. */
  private renew(): void {
    const { foe, level, next } = this;
    if (next && next !== foe.sim.spec) foe.sim = new Simulation(next, foe.sim.spawn, foe.sim.field);
    this.next = null;
    refill(foe);
    // What was after the last one does not turn to the new one.
    this.lock.hold = this.theirs.lock.hold = 0;
    for (const missile of this.missiles) missile.homing = false;
    // What the last one sent is still on its way.
    this.theirs.left = this.theirs.missiles.length;
    this.theirFlares?.refill();
    this.drone = new Drone(foe.sim.spawn.position.y, foe.sim.field);
    this.ace = level === 'practice' ? null : new Ace(level, foe.sim.spec, aimPoint, this.chance, foe.sim.field);
    foe.damage = level === 'practice' ? 0 : SKILLS[level].damage;
  }

  /** Anywhere in the circle round the runway, pointing anywhere, and not too near or far from the player. */
  private somewhere(player: Simulation): Spawn {
    const { position: p } = player.flight;
    const base = player.field ? middleOf(player.field.runways[0]) : p;
    // A player who has left the airbase behind takes the circle along.
    const middle = Math.hypot(p.x - base.x, p.z - base.z) < ARENA.radius + FARTHEST ? base : p;
    let best = spotInArena(middle, this.chance);
    const wrong = ({ position: { x, z } }: typeof best): number => {
      const far = Math.hypot(x - p.x, z - p.z);
      return Math.max(0, NEAREST - far, far - FARTHEST);
    };
    for (let i = 0; i < 60 && wrong(best) > 0; i++) {
      const other = spotInArena(middle, this.chance);
      if (wrong(other) < wrong(best)) best = other;
    }
    return { ...aboveLand(best, player.field), airspeed: 180, throttle: 0.6 };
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
    const { field } = this.me.sim;
    if (isBuried(field, x, y, z) || inBuilding(field, x, y, z)) {
      round.live = false;
      this.tell('ground', vec3(x, Math.max(surfaceAt(field, x, z), y), z));
    } else if (!flight.crashed && passes(from, round.position, previousPosition, flight.position) < HIT_RADIUS) {
      round.live = false;
      this.hurt(other, shooter.damage);
    }
  }

  private hurt(side: Fighter, points: number): void {
    const { flight } = side.sim;
    side.health = Math.max(0, side.health - points);
    side.sinceHurt = 0;
    side.struck++;
    if (side.health > 0) {
      this.tell('hit', flight.position);
      return;
    }
    this.destroy(flight, 'SHOT DOWN');
    if (side === this.me) this.losses++;
    else {
      this.kills++;
      this.me.ammo = GUN.rounds;
      this.me.health = FULL_HEALTH;
      this.rocketsLeft = ROCKET.count;
      this.mine.left = this.mine.missiles.length;
      this.myFlares?.refill();
    }
  }

  /** Let a rocket go, from under the left and the right wing in turn. */
  private launch(): void {
    const { flight } = this.me.sim;
    if (this.rocketsLeft <= 0 || flight.crashed || flight.onGround) this.salvo = 0;
    if (this.salvo === 0 || this.rocketWait > 0) return;
    const rocket = this.rockets.find((r) => !r.live);
    if (!rocket) return;
    const side = this.rocketsLeft % 2 === 0 ? -1 : 1;
    addScaled(copyVec(rocket.position, flight.position), rotate(vec3(), flight.orientation, vec3(2.4 * side, -0.9, 0)), 1);
    addScaled(rocket.position, flight.velocity, -STEP);
    copyVec(rocket.way, rotate(vec3(), flight.orientation, fan(this.salvo)));
    addScaled(copyVec(rocket.velocity, flight.velocity), rocket.way, ROCKET.launch);
    Object.assign(rocket, { live: true, age: 0, gap: Infinity });
    this.rocketsLeft--;
    this.salvo--;
    this.rocketWait = this.salvo > 0 ? ROCKET.gap : ROCKET.wait;
  }

  private moveRocket(rocket: Rocket): void {
    const { foe } = this;
    const from = copyVec(vec3(), rocket.position);
    if (rocket.age < ROCKET.burn) addScaled(rocket.velocity, rocket.way, ROCKET.push * Math.min(STEP, ROCKET.burn - rocket.age));
    rocket.velocity.y -= ROCKET.drop * STEP;
    addScaled(rocket.position, rocket.velocity, STEP);
    rocket.age += STEP;
    const { x, y, z } = rocket.position;
    const { flight, previousPosition } = foe.sim;
    const gap = flight.crashed ? Infinity : passes(from, rocket.position, previousPosition, flight.position);
    // It bursts at its nearest: at once when that is sure to do, or as soon as it begins to draw away.
    const near = Math.min(gap, rocket.gap);
    const bursts = gap < ROCKET.sure || (near < ROCKET.blast && gap > rocket.gap);
    rocket.gap = gap;
    if (bursts) {
      rocket.live = false;
      this.tell('blast', rocket.position);
      this.hurt(foe, near < ROCKET.sure ? FULL_HEALTH : 70 - (50 * (near - ROCKET.sure)) / (ROCKET.blast - ROCKET.sure));
    } else if (isBuried(foe.sim.field, x, y, z) || rocket.age > ROCKET.life || inBuilding(foe.sim.field, x, y, z)) {
      rocket.live = false;
      this.tell('blast', vec3(x, Math.max(surfaceAt(foe.sim.field, x, z), y), z));
    }
  }

  /** One side's flares. Each burst may fool each missile that is after this side, once. */
  private stepFlares(flares: Flares | null, side: Fighter, coming: Rack, asked: boolean): void {
    if (!flares || !this.flare) return;
    const { flight } = side.sim;
    const first = flares.step(flight, side.sim.spec.flarePort, asked, STEP, side.sim.field);
    if (!first) return;
    this.tell('flare', flight.position);
    for (const missile of coming.missiles) {
      if (!missile.live || !missile.homing) continue;
      const far = length(addScaled(copyVec(vec3(), missile.position), flight.position, -1));
      const odds = foolChance(this.flare, far, flight.g, missile.seen);
      if (odds <= 0) continue;
      if (this.chance() < odds) Object.assign(missile, { homing: false, fooled: true, decoy: first });
      else missile.seen++;
    }
  }

  /** One side's missiles. Its seeker looks only while it is `seeking`, and `launching` sends one if it can go. */
  private stepMissiles(spec: MissileSpec, rack: Rack, from: Fighter, to: Fighter, launching: boolean, seeking: boolean): void {
    const { flight, spec: jet } = from.sim;
    const target = to.sim;
    const { lock, missiles } = rack;
    // It cannot see through a hill.
    if (seeking && isClear(target.field, flight.position, target.flight.position)) lock.update(flight, target.flight, spec, STEP);
    else lock.hold = 0;
    rack.sinceRefused += STEP;
    const pressed = launching && !rack.held;
    if (pressed && !(lock.locked && rack.left > 0)) rack.sinceRefused = 0;
    else if (pressed) {
      const missile = missiles.find((m) => !m.live);
      if (missile) {
        // From under a wing, at the jet's speed, the way its nose points.
        addScaled(copyVec(missile.position, flight.position), rotate(vec3(), flight.orientation, vec3(...stationOf(jet.pylons, spec.count - rack.left))), 1);
        addScaled(missile.position, flight.velocity, -STEP);
        copyVec(missile.velocity, rotate(vec3(), flight.orientation, vec3(0, 0, -Math.max(1, length(flight.velocity)))));
        Object.assign(missile, { live: true, homing: true, fooled: false, decoy: null, seen: 0, age: 0 });
        rack.left--;
      }
    }
    rack.held = launching;
    for (const missile of missiles) {
      if (!missile.live) continue;
      // It leaves alone what is down, or safely back on the ground.
      if (target.flight.crashed || target.flight.onGround) missile.homing = false;
      const before = copyVec(vec3(), missile.position);
      if (missile.decoy && !missile.decoy.live) missile.decoy = null;
      const decoy: Flare | null = missile.decoy;
      const alive = stepMissile(missile, decoy ?? target.flight, spec, STEP);
      const { x, y, z } = missile.position;
      if (!missile.fooled && !target.flight.crashed && !target.flight.onGround && passes(before, missile.position, target.previousPosition, target.flight.position) < spec.blast) {
        missile.live = false;
        this.tell('blast', missile.position);
        this.hurt(to, to === this.me ? spec.playerDamage : FULL_HEALTH);
      } else if (decoy && passes(before, missile.position, decoy.position, decoy.position) < spec.blast) {
        // It bursts at the flare.
        missile.live = false;
        this.tell('blast', missile.position);
      } else if (isBuried(target.field, x, y, z) || inBuilding(target.field, x, y, z)) {
        missile.live = false;
        this.tell('blast', vec3(x, Math.max(surfaceAt(target.field, x, z), y), z));
      } else if (!alive) missile.live = false;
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
  ({ sim, health: FULL_HEALTH, ammo: GUN.rounds, damage: GUN.damage, sinceShot: Infinity, sinceHurt: Infinity, struck: 0, wait: 0, spawns: sim.spawnCount });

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

/** Which way the nth rocket of a salvo leaves, seen from the jet: up, right, down and left of the nose. */
function fan(n: number): Vec3 {
  const angle = (n * Math.PI * 2) / ROCKET.salvo;
  const way = vec3(Math.sin(angle) * ROCKET.spread, Math.cos(angle) * ROCKET.spread, -1);
  const long = length(way);
  return vec3(way.x / long, way.y / long, way.z / long);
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
