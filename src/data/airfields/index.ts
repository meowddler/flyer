import type { Airfield } from '../../sim/airfield';
import { SECOND_BASE, Terrain } from '../../sim/terrain';
import home from './home.json';
import mountain from './mountain.json';

export const MOUNTAIN_BASE = mountain as unknown as Airfield;
export const HOME_BASE = {
  ...(home as unknown as Airfield), land: new Terrain(), others: [{ field: MOUNTAIN_BASE, ...SECOND_BASE, turn: MOUNTAIN_BASE.turn ?? 0 }],
} satisfies Airfield;
