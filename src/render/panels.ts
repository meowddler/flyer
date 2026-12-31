import type { Point } from '../sim/aircraft';
import type { HarnessSpec } from './cockpits';
import type { HandsSpec } from './hands';
import type { BoardSpec, LookName, PaneSpec, QuadrantSpec, ScreenSpec } from './instruments';

/** Where each jet has its screens, levers and switches, from the pilot's eye. */
export interface Panel {
  /** Screens, cases and switches of its own kind. */
  look: LookName;
  screens: readonly ScreenSpec[];
  pane: PaneSpec;
  /** Stick and throttle, for a cockpit whose file has none good enough. */
  hands?: HandsSpec;
  /** Straps on the seat, for show. */
  harness?: HarnessSpec;
  /** Small levers that move: gear and flaps. */
  quadrants: readonly QuadrantSpec[];
  /** Switches and knobs, for show. */
  boards: readonly BoardSpec[];
}

/** A place on the F/A-18E's panel, which leans back by 0.15 rad. `proud` is how far it stands out. */
export const onHornet = (x: number, y: number, proud = 0.016): Point => [x, y, -0.64 - (y + 0.3) * 0.151 + proud];
const FLAT = Math.PI / 2;

/** Two displays with twenty buttons each, a key panel between them, a map below it, and standby dials on the right. */
export const HORNET_PANEL: Panel = {
  look: 'hornet',
  screens: [
    { page: 'flight', at: onHornet(-0.197, -0.3), size: [0.13, 0.13], tilt: 0.15, frame: 0.021 },
    { page: 'radar', at: onHornet(0.197, -0.3), size: [0.13, 0.13], tilt: 0.15, frame: 0.021 },
    { page: 'upfront', at: onHornet(0, -0.253, 0.04), size: [0.156, 0.106], tilt: 0.12, frame: 0.008, depth: 0.05 },
    { page: 'map', at: onHornet(0, -0.466), size: [0.128, 0.128], tilt: 0.15, frame: 0.019 },
    { page: 'engine-strip', at: onHornet(-0.197, -0.437), size: [0.16, 0.078], tilt: 0.15, frame: 0.006 },
    { page: 'attitude', at: onHornet(0.13, -0.424), size: 0.028, tilt: 0.15, frame: 0.005 },
    { page: 'airspeed', at: onHornet(0.197, -0.424), size: 0.028, tilt: 0.15, frame: 0.005 },
    { page: 'altitude', at: onHornet(0.264, -0.424), size: 0.028, tilt: 0.15, frame: 0.005 },
    { page: 'climb', at: onHornet(0.164, -0.49), size: 0.026, tilt: 0.15, frame: 0.005 },
    { page: 'compass', at: onHornet(0.23, -0.49), size: 0.026, tilt: 0.15, frame: 0.005 },
    { page: 'warning', at: onHornet(0.137, -0.193, 0.04), size: [0.086, 0.022], tilt: 0.1, frame: 0.004 },
  ],
  pane: { arm: 0.96, wide: 0.024, wire: true, second: true, tint: [0.66, 0.68, 0.82] },
  quadrants: [
    { levers: ['gear', 'flaps'], at: onHornet(-0.337, -0.452, 0.01), size: [0.088, 0.13], tilt: 0.15, depth: 0.02 },
  ],
  hands: { kind: 'hornet', stick: [0.01, -0.98, -0.43], throttle: [-0.303, -0.612, -0.41] },
  boards: [
    { at: onHornet(0, -0.34, 0.034), size: [0.176, 0.05], tilt: 0.12, depth: 0.045, rows: ['k COMM1|k VOL|t ADF|k BRT|k COMM2'] },
    { at: onHornet(-0.197, -0.505, 0.006), size: [0.17, 0.036], tilt: 0.15, rows: ['p JETT'] },
    { at: [-0.303, -0.614, -0.44], size: [0.19, 0.29], tilt: FLAT, rows: [], track: 'two' },
    { title: 'FUEL', at: [-0.303, -0.614, -0.2], size: [0.19, 0.16], tilt: FLAT, rows: ['t PROBE|t DUMP|g ENG L', 't WING|t CTR|g ENG R'] },
    { title: 'COMM', at: [-0.303, -0.614, -0.03], size: [0.19, 0.16], tilt: FLAT, rows: ['k VOX|k RWR|k WPN', 'k AUX|t RLY|t G XMT'] },
    { title: 'APU', at: [-0.303, -0.614, 0.14], size: [0.19, 0.16], tilt: FLAT, rows: ['t APU|t CRANK|g FIRE'] },
    { title: 'NAV', at: [0.303, -0.614, -0.51], size: [0.19, 0.16], tilt: FLAT, rows: ['k HDG|k CRS', 't TCN|t ILS'] },
    { title: 'ELEC', at: [0.303, -0.614, -0.33], size: [0.19, 0.16], tilt: FLAT, rows: ['t L GEN|t BATT|t R GEN', 'k CABIN|k TEMP|k SUIT'] },
    { title: 'LIGHTS', at: [0.303, -0.614, -0.15], size: [0.19, 0.16], tilt: FLAT, rows: ['k CONS|k INST|k FLOOD', 'k CHART|t MODE|t TEST'] },
    { title: 'SENSORS', at: [0.303, -0.614, 0.03], size: [0.19, 0.16], tilt: FLAT, rows: ['t FLIR|t LTD|k RADAR', 'k INS|t DDI|t KY58'] },
  ],
};

/** A place on the strips at the sides of the Rafale's panel. */
const onRafale = (x: number, y: number, proud = 0.009): Point => [x, y, -0.7 - (y + 0.372) * 0.2035 + proud];

/**
 * After a photograph of a Rafale C: the big picture in the middle at head level, a screen on each side of it, and small square
 * ones down the outer strips among black and yellow controls. The red gear lever stands on the left console, by the throttle.
 */
export const RAFALE_PANEL: Panel = {
  look: 'rafale',
  screens: [
    { page: 'radar', at: [0, -0.241, -0.484], size: [0.114, 0.136], tilt: 0.42, frame: 0.012, depth: 0.004 },
    { page: 'engine', at: [-0.167, -0.357, -0.732], size: [0.1, 0.104], tilt: 0.2, frame: 0.0125, depth: 0.004 },
    { page: 'flight', at: [0.17, -0.357, -0.732], size: [0.1, 0.104], tilt: 0.2, frame: 0.0125, depth: 0.004 },
    { page: 'speed', at: onRafale(-0.301, -0.43), size: [0.062, 0.052], tilt: 0.2, frame: 0.005 },
    { page: 'height', at: onRafale(-0.305, -0.495), size: [0.062, 0.052], tilt: 0.2, frame: 0.005 },
    { page: 'attitude', at: onRafale(0.301, -0.43), size: [0.062, 0.052], tilt: 0.2, frame: 0.005 },
    { page: 'compass', at: onRafale(0.305, -0.495), size: [0.054, 0.054], tilt: 0.2, frame: 0.005 },
    { page: 'warning', at: [0, -0.307, -0.415], size: [0.074, 0.019], tilt: 0.1, frame: 0.004 },
  ],
  pane: { arm: 0.95, wide: 0.026, wire: true, tint: [0.72, 0.64, 0.86] },
  hands: { kind: 'rafale', stick: [0.315, -0.68, -0.5], throttle: [-0.36, -0.655, -0.44] },
  quadrants: [{ levers: ['gear', 'flaps'], at: [-0.322, -0.716, -0.53], size: [0.076, 0.09], tilt: 0.81, depth: 0.012 }],
  harness: {
    buckle: [0, -0.8, -0.335],
    straps: [
      { from: [-0.122, -0.36, 0.022], to: [-0.022, -0.785, -0.295], faces: [0, 0.55, -0.82], width: 0.042 },
      { from: [0.122, -0.36, 0.022], to: [0.022, -0.785, -0.295], faces: [0, 0.55, -0.82], width: 0.042 },
      { from: [-0.262, -0.784, -0.274], to: [-0.03, -0.808, -0.335], faces: [0, 1, 0], width: 0.042 },
      { from: [0.262, -0.784, -0.274], to: [0.03, -0.808, -0.335], faces: [0, 1, 0], width: 0.042 },
      { from: [0, -0.81, -0.43], to: [0, -0.808, -0.36], faces: [0, 1, 0], width: 0.036 },
    ],
  },
  boards: [
    { at: onRafale(-0.291, -0.373, 0.006), size: [0.056, 0.042], tilt: 0.2, rows: ['g ARM|k HUD'] },
    { at: onRafale(-0.307, -0.562, 0.006), size: [0.078, 0.056], tilt: 0.2, rows: ['k NAV|s JETT'] },
    { at: onRafale(0.291, -0.373, 0.006), size: [0.056, 0.042], tilt: 0.2, rows: ['h NORM|k SPIN'] },
    { at: onRafale(0.307, -0.562, 0.006), size: [0.078, 0.056], tilt: 0.2, rows: ['b 1|b 2|b 3|b 4', 'k TEST|t AUX'] },
    { at: [0, -0.41, -0.471], size: [0.086, 0.104], tilt: -0.35, rows: ['k BRT|k CON', 'b 1|b 2|b 3|b 4', 'b 5|b 6|b 7|b 8'] },
    { title: 'ENGINES', at: [-0.352, -0.762, -0.29], size: [0.154, 0.09], tilt: FLAT, rows: ['t PUMP|g CUT L|g CUT R|k START'] },
    { at: [0.286, -0.678, -0.428], size: [0.036, 0.06], tilt: FLAT, rows: ['g SAFE'] },
    { title: 'AIR AND LIGHT', at: [0.35, -0.78, -0.3], size: [0.16, 0.12], tilt: 1.48, rows: ['k TEMP|k FLOW|t OXY', 't LDG|g FIRE|k PANEL'] },
    { at: [-0.401, -0.505, -0.41], size: [0.1, 0.13], tilt: FLAT - 0.12, cant: -FLAT, depth: 0.003, rows: [], track: 'card' },
  ],
};

/** A place on the Tejas's panel, which leans back by 0.17 rad. */
export const onTejas = (x: number, y: number, proud = 0.014): Point => [x, y, -0.6 - (y + 0.35) * 0.1717 + proud];

/**
 * After photographs of the real one: a pale panel with a display on each side and a third lower down between them, the control panel with its keypad above that
 * one, a small standby display on each shoulder, warning lamps along the top, and narrow strips at the outer edges.
 */
export const TEJAS_PANEL: Panel = {
  look: 'tejas',
  screens: [
    { page: 'radar', at: onTejas(-0.168, -0.352), size: [0.126, 0.126], tilt: 0.17, frame: 0.0185 },
    { page: 'engine', at: onTejas(0.168, -0.352), size: [0.126, 0.126], tilt: 0.17, frame: 0.0185 },
    { page: 'flight', at: onTejas(0, -0.4685), size: [0.126, 0.126], tilt: 0.17, frame: 0.0185 },
    { page: 'upfront', at: onTejas(0.034, -0.3215, 0.0165), size: [0.07, 0.066], tilt: 0.17, frame: 0.003, depth: 0.004 },
    { page: 'attitude', at: onTejas(-0.165, -0.2175), size: [0.062, 0.062], tilt: 0.17, frame: 0.008 },
    { page: 'compass', at: onTejas(0.165, -0.2175), size: [0.062, 0.062], tilt: 0.17, frame: 0.008 },
    { page: 'warning', at: onTejas(0.17, -0.162, 0.01), size: [0.1, 0.0175], tilt: 0.17, frame: 0.003, depth: 0.006 },
  ],
  pane: { arm: 1, wide: 0.021, wire: true, second: true, tint: [0.55, 0.86, 0.66] },
  quadrants: [
    { levers: ['gear', 'flaps'], at: onTejas(-0.289, -0.36, 0.008), size: [0.056, 0.115], tilt: 0.17, depth: 0.008 },
  ],
  hands: { kind: 'tejas', stick: [0, -0.89, -0.32], throttle: [-0.275, -0.67, -0.29] },
  boards: [
    { at: onTejas(0, -0.328, 0.012), size: [0.168, 0.1], tilt: 0.17, depth: 0.012, rows: [] },
    { at: onTejas(-0.042, -0.314, 0.0128), size: [0.076, 0.066], tilt: 0.17, depth: 0.0006, rows: ['b 1|b 2|b 3', 'b 4|b 5|b 6', 'b 7|b 8|b 9', 'b CLR|b 0|b ENT'] },
    { at: onTejas(0, -0.3672, 0.0128), size: [0.16, 0.018], tilt: 0.17, depth: 0.0006, rows: ['b COM|b NAV|b IFF|b BRT|b DIM|b TST'] },
    { at: onTejas(-0.2435, -0.2175, 0.005), size: [0.05, 0.075], tilt: 0.17, rows: ['h JETT', 'k BRT'] },
    { at: onTejas(0.2435, -0.2175, 0.005), size: [0.05, 0.075], tilt: 0.17, rows: ['k HUD', 't MODE'] },
    { at: onTejas(0.289, -0.36, 0.006), size: [0.056, 0.115], tilt: 0.17, rows: ['t LDG', 't NAV', 'g ARM'] },
    { at: [-0.271, -0.672, -0.31], size: [0.15, 0.22], tilt: FLAT, rows: [], track: 'one' },
    { title: 'RADIO', at: [-0.271, -0.672, -0.09], size: [0.15, 0.18], tilt: FLAT, rows: ['k VHF|k UHF|k VOL', 'b 1|b 2|b 3', 'b 4|b 5|b 6'] },
    { title: 'AIR', at: [0.271, -0.672, -0.29], size: [0.15, 0.18], tilt: FLAT, rows: ['k CABIN|k SUIT|k O2', 't RAM|t DEFOG|t ANTI-ICE'] },
    { title: 'LIGHTS', at: [0.271, -0.672, -0.09], size: [0.15, 0.18], tilt: FLAT, rows: ['k CONS|k FLOOD|k PNL', 't STROBE|t TEST|t DIM'] },
  ],
};

/** A place on the Su-30's panel, which leans back by 0.17 rad. */
export const onFlanker = (x: number, y: number, proud = 0.012): Point => [x, y, -0.66 - (y + 0.45) * 0.1717 + proud];

/**
 * After a photograph of the front cockpit and the maker's drawing of its panel: two displays side by side on the left and one on the right, six dials
 * between them, a keypad unit under the head-up display, a row of switches along the foot, and the refuelling panel between the knees.
 */
export const FLANKER_PANEL: Panel = {
  look: 'sukhoi',
  screens: [
    { page: 'flight', at: onFlanker(-0.283, -0.447), size: [0.126, 0.13], tilt: 0.17, frame: 0.02 },
    { page: 'radar', at: onFlanker(-0.1135, -0.447), size: [0.126, 0.13], tilt: 0.17, frame: 0.02 },
    { page: 'engine', at: onFlanker(0.262, -0.447), size: [0.126, 0.13], tilt: 0.17, frame: 0.02 },
    { page: 'airspeed', at: onFlanker(0.024, -0.386, 0.007), size: 0.028, tilt: 0.17, frame: 0.005 },
    { page: 'attitude', at: onFlanker(0.108, -0.386, 0.007), size: 0.03, tilt: 0.17, frame: 0.005 },
    { page: 'climb', at: onFlanker(0.024, -0.4585, 0.007), size: 0.028, tilt: 0.17, frame: 0.005 },
    { page: 'compass', at: onFlanker(0.108, -0.464, 0.007), size: 0.035, tilt: 0.17, frame: 0.005 },
    { page: 'altitude', at: onFlanker(0.024, -0.531, 0.007), size: 0.028, tilt: 0.17, frame: 0.005 },
    { page: 'rpm', at: onFlanker(0.108, -0.5405, 0.007), size: 0.028, tilt: 0.17, frame: 0.005 },
    { page: 'alpha', at: onFlanker(-0.215, -0.279, 0.007), size: 0.029, tilt: 0.17, frame: 0.006 },
    { page: 'gear', at: onFlanker(-0.405, -0.415, 0.007), size: 0.017, tilt: 0.17, frame: 0.004 },
    { page: 'g', at: onFlanker(0.405, -0.465, 0.007), size: 0.023, tilt: 0.17, frame: 0.004 },
    { page: 'warning', at: [0, -0.2175, -0.6365], size: [0.15, 0.025], tilt: 0.12, frame: 0.003, depth: 0.004 },
    { page: 'upfront', at: [0, -0.2515, -0.6325], size: [0.13, 0.034], tilt: 0.12, frame: 0.003, depth: 0.004 },
  ],
  pane: { legs: 0.057, arm: 1, wide: 0.02, tint: [0.5, 0.86, 0.72] },
  quadrants: [
    { levers: ['gear', 'flaps'], at: onFlanker(-0.408, -0.496, 0.006), size: [0.054, 0.105], tilt: 0.17, depth: 0.012 },
  ],
  hands: { kind: 'sukhoi', stick: [0, -0.97, -0.28], throttle: [-0.38, -0.47, -0.3] },
  boards: [
    { at: [0, -0.302, -0.6262], size: [0.196, 0.058], tilt: 0.12, depth: 0.002, dark: true, rows: ['b A|b 1|b 2|b 3|b CLR|b M', 'b G|b 4|b 5|b 6|b ENT|b ▲', 'b N|b 7|b 8|b 9|b 0|b ▼'] },
    { at: onFlanker(-0.2, -0.586, 0.004), size: [0.336, 0.052], tilt: 0.17, rows: ['t GEN L|t GEN R|t PUMP|t FCS|t LIGHT|k PNL|t TEST'] },
    { at: onFlanker(0.262, -0.586, 0.004), size: [0.16, 0.052], tilt: 0.17, rows: ['k BRT|t MASTER|g ARM'] },
    { title: 'REFUEL', at: onFlanker(0, -0.683, 0.004), size: [0.176, 0.096], tilt: 0.17, rows: ['t PROBE|t LIGHTS|k TEST'] },
    { at: [-0.38, -0.425, -0.3], size: [0.022, 0.3], tilt: FLAT, cant: -FLAT, depth: 0.004, dark: true, rows: [], track: 'wall' },
    { title: 'RADIO', at: [-0.331, -0.664, -0.37], size: [0.13, 0.17], tilt: 1.7, cant: -0.83, rows: ['k VHF|k UHF', 'b 1|b 2|b 3', 'b 4|b 5|b 6'] },
    { title: 'FUEL', at: [-0.331, -0.625, -0.17], size: [0.13, 0.17], tilt: 1.7, cant: -0.83, rows: ['t L|t R|t CTR', 'g CUT L|g CUT R'] },
    { title: 'TRIM', at: [-0.331, -0.586, 0.03], size: [0.13, 0.17], tilt: 1.7, cant: -0.83, rows: ['k PITCH|k ROLL', 't YAW|t AUTO'] },
    { title: 'ELEC', at: [0.331, -0.664, -0.37], size: [0.13, 0.17], tilt: 1.7, cant: 0.83, rows: ['t GEN L|t GEN R', 't BATT|t APU'] },
    { title: 'LIGHTS', at: [0.331, -0.625, -0.17], size: [0.13, 0.17], tilt: 1.7, cant: 0.83, rows: ['k PNL|k CONS', 't NAV|t LDG'] },
    { title: 'OXYGEN', at: [0.331, -0.586, 0.03], size: [0.13, 0.17], tilt: 1.7, cant: 0.83, rows: ['k FLOW|k MIX', 't ON|g 100%'] },
  ],
};
