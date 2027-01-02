import { CatmullRomCurve3, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';

/** How long the camera takes to swing in behind the jet, s: longer out of a shelter, where it walks in past the wing, and in a dive, where the jet has to level out. */
export const SWING_TIME = { open: 1.9, shelter: 3.2, dive: 3.8 } as const;
/** Half the size of the biggest jet, m. */
const REACH = 11;
const FOV = 32;
/**
 * One way to look at the jet while the menu is open. `bearing` is where the camera stands, rad round from the nose towards the right wing, `drift` how
 * far it swings to each side of that, `height` how far above the ground, or above the jet in the air, m, and `far` how far away, 1 for just the jet.
 */
export interface Shot {
  bearing: number; drift: number; height: number; far: number;
  /** The lens, degrees from top to bottom: a wide one stands nearer and shows more speed. How far the camera leans to the right, rad. It never shakes, by the user's order. */
  lens?: number; tilt?: number;
}
export const SHOTS = {
  // From the front, along the wing, and down the runway past the tail.
  runway: [{ bearing: -0.55, drift: 0.32, height: 2.6, far: 1 }, { bearing: -2.45, drift: 0.2, height: 3.4, far: 1.05 }, { bearing: -1.35, drift: 0.22, height: 1.5, far: 1 }, { bearing: 0.7, drift: 0.2, height: 9, far: 1.5 }],
  // From the front only: behind the jet are the walls.
  shelter: [{ bearing: -0.5, drift: 0.16, height: 2.2, far: 1 }, { bearing: 0.42, drift: 0.16, height: 1.5, far: 1.08 }, { bearing: -0.3, drift: 0.1, height: 4.6, far: 1.15 }],
  air: [{ bearing: -0.55, drift: 0.32, height: 2.2, far: 1 }, { bearing: -2.3, drift: 0.25, height: 4.5, far: 1.15 }, { bearing: -1.5, drift: 0.2, height: -2.5, far: 1 }, { bearing: 0.8, drift: 0.25, height: 7, far: 1.3 }],
} as const satisfies Record<string, readonly Shot[]>;
const DRIFT_RATE = 0.09;
/** In a shelter the camera passes the jet this near, m: outside the widest wing, and clear of the walls. */
const PASS = 10.1;
/** The door is this far ahead of a jet in its shelter, m. The camera goes through it, along the wall, and turns in behind the jet from here on. */
const [DOOR, TURN_IN] = [16.5, -7];
/** Where the main screen's jet is. `ground` is the height it stands on, m. */
export interface Setting { shot: Shot; ground: number; aloft: boolean; /** It stands between walls. */ walled: boolean }
const PLAIN: Setting = { shot: SHOTS.runway[0], ground: 0, aloft: false, walled: false };
const UP = new Vector3(0, 1, 0);

/** The free part of the window, in pixels. */
export interface Stage { x: number; y: number; width: number; height: number }

/** The free part of the window glides to where it is wanted next, like something with weight: never a jerk. */
export class Glide {
  now: Stage = { x: 0, y: 0, width: 0, height: 0 };
  private readonly speed: Stage = { x: 0, y: 0, width: 0, height: 0 };
  private window = '';

  to(goal: Stage, dt: number): void {
    const size = `${innerWidth}x${innerHeight}`;
    if (size !== this.window) {
      // The first time, or another window.
      this.window = size;
      this.now = { ...goal };
      return;
    }
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      this.speed[key] += (QUICK * QUICK * (goal[key] - this.now[key]) - 2 * QUICK * this.speed[key]) * dt;
      this.now[key] += this.speed[key] * dt;
    }
  }
}
const QUICK = 7;

/** Slow at both ends. */
export const ease = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

/** The same, but its bend starts and ends at nothing too: for a jet, whose G follows from it. */
export const smoother = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * k * (k * (6 * k - 15) + 10);
};

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** The first screen's view of the jet, parked or flying, and the move from there to the flight's own camera. */
export class TitleView {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.3, 300_000);
  private time = 0;
  private readonly look = new Quaternion();
  private readonly lean = new Quaternion();
  private readonly matrix = new Matrix4();

  /** `swing` runs from 0, on the title, to 1, exactly where `end` is. The jet is at `jet`, its nose towards `heading`, clockwise from -Z, rad. */
  update(dt: number, jet: Vector3, end: PerspectiveCamera, swing: number, stage: Stage, width: number, height: number, heading = 0, { shot, ground, aloft, walled }: Setting = PLAIN): void {
    this.time += dt;
    const { camera } = this;
    const k = ease(swing);
    const { lens = FOV, tilt = 0 } = shot;
    const across = (REACH * height) / Math.max(stage.width, 1);
    const up = (REACH * 0.42 * height) / Math.max(stage.height, 1);
    const far = Math.max(across, up) / Math.tan((lens * Math.PI) / 360) * shot.far;
    const bearing = shot.bearing + shot.drift * Math.sin(this.time * DRIFT_RATE);
    // Round the jet rather than straight there, which would go through it.
    const gap = end.position.clone().sub(jet);
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const behind = (shot.bearing < 0 ? -1 : 1) * Math.abs(Math.atan2(gap.x * cos + gap.z * sin, gap.x * sin - gap.z * cos));
    const angle = mix(bearing, behind, k);
    const radius = mix(far, Math.hypot(gap.x, gap.z), k);
    let ahead = Math.cos(angle) * radius;
    let aside = Math.sin(angle) * radius;
    if (walled && k > 0) {
      // One flowing line at an even pace: a bend here is a jerk in the picture.
      const wall = Math.sign(shot.bearing) * PASS;
      const way = new CatmullRomCurve3([
        [Math.sin(bearing) * far, Math.cos(bearing) * far], [wall, DOOR], [wall, (DOOR + TURN_IN) / 2], [wall, TURN_IN], [gap.x * cos + gap.z * sin, gap.x * sin - gap.z * cos],
      ].map(([x, z]) => new Vector3(x, 0, z)));
      ({ x: aside, z: ahead } = way.getPointAt(k));
    }
    camera.position.set(jet.x + cos * aside + sin * ahead, mix((aloft ? jet.y : ground) + shot.height, end.position.y, k), jet.z + sin * aside - cos * ahead);
    this.look.setFromRotationMatrix(this.matrix.lookAt(camera.position, jet, UP));
    this.look.multiply(this.lean.set(0, 0, Math.sin(-tilt / 2), Math.cos(tilt / 2)));
    camera.quaternion.copy(this.look).slerp(end.quaternion, k * k);
    camera.fov = mix(lens, end.fov, k);
    camera.aspect = width / height;
    // Slide the picture so that the jet stands clear of the menu.
    const right = (stage.x + stage.width / 2 - width / 2) * (1 - k);
    const down = (stage.y + stage.height / 2 - height / 2) * (1 - k);
    camera.setViewOffset(width, height, -right, -down, width, height);
    camera.updateMatrixWorld();
  }
}
