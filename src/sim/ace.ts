import type { AircraftSpec } from './aircraft';
import { type Airfield, landAhead, turned } from './airfield';
import { GRAVITY } from './atmosphere';
import { type FlightInputs, type FlightState, turnPull } from './flight';
import type { Rack } from './missile';
import { addScaled, clamp, copyVec, DEG, dot, length, normalize, rotate, rotateInverse, type Vec3, vec3 } from './math';

export const LEVELS = ['practice', 'easy', 'normal', 'hard'] as const;
export type Level = (typeof LEVELS)[number];
export type FightingLevel = Exclude<Level, 'practice'>;

export interface Skill {
  /** It acts on where the other jet was this long ago, s. */
  delay: number;
  /** Most stick it uses. The jet's own limits are the same for everyone. */
  pull: number;
  /** How far its aim wanders, rad. */
  wander: number;
  /** Seconds of a burst, and of the pause after it. */
  burst: number;
  pause: number;
  /** Farthest shot, m. */
  reach: number;
  /** Of 100 points, for each round that hits. */
  damage: number;
  /** Seconds it stays on the other jet's tail before it breaks off and gives the other its turn, and how long that lasts. */
  press: number;
  rest: number;
  /** Seconds after a launch until it notices the missile, how long before the hit it breaks, and how much stick it uses then. */
  notice: number;
  breakAt: number;
  evade: number;
  /** Whether it runs from the missile until then, which wears it out. */
  runs: boolean;
  /** How often it takes a missile for an attack and not the gun, 0 to 1. */
  missiles: number;
  /** It waits this long after a lock before it fires, and this long from one missile to the next, s. */
  patience: number;
  reload: number;
  /** How often it thinks of its flares against a missile, 0 to 1, how long before the hit it drops them, s, and how many bursts at most. In a hard turn they work best. */
  flares: number;
  flareAt: number;
  bursts: number;
}

/** A missile that is after this jet. */
export interface Threat {
  age: number;
  position: Vec3;
  velocity: Vec3;
}

export const SKILLS: Record<FightingLevel, Skill> = {
  easy: { delay: 0.5, pull: 0.5, wander: 1.5 * DEG, burst: 0.5, pause: 2.2, reach: 600, damage: 1, press: 6, rest: 9, notice: 2.5, breakAt: 1, evade: 0.6, runs: false, missiles: 0.5, patience: 2, reload: 25, flares: 0.5, flareAt: 3, bursts: 1 },
  normal: { delay: 0.3, pull: 0.75, wander: 0.8 * DEG, burst: 0.6, pause: 1.6, reach: 800, damage: 1.3, press: 10, rest: 6, notice: 2, breakAt: 1.5, evade: 0.7, runs: true, missiles: 0.6, patience: 1.2, reload: 18, flares: 0.8, flareAt: 1.2, bursts: 1 },
  hard: { delay: 0.12, pull: 1, wander: 0.35 * DEG, burst: 0.9, pause: 0.8, reach: 1000, damage: 2, press: 20, rest: 3, notice: 0.5, breakAt: 2.8, evade: 1, runs: true, missiles: 0.6, patience: 0.7, reload: 14, flares: 1, flareAt: 2, bursts: 2 },
};

export type Mood = 'attack' | 'defend' | 'speed' | 'rest' | 'evade' | 'pull up';

/** It never plans to go below this over the land ahead, m, nor above the other. */
const FLOOR = 350;
const CEILING = 5000;
/** Slower than this it stops turning to win speed, until it is this fast, m/s. */
const SLOW = 115;
const FAST = 175;
/** Nearer than this it uses its gun, m. With a missile chosen it hangs back at the second distance. */
const CLOSE = 250;
const STAND_OFF = 900;
/** It keeps to a weapon for so long, s, and up to as much again. */
const RETHINK = 5;
/** Faster than this a turn only gets wider, m/s. */
const TURNING = 215;
/** It eases its turn when this much of the way to a black-out, and pulls hard again when back at the second. Only a missile makes it go on, to the third. */
const [TIRED, RESTED, LAST_BREATH] = [0.8, 0.4, 0.95];
/** Stick it uses meanwhile: about 3 g. */
const EASY_PULL = 0.3;
const UP = vec3(0, 1, 0);

/** Where to point the nose so that rounds meet the other jet. */
export type Aim = (own: FlightState, other: Pick<FlightState, 'position' | 'velocity'>) => { point: Vec3; time: number };

/**
 * An opponent that dogfights. It has only what a player has: stick, throttle and brake, through `FlightInputs`, and the same jet and limits.
 * Several times a second it picks what to do, then steers the nose towards a direction that suits.
 */
export class Ace {
  mood: Mood = 'attack';
  firing = false;
  /** It has taken a missile for this attack: its seeker looks for the other jet, and it sends one now. */
  seeking = false;
  launching = false;
  /** It drops a burst of flares now. */
  flaring = false;
  private readonly skill: Skill;
  /** What it has seen: the other's place and speed, oldest first. */
  private readonly seen: { position: Vec3; velocity: Vec3 }[] = [];
  private readonly heading = vec3(0, 0, -1);
  private started = false;
  /** The land it has to stay above, m, and steps until it looks again. */
  private land = 0;
  private look = 0;
  /** The side to turn to when a mountain is too near to climb over: -1 left, 1 right, 0 for none. */
  private lower = 0;
  private time = 0;
  private moodTime = 0;
  private pressing = 0;
  private resting = 0;
  /** Seconds the two have circled with neither getting behind. */
  private circling = 0;
  private burst = 0;
  private side = 1;
  private weapon: 'gun' | 'missile' = 'gun';
  /** Seconds until it chooses again. */
  private rethink = 0;
  /** Seconds it has been locked on, and until the next missile. */
  private sure = 0;
  private wait = 0;
  /** The missile it is dropping flares against, bursts still to go, and seconds since the last. */
  private fleeing: Threat | null = null;
  private toDrop = 0;
  private sinceDrop = Infinity;
  /** Letting the blood come back. */
  private easing = false;
  /** In its last turn away from a missile. */
  private breaking = false;

  constructor(level: FightingLevel, private readonly spec: AircraftSpec, private readonly aim: Aim, private readonly chance: () => number = () => 1,
    private readonly field: Airfield | null = null) {
    this.skill = SKILLS[level];
    this.choose();
  }

  next(f: FlightState, other: FlightState, dt: number, missile: Threat | null = null, rack: Rack | null = null, load = 0): FlightInputs {
    const { skill } = this;
    this.easing = load > (this.mood === 'evade' ? LAST_BREATH : TIRED) || (this.easing && load > RESTED && this.mood !== 'evade');
    if (--this.look <= 0) {
      this.land = landAhead(this.field, f.position, f.velocity);
      this.look = 8;
      const [left, right] = f.position.y < this.land ? [-1, 1].map((side) => landAhead(this.field, f.position, turned(f.velocity, side * 0.8))) : [0, 0];
      this.lower = Math.abs(left! - right!) < 30 ? this.lower * (left === right ? 0 : 1) : left! < right! ? -1 : 1;
    }
    /** How far above it. */
    const height = f.position.y - this.land;
    this.time += dt;
    this.moodTime += dt;
    this.seen.push({ position: copyVec(vec3(), other.position), velocity: copyVec(vec3(), other.velocity) });
    if (this.seen.length > Math.max(1, Math.round(skill.delay / dt))) this.seen.shift();
    // It guesses that the other has flown straight on since.
    const old = this.seen[0]!;
    const target = { position: addScaled(copyVec(vec3(), old.position), old.velocity, (this.seen.length - 1) * dt), velocity: old.velocity };

    const nose = rotate(vec3(), f.orientation, vec3(0, 0, -1));
    const away = addScaled(copyVec(vec3(), target.position), f.position, -1);
    const distance = Math.max(1, length(away));
    const toward = normalize(copyVec(vec3(), away));
    const closing = dot(addScaled(copyVec(vec3(), f.velocity), target.velocity, -1), toward);
    const off = angle(nose, toward);
    const theirNose = rotate(vec3(), other.orientation, vec3(0, 0, -1));
    const theirOff = Math.PI - angle(theirNose, toward);
    const threat = missile && missile.age > skill.notice && (skill.runs || this.breaking || timeLeft(f, missile) < skill.breakAt) ? missile : null;
    this.decide(f, height, dt, distance, off, theirOff, threat);

    const want = vec3();
    let throttle = 1;
    let brake = false;
    let lead = false;
    switch (this.mood) {
      case 'attack': {
        lead = distance < skill.reach * 1.5 && off < 45 * DEG;
        const { point } = this.aim(f, target);
        if (lead) addScaled(copyVec(want, point), f.position, -1);
        else copyVec(want, toward);
        normalize(want);
        if (theirOff > 80 * DEG) {
          // Behind it: come in fast from far off, and match its speed at gun range.
          const wanted = clamp((distance - (this.seeking ? STAND_OFF : 280)) / 7, -10, 110);
          throttle = clamp(0.6 + (wanted - closing) / 40, 0, 1);
          brake = closing > wanted + 35;
          // Far too fast to stay behind: go high rather than past.
          if (distance < 500 && closing > 90) addScaled(want, UP, 0.3);
        }
        break;
      }
      case 'defend':
        // Turn hard into the attacker so that it slides past, a little downhill to keep the speed, changing the height now and then.
        copyVec(want, toward);
        want.y = 0.25 * Math.sin(this.time * 0.9) - 0.12;
        break;
      case 'speed':
        copyVec(want, f.velocity);
        want.y = 0;
        normalize(want);
        want.y = -0.12 - clamp((SLOW - f.airspeed) / 80, 0, 0.4);
        break;
      case 'rest': {
        // A wide, easy turn away from the other: its turn to attack.
        copyVec(want, f.velocity);
        want.y = 0;
        normalize(want);
        addScaled(want, vec3(-want.z * this.side, 0, want.x * this.side), 0.09);
        want.y = clamp((1500 - height) / 6000, -0.1, 0.12);
        throttle = f.airspeed > 200 ? 0.6 : 0.85;
        break;
      }
      case 'evade': {
        if (!threat) break;
        const gap = addScaled(copyVec(vec3(), threat.position), f.position, -1);
        const right = normalize(vec3(-nose.z, 0, nose.x));
        if (this.breaking || timeLeft(f, threat) < skill.breakAt) {
          // Into the missile, as tight as it goes, and never back the other way.
          if (!this.breaking) this.side = this.easierSide(f, right, gap);
          this.breaking = true;
          addScaled(want, right, this.side);
          want.y = -0.25;
        } else {
          // Run downhill: it burns out behind, and speed is what the last turn needs.
          addScaled(want, normalize(vec3(gap.x, 0, gap.z)), -1);
          want.y = f.airspeed < TURNING + 40 ? -0.45 : -0.08;
        }
        break;
      }
      case 'pull up':
        copyVec(want, f.velocity);
        want.y = 0;
        normalize(want);
        // A mountain in the way needs more than a gentle climb.
        want.y = height < 0 ? 1 : 0.4;
        // Where it cannot simply climb over, it also turns to the lower side.
        if (this.lower !== 0) addScaled(want, vec3(-f.velocity.z, 0, f.velocity.x), (0.9 * this.lower) / Math.max(f.airspeed, 1));
        break;
    }
    if ((this.mood === 'attack' && off > 40 * DEG && distance < 3000) || this.mood === 'defend') throttle = Math.min(throttle, clamp((TURNING + 40 - f.airspeed) / 40, 0.2, 1));
    const escape = this.dodge(f, target);
    if (escape) {
      copyVec(want, nose);
      addScaled(want, escape, 0.7);
      lead = false;
    }
    normalize(want);
    // Never dive at the ground, whatever it chases.
    if (this.mood !== 'pull up') want.y = clamp(want.y, -clamp((height - FLOOR) / 900, -0.35, 0.9), clamp((CEILING - f.position.y) / 1500, -0.2, 1));
    normalize(want);
    this.hunt(dt, distance, rack);
    this.decoy(f, dt, missile);
    this.shoot(f, dt, nose, target, distance);
    const { pitch, roll } = this.steer(f, nose, want, dt, lead);
    return { pitch, roll, yaw: 0, throttle, speedBrake: brake, gear: false };
  }

  private decide(f: FlightState, height: number, dt: number, distance: number, off: number, theirOff: number, threat: Threat | null): void {
    const { skill } = this;
    const path = Math.asin(clamp(f.velocity.y / Math.max(f.airspeed, 1), -1, 1));
    // Height a pull out of this dive takes, with room for rolling upright first.
    const needed = path < 0 ? (f.airspeed ** 2 / (3.5 * GRAVITY)) * (1 - Math.cos(path)) - f.velocity.y * 0.8 : 0;
    if (height - FLOOR * 0.5 < needed || height < FLOOR * 0.5) return this.turnTo('pull up');
    if (this.mood === 'pull up' && (path < 0.05 || height < FLOOR * 0.7)) return;

    if (threat) return this.turnTo('evade');
    this.breaking = false;

    this.resting -= dt;
    const behindThem = off < 40 * DEG && theirOff > 110 * DEG && distance < skill.reach;
    this.pressing = behindThem ? this.pressing + dt : Math.max(0, this.pressing - dt * 0.5);
    if (this.pressing > skill.press) {
      this.pressing = 0;
      this.resting = skill.rest;
      this.side = -this.side;
    }
    this.circling = this.mood === 'attack' && distance < 2500 && off > 45 * DEG ? this.circling + dt : Math.max(0, this.circling - dt);
    if (this.circling > 14) {
      // Nobody is winning: open up, and come back another way.
      this.circling = 0;
      this.resting = skill.rest * 0.5 + 2;
      this.side = -this.side;
    }
    const chased = off > 80 * DEG && theirOff < 40 * DEG && distance < 1500;
    if (f.airspeed < SLOW || (this.mood === 'speed' && f.airspeed < FAST && this.moodTime < 6)) return this.turnTo('speed');
    // Even a rest ends when the other is about to shoot.
    if (chased && (this.resting <= 0 || distance < 500)) return this.turnTo('defend');
    // One choice lasts a moment, as with a person.
    if (this.mood === 'defend' && this.moodTime < 1.5) return;
    this.turnTo(this.resting > 0 ? 'rest' : 'attack');
  }

  /** Which way to break: where the jet already leans, or towards a missile that comes from the side. 1 is right. */
  private easierSide(f: FlightState, right: Vec3, gap: Vec3): number {
    const lean = dot(rotate(vec3(), f.orientation, vec3(0, 1, 0)), right);
    return lean + (2 * dot(right, gap)) / Math.max(1, length(gap)) < 0 ? -1 : 1;
  }

  private turnTo(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.moodTime = 0;
  }

  /** The way out when the two are about to run into each other, or null. */
  private dodge(f: FlightState, target: { position: Vec3; velocity: Vec3 }): Vec3 | null {
    const gap = addScaled(copyVec(vec3(), target.position), f.position, -1);
    const speed = addScaled(copyVec(vec3(), target.velocity), f.velocity, -1);
    const when = -dot(gap, speed) / Math.max(1, dot(speed, speed));
    if (when <= 0 || when > 2.2) return null;
    const miss = addScaled(gap, speed, when);
    if (length(miss) > 70) return null;
    // Both pass on the right, as the rules of the air have it, unless one side is clearly freer.
    const right = normalize(vec3(-f.velocity.z, 0, f.velocity.x));
    return length(miss) < 25 ? addScaled(right, UP, 0.4) : normalize(addScaled(vec3(), miss, -1));
  }

  private decoy(f: FlightState, dt: number, missile: Threat | null): void {
    const { skill } = this;
    this.sinceDrop += dt;
    if (missile !== this.fleeing) {
      this.fleeing = missile;
      this.toDrop = missile && this.chance() < skill.flares ? skill.bursts : 0;
    }
    this.flaring = missile !== null && this.toDrop > 0 && this.sinceDrop > 1.6 && missile.age > Math.min(skill.notice, 1.5) && timeLeft(f, missile) < skill.flareAt;
    if (!this.flaring) return;
    this.toDrop--;
    this.sinceDrop = 0;
  }

  /** Gun or missile: the player cannot know. Never the gun twice running while a missile is ready, or one who stays behind the player would only shoot. */
  private choose(): void {
    const again = this.weapon === 'gun' && this.wait <= 0 && this.time > 0;
    this.weapon = this.wait <= 0 && (again || this.chance() < this.skill.missiles) ? 'missile' : 'gun';
    this.rethink = RETHINK * (1 + this.chance());
  }

  /** Lock on and send a missile, one at a time. Close in, the gun is the better weapon. */
  private hunt(dt: number, distance: number, rack: Rack | null): void {
    const { skill } = this;
    this.wait -= dt;
    // It does not change its mind in the middle of a lock.
    if (this.mood === 'attack' && !(this.seeking && rack && rack.lock.hold > 0)) this.rethink -= dt;
    if (this.rethink <= 0) this.choose();
    this.seeking = rack !== null && this.weapon === 'missile' && (this.mood === 'attack' || this.mood === 'speed') && this.wait <= 0
      && distance > CLOSE && rack.left > 0 && !rack.missiles.some((m) => m.live);
    this.sure = this.seeking && rack!.lock.locked ? this.sure + dt : 0;
    this.launching = this.sure > skill.patience;
    if (!this.launching) return;
    this.wait = skill.reload;
    this.sure = 0;
    this.choose();
  }

  private shoot(f: FlightState, dt: number, nose: Vec3, target: { position: Vec3; velocity: Vec3 }, distance: number): void {
    const { skill } = this;
    const { point } = this.aim(f, target);
    const wrong = angle(nose, addScaled(point, f.position, -1));
    this.burst -= dt;
    this.firing = this.burst > 0;
    if (this.burst < -skill.pause && !this.seeking && this.mood === 'attack' && distance < skill.reach && wrong < Math.max(1.5 * DEG, 12 / distance)) this.burst = skill.burst;
  }

  /** Stick to bring the nose round to a direction: roll until the wanted turn is overhead, then pull. */
  private steer(f: FlightState, nose: Vec3, want: Vec3, dt: number, fine: boolean): { pitch: number; roll: number } {
    const { skill, spec } = this;
    if (fine) {
      // The hand is not perfectly still.
      const [a, b] = [Math.sin(this.time * 1.7) * skill.wander, Math.sin(this.time * 2.3 + 1) * skill.wander];
      addScaled(want, vec3(-nose.z, 0, nose.x), a);
      want.y += b;
      normalize(want);
    }
    if (!this.started) copyVec(this.heading, want);
    this.started = true;
    // How fast the wanted direction itself moves, so that the nose keeps up with it.
    const drift = addScaled(copyVec(vec3(), want), this.heading, -1);
    addScaled(this.heading, drift, 1 - Math.exp(-dt / 0.25));
    const moving = clamp(length(drift) / 0.25, 0, 0.4);
    if (moving > 0) normalize(drift);

    const wrong = angle(nose, want);
    const across = normalize(addScaled(copyVec(vec3(), want), nose, -dot(want, nose)));
    const turn = addScaled(vec3(), across, clamp(wrong * 2.2, 0, 1));
    addScaled(turn, drift, fine ? moving : 0);
    // Lift must also carry the weight.
    const v = Math.max(f.airspeed, 60);
    const lift = rotateInverse(vec3(), f.orientation, addScaled(copyVec(vec3(), turn), UP, GRAVITY / v));
    const tilt = Math.atan2(lift.x, lift.y);
    const rate = rotateInverse(vec3(), f.orientation, turn).y;
    const best = turnPull(spec, Math.min(spec.limits.maxG, (v / 150) ** 2 * spec.limits.maxG * 0.75) * GRAVITY) / v;
    const ready = Math.max(0, Math.cos(tilt));
    // It turns only as hard as leaves it some speed, unless it is being chased.
    const spare = clamp((v - 90) / (this.mood === 'defend' ? 30 : 70), 0.35, 1);
    const most = this.mood === 'pull up' ? 1 : this.easing ? EASY_PULL : this.mood === 'evade' ? skill.evade : skill.pull * spare;
    const pitch = clamp(((rate * ready) / best) * 0.8 + (rate * ready - f.rates.x) * 1.5, -0.25, most);
    // Turning by a hair needs no wild roll.
    const roll = clamp(tilt * 1.6 + f.rates.z * 0.18, -1, 1) * clamp(Math.hypot(lift.x, lift.y) / 0.03, 0.2, 1);
    return { pitch, roll };
  }
}

/** Seconds until a missile that keeps closing like this arrives. */
function timeLeft(f: FlightState, missile: Threat): number {
  const gap = addScaled(copyVec(vec3(), missile.position), f.position, -1);
  const nearing = -dot(gap, addScaled(copyVec(vec3(), missile.velocity), f.velocity, -1)) / Math.max(1, length(gap));
  return length(gap) / Math.max(1, nearing);
}

function angle(a: Vec3, b: Vec3): number {
  return Math.acos(clamp(dot(a, b) / Math.max(1e-6, length(a) * length(b)), -1, 1));
}
