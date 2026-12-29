import { PerspectiveCamera, Quaternion, Vector3 } from 'three';

export type CameraMode = 'chase' | 'cockpit';

/** Pilot's eye in the aircraft frame, m. */
export const EYE = { x: 0, y: 1.05, z: -3.4 } as const;

const CHASE_DISTANCE = 19;
const CHASE_HEIGHT = 4.6;
/** How quickly the chase camera swings round behind the aircraft, 1/s. */
const CHASE_FOLLOW = 5;

export interface CameraSubject {
  position: Vector3;
  orientation: Quaternion;
  airspeed: number;
  /** 0..1, shakes the view. */
  buffet: number;
}

export class CameraRig {
  readonly camera = new PerspectiveCamera(62, 1, 0.3, 300_000);
  mode: CameraMode = 'chase';
  private readonly follow = new Quaternion();
  private readonly offset = new Vector3();
  private readonly shake = new Quaternion();
  private time = 0;

  toggle(): void {
    this.mode = this.mode === 'chase' ? 'cockpit' : 'chase';
  }

  /** Jump straight behind the aircraft, after a respawn. */
  snap(orientation: Quaternion): void {
    this.follow.copy(orientation);
  }

  update(subject: CameraSubject, dt: number): void {
    this.time += dt;
    const { camera, offset } = this;
    // Tracked in both views, so switching back never swings across the sky.
    this.follow.slerp(subject.orientation, 1 - Math.exp(-CHASE_FOLLOW * dt));

    let fov = 70;
    if (this.mode === 'cockpit') {
      offset.set(EYE.x, EYE.y, EYE.z).applyQuaternion(subject.orientation);
      camera.quaternion.copy(subject.orientation);
    } else {
      offset.set(0, CHASE_HEIGHT, CHASE_DISTANCE).applyQuaternion(this.follow);
      camera.quaternion.copy(this.follow);
      fov = 58 + 14 * Math.min(1, subject.airspeed / 420);
    }
    camera.position.copy(subject.position).add(offset);
    if (this.mode === 'chase') camera.position.y = Math.max(camera.position.y, 1.5);

    if (subject.buffet > 0) {
      const size = subject.buffet * (this.mode === 'cockpit' ? 0.006 : 0.003);
      const t = this.time;
      this.shake.set(Math.sin(t * 83) * size, Math.sin(t * 61 + 1) * size * 0.5, Math.sin(t * 71 + 2) * size, 1).normalize();
      camera.quaternion.multiply(this.shake);
    }
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }
}
