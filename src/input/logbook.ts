/** What the pilot has done, kept in the browser. Speeds in m/s, heights in m, times in s. */
export interface Log {
  flights: number;
  /** In the air. */
  time: number;
  kills: number;
  /** Shot down by an enemy, and lost in any other way. */
  shotDown: number;
  crashes: number;
  landings: number;
  topSpeed: number;
  topMach: number;
  topG: number;
  topHeight: number;
  /** Time in the air in each jet, by its id. */
  jets: Record<string, number>;
}
const empty = (): Log => ({ flights: 0, time: 0, kills: 0, shotDown: 0, crashes: 0, landings: 0, topSpeed: 0, topMach: 0, topG: 0, topHeight: 0, jets: {} });

/** The flight as it is now. `flight` changes with every new start. */
export interface LogFrame {
  jet: string; flight: number; onGround: boolean; crashed: boolean; shotDown: boolean; airspeed: number; mach: number; g: number; height: number;
  /** Counted from the beginning of the fight. */
  kills: number;
}

/** A landing counts after this long in the air, s, and once the jet has slowed down to this, m/s. */
const [ALOFT, STOPPED] = [10, 30];
const KEY = 'flyer.logbook';

const RANKS = [
  ['Cadet', 0], ['Flying Officer', 30], ['Flight Lieutenant', 120], ['Squadron Leader', 300], ['Wing Commander', 700], ['Group Captain', 1500], ['Air Commodore', 3000],
] as const;
/** The rank a logbook is worth, the next one, and how far it is to there, 0 to 1. A kill counts 10, a landing 5 and a minute in the air 1. */
export function rankOf({ kills, landings, time }: Log): { name: string; next: string | null; share: number; missing: number } {
  const points = kills * 10 + landings * 5 + Math.floor(time / 60);
  const at = RANKS.findLastIndex(([, from]) => points >= from);
  const [[name, from], next] = [RANKS[at]!, RANKS[at + 1]];
  return { name, next: next?.[0] ?? null, share: next ? (points - from) / (next[1] - from) : 1, missing: next ? next[1] - points : 0 };
}

/** Merge saved JSON over an empty logbook, ignoring anything malformed. */
export function readLog(json: string | null): Log {
  const log = empty();
  const sound = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  try {
    const saved = JSON.parse(json ?? '{}') as Record<string, unknown> | null;
    for (const key of Object.keys(log) as (keyof Log)[]) {
      const value = saved?.[key];
      if (key === 'jets') {
        for (const [id, time] of Object.entries((value ?? {}) as Record<string, unknown>)) if (sound(time)) log.jets[id] = time;
      } else if (sound(value)) log[key] = value;
    }
  } catch {
    // Corrupt storage begins a new book.
  }
  return log;
}

/** Watches the flights and writes them down. */
export class Logbook {
  private flight = -1;
  private aloft = 0;
  private lost = false;
  private kills = 0;

  constructor(public log: Log = empty()) {}

  step(dt: number, { jet, flight, onGround, crashed, shotDown, airspeed, mach, g, height, kills }: LogFrame): void {
    const { log } = this;
    if (flight !== this.flight) {
      this.flight = flight;
      this.aloft = 0;
      this.lost = false;
      log.flights++;
    }
    // A new fight counts from none again.
    log.kills += Math.max(0, kills - (kills < this.kills ? 0 : this.kills));
    this.kills = kills;
    if (crashed) {
      if (!this.lost) log[shotDown ? 'shotDown' : 'crashes']++;
      this.lost = true;
      return;
    }
    if (onGround) {
      if (this.aloft > ALOFT && airspeed < STOPPED) {
        log.landings++;
        this.aloft = 0;
      }
      return;
    }
    this.aloft += dt;
    log.time += dt;
    log.jets[jet] = (log.jets[jet] ?? 0) + dt;
    log.topSpeed = Math.max(log.topSpeed, airspeed);
    log.topMach = Math.max(log.topMach, mach);
    log.topG = Math.max(log.topG, g);
    log.topHeight = Math.max(log.topHeight, height);
  }

  clear(): void {
    this.log = empty();
    this.save();
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.log));
    } catch {
      // Storage can be blocked; the book then lasts for this visit only.
    }
  }

  static load(): Logbook {
    try {
      return new Logbook(readLog(localStorage.getItem(KEY)));
    } catch {
      return new Logbook();
    }
  }
}
