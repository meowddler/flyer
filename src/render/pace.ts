/** Pictures the graphics card may still have to draw. More would only make the controls answer later. */
const AHEAD = 2;

/** Draw again and again: in a flight as fast as the computer can, whatever the screen's refresh rate, and elsewhere once for each refresh. */
export function runLoop(gl: WebGL2RenderingContext, draw: (now: number) => void, flatOut: () => boolean): void {
  const { port1, port2 } = new MessageChannel();
  const queued: WebGLSync[] = [];
  const next = (): void => {
    if (flatOut()) port2.postMessage(null);
    else requestAnimationFrame(turn);
  };
  const turn = (now: number): void => {
    draw(now);
    next();
  };
  port1.onmessage = () => {
    while (queued.length && gl.getSyncParameter(queued[0]!, gl.SYNC_STATUS) !== gl.UNSIGNALED) gl.deleteSync(queued.shift()!);
    if (queued.length >= AHEAD) return next();
    draw(performance.now());
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) queued.push(sync);
    gl.flush();
    next();
  };
  requestAnimationFrame(turn);
}
