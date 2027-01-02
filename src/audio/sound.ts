import type { CombatEvent, Warning } from '../sim/combat';
import type { FlightState } from '../sim/flight';
import type { Flare } from '../sim/flares';
import type { Missile } from '../sim/missile';
import type { Vec3 } from '../sim/math';
import { engineOf, type EngineVoice } from './engines';
import { alarmOf, barrelsAt, beepGap, deafness, type Ear, flybyPitch, gunAt, type Heard, lateness, loudnessAt, missileAt, mixOf, outrun, strikeLoudness, type WarningPart, WarningTune } from './mix';

export interface SoundFrame {
  /** Which jet, for its engines. */
  jet: string;
  flight: FlightState;
  /** 0 to 1, shaking near the stall. */
  shaking: number;
  /** From the pilot's seat, the world is muffled. */
  seated: boolean;
  /** Where it is heard from, and whether that place flies along with the jet. */
  ear: Ear;
  riding: boolean;
  /** What happened since the last frame. */
  events: readonly CombatEvent[];
  /** Rounds left, how many have hit the player so far, and seconds since the enemy was hit. */
  ammo: number;
  struck: number;
  sinceHit: number;
  enemy: { jet: string; position: Vec3; velocity: Vec3; mach: number; power: number; afterburner: number; ammo: number; barrels: number } | null;
  /** Where the player's gun fires from, and how fast its barrels turn, 0 to 1. */
  muzzle: Vec3;
  barrels: number;
  /** Whether the pilot is conscious. */
  awake: boolean;
  ground: 'PULL UP' | 'GEAR UP' | null;
  /** What the enemy's missiles are doing. */
  warning: Warning;
  /** Both sides' missiles. */
  missiles: { mine: readonly Missile[]; theirs: readonly Missile[] };
  flares: { mine: readonly Flare[]; theirs: readonly Flare[] };
  /** How far the sight has locked on: 0 not at all, 1 locked. */
  lock: number;
}

/** Short beeps while the sight locks on, then one long one for as long as it holds: Hz, and how loud. */
const LOCK_TONE = { pitch: 1050, beep: 0.36, long: 0.3 } as const;

/** Seconds between the starts of each alarm. */
const BEAT = { 'pull up': 1.7, gear: 2.6, stall: 1.9 } as const;
const VOICE = { 'pull up': 'voice-pullup', gear: 'voice-gear', stall: 'voice-stall' } as const;

/** Rounds going through metal: the player's own jet, heard from inside, and the enemy's. Several of each, so that a burst never repeats itself. */
const HULL = ['hull-1', 'hull-2', 'hull-3', 'hull-4'] as const;
const STRIKE = ['hit-1', 'hit-2', 'hit-3', 'hit-4'] as const;
/** One flare kicked out of its tube, from outside and through the jet. */
const POP = { out: ['flare-out-1', 'flare-out-2', 'flare-out-3', 'flare-out-4'], in: ['flare-in-1', 'flare-in-2', 'flare-in-3', 'flare-in-4'] } as const;
/** How loud: the tone in the pilot's ears from the seat and from outside, and each flare. */
const FLARE = { tone: { seated: 1.25, outside: 0.55 }, pop: { seated: 0.62, outside: 0.85 } } as const;
/** What an unconscious pilot still hears. */
const FAR_AWAY = 0.12;
/** The files in `public/sounds`, all made for this game: see `CREDITS.md`. */
const FILES = ['engine', 'engine-big', 'howl', 'burner', 'gear', 'cabin', 'rattle', 'gun', 'gun-start', 'gun-end', 'gun-spin', 'voice-pullup', 'voice-stall', 'voice-gear', 'warning', 'flare', 'missile', 'missile-in', ...POP.out, ...POP.in, ...HULL, ...STRIKE] as const;
type File = (typeof FILES)[number];
/** Where the loops repeat, s. Each file has a little more of itself at both ends, so that the join cannot be heard. */
const LOOP_FROM = 0.1;
const LOOP_LENGTH = { engine: 9, 'engine-big': 9, howl: 3, burner: 7, gear: 1.5, cabin: 8, rattle: 8, gun: 6, 'gun-spin': 216 / 71 } as const;
/** The missile warning is one file with all its parts, each from here to there, s (`tools/sounds.py`). It is quiet, so it is turned up. */
const WARNING = { slow: [0.1, 2.66], fast: [2.9, 4.82], over: [5, 6] } as const;
const WARNING_LOUD = 4;
/** Without the file, plain beeps take its place: Hz, and seconds from one to the next. */
const WARNING_BEEPS = { slow: [700, 0.45], fast: [900, 0.16], over: [420, 0.4] } as const;
/** The gun counts as firing until this long after its last round, s. */
const GUN_HOLD = 0.12;
/** Rounds hit faster than the ear can tell apart: no more than one strike on the enemy in this time, s. */
const STRIKE_GAP = 0.045;
/** An enemy lands 20 to 35 rounds in a burst, most of them in rushes. On the player's own hull, those that land within this time share one blow, s. */
const HULL_GAP = 0.033;
/** A blow waits at most this long for the one before it, about one frame, s. */
const HULL_LATE = 0.02;

/** A missile younger than this has just been fired; an older one was already flying when the sound came back, s. */
const JUST_FIRED = 0.3;
/** Every flare is heard this long after it has left, so that their beat is even, s. */
const POP_LATE = 0.02;
/** How loud a launch is, from the seat and from outside. */
const WHOOSH = { seated: 0.58, outside: 0.95 } as const;
/** What the canopy leaves of the pilot's own weapons: high notes up to here, Hz, while the bass comes through the airframe, dB. A little dull, never like a bad recording. */
const CANOPY = { tone: 3400, bass: 4 } as const;
/** A sound with a place. */
interface Placed {
  in: GainNode;
  tone: BiquadFilterNode;
  panner: StereoPannerNode;
}

/** The whoosh of a missile, on its way with it. */
interface Whoosh extends Placed {
  source: AudioBufferSourceNode;
  /** The missile's age when last heard: a younger one is another shot from the same place in the list. */
  age: number;
  /** How far away it was then, m. */
  gap: number;
}

/** One gun: an unbroken burst for as long as it fires, and the barrels, which turn on after it. */
interface Gun extends Placed {
  spin: { source: AudioBufferSourceNode | null; gain: GainNode };
  burst: { source: AudioBufferSourceNode; gain: GainNode } | null;
  last: number;
  /** How late it is heard, s. */
  late: number;
}

/** One jet's engines, tuned to its size. */
interface Engines {
  jet: string;
  voice: EngineVoice;
  out: GainNode;
  parts: Record<'engine' | 'burner' | 'howl', { source: AudioBufferSourceNode; gain: GainNode }>;
}

/** Every sound of the game: files of our own, made by the scripts in `tools`, and noise and tones for the rest. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Outside sounds go through a filter, so that the canopy can muffle them. Alarms are in the pilot's ears. */
  private world!: GainNode;
  private canopy!: BiquadFilterNode;
  private alarms!: GainNode;
  /** What reaches the pilot through the jet itself, so the canopy does not muffle it. */
  private airframe!: GainNode;
  /** The guns too go past all the limiters: squeezed together with the engine, every crack turns to mush. */
  private guns!: GainNode;
  private gunCanopy!: BiquadFilterNode;
  /** Rounds striking metal, and the whole jet shaking. They have to be heard over the guns and engines, so the limiter does not hold them down either. */
  private strikes!: GainNode;
  /** Everything but the missiles, after the limiters: they level out whatever comes, so only here can the rest really step back. */
  private rest!: GainNode;
  /** Missiles go past all the limiters: a blast that is held down is no blast. */
  private rockets!: GainNode;
  private rocketCanopy!: BiquadFilterNode;
  /** The bass of the weapons, which the jet itself carries to the seat. */
  private hull!: BiquadFilterNode;
  private readonly whooshes = new Map<Missile, Whoosh>();
  /** How old each flare was when last seen: a younger one is another flare from the same place in the list. */
  private readonly flareAges = new WeakMap<Flare, number>();
  private nextPop = 0;
  /** When the player's last missile was fired. */
  private fired = -Infinity;
  private lastStrike: File | null = null;
  private nextStrike = 0;
  private nextPound = 0;
  private lastPound: File | null = null;
  private noise!: AudioBuffer;
  private live!: Record<'cabin' | 'wind' | 'buffet' | 'rolling' | 'gear' | 'rattle' | 'lock' | 'warning', GainNode> & {
    windFilter: BiquadFilterNode;
  };
  private readonly clips = new Map<File, AudioBuffer>();
  private motor: AudioBufferSourceNode | null = null;
  private loose: AudioBufferSourceNode | null = null;
  private engines: Engines | null = null;
  private enemyEngines: Engines | null = null;
  private gun!: Gun;
  private enemyGun!: Gun;
  private volume = 0.7;
  private quiet = true;
  private nextNote = 0;
  private nextBeep = 0;
  private readonly alert = new WarningTune();
  private warned: { part: WarningPart; source: AudioBufferSourceNode | null } = { part: null, source: null };
  private nextWarning = 0;
  private before: { time: number; ammo: number; enemyAmmo: number; struck: number; sinceHit: number; crashed: boolean; gear: number; brake: number; burner: number; touchdown: unknown } | null = null;

  /** Browsers allow sound only after a click or key press, so this is called from one. */
  wake(): void {
    this.prepare();
    if (this.ctx!.state === 'suspended') void this.ctx!.resume();
  }

  /** Open the sound device and read the recordings, silent for now: done at the click on Fly, it held up the picture. */
  prepare(): void {
    if (!this.ctx) this.build();
  }

  /** 0 is off, 1 is full. */
  setVolume(volume: number): void {
    this.volume = volume;
    if (this.ctx) this.ease(this.master.gain, volume ** 1.6, 0.05);
  }

  /** Fade everything out: paused, or away from the flight. */
  hush(): void {
    if (!this.ctx || this.quiet) return;
    this.quiet = true;
    this.before = null;
    this.ease(this.world.gain, 0, 0.06);
    this.ease(this.alarms.gain, 0, 0.02);
    this.ease(this.airframe.gain, 0, 0.04);
    this.ease(this.guns.gain, 0, 0.04);
    this.ease(this.strikes.gain, 0, 0.04);
    this.ease(this.rockets.gain, 0, 0.04);
    this.ease(this.rest.gain, 1, 0.1);
    for (const { source } of this.whooshes.values()) source.stop(this.ctx.currentTime + 0.3);
    this.whooshes.clear();
    this.fired = -Infinity;
    for (const gun of [this.gun, this.enemyGun]) {
      this.cease(gun);
      this.ease(gun.spin.gain.gain, 0, 0.03);
    }
    this.alert.clear();
    this.warn(null, false);
  }

  update(frame: SoundFrame): void {
    const { ctx } = this;
    if (!ctx) return;
    const { flight, enemy } = frame;
    const ear = frame.ear.position;
    if (this.quiet) {
      this.quiet = false;
      this.ease(this.airframe.gain, 1, 0.05);
    }
    const mix = mixOf(flight, frame.shaking);
    const { live } = this;
    // From outside, a jet as fast as sound cannot be heard from ahead of it. The pilot rides along with the noise.
    const own = frame.seated || flight.crashed ? 1 : outrun(flight, ear);
    const heard = frame.awake || flight.crashed ? 1 : FAR_AWAY;
    this.ease(this.alarms.gain, heard, heard < 1 ? 0.3 : 0.05);
    this.ease(this.strikes.gain, heard, heard < 1 ? 0.3 : 0.05);
    this.launches(frame, own);
    this.flares(frame, own);
    // The blast deafens the pilot for a moment: engine, wind and gun sink away and come back. Voices and warnings stay.
    const deaf = deafness(ctx.currentTime - this.fired) * (frame.seated ? 1 : 0.45);
    const hears = 1 - 0.85 * deaf;
    this.ease(this.rockets.gain, heard, heard < 1 ? 0.3 : 0.02);
    this.ease(this.rocketCanopy.frequency, frame.seated ? CANOPY.tone : 20000, 0.05);
    this.ease(this.hull.gain, frame.seated ? CANOPY.bass : 0, 0.05);
    // Everything else gives way to the pilot's own gun, and to a jet that shakes violently.
    // It comes back as the barrels run down, so that they are heard.
    const after = this.gun.burst || flight.crashed ? 0 : frame.barrels;
    this.ease(this.world.gain, heard * (frame.seated ? 0.75 : 1) * (this.gun.burst ? 0.4 : 1 - 0.4 * after) * (1 - 0.35 * mix.rattle) * hears, 0.03);
    this.ease(this.airframe.gain, heard * own * (this.gun.burst ? 0.5 : 1 - 0.35 * after) * (1 - 0.3 * mix.rattle) * hears, 0.03);
    this.ease(this.guns.gain, heard * (frame.seated ? 0.3 : 0.4) * (1 - 0.4 * deaf), 0.05);
    this.ease(this.gunCanopy.frequency, frame.seated ? CANOPY.tone : 20000, 0.05);
    this.ease(this.canopy.frequency, frame.seated ? 1100 - 750 * deaf : 16000, 0.05);
    this.engines = this.tune(this.engines, frame.jet);
    this.run(this.engines, mix.engine, mix.enginePitch, mix.burner, flight.crashed ? 0 : own);
    this.ease(live.cabin.gain, frame.seated ? 0.5 + 0.5 * mix.wind : 0, 0.1);
    this.ease(live.wind.gain, mix.wind * 0.3 * own, 0.1);
    this.ease(live.windFilter.frequency, mix.windPitch, 0.1);
    this.ease(live.buffet.gain, mix.buffet * 0.6 * own, 0.05);
    this.ease(live.rattle.gain, mix.rattle * own * (frame.seated ? 1.5 : 1.35), 0.12);
    if (this.loose) this.ease(this.loose.playbackRate, mix.rattlePitch, 0.1);
    this.ease(live.rolling.gain, mix.rolling * 0.35, 0.05);
    const gap = enemy ? distance(enemy.position, ear) : Infinity;
    const reaching = enemy ? loudnessAt(gap) * outrun(enemy, ear) : 0;
    if (enemy) this.enemyEngines = this.tune(this.enemyEngines, enemy.jet);
    this.run(this.enemyEngines, enemy ? 0.4 + 0.6 * enemy.power : 0, 0.8 + 0.4 * (enemy?.power ?? 0), enemy?.afterburner ?? 0, reaching * 1.5);

    // The same gun in every jet, from where it is: louder and brighter close by, from its own side, and late from far away.
    this.aim(this.gun, gunAt({ position: frame.muzzle, velocity: flight.velocity }, frame.ear, frame.seated), 1, 0, flight.crashed ? 0 : frame.barrels);
    if (enemy) this.aim(this.enemyGun, gunAt(enemy, frame.ear, false), 1, lateness(gap), enemy.barrels);
    else this.ease(this.enemyGun.spin.gain.gain, 0, 0.05);

    // A new flight has nothing to compare with: its gear has not moved.
    if (this.before && flight.time < this.before.time) this.before = null;
    const { before } = this;
    // The gear and the speed brake are moved by the same kind of motor, the brake by a small one.
    const braking = before !== null && !flight.crashed && flight.speedBrake !== before.brake;
    this.ease(live.gear.gain, mix.gear ? 0.9 : braking ? 0.3 : 0, 0.04);
    if (this.motor && (mix.gear || braking)) this.ease(this.motor.playbackRate, !mix.gear ? 1.5 : before && flight.gear > before.gear ? 0.9 : 1.05, 0.1);
    if (before) {
      if (frame.ammo < before.ammo) this.fire(this.gun);
      if (enemy && enemy.ammo < before.enemyAmmo) this.fire(this.enemyGun);
      if (frame.struck > before.struck) this.pound(1.7);
      if (frame.sinceHit < before.sinceHit) this.strike(STRIKE, (frame.seated ? 1.1 : 1.7) * strikeLoudness(gap));
      if (flight.crashed && !before.crashed) this.boom(1, 0);
      if (flight.gear !== before.gear) {
        if (before.gear === 0 || before.gear === 1) this.clunk(0.5, 0);
        // Two legs lock, one just after the other.
        if (flight.gear === 0 || flight.gear === 1) for (const wait of [0, 0.13]) this.clunk(1, wait);
      }
      if (flight.afterburner > 0.03 && before.burner <= 0.03) this.light(own);
      if (flight.touchdown && flight.touchdown !== before.touchdown) this.screech();
    }
    for (const gun of [this.gun, this.enemyGun]) if (gun.burst && ctx.currentTime > gun.last + GUN_HOLD) this.cease(gun);
    this.before = {
      time: flight.time, ammo: frame.ammo, enemyAmmo: enemy?.ammo ?? 0, struck: frame.struck, sinceHit: frame.sinceHit, crashed: flight.crashed, gear: flight.gear,
      brake: flight.speedBrake, burner: flight.afterburner, touchdown: flight.touchdown,
    };
    for (const { kind, position } of frame.events) {
      const far = distance(position, ear);
      if (kind === 'flare') {
        // The cockpit's own tone, so the player's flares only. Past the limiter, or the engine holds it down. As late as the flares, so that it begins with the first one.
        if (distance(position, flight.position) < 40) this.play('flare', this.strikes, frame.seated ? FLARE.tone.seated : FLARE.tone.outside, POP_LATE);
      }
      if (kind === 'blast') this.boom(0.8 * Math.max(0.3, loudnessAt(far)), lateness(far));
      // The player's own end has just been heard.
      if (kind === 'down' && !(flight.crashed && distance(position, flight.position) < 40)) this.boom(Math.max(0.25, loudnessAt(far)), lateness(far));
    }
    const alarm = flight.crashed ? null : alarmOf({ ground: frame.ground, stalled: flight.stalled });
    // A voice or an enemy's missile matters more than the show.
    const room = (1 - 0.72 * deaf) * (this.gun.burst ? 0.55 : 1 - 0.3 * after);
    this.ease(this.rest.gain, alarm || frame.warning === 'missile' ? Math.max(0.7, room) : room, 0.025);
    if (flight.crashed) this.alert.clear();
    this.warn(flight.crashed ? null : this.alert.update(frame.warning, ctx.currentTime), alarm !== null);
    const lock = flight.crashed ? 0 : frame.lock;
    // A warning is heard over it.
    this.ease(live.lock.gain, lock < 1 ? 0 : alarm || this.warned.part === 'fast' ? LOCK_TONE.long * 0.25 : LOCK_TONE.long * (1 - 0.8 * deaf), 0.012);
    if (lock === 0) this.nextBeep = 0;
    else if (lock < 1 && ctx.currentTime >= this.nextBeep) {
      this.nextBeep = ctx.currentTime + beepGap(lock);
      this.note(LOCK_TONE.pitch, LOCK_TONE.pitch, 0.055, LOCK_TONE.beep, 'sine');
    }
    if (alarm && ctx.currentTime >= this.nextNote) {
      this.nextNote = ctx.currentTime + BEAT[alarm];
      this.play(VOICE[alarm], this.alarms, 0.9);
    }
  }

  /** How loud it is now, for tests. */
  level(): number {
    if (!this.ctx) return 0;
    const meter = this.meter;
    const wave = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(wave);
    return wave.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  }
  private meter!: AnalyserNode;

  private build(): void {
    const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    this.meter = ctx.createAnalyser();
    this.meter.connect(ctx.destination);
    this.master = this.gain(this.volume ** 1.6, this.meter);
    // Keeps many sounds at once from distorting.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    // The last guard: nothing may be louder than the speakers can play.
    const guard = ctx.createDynamicsCompressor();
    guard.threshold.value = -4;
    guard.knee.value = 4;
    guard.ratio.value = 20;
    guard.attack.value = 0.001;
    guard.release.value = 0.12;
    // It rounds off what is still too high, so nothing ever crackles. The curve covers -2 to 2.
    const round = ctx.createWaveShaper();
    round.curve = Float32Array.from({ length: 2049 }, (_, i) => {
      const v = (i - 1024) / 512;
      const size = Math.abs(v);
      return size < 0.6 ? v : Math.sign(v) * (0.6 + 0.36 * Math.tanh((size - 0.6) / 0.36));
    });
    round.connect(this.master);
    this.rest = this.gain(1, this.gain(0.5, round));
    guard.connect(this.rest);
    limiter.connect(guard);
    this.canopy = this.filter('lowpass', 16000, 0.5, limiter);
    this.world = this.gain(0, this.canopy);
    this.alarms = this.gain(0, limiter);
    this.airframe = this.gain(0, limiter);
    this.hull = this.filter('lowshelf', 150, 0.5, round);
    this.gunCanopy = this.filter('lowpass', 20000, 0.5, this.hull);
    this.guns = this.gain(0, this.gunCanopy);
    this.strikes = this.gain(0, guard);
    this.rocketCanopy = this.filter('lowpass', 18000, 0.5, this.hull);
    this.rockets = this.gain(0, this.rocketCanopy);

    const windFilter = this.filter('bandpass', 700, 0.7, this.world);
    const hiss = (out: AudioNode, rate = 1): GainNode => {
      const gain = this.gain(0, out);
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      source.playbackRate.value = rate;
      // Each starts elsewhere in the noise, so that they do not beat together.
      source.connect(gain);
      source.start(0, Math.random() * 3);
      return gain;
    };
    const flutter = this.filter('lowpass', 60, 1, this.world);
    this.live = {
      cabin: this.gain(0, this.airframe), gear: this.gain(0, this.airframe), rattle: this.gain(0, this.strikes), lock: this.gain(0, this.alarms), warning: this.gain(1, this.gain(WARNING_LOUD, this.alarms)),
      wind: hiss(windFilter), buffet: hiss(flutter, 0.5), rolling: hiss(this.filter('lowpass', 150, 1, this.world), 0.4),
      windFilter,
    };
    const tone = ctx.createOscillator();
    tone.frequency.value = LOCK_TONE.pitch;
    tone.connect(this.live.lock);
    tone.start();
    const gun = (): Gun => {
      const place = this.place({ loud: 1, tone: 20000, side: 0 }, this.guns);
      return { ...place, spin: { source: null, gain: this.gain(0, place.in) }, burst: null, last: -Infinity, late: 0 };
    };
    this.gun = gun();
    this.enemyGun = gun();
    void Promise.all(FILES.map((file) => this.load(file)));
  }

  /** One that cannot be loaded stays silent, and the game goes on. */
  private async load(file: File): Promise<void> {
    try {
      const answer = await fetch(`${import.meta.env.BASE_URL}sounds/${file}.mp3`);
      if (!answer.ok) throw new Error(`${answer.status}`);
      this.clips.set(file, await this.ctx!.decodeAudioData(await answer.arrayBuffer()));
    } catch (error) {
      console.warn(`No sound "${file}":`, error);
      return;
    }
    if (file === 'cabin') this.play(file, this.live.cabin);
    if (file === 'rattle') this.loose = this.play(file, this.live.rattle);
    if (file === 'gun-spin') for (const { spin } of [this.gun, this.enemyGun]) spin.source = this.play(file, spin.gain);
    if (file === 'gear') this.motor = this.play(file, this.live.gear);
  }

  /** The engines of this jet: the same ones, or new ones when the jet has changed. None until their recordings are here. */
  private tune(now: Engines | null, jet: string): Engines | null {
    if (now?.jet === jet) return now;
    const voice = engineOf(jet);
    if (![voice.recording, 'burner', 'howl'].every((file) => this.clips.has(file as File))) return now;
    if (now) {
      for (const { source } of Object.values(now.parts)) source.stop();
      now.out.disconnect();
    }
    const out = this.gain(0, this.world);
    const treble = this.filter('highshelf', 2200, 0.7, out);
    treble.gain.value = voice.treble;
    const bass = this.filter('lowshelf', 170, 0.7, treble);
    bass.gain.value = voice.bass;
    const part = (file: File, to: AudioNode): Engines['parts']['engine'] => {
      const gain = this.gain(0, to);
      return { source: this.play(file, gain)!, gain };
    };
    return { jet, voice, out, parts: { engine: part(voice.recording, bass), burner: part('burner', bass), howl: part('howl', out) } };
  }

  private run(engines: Engines | null, power: number, pitch: number, burner: number, loud: number): void {
    if (!engines) return;
    const { voice, out, parts } = engines;
    this.ease(out.gain, loud * voice.loud, 0.08);
    this.ease(parts.engine.gain.gain, power * 0.95, 0.12);
    this.ease(parts.engine.source.playbackRate, pitch * voice.pitch, 0.25);
    this.ease(parts.burner.gain.gain, burner * 1.5, 0.1);
    this.ease(parts.burner.source.playbackRate, voice.burnerPitch, 0.1);
    // It howls with the engines working hard, and the afterburner drowns it.
    this.ease(parts.howl.gain.gain, voice.howl * power ** 2 * (0.4 - 0.15 * burner), 0.2);
    this.ease(parts.howl.source.playbackRate, 0.75 + 0.25 * pitch, 0.3);
  }

  /** Play a recording, over and over if it is a loop. */
  private play(file: File, out: AudioNode, loud = 1, wait = 0): AudioBufferSourceNode | null {
    const clip = this.clips.get(file);
    if (!clip) return null;
    const source = this.ctx!.createBufferSource();
    source.buffer = clip;
    const gain = this.gain(loud, out);
    source.connect(gain);
    const length = file in LOOP_LENGTH ? LOOP_LENGTH[file as keyof typeof LOOP_LENGTH] : 0;
    if (length) {
      source.loop = true;
      source.loopStart = LOOP_FROM;
      source.loopEnd = LOOP_FROM + length;
    }
    source.start(this.ctx!.currentTime + wait, length ? LOOP_FROM : 0);
    source.onended = () => gain.disconnect();
    return source;
  }

  /** Play this part of the missile warning. A voice that speaks is heard over it. */
  private warn(part: WarningPart, spoken: boolean): void {
    const now = this.ctx!.currentTime;
    this.ease(this.live.warning.gain, spoken ? 0.25 : 1, 0.05);
    if (part !== this.warned.part) {
      this.warned.source?.stop(now + 0.02);
      this.warned = { part, source: null };
      this.nextWarning = now;
      const clip = this.clips.get('warning');
      if (part && clip) {
        const [from, to] = WARNING[part];
        const source = this.ctx!.createBufferSource();
        source.buffer = clip;
        source.connect(this.live.warning);
        source.loop = part === 'slow' || part === 'fast';
        [source.loopStart, source.loopEnd] = [from, to];
        if (source.loop) source.start(now, from);
        else source.start(now, from, to - from);
        this.warned.source = source;
      }
    }
    if (part && !this.warned.source && now >= this.nextWarning) {
      const [pitch, gap] = WARNING_BEEPS[part];
      this.nextWarning = now + gap;
      this.note(pitch, pitch, gap * 0.5, 0.07, 'square', 0, this.live.warning);
    }
  }

  /** Put a gun where it is heard from, and turn its barrels. */
  private aim(gun: Gun, { loud, tone, side }: Heard, strength: number, late: number, barrels: number): void {
    // The browser throws at a direction that is no number, and sound must never stop the game.
    if (!Number.isFinite(loud + tone + side)) return;
    gun.late = late;
    this.ease(gun.in.gain, loud * strength, 0.05);
    this.ease(gun.tone.frequency, tone, 0.05);
    this.ease(gun.panner.pan, side, 0.04);
    const { loud: turning, pitch } = barrelsAt(barrels, gun.burst !== null);
    this.ease(gun.spin.gain.gain, turning, 0.04);
    if (gun.spin.source) this.ease(gun.spin.source.playbackRate, pitch, 0.03);
  }

  /** A round has left: start the burst, or keep it going. */
  private fire(gun: Gun): void {
    const now = this.ctx!.currentTime;
    gun.last = now;
    if (gun.burst) return;
    const gain = this.gain(0, gun.in);
    // A few thousandths of a second, so that it does not click.
    gain.gain.setTargetAtTime(1, now + gun.late, 0.002);
    const source = this.play('gun', gain, 1, gun.late);
    this.play('gun-start', gun.in, 1, gun.late);
    if (source) gun.burst = { source, gain };
    else gain.disconnect();
  }

  /** The burst ends, and its echo rolls away. */
  private cease(gun: Gun): void {
    if (!gun.burst) return;
    const { source, gain } = gun.burst;
    gun.burst = null;
    const end = this.ctx!.currentTime + (this.quiet ? 0 : gun.late);
    gain.gain.setTargetAtTime(0, end, 0.02);
    source.stop(end + 0.15);
    source.addEventListener('ended', () => gain.disconnect());
    if (!this.quiet) this.play('gun-end', gun.in, 0.95, gun.late);
  }

  private ease(param: AudioParam, value: number, time: number): void {
    param.setTargetAtTime(value, this.ctx!.currentTime, time);
  }

  private gain(value: number, out: AudioNode): GainNode {
    const node = this.ctx!.createGain();
    node.gain.value = value;
    node.connect(out);
    return node;
  }

  private filter(type: BiquadFilterType, frequency: number, q: number, out: AudioNode): BiquadFilterNode {
    const node = this.ctx!.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    node.connect(out);
    return node;
  }

  /** A burst of noise that dies away, its filter falling from one pitch to another. */
  private burst(loud: number, seconds: number, from: number, to: number, wait: number, type: BiquadFilterType = 'lowpass', out: AudioNode = this.world): void {
    const ctx = this.ctx!;
    const at = ctx.currentTime + wait;
    const gain = this.gain(0, out);
    gain.gain.setValueAtTime(loud, at);
    gain.gain.exponentialRampToValueAtTime(0.0005, at + seconds);
    const filter = this.filter(type, from, 0.8, gain);
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + seconds);
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    source.connect(filter);
    source.start(at, Math.random() * 2.5);
    source.stop(at + seconds);
    source.onended = () => gain.disconnect();
  }

  /** A tone that slides and dies away. */
  private note(from: number, to: number, seconds: number, loud: number, type: OscillatorType, wait = 0, out: AudioNode = this.alarms): void {
    const ctx = this.ctx!;
    const at = ctx.currentTime + wait;
    const gain = this.gain(0, out);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(loud, at + 0.006);
    gain.gain.setValueAtTime(loud, at + seconds * 0.7);
    gain.gain.linearRampToValueAtTime(0, at + seconds);
    const tone = ctx.createOscillator();
    tone.type = type;
    tone.frequency.setValueAtTime(from, at);
    tone.frequency.exponentialRampToValueAtTime(to, at + seconds);
    tone.connect(gain);
    tone.start(at);
    tone.stop(at + seconds);
    tone.onended = () => gain.disconnect();
  }

  /** A round goes through metal: one of the recordings, never the same twice running, each at a pitch of its own. */
  private strike(kind: readonly File[], loud: number): void {
    const now = this.ctx!.currentTime;
    if (now < this.nextStrike) return;
    this.nextStrike = now + STRIKE_GAP;
    const fresh = kind.filter((file) => file !== this.lastStrike);
    const file = fresh[Math.floor(Math.random() * fresh.length)]!;
    this.lastStrike = file;
    const source = this.play(file, this.strikes, loud * (0.85 + 0.3 * Math.random()));
    if (source) source.playbackRate.value = 0.9 + 0.22 * Math.random();
  }

  /** Rounds go into the player's own jet. */
  private pound(loud: number): void {
    const now = this.ctx!.currentTime;
    const at = Math.max(now, this.nextPound);
    if (at > now + HULL_LATE) return;
    // Not quite even, or it would sound like a machine.
    this.nextPound = at + HULL_GAP * (0.88 + 0.24 * Math.random());
    const fresh = HULL.filter((file) => file !== this.lastPound);
    this.lastPound = fresh[Math.floor(Math.random() * fresh.length)]!;
    const source = this.play(this.lastPound, this.strikes, loud * (0.85 + 0.3 * Math.random()), at - now);
    if (source) source.playbackRate.value = 0.94 + 0.12 * Math.random();
  }

  /** Each missile that leaves whooshes once, and the sound goes with it. */
  private launches({ missiles: { mine, theirs }, ear, riding, seated }: SoundFrame, own: number): void {
    for (const side of [mine, theirs]) {
      for (const missile of side) {
        if (!missile.live) continue;
        const along = side === mine && riding;
        const heard = missileAt(missile, ear, along);
        // The browser throws at a direction that is no number, and sound must never stop the game.
        if (!Number.isFinite(heard.side + heard.tone + heard.loud)) continue;
        const loud = heard.loud * (along ? own : 1);
        const gap = distance(missile.position, ear.position);
        let whoosh = this.whooshes.get(missile);
        if (missile.age < JUST_FIRED && (!whoosh || missile.age < whoosh.age)) {
          const wait = along ? 0 : lateness(gap);
          const place = this.place(heard, this.rockets);
          place.in.gain.value = loud;
          // The player's own, from the seat, comes through the airframe: the rail lets go under the wing.
          const source = this.play(seated && side === mine ? 'missile-in' : 'missile', place.in, seated ? WHOOSH.seated : WHOOSH.outside, wait);
          if (!source) {
            this.remove(place);
            continue;
          }
          const next = whoosh = { ...place, source, age: missile.age, gap };
          this.whooshes.set(missile, next);
          source.addEventListener('ended', () => {
            this.remove(next);
            if (this.whooshes.get(missile) === next) this.whooshes.delete(missile);
          });
          if (side === mine) this.fired = this.ctx!.currentTime + wait;
        }
        if (!whoosh) continue;
        const passed = missile.age - whoosh.age;
        // A camera that jumps elsewhere is no speed.
        if (passed > 0 && Math.abs(gap - whoosh.gap) < 1500 * passed) this.ease(whoosh.source.playbackRate, flybyPitch((gap - whoosh.gap) / passed), 0.12);
        whoosh.age = missile.age;
        whoosh.gap = gap;
        this.ease(whoosh.in.gain, loud, 0.05);
        this.ease(whoosh.tone.frequency, heard.tone, 0.05);
        this.ease(whoosh.panner.pan, heard.side, 0.04);
      }
    }
  }

  /** A short, hard knock for every flare at the moment it leaves. From the seat the player's own come through the jet. */
  private flares({ flares, ear, seated, riding }: SoundFrame, own: number): void {
    for (const side of ['mine', 'theirs'] as const) {
      for (const flare of flares[side]) {
        if (!flare.live) continue;
        const last = this.flareAges.get(flare) ?? Infinity;
        this.flareAges.set(flare, flare.age);
        if (flare.age >= last || flare.age > JUST_FIRED) continue;
        const [mine, far] = [side === 'mine', distance(flare.position, ear.position)];
        const along = mine && riding;
        const loud = mine && seated ? FLARE.pop.seated : FLARE.pop.outside * (along ? own : loudnessAt(far));
        if (!Number.isFinite(loud) || loud < 0.01) continue;
        const pops = mine && seated ? POP.in : POP.out;
        // Pictures come at their own pace, flares do not: each waits until it is just as late as the others.
        const wait = Math.max(0, POP_LATE - flare.age) + (along ? 0 : lateness(far));
        this.play(pops[this.nextPop++ % pops.length]!, this.strikes, loud * (0.85 + 0.3 * Math.random()), wait);
      }
    }
  }

  /** Something heard from one side. No 3D headphone effect: it dulls the sound. */
  private place({ side, tone }: Heard, out: AudioNode): Placed {
    const panner = new StereoPannerNode(this.ctx!, { pan: side });
    panner.connect(out);
    const air = this.filter('lowpass', tone, 0.5, panner);
    return { in: this.gain(0, air), tone: air, panner };
  }

  private remove({ in: input, tone, panner }: Placed): void {
    for (const node of [input, tone, panner]) node.disconnect();
  }

  private boom(loud: number, wait: number): void {
    this.burst(loud, 1.9, 1400, 45, wait);
    this.note(95, 28, 0.9, loud * 0.8, 'sine', wait, this.world);
  }

  /** Heavy metal locking, felt through the jet. */
  private clunk(loud: number, wait: number): void {
    this.burst(loud * 0.6, 0.12, 1500, 120, wait, 'lowpass', this.airframe);
    this.note(85, 42, 0.18, loud * 0.8, 'sine', wait, this.airframe);
    this.note(430, 390, 0.05, loud * 0.12, 'triangle', wait, this.airframe);
  }

  /** The afterburner lights. */
  private light(loud: number): void {
    this.burst(0.8 * loud + 0.001, 0.6, 700, 60, 0);
    this.note(75, 32, 0.45, 0.8 * loud, 'sine', 0, this.world);
  }

  private thump(loud: number): void {
    this.burst(loud, 0.14, 500, 80, 0);
    this.note(110, 50, 0.12, loud * 0.7, 'sine', 0, this.world);
  }

  private screech(): void {
    this.burst(0.35, 0.28, 2400, 1100, 0, 'bandpass');
    this.thump(0.5);
  }
}

const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
