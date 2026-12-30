import type { Point } from '../sim/aircraft';
import type { HarnessSpec } from './cockpits';
import type { HandsSpec } from './hands';
import type { BoardSpec, PaneSpec, QuadrantSpec, ScreenSpec } from './instruments';

/** Where each jet has its screens, levers and switches, from the pilot's eye. */
export interface Panel {
  screens: readonly ScreenSpec[];
  pane?: PaneSpec;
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
const onHornet = (x: number, y: number, proud = 0.016): Point => [x, y, -0.64 - (y + 0.3) * 0.151 + proud];
const FLAT = Math.PI / 2;

/** Two displays with twenty buttons each, a key panel between them, a map below it, and standby dials on the right. */
export const HORNET_PANEL: Panel = {
  screens: [
    { page: 'flight', at: onHornet(-0.197, -0.3), size: [0.13, 0.13], tilt: 0.15, frame: 0.021 },
    { page: 'radar', at: onHornet(0.197, -0.3), size: [0.13, 0.13], tilt: 0.15, frame: 0.021 },
    { page: 'upfront', at: onHornet(0, -0.226, 0.04), size: [0.156, 0.07], tilt: 0.1, frame: 0.007, depth: 0.05 },
    { page: 'map', at: onHornet(0, -0.466), size: [0.128, 0.128], tilt: 0.15, frame: 0.019 },
    { page: 'engine-strip', at: onHornet(-0.197, -0.437), size: [0.16, 0.078], tilt: 0.15, frame: 0.006 },
    { page: 'attitude', at: onHornet(0.13, -0.424), size: 0.028, tilt: 0.15, frame: 0.005 },
    { page: 'airspeed', at: onHornet(0.197, -0.424), size: 0.028, tilt: 0.15, frame: 0.005 },
    { page: 'altitude', at: onHornet(0.264, -0.424), size: 0.028, tilt: 0.15, frame: 0.005 },
    { page: 'climb', at: onHornet(0.164, -0.49), size: 0.026, tilt: 0.15, frame: 0.005 },
    { page: 'compass', at: onHornet(0.23, -0.49), size: 0.026, tilt: 0.15, frame: 0.005 },
    { page: 'warning', at: onHornet(0.137, -0.193, 0.04), size: [0.086, 0.022], tilt: 0.1, frame: 0.004 },
  ],
  pane: { post: 0.011 },
  quadrants: [
    { levers: ['gear', 'flaps'], at: onHornet(-0.337, -0.452, 0.01), size: [0.088, 0.13], tilt: 0.15, depth: 0.02 },
  ],
  hands: { kind: 'hornet', stick: [0.01, -0.98, -0.43], throttle: [-0.303, -0.612, -0.41] },
  boards: [
    { at: onHornet(0, -0.321, 0.034), size: [0.194, 0.09], tilt: 0.12, depth: 0.045, rows: ['k COM1|b 1|b 2|b 3|k BRT', 'k COM2|b 4|b 5|b 6|k ADF', 'k VOL|b 7|b 8|b 9|k EMCON'] },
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
  screens: [
    { page: 'radar', at: [0, -0.241, -0.484], size: [0.114, 0.136], tilt: 0.42 },
    { page: 'engine', at: [-0.167, -0.357, -0.735], size: [0.1, 0.104], tilt: 0.2 },
    { page: 'flight', at: [0.17, -0.357, -0.735], size: [0.1, 0.104], tilt: 0.2 },
    { page: 'speed', at: onRafale(-0.301, -0.43), size: [0.062, 0.052], tilt: 0.2, frame: 0.005 },
    { page: 'height', at: onRafale(-0.305, -0.495), size: [0.062, 0.052], tilt: 0.2, frame: 0.005 },
    { page: 'attitude', at: onRafale(0.301, -0.43), size: [0.062, 0.052], tilt: 0.2, frame: 0.005 },
    { page: 'compass', at: onRafale(0.305, -0.495), size: [0.054, 0.054], tilt: 0.2, frame: 0.005 },
    { page: 'warning', at: [0, -0.307, -0.415], size: [0.074, 0.019], tilt: 0.1, frame: 0.004 },
  ],
  pane: { own: true },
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

/** Three square displays, a control panel under the head-up display, and a standby instrument on each side of it. */
export const TEJAS_PANEL: Panel = {
  screens: [
    { page: 'radar', at: [-0.191, -0.3, -0.448], size: [0.118, 0.118], tilt: 0.28, frame: 0.019 },
    { page: 'flight', at: [0, -0.295, -0.383], size: [0.114, 0.114], tilt: 0.28, frame: 0.019 },
    { page: 'engine', at: [0.191, -0.3, -0.448], size: [0.118, 0.118], tilt: 0.28, frame: 0.019 },
    { page: 'upfront', at: [0, -0.143, -0.35], size: [0.13, 0.072], tilt: -0.1, frame: 0.006 },
    { page: 'compass', at: [-0.15, -0.185, -0.485], size: 0.027, tilt: 0.27, frame: 0.005 },
    { page: 'attitude', at: [0.15, -0.185, -0.485], size: 0.027, tilt: 0.27, frame: 0.005 },
    { page: 'warning', at: [0.223, -0.2, -0.47], size: [0.076, 0.02], tilt: 0.27, frame: 0.004 },
  ],
  pane: {},
  quadrants: [
    { levers: ['gear', 'flaps'], at: [-0.2, -0.437, -0.415], size: [0.09, 0.085], tilt: 0.28, depth: 0.012 },
  ],
  hands: { kind: 'tejas', stick: [0, -0.89, -0.32], throttle: [-0.275, -0.67, -0.29] },
  boards: [
    { at: [0.2, -0.432, -0.418], size: [0.13, 0.075], tilt: 0.28, rows: ['t LDG|t NAV|t FORM', 'k PNL|k HUD|g ARM'] },
    { at: [-0.271, -0.672, -0.31], size: [0.15, 0.22], tilt: FLAT, rows: [], track: 'one' },
    { title: 'RADIO', at: [-0.271, -0.672, -0.09], size: [0.15, 0.18], tilt: FLAT, rows: ['k VHF|k UHF|k VOL', 'b 1|b 2|b 3', 'b 4|b 5|b 6'] },
    { title: 'AIR', at: [0.271, -0.672, -0.29], size: [0.15, 0.18], tilt: FLAT, rows: ['k CABIN|k SUIT|k O2', 't RAM|t DEFOG|t ANTI-ICE'] },
    { title: 'LIGHTS', at: [0.271, -0.672, -0.09], size: [0.15, 0.18], tilt: FLAT, rows: ['k CONS|k FLOOD|k PNL', 't STROBE|t TEST|t DIM'] },
  ],
};

/** Three displays among round dials. The largest screen is the radar's, under its own hood. */
export const FLANKER_PANEL: Panel = {
  screens: [
    { page: 'flight', at: [-0.233, -0.432, -0.664], size: [0.128, 0.118], tilt: 0.17, frame: 0.019 },
    { page: 'radar', at: [0.217, -0.353, -0.62], size: [0.126, 0.106], tilt: 0.21, frame: 0.01 },
    { page: 'engine', at: [0.06, -0.555, -0.648], size: [0.1, 0.094], tilt: 0.17, frame: 0.013 },
    { page: 'airspeed', at: [-0.071, -0.414, -0.676], size: 0.034, tilt: 0.17, frame: 0.007 },
    { page: 'attitude', at: [0.055, -0.416, -0.676], size: 0.038, tilt: 0.17, frame: 0.007 },
    { page: 'altitude', at: [-0.072, -0.512, -0.659], size: 0.034, tilt: 0.17, frame: 0.007 },
    { page: 'climb', at: [-0.066, -0.61, -0.642], size: 0.03, tilt: 0.17, frame: 0.007 },
    { page: 'alpha', at: [-0.337, -0.574, -0.644], size: 0.032, tilt: 0.17, frame: 0.007 },
    { page: 'g', at: [-0.175, -0.574, -0.65], size: 0.032, tilt: 0.17, frame: 0.007 },
    { page: 'rpm', at: [0.173, -0.564, -0.65], size: 0.024, tilt: 0.17, frame: 0.006 },
    { page: 'gear', at: [0.236, -0.564, -0.65], size: 0.024, tilt: 0.17, frame: 0.006 },
    { page: 'compass', at: [0.306, -0.564, -0.65], size: 0.03, tilt: 0.17, frame: 0.007 },
    { page: 'warning', at: [0, -0.222, -0.52], size: [0.076, 0.02], tilt: 0.17, frame: 0.004 },
  ],
  pane: { legs: 0.122 },
  quadrants: [
    { levers: ['gear', 'flaps'], at: [-0.352, -0.43, -0.655], size: [0.06, 0.115], tilt: 0.17, depth: 0.012 },
  ],
  hands: { kind: 'sukhoi', stick: [0, -0.97, -0.28], throttle: [-0.38, -0.47, -0.3] },
  boards: [
    { at: [-0.38, -0.425, -0.3], size: [0.022, 0.3], tilt: FLAT, cant: -FLAT, depth: 0.004, rows: [], track: 'wall' },
    { at: [-0.2, -0.313, -0.692], size: [0.13, 0.05], tilt: 0.17, rows: ['k BRT|t MASTER|g ARM'] },
    { title: 'RADIO', at: [-0.331, -0.664, -0.37], size: [0.13, 0.17], tilt: 1.7, cant: -0.83, rows: ['k VHF|k UHF', 'b 1|b 2|b 3', 'b 4|b 5|b 6'] },
    { title: 'FUEL', at: [-0.331, -0.625, -0.17], size: [0.13, 0.17], tilt: 1.7, cant: -0.83, rows: ['t L|t R|t CTR', 'g CUT L|g CUT R'] },
    { title: 'TRIM', at: [-0.331, -0.586, 0.03], size: [0.13, 0.17], tilt: 1.7, cant: -0.83, rows: ['k PITCH|k ROLL', 't YAW|t AUTO'] },
    { title: 'ELEC', at: [0.331, -0.664, -0.37], size: [0.13, 0.17], tilt: 1.7, cant: 0.83, rows: ['t GEN L|t GEN R', 't BATT|t APU'] },
    { title: 'LIGHTS', at: [0.331, -0.625, -0.17], size: [0.13, 0.17], tilt: 1.7, cant: 0.83, rows: ['k PNL|k CONS', 't NAV|t LDG'] },
    { title: 'OXYGEN', at: [0.331, -0.586, 0.03], size: [0.13, 0.17], tilt: 1.7, cant: 0.83, rows: ['k FLOW|k MIX', 't ON|g 100%'] },
  ],
};
