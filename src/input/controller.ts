import type { FlightInputs } from '../sim/flight';
import { type Action, findSlot } from './bindings';
import { FreeLook } from './look';
import type { Settings } from './settings';
import { approach, MouseStick } from './stick';

const COMMANDS = ['camera', 'mouse', 'recentre', 'respawn', 'pause', 'stats', 'gear', 'controls', 'track', 'sound', 'map', 'screen'] as const satisfies readonly Action[];
export type Command = (typeof COMMANDS)[number];
const isCommand = (action: Action): action is Command => (COMMANDS as readonly Action[]).includes(action);

/** Actions that steer. Using one centres the mouse stick; throttle does not steer. */
const STEERING: readonly Action[] = ['up', 'down', 'left', 'right', 'yawLeft', 'yawRight'];

/** Keys build deflection over time, so taps give fine control. */
const KEY_ATTACK = 3;
const KEY_RELEASE = 6;
const THROTTLE_RATE = 0.55;
const WHEEL_STEP = 0.05;

/** Losing the mouse this soon after getting it is the browser changing its mind, and not the player asking for a pause, ms. */
const SETTLED = 1000;
/** After Escape the browser refuses the mouse for a good second, so it is asked once more then, ms. */
const ASK_AGAIN = 1350;

/** Turns keyboard and mouse into stick positions and a view direction. Knows nothing about flight. */
export class InputController {
  readonly mouse = new MouseStick();
  readonly look = new FreeLook();
  throttle = 0;
  /** Wheels asked for down. */
  gear = false;
  /** Codes held down now. */
  private readonly held = new Set<string>();
  private readonly keys = { pitch: 0, roll: 0, yaw: 0 };
  private active = false;
  /** The mouse is captured and still wanted, so losing it is a surprise. */
  private holding = false;
  /** When it was captured. */
  private since = 0;
  /** Escape is down. Its repeats would take the mouse away again at once. */
  private escaping = false;
  private again = 0;

  constructor(
    private readonly surface: HTMLElement,
    private readonly settings: Settings,
    private readonly onCommand: (command: Command) => void,
    private readonly onCaptureLost: () => void,
  ) {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') this.escaping = true;
      if (e.code === 'Escape' || this.press(e.code, e.repeat)) e.preventDefault();
      if (e.code === 'Escape' && !e.repeat) this.onCommand('pause');
      // It would otherwise press a focused button, even when the gun has another key.
      if (e.code === 'Space' && this.active) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Escape') {
        this.escaping = false;
        if (this.active) this.syncCapture();
      }
      // Letting go of Alt would move the keyboard to the browser's menu.
      if (this.active && /^Alt/.test(e.code)) e.preventDefault();
      this.lift(e.code);
    });
    window.addEventListener('blur', () => {
      this.escaping = false;
      this.liftAll();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.active) return;
      if (this.look.held) this.look.move(e.movementX, e.movementY, settings.mouseSensitivity);
      // The keyboard wins: the mouse stick stays centred while a steering key is down.
      else if (!STEERING.some((a) => this.on(a))) this.mouse.move(e.movementX, e.movementY, settings.mouseSensitivity);
    });
    surface.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!this.active) return;
      // With Shift down the browser turns the wheel sideways.
      const turn = e.deltaY || e.deltaX;
      if (this.look.held) this.look.scroll(turn);
      else this.setThrottle(this.throttle - Math.sign(turn) * WHEEL_STEP);
    }, { passive: false });
    surface.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      // Also stops the middle button's scroll mode.
      e.preventDefault();
      if (settings.mouseStick) this.capture();
      this.press(`Mouse${e.button}`, false);
    });
    document.addEventListener('mouseup', (e) => this.lift(`Mouse${e.button}`));
    document.addEventListener('contextmenu', (e) => {
      if (this.active) e.preventDefault();
    });
    document.addEventListener('pointerlockchange', () => {
      // The browser answers late, so by now the mouse may no longer be wanted, or a release may be one we asked for.
      if (this.captured) {
        this.holding = this.active && (settings.mouseStick || this.look.held);
        this.since = performance.now();
        if (!this.holding) document.exitPointerLock();
      } else if (this.holding) {
        // The browser releases the mouse on Escape without sending the key.
        this.holding = false;
        // Otherwise the flight goes on, and the next click on the view takes the mouse again.
        if (performance.now() - this.since > SETTLED) this.onCaptureLost();
      }
    });
  }

  get captured(): boolean {
    return document.pointerLockElement === this.surface;
  }

  get lookBehind(): boolean {
    return this.on('lookBehind');
  }

  get homing(): boolean {
    return this.on('missile');
  }

  get flaring(): boolean {
    return this.on('flares');
  }

  get firing(): boolean {
    return this.on('fire');
  }

  /** Start or stop reading controls, taking or releasing the mouse to match. */
  setActive(active: boolean): void {
    this.active = active;
    this.liftAll();
    this.syncCapture();
  }

  syncCapture(): void {
    if (this.active && this.settings.mouseStick) this.capture();
    else {
      this.holding = false;
      if (this.captured) document.exitPointerLock();
    }
  }

  /** Centre every control, for a fresh aircraft. */
  reset(throttle: number, gear: boolean): void {
    this.mouse.recentre();
    this.look.reset();
    this.keys.pitch = this.keys.roll = this.keys.yaw = 0;
    this.throttle = throttle;
    this.gear = gear;
  }

  read(dt: number): FlightInputs {
    this.look.update(dt);
    const axis = (now: number, plus: Action, minus: Action): number => {
      const target = Number(this.on(plus)) - Number(this.on(minus));
      const releasing = target === 0 || target * now < 0;
      return approach(now, target, (releasing ? KEY_RELEASE : KEY_ATTACK) * dt);
    };
    const k = this.keys;
    k.pitch = axis(k.pitch, 'up', 'down');
    k.roll = axis(k.roll, 'right', 'left');
    k.yaw = axis(k.yaw, 'yawRight', 'yawLeft');
    const lever = Number(this.on('throttleUp')) - Number(this.on('throttleDown'));
    this.setThrottle(this.throttle + lever * THROTTLE_RATE * dt);

    const mouse = this.settings.mouseStick;
    const unit = (v: number): number => Math.max(-1, Math.min(1, v));
    return {
      pitch: unit(k.pitch + (mouse ? this.mouse.pitch(this.settings) : 0)),
      roll: unit(k.roll + (mouse ? this.mouse.roll() : 0)),
      yaw: k.yaw,
      throttle: this.throttle,
      speedBrake: this.on('speedBrake'),
      gear: this.gear,
    };
  }

  private setThrottle(v: number): void {
    this.throttle = Math.max(0, Math.min(1, v));
  }

  private on(action: Action): boolean {
    return this.settings.keys[action].some((code) => this.held.has(code));
  }

  private capture(): void {
    if (this.captured || this.escaping) return;
    clearTimeout(this.again);
    // Refused without a recent click or key press; clicking the view retries.
    const ask = (): Promise<void> => Promise.resolve(this.surface.requestPointerLock());
    void ask().catch(() => {
      this.again = window.setTimeout(() => {
        if (this.active && this.settings.mouseStick && !this.captured && !this.escaping) void ask().catch(() => undefined);
      }, ASK_AGAIN);
    });
  }

  /** A key or button went down. Returns whether the game used it. */
  private press(code: string, repeat: boolean): boolean {
    const action = findSlot(this.settings.keys, code)?.action;
    if (!action) return false;
    if (isCommand(action)) {
      if (!this.active && action !== 'pause' && action !== 'stats') return false;
      if (!repeat) this.onCommand(action);
      return true;
    }
    if (!this.active) return false;
    this.held.add(code);
    if (STEERING.includes(action)) this.mouse.recentre();
    if (action === 'mouseSteer' && !repeat && this.settings.mouseStick) this.mouse.press();
    if (action === 'look' && !repeat) {
      this.look.held = true;
      this.capture();
    }
    return true;
  }

  private lift(code: string): void {
    if (!this.held.delete(code)) return;
    if (!this.on('mouseSteer')) this.mouse.release();
    if (this.look.held && !this.on('look')) {
      this.look.held = false;
      // Without mouse steering the pointer was borrowed only for the look.
      if (!this.settings.mouseStick) this.syncCapture();
    }
  }

  private liftAll(): void {
    this.held.clear();
    this.mouse.release();
    this.look.held = false;
  }
}
