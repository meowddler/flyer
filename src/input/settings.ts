export interface Settings {
  mouseStick: boolean;
  /** 1 is the default feel. */
  mouseSensitivity: number;
  /** Off: mouse back (towards you) pulls the nose up, like a real stick. */
  invertY: boolean;
}

export const SENSITIVITY_RANGE = { min: 0.2, max: 3 } as const;
const KEY = 'flyer.settings';
const DEFAULTS: Settings = { mouseStick: true, mouseSensitivity: 1, invertY: false };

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
  };
}

export function loadSettings(): Settings {
  try {
    return readSettings(localStorage.getItem(KEY));
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage can be blocked; settings then last for this visit only.
  }
}
