import { type Level, LEVELS } from '../sim/ace';
import { type Bindings, defaultBindings, readBindings } from './bindings';

export interface Settings {
  mouseStick: boolean;
  /** 1 is the default feel. */
  mouseSensitivity: number;
  /** Off: mouse back (towards you) pulls the nose up, like a real stick. */
  invertY: boolean;
  /** Hard turns take the pilot's sight, and in the end consciousness. */
  gEffects: boolean;
  /** How much work the picture is. None yet: chosen by the graphics card. */
  graphics: Graphics | null;
  /** 0 to 1. */
  volume: number;
  muted: boolean;
  /** The airbase a flight begins at, or a fight begins over. */
  base: BaseName;
  start: StartPlace;
  time: DayTime;
  /** With an enemy or without. */
  mode: Mode;
  /** How the enemy fights. */
  enemy: Level;
  /** Id of the chosen aircraft. Empty means the first. */
  jet: string;
  /** The controls list shown while flying. */
  showControls: boolean;
  keys: Bindings;
}

export const GRAPHICS = ['low', 'medium', 'high'] as const;
export type Graphics = (typeof GRAPHICS)[number];
export const MODES = ['free', 'practice'] as const;
export type Mode = (typeof MODES)[number];
export const BASES = ['home', 'mountain'] as const;
export type BaseName = (typeof BASES)[number];
export const PLACES = ['runway', 'shelter', 'air', 'map'] as const;
export type StartPlace = (typeof PLACES)[number];
/** Where a flight begins. A fight always begins in the air, and so does one from the map. */
export const placeOf = ({ mode, start }: Pick<Settings, 'mode' | 'start'>): Exclude<StartPlace, 'map'> => (mode === 'free' && start !== 'map' ? start : 'air');
export const DAY_TIMES = ['morning', 'afternoon', 'evening'] as const;
export type DayTime = (typeof DAY_TIMES)[number];

export const SENSITIVITY_RANGE = { min: 0.2, max: 3 } as const;
const KEY = 'flyer.settings';
const DEFAULTS: Omit<Settings, 'keys'> = { mouseStick: true, mouseSensitivity: 1, invertY: false, gEffects: true, graphics: null, volume: 0.7, muted: false, base: 'home', start: 'runway', time: 'evening', mode: 'practice', enemy: 'easy', jet: '', showControls: true };

/** Merge saved JSON over the defaults, ignoring anything malformed. */
export function readSettings(json: string | null): Settings {
  let saved: Partial<Record<keyof Settings, unknown>> = {};
  try {
    saved = (JSON.parse(json ?? '{}') as typeof saved | null) ?? {};
  } catch {
    // Corrupt storage falls back to defaults.
  }
  const s = saved.mouseSensitivity;
  return {
    mouseStick: typeof saved.mouseStick === 'boolean' ? saved.mouseStick : DEFAULTS.mouseStick,
    mouseSensitivity:
      typeof s === 'number' && Number.isFinite(s)
        ? Math.min(SENSITIVITY_RANGE.max, Math.max(SENSITIVITY_RANGE.min, s))
        : DEFAULTS.mouseSensitivity,
    invertY: typeof saved.invertY === 'boolean' ? saved.invertY : DEFAULTS.invertY,
    gEffects: typeof saved.gEffects === 'boolean' ? saved.gEffects : DEFAULTS.gEffects,
    graphics: GRAPHICS.find((g) => g === saved.graphics) ?? DEFAULTS.graphics,
    volume: typeof saved.volume === 'number' && saved.volume >= 0 && saved.volume <= 1 ? saved.volume : DEFAULTS.volume,
    muted: saved.muted === true,
    jet: typeof saved.jet === 'string' ? saved.jet : DEFAULTS.jet,
    base: BASES.find((b) => b === saved.base) ?? DEFAULTS.base,
    // The place on the map is not kept.
    start: saved.start === 'map' ? 'air' : PLACES.find((p) => p === saved.start) ?? DEFAULTS.start,
    time: DAY_TIMES.find((t) => t === saved.time) ?? DEFAULTS.time,
    mode: MODES.find((m) => m === saved.mode) ?? DEFAULTS.mode,
    enemy: LEVELS.find((l) => l === saved.enemy) ?? DEFAULTS.enemy,
    showControls: typeof saved.showControls === 'boolean' ? saved.showControls : DEFAULTS.showControls,
    keys: readBindings(saved.keys),
  };
}

export function loadSettings(): Settings {
  try {
    return readSettings(localStorage.getItem(KEY));
  } catch {
    return { ...DEFAULTS, keys: defaultBindings() };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage can be blocked; settings then last for this visit only.
  }
}
