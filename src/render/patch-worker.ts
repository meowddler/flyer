import { shapeOf } from '../sim/terrain';
import { paintMap } from './map-picture';
import { buildPatch } from './patch';

/** Works out patches of land, or strips of the map, away from the game, so that the picture never waits for them. */
export type Job = { key: string; x: number; z: number; size: number } | { from: number; to: number };
const here = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage(message: unknown, move: Transferable[]): void };
here.onmessage = ({ data }) => {
  if ('from' in data) {
    const pixels = paintMap(shapeOf, data.from, data.to);
    here.postMessage({ from: data.from, pixels }, [pixels.buffer]);
    return;
  }
  const patch = buildPatch(shapeOf, data.x, data.z, data.size);
  here.postMessage({ key: data.key, patch }, [patch.position.buffer, patch.coarse.buffer, patch.slope.buffer]);
};
