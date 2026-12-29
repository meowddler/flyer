import { type AircraftSpec, parseAircraft } from '../../sim/aircraft';
import kestrel from './kestrel.json';

/** Every flyable aircraft. To add one, add its JSON file to this list. */
export const AIRCRAFT: readonly AircraftSpec[] = [kestrel].map(parseAircraft);
