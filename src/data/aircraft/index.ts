import { type AircraftSpec, parseAircraft } from '../../sim/aircraft';
import superHornet from './fa-18e.json';
import rafale from './rafale.json';
import su30 from './su-30mki.json';
import tejas from './tejas.json';

/**
 * Every flyable aircraft. To add one, add its JSON file to this list.
 * `kestrel.json` is not flown: it is the F-16-class reference the physics tests check against published data.
 */
export const AIRCRAFT: readonly AircraftSpec[] = [superHornet, rafale, tejas, su30].map(parseAircraft);
