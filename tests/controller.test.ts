import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputController } from '../src/input/controller';
import { readSettings, type Settings } from '../src/input/settings';

/** Just enough of a browser: pointer lock changes at once, but is announced only when `announce` is called. */
class Page extends EventTarget {
  pointerLockElement: unknown = null;
  exitPointerLock(): void {
    this.pointerLockElement = null;
  }
}
const send = (target: EventTarget, type: string, fields: object = {}): void => {
  target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), fields));
};

describe('the controller', () => {
  let page: Page;
  let view: EventTarget & { requestPointerLock: () => void };
  let settings: Settings;
  let input: InputController;
  const lost = vi.fn();
  const command = vi.fn();
  const announce = (): void => send(page, 'pointerlockchange');
  const key = (code: string, type = 'keydown'): void => send(window, type, { code, repeat: false });

  beforeEach(() => {
    page = new Page();
    view = Object.assign(new EventTarget(), { requestPointerLock: () => { page.pointerLockElement = view; } });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', page);
    lost.mockReset();
    command.mockReset();
    settings = readSettings(null);
    input = new InputController(view as unknown as HTMLElement, settings, command, lost);
    input.setActive(true);
    announce();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const wait = (ms: number): void => { const now = performance.now(); vi.spyOn(performance, 'now').mockReturnValue(now + ms); };

  it('pauses when the browser takes the mouse away', () => {
    wait(1500);
    page.exitPointerLock();
    announce();
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it('flies on when the browser takes back the mouse it has only just given', () => {
    wait(200);
    page.exitPointerLock();
    announce();
    expect(lost).not.toHaveBeenCalled();
  });

  it('asks for the mouse only after Escape has been let go', () => {
    input.setActive(false);
    announce();
    key('Escape');
    input.setActive(true);
    expect(page.pointerLockElement).toBeNull();
    key('Escape', 'keyup');
    expect(page.pointerLockElement).toBe(view);
  });

  it('does not pause again when its own release is announced after a quick resume', () => {
    input.setActive(false);
    view.requestPointerLock = () => undefined;
    input.setActive(true);
    announce();
    expect(lost).not.toHaveBeenCalled();
  });

  it('gives the mouse back when it arrives after pausing', () => {
    input.setActive(false);
    page.pointerLockElement = view;
    announce();
    expect(page.pointerLockElement).toBeNull();
    announce();
    expect(lost).not.toHaveBeenCalled();
  });

  it('looks with the middle button and steers with the left, never both', () => {
    send(view, 'mousedown', { button: 1 });
    send(page, 'mousemove', { movementX: 100, movementY: 0 });
    expect(input.look.yaw).toBeGreaterThan(0.2);
    expect(input.read(0.01).roll).toBe(0);
    const { throttle } = input;
    send(view, 'wheel', { deltaY: 1 });
    expect(input.look.zoom).toBeGreaterThan(1);
    expect(input.throttle).toBe(throttle);
    key('KeyD');
    expect(input.read(0.5).roll).toBe(1);
    key('KeyD', 'keyup');
    send(page, 'mouseup', { button: 1 });
    for (let i = 0; i < 200; i++) input.read(0.01);
    expect(input.look.yaw).toBe(0);
    send(view, 'mousedown', { button: 0 });
    send(page, 'mousemove', { movementX: 100, movementY: 0 });
    expect(input.read(0.01).roll).toBeGreaterThan(0);
    expect(input.look.yaw).toBe(0);
  });

  it('launches with the right button, while the left one goes on steering and Space fires the gun', () => {
    send(view, 'mousedown', { button: 0 });
    send(page, 'mousemove', { movementX: 100, movementY: 0 });
    key('Space');
    const { roll } = input.read(0.01);
    expect([input.homing, input.firing]).toEqual([false, true]);
    send(view, 'mousedown', { button: 2 });
    expect([input.homing, input.firing, input.look.held]).toEqual([true, true, false]);
    expect(input.read(0.01).roll).toBe(roll);
    send(page, 'mouseup', { button: 2 });
    expect(input.homing).toBe(false);
    expect(input.read(0.01).roll).toBe(roll);
    key('KeyC');
    expect(input.homing).toBe(true);
  });

  it('follows changed keys, and Esc always pauses', () => {
    settings.keys = { ...settings.keys, speedBrake: ['KeyN'], gear: ['Mouse1'] };
    key('KeyB');
    expect(input.read(0.01).speedBrake).toBe(false);
    key('KeyN');
    expect(input.read(0.01).speedBrake).toBe(true);
    send(view, 'mousedown', { button: 1 });
    expect(command).toHaveBeenLastCalledWith('gear');
    key('Escape');
    expect(command).toHaveBeenLastCalledWith('pause');
  });

  it('lets go of everything when paused', () => {
    key('KeyB');
    key('AltLeft');
    expect(input.lookBehind).toBe(true);
    send(view, 'mousedown', { button: 1 });
    input.setActive(false);
    expect([input.read(0.01).speedBrake, input.lookBehind, input.look.held]).toEqual([false, false, false]);
  });
});
