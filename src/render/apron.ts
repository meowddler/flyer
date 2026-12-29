import { type Object3D, PerspectiveCamera, Quaternion, type Scene, Vector3 } from 'three';
import { groundShade, type Stage } from './title';

/** Where a jet stands to be chosen, m: on the concrete, with the hangars behind it. */
export const STAND = { x: 262, z: -1370 } as const;
/** Its nose points west, to the taxiway. */
const FACING = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
/** Half the size of the biggest jet, m. All are shown at one scale, so their sizes compare. */
const REACH = 11.5;
const LENS = 28;
/** The camera keeps this far from the middle of the jet, m: outside the longest nose, and short of the hangars. */
export const DISTANCE = { min: 14, max: 66 } as const;
/** In a small window the lens widens instead of the camera going further back than this, m. */
const FAR_ENOUGH = 56;
const ZOOM = { min: 0.3, max: 1.2, step: 1.1 } as const;
const RADIANS_PER_PIXEL = 0.006;
const LOWEST = 0.6;
const STEEPEST = 1.45;

/** The view of the jet being chosen, on the airbase. The player drags to look round it; nothing moves by itself. */
export class Apron {
  readonly camera = new PerspectiveCamera(LENS, 1, 0.3, 300_000);
  private readonly shade = groundShade(true);
  private jet: Object3D | null = null;
  /** Height of the jet's middle, m. */
  private height = 2.4;
  /** Where the camera stands: rad round from south towards east, and up. It starts ahead of the jet, on the sunny side. */
  private round = -0.95;
  private up = 0.13;
  private zoom = 1;

  constructor(private readonly scene: Scene) {
    this.shade.material.uniforms['uDark']!.value = 0.8;
    this.shade.position.set(STAND.x, 0.03, STAND.z);
    this.shade.quaternion.copy(FACING);
  }

  /** Stand a jet there, or none. `height` is its middle above the ground with the wheels down. */
  show(jet: Object3D | null, height = 0): void {
    if (this.jet) this.scene.remove(this.jet);
    this.shade.removeFromParent();
    this.jet = jet;
    if (!jet) return;
    this.height = height;
    jet.visible = true;
    jet.position.set(STAND.x, height, STAND.z);
    jet.quaternion.copy(FACING);
    this.scene.add(jet, this.shade);
  }

  /** Look round by a drag in pixels. The jet turns with the hand. */
  drag(across: number, down: number): void {
    this.round = (this.round - across * RADIANS_PER_PIXEL) % (2 * Math.PI);
    // Held at the ends here, so that dragging back answers at once. The ground stops it further in `update`.
    this.up = Math.max(-0.2, Math.min(STEEPEST, this.up + down * RADIANS_PER_PIXEL));
  }

  /** Positive goes further away, as the wheel does. */
  scroll(direction: number): void {
    this.zoom = Math.max(ZOOM.min, Math.min(ZOOM.max, this.zoom * ZOOM.step ** Math.sign(direction)));
  }

  /** Keep the jet in the free part of the window, given in pixels. */
  update(stage: Stage, width: number, height: number): void {
    const { camera } = this;
    const across = (REACH * height) / Math.max(stage.width, 1);
    const up = (REACH * 0.5 * height) / Math.max(stage.height, 1);
    /** Half of what the whole window must show, m. */
    const half = Math.max(across, up);
    const back = Math.min(FAR_ENOUGH, half / Math.tan((LENS * Math.PI) / 360));
    camera.fov = (Math.atan(half / back) * 360) / Math.PI;
    const distance = Math.max(DISTANCE.min, Math.min(DISTANCE.max, back * this.zoom));
    this.up = Math.max(this.up, Math.asin(Math.max(-1, (LOWEST - this.height) / distance)));
    const flat = Math.cos(this.up) * distance;
    camera.position.set(STAND.x + Math.sin(this.round) * flat, this.height + Math.sin(this.up) * distance, STAND.z + Math.cos(this.round) * flat);
    camera.lookAt(STAND.x, this.height, STAND.z);
    camera.aspect = width / height;
    // Slide the picture so that the jet sits in the middle of the free part.
    camera.setViewOffset(width, height, width / 2 - stage.x - stage.width / 2, height / 2 - stage.y - stage.height / 2, width, height);
    camera.updateMatrixWorld();
  }
}
