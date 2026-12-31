import type { LookName } from '../render/instruments';

/**
 * What tells one jet's head-up display from another's. Where things point, how large letters are and how they keep to the glass is the same for all (`glass.ts`).
 * F/A-18E and Rafale follow photographs taken through the real glass. No photograph shows enough of the Tejas's or the Su-30MKI's to read it, so those two keep to
 * what the game shows and are only drawn apart.
 */
export interface HudStyle {
  /** Which readings stand in a box: speed and height, speed only, or neither, with brackets instead. */
  boxes: 'both' | 'speed' | 'brackets';
  /** Height of the boxes above the nose, in hundredths of the glass's half width. */
  raise: number;
  /** The small readings under the speed, from the top. */
  rows: readonly ('alpha' | 'mach' | 'g')[];
  alpha: string;
  mach: string;
  /** The last two figures of the height are smaller. */
  smallFeet?: boolean;
  /** The mark on the heading scale. */
  caret: 'open' | 'triangle' | 'bar';
  /** The nose's mark. */
  nose: 'w' | 'cross' | 'wings';
  /** The path marker: with wings and a fin, or with a dot in it and open sides. */
  path: 'fin' | 'dot';
  /** Pitch lines: half the gap between their sides, which end has the tick, and whether they lean towards the horizon as on the F/A-18. */
  ladder: { gap: number; tick: 'outer' | 'inner'; lean: boolean };
}

export const HUD_STYLES: Record<LookName, HudStyle> = {
  hornet: { boxes: 'both', raise: -4, rows: ['alpha', 'mach', 'g'], alpha: 'α', mach: 'M ', caret: 'open', nose: 'w', path: 'fin', ladder: { gap: 11, tick: 'outer', lean: true } },
  sukhoi: { boxes: 'both', raise: -4, rows: ['alpha', 'mach', 'g'], alpha: 'α', mach: 'M ', caret: 'open', nose: 'w', path: 'fin', ladder: { gap: 11, tick: 'outer', lean: false } },
  tejas: { boxes: 'brackets', raise: -4, rows: ['mach', 'g', 'alpha'], alpha: 'α', mach: 'M ', caret: 'bar', nose: 'cross', path: 'fin', ladder: { gap: 13, tick: 'inner', lean: false } },
  rafale: { boxes: 'speed', raise: 20, rows: ['mach', 'alpha', 'g'], alpha: 'AOA', mach: '', smallFeet: true, caret: 'triangle', nose: 'wings', path: 'dot', ladder: { gap: 16, tick: 'outer', lean: false } },
};
