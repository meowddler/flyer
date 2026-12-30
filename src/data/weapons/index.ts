import { parseFlare } from '../../sim/flares';
import { parseMissile } from '../../sim/missile';
import flare from './flare.json';
import missile from './missile.json';

export const MISSILE = parseMissile(missile);
export const FLARE = parseFlare(flare);
