/**
 * Which key or mouse button does what. Codes are `KeyboardEvent.code` values, or
 * `Mouse0`, `Mouse1`, `Mouse2` for the left, middle and right buttons.
 */
export type Action =
  | 'up' | 'down' | 'left' | 'right' | 'yawLeft' | 'yawRight' | 'throttleUp' | 'throttleDown' | 'speedBrake' | 'fire' | 'missile' | 'flares' | 'mouseSteer'
  | 'look' | 'lookBehind' | 'gear' | 'camera' | 'track' | 'map' | 'recentre' | 'mouse' | 'respawn' | 'pause' | 'controls' | 'sound' | 'stats' | 'screen';

/** One or two codes for each action. */
export type Bindings = Record<Action, readonly string[]>;

export const ACTIONS: readonly { id: Action; label: string; keys: readonly string[] }[] = [
  { id: 'up', label: 'Nose up', keys: ['KeyS', 'ArrowDown'] },
  { id: 'down', label: 'Nose down', keys: ['KeyW', 'ArrowUp'] },
  { id: 'left', label: 'Roll left', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'right', label: 'Roll right', keys: ['KeyD', 'ArrowRight'] },
  { id: 'yawLeft', label: 'Rudder and ground steering left', keys: ['KeyQ'] },
  { id: 'yawRight', label: 'Rudder and ground steering right', keys: ['KeyE'] },
  { id: 'throttleUp', label: 'Throttle up', keys: ['KeyR'] },
  { id: 'throttleDown', label: 'Throttle down', keys: ['KeyF'] },
  { id: 'speedBrake', label: 'Speed and wheel brakes (hold)', keys: ['KeyB'] },
  { id: 'fire', label: 'Fire the gun (hold)', keys: ['Space'] },
  { id: 'missile', label: 'Launch a homing missile (needs MISSILE LOCK)', keys: ['Mouse2', 'KeyC'] },
  { id: 'flares', label: 'Drop flares against a missile', keys: ['KeyX'] },
  { id: 'gear', label: 'Landing gear', keys: ['KeyG'] },
  { id: 'mouseSteer', label: 'Steer with the mouse (hold)', keys: ['Mouse0'] },
  { id: 'look', label: 'Look around (hold)', keys: ['ShiftLeft', 'Mouse1'] },
  { id: 'lookBehind', label: 'Look behind (hold)', keys: ['AltLeft', 'KeyZ'] },
  { id: 'track', label: 'Track a target', keys: ['KeyT'] },
  { id: 'map', label: 'Map', keys: ['KeyL'] },
  { id: 'camera', label: 'Next camera', keys: ['KeyV'] },
  { id: 'recentre', label: 'Recentre the mouse stick', keys: ['KeyY'] },
  { id: 'mouse', label: 'Mouse steering on, off', keys: ['KeyM'] },
  { id: 'respawn', label: 'Start again', keys: ['Backspace'] },
  { id: 'pause', label: 'Pause (Esc always works too)', keys: ['KeyP'] },
  { id: 'controls', label: 'Show or hide the controls list', keys: ['KeyH'] },
  { id: 'sound', label: 'Sound on, off', keys: ['KeyN'] },
  { id: 'screen', label: 'Rafale: map or radar on the middle screen', keys: ['KeyO'] },
  { id: 'stats', label: 'Frame rate', keys: ['F3'] },
];

export const defaultBindings = (): Bindings =>
  Object.fromEntries(ACTIONS.map(({ id, keys }) => [id, [...keys]])) as unknown as Bindings;

/** Why a code cannot be used, or null when it can. */
export function refusal(code: string): string | null {
  if (/^Control/.test(code)) return 'Ctrl can close the tab when pressed with other keys.';
  if (/^(Meta|OS|ContextMenu|PrintScreen)/.test(code)) return 'Windows uses that key.';
  if (/^(Tab|CapsLock|NumLock|ScrollLock|F1|F5|F6|F7|F11|F12|Browser\w*)$/.test(code)) return 'The browser or Windows uses that key.';
  if (code === 'Escape') return 'Esc always pauses.';
  if (/^Mouse/.test(code) && !/^Mouse[012]$/.test(code)) return 'The browser uses that button to go back and forward.';
  if (code === '' || code === 'Unidentified') return 'The browser does not name that key.';
  return null;
}

export interface Slot {
  action: Action;
  index: number;
}

/** Where a code is used, or null. */
export function findSlot(bindings: Bindings, code: string): Slot | null {
  for (const { id } of ACTIONS) {
    const index = bindings[id].indexOf(code);
    if (index >= 0) return { action: id, index };
  }
  return null;
}

/** Put `code` in a slot. Whatever held it takes the old code, so nothing is ever left without a key. */
export function rebind(bindings: Bindings, slot: Slot, code: string): Bindings {
  const next = Object.fromEntries(ACTIONS.map(({ id }) => [id, [...bindings[id]]])) as Record<Action, string[]>;
  const other = findSlot(bindings, code);
  const old = bindings[slot.action][slot.index]!;
  if (other) next[other.action][other.index] = old;
  next[slot.action][slot.index] = code;
  return next;
}

/** Actions that came after players had saved their keys, and what they take when their usual key has another job. */
const ADDED: readonly Action[] = ['fire', 'missile', 'flares', 'sound', 'map', 'screen'];
const SPARE = ['KeyJ', 'KeyK', 'KeyL', 'KeyU', 'KeyI', 'KeyO', 'KeyY'];

type Moved = Partial<Record<Action, string>>;
/** What these were on until the missile moved to the right mouse button, and until looking moved to Shift and Alt. */
const MOVES: readonly { sign: Action; moved: Moved }[] = [
  { sign: 'missile', moved: { missile: 'KeyZ', look: 'Mouse2', recentre: 'KeyC' } },
  { sign: 'lookBehind', moved: { look: 'KeyZ', lookBehind: 'KeyX', flares: 'Digit1' } },
];

/** Keys saved before a move: whoever kept the old defaults gets the new ones, and a key the player chose stays. The `sign` had one key before it, and has two since. */
function moveOn(from: Record<string, unknown>, { sign, moved: MOVED }: (typeof MOVES)[number]): Record<string, unknown> {
  const known = from[sign];
  if (known !== undefined && !(Array.isArray(known) && known.length === 1)) return from;
  const next = { ...from };
  const own = (id: Action): unknown[] => (Array.isArray(from[id]) ? (from[id] as unknown[]).filter((code) => code !== MOVED[id]) : []);
  const moved = ACTIONS.filter(({ id }) => id in MOVED);
  const used = new Set(ACTIONS.flatMap(({ id, keys }): unknown[] => (id in MOVED ? own(id) : [from[id] ?? keys].flat())));
  for (const { id, keys } of moved) {
    const codes = own(id).slice(0, keys.length);
    for (const code of [...keys, ...SPARE]) {
      if (codes.length === keys.length) break;
      if (used.has(code)) continue;
      used.add(code);
      codes.push(code);
    }
    // The usual keys in their usual order.
    next[id] = keys.every((key) => codes.includes(key)) ? [...keys] : codes;
  }
  return next;
}

/** Check saved bindings. Anything unusable brings back the defaults, all together so that no key ends up doing two jobs. */
export function readBindings(saved: unknown): Bindings {
  if (typeof saved !== 'object' || saved === null) return defaultBindings();
  const { rocket, ...old } = saved as Record<string, unknown>;
  // The missile has taken the place of the rockets, and their key.
  if (rocket !== undefined) old['missile'] = rocket;
  // For a day, looking behind was on Ctrl.
  if (Array.isArray(old['lookBehind']) && !Object.values(old).flat().includes('AltLeft')) old['lookBehind'] = old['lookBehind'].map((code: unknown) => (code === 'ControlLeft' ? 'AltLeft' : code));
  const from = MOVES.reduce(moveOn, old);
  const seen = new Set<string>();
  const taken = new Set(Object.values(from).flat());
  const result = defaultBindings() as Record<Action, readonly string[]>;
  for (const { id, keys } of ACTIONS) {
    // Saved before this action existed.
    const codes = from[id] ?? keys.map((key) => !ADDED.includes(id) ? key : [key, ...SPARE].find((k) => !taken.has(k) && !seen.has(k)) ?? key);
    if (!Array.isArray(codes) || codes.length !== keys.length) return defaultBindings();
    for (const code of codes) {
      if (typeof code !== 'string' || refusal(code) !== null || seen.has(code)) return defaultBindings();
      seen.add(code);
    }
    result[id] = [...(codes as string[])];
  }
  return result;
}

const NAMES: Record<string, string> = {
  ShiftLeft: 'Shift', ShiftRight: 'Right Shift', AltLeft: 'Alt', AltRight: 'Right Alt',
  Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\',
  Comma: ',', Period: '.', Slash: '/', IntlBackslash: '\\ (left)',
};

/** What a code is called on the keyboard. */
export const keyName = (code: string): string =>
  NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ').replace(/([a-z])([A-Z])/g, '$1 $2');
