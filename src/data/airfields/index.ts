import type { Airfield } from '../../sim/airfield';
import { Terrain } from '../../sim/terrain';
import home from './home.json';

export const HOME_BASE = { ...(home as unknown as Airfield), land: new Terrain() } satisfies Airfield;
