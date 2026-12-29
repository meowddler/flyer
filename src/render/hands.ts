import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, SphereGeometry, TorusGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Point } from '../sim/aircraft';
import type { JetPose } from './models';
import { Kit } from './parts';

/*
 * The sticks and throttles that a pilot holds, made here after photographs of the real ones.
 * F/A-18: a scan of a real cockpit. Su-30: photographs of the Su-27 family. Tejas: one blurred photograph of the stick, so its
 * grip is simplified, and its throttle is a plain single lever, for its one engine.
 */
export interface HandsSpec {
  kind: 'hornet' | 'tejas' | 'sukhoi';
  /** Foot of the stick, and the throttle's place at half travel, from the pilot's eye, m. */
  stick: Point;
  throttle: Point;
}

/** Stick travel, rad, and throttle travel, m. */
export const PULL = 0.24;
export const LEAN = 0.21;
const SLIDE = 0.12;
/** How far the thumb switch for the speed brake slides, m. */
const THUMB = 0.012;

const BLACK = 0x1b1d1f;
const RUBBER = 0x141617;
const STEEL = 0xc3c9cc;
const RED = 0xc22d20;

/** Rings along a path: middle, half width and half depth. */
type Ring = readonly [x: number, y: number, z: number, rx: number, rz: number];

/** A smooth skin over level rings, closed at both ends. */
function loft(rings: readonly Ring[], sides = 20): BufferGeometry {
  const points: number[] = [];
  const index: number[] = [];
  for (const [x, y, z, rx, rz] of rings) {
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * 2 * Math.PI;
      points.push(x + rx * Math.cos(angle), y, z + rz * Math.sin(angle));
    }
  }
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let i = 0; i < sides; i++) {
      const [a, b] = [r * sides + i, r * sides + ((i + 1) % sides)];
      index.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const [first, last] = [rings[0]!, rings.at(-1)!];
  points.push(first[0], first[1], first[2], last[0], last[1], last[2]);
  const foot = rings.length * sides;
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    index.push(foot, i, next, foot + 1, foot - sides + next, foot - sides + i);
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(points, 3));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

/** More rings between the given ones, along a smooth curve. `ridge` makes every other one stand out, for a textured grip. */
function smooth(rings: readonly Ring[], steps: number, ridge = 0): Ring[] {
  const out: Ring[] = [];
  for (let i = 0; i + 1 < rings.length; i++) {
    const [p, a, b, q] = [rings[Math.max(0, i - 1)]!, rings[i]!, rings[i + 1]!, rings[Math.min(rings.length - 1, i + 2)]!];
    for (let s = 0; s < steps + (i + 2 === rings.length ? 1 : 0); s++) {
      const t = s / steps;
      const at = (k: number): number =>
        0.5 * (2 * a[k]! + (b[k]! - p[k]!) * t + (2 * p[k]! - 5 * a[k]! + 4 * b[k]! - q[k]!) * t * t + (3 * a[k]! - p[k]! - 3 * b[k]! + q[k]!) * t ** 3);
      const out1 = out.length % 2 ? ridge : 0;
      out.push([at(0), at(1), at(2), at(3) + out1, at(4) + out1]);
    }
  }
  return out;
}

/** A drum lying across the cockpit with soft edges, from x = `from` to `to`. */
function drum(from: number, to: number, high: number, deep: number, ridge = 0): BufferGeometry {
  const long = to - from;
  const edge = Math.min(0.005, long / 4);
  const steps = ridge ? Math.round(long / 0.003) : 2;
  const middle = Array.from({ length: steps + 1 }, (_, i): Ring => {
    const out = i % 2 ? ridge : 0;
    return [0, edge + ((long - 2 * edge) * i) / steps, 0, high + out, deep + out];
  });
  return loft([[0, 0, 0, high * 0.86, deep * 0.86], ...middle, [0, long, 0, high * 0.86, deep * 0.86]], 24).rotateZ(-Math.PI / 2).translate(from, 0, 0);
}

const disc = (r: number, high: number, sides = 18): BufferGeometry => new CylinderGeometry(r, r, high, sides);
/** A disc that faces the pilot. */
const button = (r: number, high: number): BufferGeometry => disc(r, high).rotateX(Math.PI / 2);
/** A disc that faces inboard, to the right. */
const cheek = (r: number, high: number): BufferGeometry => disc(r, high).rotateZ(Math.PI / 2);
const soft = (w: number, h: number, d: number, r: number): BufferGeometry => new RoundedBoxGeometry(w, h, d, 3, r);

type Put = (color: number, shape: BufferGeometry, x?: number, y?: number, z?: number) => void;

/** A ribbed rubber boot round the foot of a stick. */
function boot(put: Put, wide: number, narrow: number, high: number, ribs: number): void {
  for (let i = 0; i < ribs; i++) {
    const r = wide + ((narrow - wide) * i) / (ribs - 1);
    put(RUBBER, new CylinderGeometry(r * 0.86, r, (high / ribs) * 0.95, 24), 0, ((i + 0.5) * high) / ribs, 0);
  }
}

const STICKS: Record<HandsSpec['kind'], (put: Put) => void> = {
  /** Wide head: red release on the left, sensor switch in the middle, silver trim hat on the right; red trigger in front. */
  hornet(put) {
    const grey = 0x4b5054;
    boot(put, 0.062, 0.03, 0.09, 5);
    put(0x3a3e41, loft(smooth([[0, 0.05, 0, 0.014, 0.014], [0, 0.2, 0.006, 0.014, 0.014], [0, 0.32, 0.008, 0.015, 0.016]], 3)));
    put(0x2a2d30, disc(0.022, 0.03), 0, 0.325, 0.01);
    put(grey, loft(smooth([
      [0, 0.335, 0.013, 0.023, 0.026], [0, 0.375, 0.017, 0.022, 0.027], [0, 0.415, 0.013, 0.019, 0.025], [0, 0.455, 0.002, 0.018, 0.024], [0, 0.49, -0.012, 0.022, 0.027],
    ], 5)));
    // Weapon selector on its housing, for the thumb.
    put(grey, soft(0.03, 0.07, 0.036, 0.01), -0.024, 0.385, 0.01);
    put(STEEL, disc(0.0085, 0.018), -0.028, 0.427, 0.012);
    put(RED, button(0.005, 0.01).rotateX(Math.PI), -0.024, 0.37, -0.01);
    // The head leans back to face the pilot.
    const head = (color: number, shape: BufferGeometry, x: number, y: number, z: number): void =>
      put(color, shape.translate(x, y, z).rotateX(-0.55), -0.016, 0.512, -0.02);
    head(grey, soft(0.112, 0.056, 0.05, 0.021), 0, 0, 0);
    head(0x3a3e41, soft(0.07, 0.05, 0.05, 0.02), 0.005, -0.004, -0.022);
    head(RED, button(0.0085, 0.012), -0.038, 0.002, 0.029);
    head(BLACK, button(0.012, 0.01), -0.004, 0.008, 0.028);
    head(0x70777b, button(0.0085, 0.012), -0.004, 0.008, 0.037);
    for (const [x, y] of [[-1, 0], [1, 0], [0, 1], [0, -1]] as const) head(STEEL, soft(0.0045, 0.0045, 0.006, 0.001), -0.004 + x * 0.007, 0.008 + y * 0.007, 0.043);
    head(BLACK, button(0.0165, 0.008), 0.035, 0.004, 0.027);
    head(STEEL, new SphereGeometry(0.0135, 18, 12).scale(1, 1, 0.7), 0.035, 0.004, 0.032);
    head(0x2a2d30, new TorusGeometry(0.052, 0.0022, 8, 28, Math.PI).scale(1, 0.62, 1), 0, 0.012, 0.02);
    put(RED, soft(0.012, 0.032, 0.012, 0.004), 0, 0.462, -0.042);
    put(BLACK, soft(0.03, 0.05, 0.006, 0.002), 0, 0.365, -0.022);
  },
  /** Slim and dark, with a pale cap that slopes down to the right, and small hats beside it. */
  tejas(put) {
    boot(put, 0.05, 0.022, 0.05, 4);
    put(0x2c2f32, loft(smooth([[0, 0.03, 0, 0.012, 0.012], [0, 0.13, 0, 0.011, 0.011], [0, 0.19, 0.002, 0.013, 0.014]], 3)));
    // A shelf for the edge of the hand.
    put(BLACK, soft(0.06, 0.012, 0.055, 0.005), 0.006, 0.2, 0.006);
    put(BLACK, loft(smooth([
      [0, 0.203, 0.006, 0.019, 0.024], [0, 0.235, 0.01, 0.021, 0.026], [0, 0.27, 0.007, 0.018, 0.023], [0, 0.305, -0.001, 0.019, 0.024], [-0.003, 0.335, -0.008, 0.027, 0.027], [-0.004, 0.352, -0.012, 0.024, 0.022],
    ], 5, 0.0004)));
    put(0xb9b7ae, loft(smooth([[-0.014, 0.346, -0.01, 0.021, 0.021], [-0.016, 0.362, -0.012, 0.016, 0.017], [-0.019, 0.38, -0.014, 0.006, 0.008]], 4)));
    put(STEEL, button(0.006, 0.01), 0.013, 0.343, 0.012);
    put(0x5b6064, button(0.0075, 0.01), -0.012, 0.332, 0.02);
    put(RED, button(0.005, 0.01), 0.004, 0.318, 0.023);
    put(0x5b6064, soft(0.011, 0.034, 0.012, 0.004), 0, 0.3, -0.029);
  },
  /** Tall, with a black textured grip and a painted head that bulges to the left round a big black switch. */
  sukhoi(put) {
    const paint = 0x8fa3ad;
    boot(put, 0.085, 0.045, 0.13, 6);
    put(paint, loft(smooth([[0, 0.12, 0, 0.034, 0.034], [0, 0.2, 0, 0.028, 0.029], [0, 0.29, 0.002, 0.024, 0.026], [0.002, 0.325, 0.004, 0.029, 0.031]], 4)));
    put(BLACK, loft(smooth([
      [0.002, 0.325, 0.004, 0.022, 0.024], [0.006, 0.365, 0.01, 0.022, 0.026], [0.009, 0.41, 0.012, 0.021, 0.025], [0.006, 0.455, 0.004, 0.019, 0.023], [0, 0.49, -0.006, 0.02, 0.023],
    ], 8, 0.0011)));
    // Neck, with a plate of switches on its right.
    put(paint, soft(0.046, 0.06, 0.044, 0.012), 0, 0.515, -0.01);
    put(STEEL, soft(0.014, 0.05, 0.003, 0.001), 0.013, 0.513, 0.0125);
    put(0x6a4a35, soft(0.007, 0.016, 0.006, 0.0015), 0.013, 0.515, 0.0155);
    put(paint, soft(0.078, 0.046, 0.05, 0.016), -0.004, 0.56, -0.014);
    put(paint, drum(-0.076, -0.012, 0.024, 0.03), 0, 0.542, -0.014);
    // Rings on the big switch.
    put(BLACK, button(0.0185, 0.016), -0.034, 0.538, 0.018);
    put(0x34383a, button(0.0145, 0.008), -0.034, 0.538, 0.027);
    put(0x6d7478, button(0.0095, 0.006), -0.034, 0.538, 0.032);
    put(BLACK, button(0.0045, 0.004), -0.034, 0.538, 0.0355);
    put(RED, button(0.0115, 0.02), -0.022, 0.572, 0.015);
    put(STEEL, new CylinderGeometry(0.007, 0.0135, 0.016, 18).rotateX(Math.PI / 2), 0.007, 0.57, 0.018);
    put(0xb79a55, button(0.006, 0.012), 0.027, 0.571, 0.014);
    put(BLACK, soft(0.012, 0.04, 0.012, 0.004), 0, 0.495, -0.036);
  },
};

/** The moving part of each throttle, what stays still under it, and where its thumb switch for the speed brake sits. */
const THROTTLES: Record<HandsSpec['kind'], { build: (put: Put, still: Put) => void; thumb: Point }> = {
  /** One thick rounded grip for each engine, side by side on bent arms that come up through slots in the console. */
  hornet: {
    thumb: [0.0545, 0.128, 0.006],
    build(put) {
      const worn = 0x7f7e79;
      for (const x of [-0.034, 0.03]) {
        put(0x6c6c69, loft(smooth([[x, -0.02, 0.034, 0.012, 0.007], [x, 0.03, 0.03, 0.012, 0.007], [x * 0.9, 0.07, 0.014, 0.012, 0.008], [x * 0.9, 0.09, 0.004, 0.011, 0.01]], 4)));
      }
      const grips: readonly (readonly [number, number])[] = [[-0.056, -0.012], [-0.009, 0.052]];
      for (const [from, to] of grips) {
        put(worn, drum(from, to, 0.047, 0.055).rotateX(-0.45), 0, 0.112, -0.008);
        put(0x5d5d5a, soft(to - from - 0.004, 0.05, 0.03, 0.01).rotateX(-0.45), (from + to) / 2, 0.082, 0.022);
      }
      // Inboard cheek, under the thumb.
      put(0x3a3c3d, cheek(0.036, 0.004), 0.053, 0.112, -0.01);
      put(BLACK, cheek(0.0105, 0.012), 0.057, 0.12, -0.03);
      put(STEEL, cheek(0.0065, 0.016), 0.058, 0.095, -0.012);
      put(0x5b6064, cheek(0.008, 0.012), 0.057, 0.09, -0.034);
      // Finger switches in front.
      for (const y of [0.1, 0.122]) put(STEEL, button(0.006, 0.014), 0.026, y, -0.064);
      put(BLACK, soft(0.022, 0.018, 0.012, 0.004), -0.034, 0.112, -0.062);
    },
  },
  /** A single upright grip with a thumb shelf. */
  tejas: {
    thumb: [0.0265, 0.104, 0.0],
    build(put) {
      put(0x5f6568, loft([[0, -0.02, 0, 0.007, 0.014], [0, 0.05, -0.002, 0.007, 0.014]]));
      put(BLACK, loft(smooth([
        [0, 0.045, 0.002, 0.021, 0.03], [0, 0.07, 0, 0.024, 0.034], [0, 0.1, -0.008, 0.023, 0.032], [0, 0.125, -0.02, 0.022, 0.028], [0, 0.138, -0.028, 0.014, 0.018],
      ], 5, 0.0004)));
      put(BLACK, soft(0.03, 0.036, 0.04, 0.009), 0.013, 0.11, -0.014);
      put(0x5b6064, cheek(0.0075, 0.01), 0.03, 0.118, -0.018);
      put(STEEL, cheek(0.005, 0.01), 0.03, 0.1, -0.026);
      put(0xb9b7ae, soft(0.016, 0.006, 0.016, 0.002), 0, 0.139, -0.028);
    },
  },
  /** Two black textured grips end to end, lying across the cockpit from a rail on the left wall, with a head of switches inboard. */
  sukhoi: {
    thumb: [0.128, 0.034, 0.004],
    build(put, still) {
      const paint = 0x5f929b;
      const metal = 0x9c8b58;
      still(0x20272a, new BoxGeometry(0.008, 0.052, 0.3), -0.006, 0, 0);
      still(0x0c0f10, new BoxGeometry(0.004, 0.016, 0.26), 0, 0, 0);
      for (const z of [-0.12, -0.03, 0.12]) still(metal, new BoxGeometry(0.012, 0.012, 0.03), 0, -0.024, z);
      put(metal, soft(0.02, 0.028, 0.034, 0.004), 0.006, 0, 0);
      put(paint, drum(0.012, 0.022, 0.032, 0.034), 0, 0.004, 0);
      put(BLACK, drum(0.022, 0.062, 0.0285, 0.031, 0.001), 0, 0.004, 0);
      put(paint, drum(0.062, 0.067, 0.031, 0.033), 0, 0.004, 0);
      put(BLACK, drum(0.067, 0.106, 0.0285, 0.031, 0.001), 0, 0.004, 0);
      put(0x4a6b78, drum(0.106, 0.146, 0.031, 0.034), 0, 0.004, 0);
      put(BLACK, button(0.0105, 0.012), 0.118, 0.012, 0.036);
      put(STEEL, button(0.006, 0.014), 0.137, 0.018, 0.034);
      put(STEEL, cheek(0.009, 0.01), 0.15, 0.01, -0.006);
      // The hook below the thumb.
      put(0x4a6b78, soft(0.036, 0.034, 0.022, 0.006), 0.126, -0.036, 0.018);
      put(BLACK, soft(0.026, 0.022, 0.003, 0.001), 0.126, -0.032, 0.03);
    },
  },
};

/** Put a jet's stick and throttle in. `frame` has the pilot's eye at its origin. Returns what moves them. */
export function addHands(frame: Group, { kind, stick, throttle }: HandsSpec): (pose: JetPose) => void {
  const group = (name: string, [x, y, z]: Point, parent = frame): Group => {
    const made = new Group();
    made.name = name;
    made.position.set(x, y, z);
    parent.add(made);
    return made;
  };
  const putIn = (kit: Kit): Put => (color, shape, x = 0, y = 0, z = 0) => kit.add(shape.translate(x, y, z), color);
  const [stickKit, throttleKit, stillKit] = [new Kit(), new Kit(), new Kit()];
  const pivot = group('stick', stick);
  STICKS[kind](putIn(stickKit));
  pivot.add(stickKit.mesh());
  const { build, thumb } = THROTTLES[kind];
  const slide = group('throttle', throttle);
  build(putIn(throttleKit), putIn(stillKit));
  slide.add(throttleKit.mesh());
  if (kind === 'sukhoi') group('throttle-rail', throttle).add(stillKit.mesh());
  const brake = group('brake-switch', thumb, slide);
  const brakeKit = new Kit();
  brakeKit.add(soft(0.011, 0.009, 0.016, 0.0025), 0xb9bebb);
  brake.add(brakeKit.mesh());
  return ({ pitch, roll, throttle: open, speedBrake }) => {
    pivot.rotation.set(pitch * PULL, 0, -roll * LEAN);
    slide.position.z = throttle[2] + (0.5 - open) * SLIDE;
    brake.position.z = thumb[2] + (speedBrake - 0.5) * THUMB;
  };
}
