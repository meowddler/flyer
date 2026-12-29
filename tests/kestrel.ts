import kestrel from '../src/data/aircraft/kestrel.json';
import { parseAircraft } from '../src/sim/aircraft';

/** The F-16-class jet the flight model was checked against. Its numbers are the reference for the physics tests. */
export const KESTREL = parseAircraft(kestrel);
