import { afterEach, expect, it, vi } from 'vitest';
import { runLoop } from '../src/render/pace';

afterEach(() => vi.unstubAllGlobals());

it('draws without waiting for the screen in a flight, but never more than two pictures ahead of the graphics card', () => {
  const refreshes: ((now: number) => void)[] = [];
  vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => refreshes.push(f));
  const messages: (() => void)[] = [];
  vi.stubGlobal('MessageChannel', class {
    port1 = { onmessage: (): void => {} };
    port2 = { postMessage: () => messages.push(() => this.port1.onmessage()) };
  });
  let done = false;
  const gl = { UNSIGNALED: 0, SYNC_STATUS: 1, SYNC_GPU_COMMANDS_COMPLETE: 2, getSyncParameter: () => (done ? 1 : 0), deleteSync: () => {}, fenceSync: () => ({}), flush: () => {} };
  let [drawn, flying] = [0, false];
  runLoop(gl as unknown as WebGL2RenderingContext, () => { drawn++; }, () => flying);
  // On the menu: one for each refresh.
  refreshes.shift()!(16);
  expect([drawn, refreshes.length, messages.length]).toEqual([1, 1, 0]);
  flying = true;
  refreshes.shift()!(32);
  for (let i = 0; i < 10; i++) messages.shift()!();
  expect([drawn, refreshes.length]).toEqual([4, 0]);
  done = true;
  for (let i = 0; i < 10; i++) messages.shift()!();
  expect(drawn).toBe(14);
  flying = false;
  messages.shift()!();
  expect([refreshes.length, messages.length]).toEqual([1, 0]);
});
