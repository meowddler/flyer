import { shapeOf } from '../sim/terrain';
import { billows, halves, hillHeights, hillShade, water, weather, wisps } from './sky-maps';

/** Works out where mountains keep the sun away, for each of the suns it is given, and where water runs, or the clouds when it is given none. Takes a few seconds, away from the game. */
export type SkyMaps = { billows: Uint8Array<ArrayBuffer>; wisps: Uint8Array<ArrayBuffer>; weather: Uint8Array<ArrayBuffer> } | { heights: Uint16Array<ArrayBuffer>; water: Uint8Array<ArrayBuffer> } | { name: string; shade: Uint16Array<ArrayBuffer> };
const here = self as unknown as { onmessage: ((e: MessageEvent<Record<string, { x: number; y: number; z: number }> | null>) => void) | null; postMessage(message: SkyMaps, move: Transferable[]): void };
here.onmessage = ({ data: suns }) => {
  if (!suns) {
    const clouds = { billows: billows(), wisps: wisps(), weather: weather() };
    here.postMessage(clouds, Object.values(clouds).map((c) => c.buffer));
    return;
  }
  const heights = hillHeights(shapeOf);
  for (const [name, sun] of Object.entries(suns)) {
    const shade = halves(hillShade(heights, sun));
    here.postMessage({ name, shade }, [shade.buffer]);
  }
  const land = { heights: halves(heights), water: water(heights) };
  here.postMessage(land, [land.heights.buffer, land.water.buffer]);
};
