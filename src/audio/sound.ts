import type { CombatEvent, Warning } from '../sim/combat';
import type { FlightState } from '../sim/flight';
import type { Vec3 } from '../sim/math';
import { engineOf, type EngineVoice } from './engines';
import { alarmOf, beepGap, lateness, loudnessAt, mixOf, strikeLoudness, type WarningPart, WarningTune } from './mix';

export interface SoundFrame {
  /** Which jet, for its engines. */
  jet: string;
  flight: FlightState;
  /** 0 to 1, shaking near the stall. */
  shaking: number;
  /** From the pilot's seat, the world is muffled. */
  seated: boolean;
  /** Where it is heard from. */
  ear: Vec3;
  /** What happened since the last frame. */
  events: readonly CombatEvent[];
  /** Rounds left, how many have hit the player so far, and seconds since the enemy was hit. */
  ammo: number;
  struck: number;
  sinceHit: number;
  enemy: { jet: string; position: Vec3; power: number; afterburner: number; ammo: number } | null;
  ground: 'PULL UP' | 'GEAR UP' | null;
  chased: boolean;
  /** What the enemy's missiles are doing. */
  warning: Warning;
  /** Missiles left, and how far the sight has locked on: 0 not at all, 1 locked. */
  missiles: number;
  lock: number;
}

/** Short beeps while the sight locks on, then one long one for as long as it holds: Hz, and how loud. */
const LOCK_TONE = { pitch: 1050, beep: 0.36, long: 0.3 } as const;

/** Seconds between the starts of each alarm. */
const BEAT = { 'pull up': 1.7, gear: 2.6, stall: 1.9, behind: 0.18 } as const;
const VOICE = { 'pull up': 'voice-pullup', gear: 'voice-gear', stall: 'voice-stall' } as const;

/** Rounds going through metal: the player's own jet, heard from inside, and the enemy's. Several of each, so that a burst never repeats itself. */
const HULL = ['hull-1', 'hull-2', 'hull-3', 'hull-4'] as const;
const STRIKE = ['hit-1', 'hit-2', 'hit-3', 'hit-4'] as const;
/** The recordings in `public/sounds`, all free to use: see `CREDITS.md`. */
const FILES = ['engine', 'engine-big', 'howl', 'burner', 'gear', 'cabin', 'rattle', 'gun', 'gun-end', 'voice-pullup', 'voice-stall', 'voice-gear', 'missilelock', ...HULL, ...STRIKE] as const;
type File = (typeof FILES)[number];
/** Where the loops repeat, s. Each file has a little more of itself at both ends, so that the join cannot be heard. */
const LOOP_FROM = 0.1;
const LOOP_LENGTH = { engine: 9, 'engine-big': 9, howl: 3, burner: 7, gear: 1.5, cabin: 8, rattle: 8, gun: 1.6 } as const;
/** The missile warning is one recording with all its parts, each from here to there, s. It is quiet, so it is turned up. */
const WARNING = { begin: [0.54, 1.95], fast: [9.2, 14.46354], over: [15.5, 16.5] } as const;
const WARNING_LOUD = 4;
/** The slow alarm is beeps cut from its two tones, by the user's choice: the recording changes tone only every 0.27 s. Where each is cut, how long a beep is, and from one to the next, s. */
const SLOW = { cuts: [3.15, 3.42], beep: 0.11, step: 0.15, fade: 0.006 } as const;
/** Without the recording, which is not in the repository, plain beeps take its place: Hz, and seconds from one to the next. */
const WARNING_BEEPS = { begin: [780, 0.5], slow: [700, 0.15], fast: [900, 0.16], over: [420, 0.4] } as const;
/** The gun counts as firing until this long after its last round, s. */
const GUN_HOLD = 0.12;
/** Rounds hit faster than the ear can tell apart: no more than one strike on the enemy in this time, s. */
const STRIKE_GAP = 0.045;
/** An enemy lands 20 to 35 rounds in a burst, most of them in rushes. On the player's own hull, those that land within this time share one blow, s. */
const HULL_GAP = 0.033;
/** A blow waits at most this long for the one before it, about one frame, s. */
const HULL_LATE = 0.02;

/** One gun, as one unbroken burst for as long as it fires. */
interface Gun {
  out: GainNode;
  burst: { source: AudioBufferSourceNode; gain: GainNode } | null;
  last: number;
}

/** One jet's engines, tuned to its size. */
interface Engines {
  jet: string;
  voice: EngineVoice;
  out: GainNode;
  parts: Record<'engine' | 'burner' | 'howl', { source: AudioBufferSourceNode; gain: GainNode }>;
}

/** Every sound of the game: recordings for the engine, the gun and the voice, and noise and tones for the rest. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Outside sounds go through a filter, so that the canopy can muffle them. Alarms are in the pilot's ears. */
  private world!: GainNode;
  private canopy!: BiquadFilterNode;
  private alarms!: GainNode;
  /** What reaches the pilot through the jet itself, so the canopy does not muffle it. */
  private airframe!: GainNode;
  /** The guns have a way of their own, past the limiter that would hold their bass down. */
  private guns!: GainNode;
  private gunCanopy!: BiquadFilterNode;
  /** Rounds striking metal, and the whole jet shaking. They have to be heard over the guns and engines, so the limiter does not hold them down either. */
  private strikes!: GainNode;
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
  private slowAlarm: AudioBuffer | null = null;
  private before: { ammo: number; missiles: number; enemyAmmo: number; struck: number; sinceHit: number; crashed: boolean; gear: number; brake: number; burner: number; touchdown: unknown } | null = null;

  /** Browsers allow sound only after a click or key press, so this is called from one. */
  wake(): void {
    if (!this.ctx) this.build();
    if (this.ctx!.state === 'suspended') void this.ctx!.resume();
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
    this.cease(this.gun);
    this.cease(this.enemyGun);
    this.alert.clear();
    this.warn(null, false);
  }

  update(frame: SoundFrame): void {
    const { ctx } = this;
    if (!ctx) return;
    const { flight, ear, enemy } = frame;
    if (this.quiet) {
      this.quiet = false;
      this.ease(this.alarms.gain, 1, 0.02);
      this.ease(this.airframe.gain, 1, 0.05);
      this.ease(this.strikes.gain, 1, 0.02);
    }
    const mix = mixOf(flight, frame.shaking);
    const { live } = this;
    // Everything else gives way to the pilot's own gun, and to a jet that shakes violently.
    this.ease(this.world.gain, (frame.seated ? 0.75 : 1) * (this.gun.burst ? 0.6 : 1) * (1 - 0.35 * mix.rattle), 0.05);
    this.ease(this.airframe.gain, 1 - 0.3 * mix.rattle, 0.05);
    this.ease(this.guns.gain, frame.seated ? 1.2 : 2.6, 0.05);
    this.ease(this.gunCanopy.frequency, frame.seated ? 1300 : 16000, 0.05);
    this.ease(this.canopy.frequency, frame.seated ? 1100 : 16000, 0.05);
    this.engines = this.tune(this.engines, frame.jet);
    this.run(this.engines, mix.engine, mix.enginePitch, mix.burner, flight.crashed ? 0 : 1);
    this.ease(live.cabin.gain, frame.seated ? 0.5 + 0.5 * mix.wind : 0, 0.1);
    this.ease(live.wind.gain, mix.wind * 0.3, 0.1);
    this.ease(live.windFilter.frequency, mix.windPitch, 0.1);
    this.ease(live.buffet.gain, mix.buffet * 0.6, 0.05);
    this.ease(live.rattle.gain, mix.rattle * (frame.seated ? 1.5 : 1.35), 0.12);
    if (this.loose) this.ease(this.loose.playbackRate, mix.rattlePitch, 0.1);
    this.ease(live.rolling.gain, mix.rolling * 0.35, 0.05);
    const gap = enemy ? distance(enemy.position, ear) : Infinity;
    if (enemy) this.enemyEngines = this.tune(this.enemyEngines, enemy.jet);
    this.run(this.enemyEngines, enemy ? 0.4 + 0.6 * enemy.power : 0, 0.8 + 0.4 * (enemy?.power ?? 0), enemy?.afterburner ?? 0, enemy ? loudnessAt(gap) * 1.5 : 0);

    const { before } = this;
    // The gear and the speed brake are moved by the same kind of motor, the brake by a small one.
    const braking = before !== null && !flight.crashed && flight.speedBrake !== before.brake;
    this.ease(live.gear.gain, mix.gear ? 0.9 : braking ? 0.3 : 0, 0.04);
    if (this.motor && (mix.gear || braking)) this.ease(this.motor.playbackRate, !mix.gear ? 1.5 : before && flight.gear > before.gear ? 0.9 : 1.05, 0.1);
    if (before) {
      if (frame.ammo < before.ammo) this.fire(this.gun, 1.1, 0);
      if (enemy && enemy.ammo < before.enemyAmmo) this.fire(this.enemyGun, 1.1 * loudnessAt(gap), lateness(gap));
      if (frame.missiles < before.missiles) this.whoosh();
      if (frame.struck > before.struck) this.pound(1.7);
      if (frame.sinceHit < before.sinceHit) this.strike(STRIKE, (frame.seated ? 1.1 : 1.7) * strikeLoudness(gap));
      if (flight.crashed && !before.crashed) this.boom(1, 0);
      if (flight.gear !== before.gear) {
        if (before.gear === 0 || before.gear === 1) this.clunk(0.5, 0);
        // Two legs lock, one just after the other.
        if (flight.gear === 0 || flight.gear === 1) for (const wait of [0, 0.13]) this.clunk(1, wait);
      }
      if (flight.afterburner > 0.03 && before.burner <= 0.03) this.light();
      if (flight.touchdown && flight.touchdown !== before.touchdown) this.screech();
    }
    for (const gun of [this.gun, this.enemyGun]) if (gun.burst && ctx.currentTime > gun.last + GUN_HOLD) this.cease(gun);
    this.before = {
      ammo: frame.ammo, missiles: frame.missiles, enemyAmmo: enemy?.ammo ?? 0, struck: frame.struck, sinceHit: frame.sinceHit, crashed: flight.crashed, gear: flight.gear,
      brake: flight.speedBrake, burner: flight.afterburner, touchdown: flight.touchdown,
    };
    for (const { kind, position } of frame.events) {
      const far = distance(position, ear);
      if (kind === 'blast') this.boom(0.8 * Math.max(0.3, loudnessAt(far)), lateness(far));
      // The player's own end has just been heard.
      if (kind === 'down' && !(flight.crashed && distance(position, flight.position) < 40)) this.boom(Math.max(0.25, loudnessAt(far)), lateness(far));
    }
    const alarm = flight.crashed ? null : alarmOf({ ground: frame.ground, stalled: flight.stalled, chased: frame.chased && frame.warning === null });
    if (flight.crashed) this.alert.clear();
    this.warn(flight.crashed ? null : this.alert.update(frame.warning, ctx.currentTime), alarm !== null && alarm !== 'behind');
    const lock = flight.crashed ? 0 : frame.lock;
    // A warning is heard over it.
    this.ease(live.lock.gain, lock < 1 ? 0 : alarm || this.warned.part === 'fast' ? LOCK_TONE.long * 0.25 : LOCK_TONE.long, 0.012);
    if (lock === 0) this.nextBeep = 0;
    else if (lock < 1 && ctx.currentTime >= this.nextBeep) {
      this.nextBeep = ctx.currentTime + beepGap(lock);
      this.note(LOCK_TONE.pitch, LOCK_TONE.pitch, 0.055, LOCK_TONE.beep, 'sine');
    }
    if (alarm && ctx.currentTime >= this.nextNote) {
      this.nextNote = ctx.currentTime + BEAT[alarm];
      if (alarm === 'behind') this.note(420, 420, 0.1, 0.17, 'square');
      else this.play(VOICE[alarm], this.alarms, 0.9);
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
    guard.connect(this.gain(0.5, round));
    limiter.connect(guard);
    this.canopy = this.filter('lowpass', 16000, 0.5, limiter);
    this.world = this.gain(0, this.canopy);
    this.alarms = this.gain(0, limiter);
    this.airframe = this.gain(0, limiter);
    const body = this.filter('lowshelf', 130, 0.7, guard);
    body.gain.value = 5;
    // The buzz on top of the bass, which small speakers play best.
    const buzz = this.filter('peaking', 1100, 0.5, body);
    buzz.gain.value = 5;
    this.gunCanopy = this.filter('lowpass', 16000, 0.5, buzz);
    this.guns = this.gain(0, this.gunCanopy);
    this.strikes = this.gain(0, guard);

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
    this.gun = { out: this.gain(1, this.guns), burst: null, last: -Infinity };
    this.enemyGun = { out: this.gain(1, this.guns), burst: null, last: -Infinity };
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
      const clip = this.clips.get('missilelock');
      if (part && clip) {
        const [from, to] = part === 'slow' ? [0, SLOW.cuts.length * SLOW.step] : WARNING[part];
        const source = this.ctx!.createBufferSource();
        source.buffer = part === 'slow' ? this.slowAlarm ??= this.cutSlow(clip) : clip;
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

  private cutSlow(clip: AudioBuffer): AudioBuffer {
    const { sampleRate: rate } = clip;
    const [long, step, fade] = [SLOW.beep, SLOW.step, SLOW.fade].map((s) => Math.round(s * rate)) as [number, number, number];
    const from = clip.getChannelData(0);
    const out = this.ctx!.createBuffer(1, step * SLOW.cuts.length, rate);
    const to = out.getChannelData(0);
    SLOW.cuts.forEach((cut, n) => {
      const start = Math.round(cut * rate);
      for (let i = 0; i < long; i++) to[n * step + i] = from[start + i]! * Math.min(1, i / fade, (long - i) / fade);
    });
    return out;
  }

  /** A round has left: start the burst, or keep it going. */
  private fire(gun: Gun, loud: number, wait: number): void {
    const now = this.ctx!.currentTime;
    gun.last = now;
    this.ease(gun.out.gain, loud, 0.05);
    if (gun.burst) return;
    const gain = this.gain(1, gun.out);
    const source = this.play('gun', gain, 1, wait);
    // The first rounds hit the chest.
    this.note(120, 42, 0.16, 0.9, 'sine', wait, gun.out);
    if (source) gun.burst = { source, gain };
    else gain.disconnect();
  }

  /** The burst ends, and its echo rolls away. */
  private cease(gun: Gun): void {
    if (!gun.burst) return;
    const { source, gain } = gun.burst;
    gun.burst = null;
    const now = this.ctx!.currentTime;
    gain.gain.setTargetAtTime(0, now, 0.02);
    source.stop(now + 0.15);
    source.addEventListener('ended', () => gain.disconnect());
    if (!this.quiet) this.play('gun-end', gun.out, 0.8);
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

  /** A missile leaves the rail and tears away. */
  private whoosh(): void {
    this.note(90, 38, 0.3, 0.55, 'sine', 0, this.guns);
    this.burst(0.5, 0.25, 3200, 700, 0, 'lowpass', this.guns);
    this.burst(0.45, 1.3, 2600, 160, 0.05, 'bandpass', this.guns);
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
  private light(): void {
    this.burst(0.8, 0.6, 700, 60, 0);
    this.note(75, 32, 0.45, 0.8, 'sine', 0, this.world);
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
