import type { FlightInputs } from '../sim/flight';
import type { Settings } from './settings';
import { approach, MouseStick } from './stick';

export type Command = 'camera' | 'mouse' | 'recentre' | 'respawn' | 'pause' | 'stats';

const COMMANDS: Record<string, Command> = {
  KeyV: 'camera',
  KeyM: 'mouse',
  KeyC: 'recentre',
  Backspace: 'respawn',
  KeyP: 'pause',
  Escape: 'pause',
  F3: 'stats',
};

// Ctrl and Shift are avoided on purpose: Ctrl+W closes the tab, and holding or
// tapping Shift triggers Windows accessibility prompts.
const FLIGHT_KEYS = {
  up: ['KeyS', 'ArrowDown'],
  down: ['KeyW', 'ArrowUp'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  yawLeft: ['KeyQ'],
  yawRight: ['KeyE'],
  throttleUp: ['KeyR'],
  throttleDown: ['KeyF'],
  speedBrake: ['KeyB'],
} as const;
/** Keys that steer. Pressing one centres the mouse stick; throttle does not steer. */
const STEERING_KEYS: readonly string[] = [
  ...FLIGHT_KEYS.up, ...FLIGHT_KEYS.down, ...FLIGHT_KEYS.left, ...FLIGHT_KEYS.right,
  ...FLIGHT_KEYS.yawLeft, ...FLIGHT_KEYS.yawRight,
];
const USED_KEYS = new Set<string>([...Object.values(FLIGHT_KEYS).flat(), 'Space']);

/** Keys build deflection over time, so taps give fine control. */
const KEY_ATTACK = 3;
const KEY_RELEASE = 6;
const THROTTLE_RATE = 0.55;
const WHEEL_STEP = 0.05;

/** Turns keyboard and mouse into stick positions. Knows nothing about flight. */
export class InputController {
  readonly mouse = new MouseStick();
  throttle = 0;
  private readonly held = new Set<string>();
  private readonly keys = { pitch: 0, roll: 0, yaw: 0 };
  private active = false;

  constructor(
    private readonly surface: HTMLElement,
    private readonly settings: Settings,
    private readonly onCommand: (command: Command) => void,
    private readonly onCaptureLost: () => void,
  ) {
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => {
      this.held.clear();
      this.mouse.release();
    });
    document.addEventListener('mousemove', (e) => {
      // The keyboard wins: the mouse stick stays centred while a steering key is down.
      if (this.active && !this.any(STEERING_KEYS)) this.mouse.move(e.movementX, e.movementY, settings.mouseSensitivity);
    });
    surface.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.active) this.setThrottle(this.throttle - Math.sign(e.deltaY) * WHEEL_STEP);
    }, { passive: false });
    surface.addEventListener('mousedown', (e) => {
      if (!this.active || !settings.mouseStick) return;
      this.capture();
      if (e.button === 0) this.mouse.press();
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.release();
    });
    document.addEventListener('pointerlockchange', () => {
      // The browser releases the mouse on Escape without sending the key.
      if (!this.captured && this.active && settings.mouseStick) this.onCaptureLost();
    });
  }

  get captured(): boolean {
    return document.pointerLockElement === this.surface;
  }

  /** Start or stop reading controls, taking or releasing the mouse to match. */
  setActive(active: boolean): void {
    this.active = active;
    this.held.clear();
    this.mouse.release();
    this.syncCapture();
  }

  syncCapture(): void {
    if (this.active && this.settings.mouseStick) this.capture();
    else if (this.captured) document.exitPointerLock();
  }

  /** Centre every control, for a fresh aircraft. */
  reset(throttle: number): void {
    this.mouse.recentre();
    this.keys.pitch = this.keys.roll = this.keys.yaw = 0;
    this.throttle = throttle;
  }

  read(dt: number): FlightInputs {
    const axis = (now: number, plus: readonly string[], minus: readonly string[]): number => {
      const target = Number(this.any(plus)) - Number(this.any(minus));
      const releasing = target === 0 || target * now < 0;
      return approach(now, target, (releasing ? KEY_RELEASE : KEY_ATTACK) * dt);
    };
    const k = this.keys;
    k.pitch = axis(k.pitch, FLIGHT_KEYS.up, FLIGHT_KEYS.down);
    k.roll = axis(k.roll, FLIGHT_KEYS.right, FLIGHT_KEYS.left);
    k.yaw = axis(k.yaw, FLIGHT_KEYS.yawRight, FLIGHT_KEYS.yawLeft);
    const lever = Number(this.any(FLIGHT_KEYS.throttleUp)) - Number(this.any(FLIGHT_KEYS.throttleDown));
    this.setThrottle(this.throttle + lever * THROTTLE_RATE * dt);

    const mouse = this.settings.mouseStick;
    const unit = (v: number): number => Math.max(-1, Math.min(1, v));
    return {
      pitch: unit(k.pitch + (mouse ? this.mouse.pitch(this.settings) : 0)),
      roll: unit(k.roll + (mouse ? this.mouse.roll() : 0)),
      yaw: k.yaw,
      throttle: this.throttle,
      speedBrake: this.any(FLIGHT_KEYS.speedBrake),
    };
  }

  private setThrottle(v: number): void {
    this.throttle = Math.max(0, Math.min(1, v));
  }

  private any(codes: readonly string[]): boolean {
    return codes.some((c) => this.held.has(c));
  }

  private capture(): void {
    if (this.captured) return;
    // Refused without a recent click or key press; clicking the view retries.
    void Promise.resolve(this.surface.requestPointerLock()).catch(() => undefined);
  }

  private readonly keyDown = (e: KeyboardEvent): void => {
    const command = COMMANDS[e.code];
    if (command === 'pause' || command === 'stats' || (command && this.active)) {
      e.preventDefault();
      if (!e.repeat) this.onCommand(command);
      return;
    }
    if (this.active && USED_KEYS.has(e.code)) {
      e.preventDefault();
      this.held.add(e.code);
      if (STEERING_KEYS.includes(e.code)) this.mouse.recentre();
    }
  };
}
