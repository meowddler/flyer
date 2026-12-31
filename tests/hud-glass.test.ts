import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { halfWidth, inside, layOut, MARGIN, outlineOf, type Spot } from '../src/hud/glass';
import { Hud, type HudFrame } from '../src/hud/hud';
import { HUD_STYLES } from '../src/hud/hud-styles';

const RAD = Math.PI / 180;
const STYLE: Record<string, keyof typeof HUD_STYLES> = { 'fa-18e': 'hornet', rafale: 'rafale', tejas: 'tejas', 'su-30mki': 'sukhoi' };
const styleOf = (id: string) => HUD_STYLES[STYLE[id]!];
type Mark = { kind: string; corners: Spot[] };

/** Stands in for the canvas: keeps where everything drawn on the glass ends up on the screen. Strokes count with their dark edge. */
function recorder() {
  let m = [1, 0, 0, 1, 0, 0];
  const stack: { m: number[]; glass: boolean }[] = [];
  let [glass, path, clip]: [boolean, Spot[], Spot[]] = [false, [], []];
  const marks: Mark[] = [];
  /** Every stroke round one lone square off the glass: where, how large, how thick and in what colour. */
  const squares: (string | number)[][] = [];
  let lone: number[] | null = null;
  const put = (x: number, y: number): Spot => ({ x: m[0]! * x + m[2]! * y + m[4]!, y: m[1]! * x + m[3]! * y + m[5]! });
  const box = (x: number, y: number, w: number, h: number): Spot[] => [put(x, y), put(x + w, y), put(x + w, y + h), put(x, y + h)];
  const pen = {
    lineWidth: 1, font: '', textAlign: 'center', strokeStyle: '',
    setTransform: (...t: number[]) => { m = t; },
    transform: (a: number, b: number, c: number, d: number, e: number, f: number) => {
      const o = put(e, f);
      m = [m[0]! * a + m[2]! * b, m[1]! * a + m[3]! * b, m[0]! * c + m[2]! * d, m[1]! * c + m[3]! * d, o.x, o.y];
    },
    translate: (x: number, y: number) => { pen.transform(1, 0, 0, 1, x, y); },
    rotate: (a: number) => { pen.transform(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0); },
    save: () => { stack.push({ m, glass }); },
    restore: () => { ({ m, glass } = stack.pop()!); },
    beginPath: () => { path = []; lone = null; },
    moveTo: (x: number, y: number) => { path.push(put(x, y)); },
    lineTo: (x: number, y: number) => { path.push(put(x, y)); },
    arc: (x: number, y: number, r: number) => { path.push(...box(x - r, y - r, 2 * r, 2 * r)); },
    rect: (x: number, y: number, w: number, h: number) => { if (w === h) lone = [x, y, w]; path.push(...box(x, y, w, h)); },
    clip: () => { [glass, clip] = [true, path]; },
    stroke: () => {
      const half = (pen.lineWidth / 2) * Math.hypot(m[0]!, m[1]!);
      if (lone && !glass) squares.push([...lone, pen.lineWidth, pen.strokeStyle]);
      if (glass) marks.push({ kind: 'line', corners: path.flatMap(({ x, y }) => [-half, half].flatMap((d) => [{ x: x + d, y }, { x, y: y + d }])) });
    },
    strokeText: (value: string, x: number, y: number) => {
      const size = Number(/([\d.]+)px/.exec(pen.font)![1]);
      const wide = 0.6 * size * value.length;
      const left = pen.textAlign === 'left' ? x : pen.textAlign === 'right' ? x - wide : x - wide / 2;
      const mark = { kind: value, corners: box(left, y - 0.36 * size, wide, 0.72 * size) };
      // A glow is the same letters drawn twice in one place.
      if (glass && JSON.stringify(marks.at(-1)) !== JSON.stringify(mark)) marks.push(mark);
    },
    fillText: () => {}, setLineDash: () => {}, clearRect: () => {}, fill: () => {},
  };
  return { pen, marks, squares, clip: () => clip };
}

interface Case { pitch?: number; bank?: number; heading?: number; alpha?: number; lookYaw?: number; lookPitch?: number; size?: [number, number]; gear?: number; paused?: boolean; stalled?: boolean; gun?: object; height?: number; land?: number }

function draw(id: string, { pitch = 0, bank = 0, heading = 0, alpha = 3, lookYaw = 0, lookPitch = -8, size = [1440, 810], gear = 0, paused = false, stalled = false, gun, height = 12800, land }: Case) {
  const spec = AIRCRAFT.find((a) => a.id === id)!;
  const { pen, marks, clip, squares } = recorder();
  const hud = new Hud({ getContext: () => pen, width: 0, height: 0 } as unknown as HTMLCanvasElement);
  hud.resize(size[0], size[1], 1);
  const turn = (x: number, y: number, z: number, degrees: number): Quaternion => new Quaternion().setFromAxisAngle(new Vector3(x, y, z), degrees * RAD);
  const orientation = turn(0, 1, 0, -heading).multiply(turn(1, 0, 0, pitch)).multiply(turn(0, 0, 1, -bank));
  const camera = new PerspectiveCamera(70, size[0] / size[1]);
  camera.quaternion.copy(orientation).multiply(turn(0, 1, 0, lookYaw)).multiply(turn(1, 0, 0, lookPitch));
  const velocity = new Vector3(0, -Math.sin(alpha * RAD), -Math.cos(alpha * RAD)).multiplyScalar(330).applyQuaternion(orientation);
  hud.draw({
    flight: {
      velocity, airspeed: 330, position: { x: 0, y: height, z: 0 }, alpha: alpha * RAD, mach: 1.12, g: -10.5, gear, speedBrake: 1, onGround: false,
      crashed: false, stalled, touchdown: null, time: 0.3, gLimited: false,
    },
    orientation, camera, throttle: 1, afterburnerThreshold: 0.9, relaxedAlphaDeg: 20, maxG: 9, mouse: null, withJet: true, seated: true,
    glass: spec.hudGlass, style: styleOf(id), paused, steerKey: '', target: null, cameraName: '', parkedHeight: 2, maxSinkRate: 6, gearDown: true, wheelsBraked: false,
    gearNote: null, stats: null, gun, land,
  } as unknown as HudFrame);
  return { marks, squares, clip: clip(), camera, outline: outlineOf(spec.hudGlass!) };
}

describe.each(AIRCRAFT.map((a) => a.id))('the head-up display of the %s', (id) => {
  const outside = (at: Case): string[] => {
    const { marks, clip } = draw(id, at);
    expect(marks.length).toBeGreaterThan(20);
    return marks.filter(({ corners }) => !corners.every((c) => inside(clip, c, 0.5))).map(({ kind }) => `${kind} ${JSON.stringify(at)}`);
  };

  it('keeps every symbol on the glass, in any attitude and window', () => {
    const wrong: string[] = [];
    for (const size of [[1440, 810], [1000, 600], [2560, 1440], [480, 800]] as const) {
      for (const pitch of [-90, -60, -20, -7, 0, 3, 10, 20, 47, 88]) {
        for (const bank of [0, 30, 90, 135, 180, -75]) {
          wrong.push(...outside({ pitch, bank, heading: pitch + bank, size: [...size], alpha: 5, gear: 0.5 }));
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('keeps them there with high angles, warnings, and the pilot looking aside', () => {
    const wrong: string[] = [];
    for (const alpha of [-8, 0, 9, 14, 28]) wrong.push(...outside({ alpha }), ...outside({ alpha, stalled: true, paused: true }));
    for (const lookYaw of [-25, 12, 30]) for (const lookPitch of [-25, 0, 15]) wrong.push(...outside({ lookYaw, lookPitch, bank: 20, pitch: 4 }));
    expect(wrong).toEqual([]);
  });

  it('puts the zero line on the true horizon, wherever the pilot looks', () => {
    for (const at of [{}, { pitch: 3, bank: 25 }, { pitch: -4, bank: 90 }, { heading: 77, pitch: 2, bank: -40, lookYaw: 18, lookPitch: 6 }]) {
      const { marks, camera } = draw(id, at);
      camera.updateMatrixWorld();
      // Points of the true horizon on the screen.
      const f = 405 / Math.tan(35 * RAD);
      const seen = [-0.05, 0.05].map((off) => {
        const heading = (((at as Case).heading ?? 0) * Math.PI) / 180 + off;
        const v = new Vector3(Math.sin(heading), 0, -Math.cos(heading)).applyQuaternion(camera.quaternion.clone().invert());
        return { x: 720 - (v.x / v.z) * f, y: 405 + (v.y / v.z) * f };
      });
      const [a, b] = [seen[0]!, seen[1]!];
      const off = ({ x, y }: Spot): number => Math.abs((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
      // The ladder is drawn first; some line in it lies along the horizon, but for its thickness.
      const zero = marks.filter(({ kind, corners }) => kind === 'line' && corners.length === 16 && corners.every((c) => off(c) < 3.2));
      expect(zero.length, JSON.stringify(at)).toBeGreaterThan(0);
    }
  });

  it('draws no pitch line through the readings', () => {
    for (const bank of [0, 20, 45, 90, 135, 180]) {
      for (const pitch of [-20, -3, 0, 4, 20]) {
        const { marks } = draw(id, { bank, pitch, size: [1000, 600], lookPitch: 0 });
        const middle = (corners: Spot[]): Spot => ({ x: corners.reduce((n, c) => n + c.x, 0) / corners.length, y: corners.reduce((n, c) => n + c.y, 0) / corners.length });
        const readings = marks.filter(({ kind }) => /^(α |AOA |M |G |[+-]\d|\d\.\d\d$)/.test(kind));
        const numbers = marks.filter(({ kind }) => /^\d{1,2}$/.test(kind));
        expect(readings).toHaveLength(4);
        for (const { corners } of readings) {
          const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
          for (const n of numbers.map((m) => middle(m.corners))) {
            expect(n.x > Math.min(...xs) && n.x < Math.max(...xs) && n.y > Math.min(...ys) && n.y < Math.max(...ys)).toBe(false);
          }
        }
      }
    }
  });

  it('shows the pitch lines beside the nose mark with the wings level', () => {
    const shown = draw(id, { pitch: 20 }).marks.map(({ kind }) => kind);
    // The 10 may give way to a message.
    for (const label of ['20', '15']) expect(shown.filter((k) => k === label)).toHaveLength(2);
  });

  it('keeps the message at the foot clear of pitch numbers, but never drops the line for landing', () => {
    for (let pitch = 0; pitch <= 16; pitch++) {
      const { marks } = draw(id, { pitch, gear: 1, lookPitch: 0 });
      const spread = ({ corners }: Mark) => [Math.min(...corners.map((c) => c.x)), Math.max(...corners.map((c) => c.x)), Math.min(...corners.map((c) => c.y)), Math.max(...corners.map((c) => c.y))] as const;
      for (const word of marks.filter(({ kind }) => /^(GEAR|AIR)/.test(kind)).map(spread)) {
        for (const n of marks.filter(({ kind }) => /^\d{1,2}$/.test(kind)).map(spread)) expect(n[0] < word[1] && n[1] > word[0] && n[2] < word[3] && n[3] > word[2]).toBe(false);
      }
    }
    expect(draw(id, { pitch: 2, gear: 1 }).marks.filter(({ kind }) => kind === '3°')).toHaveLength(2);
  });

  it('counts the last feet over the land below, not over the airbase', () => {
    const low = (at: Case): string[] => draw(id, at).marks.map(({ kind }) => kind).filter((kind) => kind.startsWith('R '));
    // 100 m over a valley 1,500 m up, over the airbase, and over a hill's foot far below it.
    expect(low({ height: 1602, land: 1500 })).toEqual(['R 328']);
    expect(low({ height: 102 })).toEqual(['R 328']);
    expect(low({ height: 102, land: -200 })).toEqual([]);
  });

  it('leaves the margins free, and letters large enough to read', () => {
    const outline = outlineOf(AIRCRAFT.find((a) => a.id === id)!.hudGlass!);
    const [foot, top] = [Math.min(...outline.map(({ y }) => y)), Math.max(...outline.map(({ y }) => y))];
    for (const [height, least] of [[810, 9], [600, 8]] as const) {
      const pixels = height / 2 / Math.tan(35 * RAD) / 1000;
      const { box, lines, small, tape, words } = layOut(outline, pixels, { raise: styleOf(id).raise, gap: styleOf(id).ladder.gap });
      for (const y of [box.y + box.height / 2, box.y, ...lines, lines[2]! - small / 2]) {
        expect(box.outer / halfWidth(outline, y)).toBeLessThanOrEqual(1 - 2 * MARGIN.side + 1e-6);
      }
      expect(tape.reach / halfWidth(outline, tape.y + tape.letters / 2)).toBeLessThanOrEqual(1 - 2 * MARGIN.side + 1e-6);
      expect(tape.y + tape.letters / 2).toBeLessThanOrEqual(top - MARGIN.end * (top - foot) + 1e-6);
      expect(words.y - small / 2).toBeGreaterThanOrEqual(foot + MARGIN.end * (top - foot) - 1e-6);
      // One under another, none touching.
      expect(tape.foot).toBeGreaterThan(box.y + box.height / 2);
      expect(lines[2]! - small / 2).toBeGreaterThan(words.y + small / 2);
      expect(Math.min(small, tape.letters) * pixels).toBeGreaterThanOrEqual(least - 1e-6);
    }
  });
});

it('has the nose near the middle of the glass of the Su-30', () => {
  const ys = outlineOf(AIRCRAFT.find((a) => a.id === 'su-30mki')!.hudGlass!).map(({ y }) => y);
  const [foot, top] = [Math.min(...ys), Math.max(...ys)];
  expect(Math.abs(-foot / (top - foot) - 0.5)).toBeLessThan(0.05);
});

it('draws no two displays alike', () => {
  const looks = Object.values(HUD_STYLES).map((style) => JSON.stringify(style));
  expect(new Set(looks).size).toBe(looks.length);
});

it.each([[false, 1.8, 18], [true, 2.5, 34]])('the yellow marker is the same in every jet (locked: %s)', (locked, thick, side) => {
  const gun = {
    ammo: 1500, sinceShot: 9, sinceHit: 9, sinceHurt: 9, health: 100, chased: false, kills: 0, aim: null, warning: null, incoming: Infinity, from: 0, down: false,
    missiles: { left: 6, locked, square: new Vector3(200, 0, -2000), key: 'C', sinceRefused: 9 },
    flares: { left: 6, key: 'X', sinceBurst: 9, sinceRefused: 9 },
    enemy: { name: '', position: new Vector3(0, 0, -2000), distance: 2000, health: 100 },
  };
  const seen = AIRCRAFT.map(({ id }) => draw(id, { gun }).squares);
  for (const squares of seen) expect(squares).toEqual(seen[0]);
  // One dark edge and one bright line on it.
  const scale = seen[0]![1]![3] as number / thick;
  expect(seen[0]).toHaveLength(2);
  expect(seen[0]![0]![3]).toBeCloseTo((thick + 2) * scale, 6);
  expect(seen[0]![1]![2]).toBeCloseTo(side * scale, 6);
});
