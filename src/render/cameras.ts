import { Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';

const MODES = ['chase', 'cockpit', 'flyby'] as const;
export type CameraMode = (typeof MODES)[number];

/** Pilot's eye in the aircraft frame, m, for a jet without a cockpit of its own. */
export const EYE = { x: 0, y: 1.05, z: -3.4 } as const;

const CHASE_DISTANCE = 19;
const CHASE_HEIGHT = 4.6;
/** How quickly the chase camera swings round behind the aircraft, 1/s. */
const CHASE_FOLLOW = 5;
/** How quickly the view turns to a tracked target and back, 1/s. */
const TRACK_FOLLOW = 6;
const LOWEST = 1.5;
/** A pilot can look this far round, rad. */
export const NECK = 2.7;
/** How far the pilot leans to see past the headrest, m. */
const LEAN = 0.24;

export interface CameraSubject {
  position: Vector3;
  orientation: Quaternion;
  velocity: { x: number; y: number; z: number };
  airspeed: number;
  /** Angle of attack, rad. */
  alpha: number;
  /** 0 up to 1 down. */
  gear: number;
  /** 0..1, shakes the view. */
  buffet: number;
}

/** What the player asks of the view. Angles in rad, right and up positive. */
export interface View {
  yaw: number;
  pitch: number;
  zoom: number;
  behind: boolean;
  /** Keep this point in sight, or null. */
  target: Vector3 | null;
}

export const PLAIN_VIEW: View = { yaw: 0, pitch: 0, zoom: 1, behind: false, target: null };

const RIGHT = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
const NOWHERE = new Vector3();

export class CameraRig {
  readonly camera = new PerspectiveCamera(62, 1, 0.3, 300_000);
  /** Height of the land at a spot, m. */
  ground: (x: number, z: number) => number = () => 0;
  mode: CameraMode = 'chase';
  /** Pilot's eye in the aircraft frame, m. */
  readonly eye = new Vector3(EYE.x, EYE.y, EYE.z);
  /** How far the pilot's head is bowed to take in the instruments, rad. */
  bow = 0;
  private readonly follow = new Quaternion();
  private readonly offset = new Vector3();
  private readonly shake = new Quaternion();
  private readonly turn = new Quaternion();
  private readonly lower = new Quaternion();
  private readonly aim = new Quaternion();
  private readonly tracked = new Quaternion();
  /** 0 looking ahead to 1 on the target. */
  private tracking = 0;
  private readonly direction = new Vector3();
  private readonly lookUp = new Vector3();
  private readonly matrix = new Matrix4();
  private readonly post = new Vector3();
  private placed = false;
  private side = 1;
  private time = 0;

  toggle(): void {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length]!;
    this.placed = false;
  }

  /** Jump straight behind the aircraft, after a respawn. */
  snap(orientation: Quaternion): void {
    this.follow.copy(orientation);
    this.tracking = 0;
    this.placed = false;
  }

  update(subject: CameraSubject, view: View, dt: number): void {
    this.time += dt;
    const { camera, offset } = this;
    // Tracked in every view, so switching back never swings across the sky.
    // Wheels down, the chase view looks where the jet is going, not where the nose
    // points: a landing jet flies nose-high and would hide the runway.
    const drop = Math.max(0, Math.min(0.35, subject.alpha)) * subject.gear;
    this.turn.copy(subject.orientation).multiply(this.lower.set(-Math.sin(drop / 2), 0, 0, Math.cos(drop / 2)));
    this.follow.slerp(this.turn, 1 - Math.exp(-CHASE_FOLLOW * dt));

    let fov: number;
    if (this.mode === 'flyby') {
      fov = this.standBeside(subject, view.zoom);
    } else {
      const inside = this.mode === 'cockpit';
      this.aim.copy(inside ? subject.orientation : this.follow);
      this.turnToTarget(subject, view.target, inside, dt);
      const reach = inside ? Math.max(-NECK, Math.min(NECK, view.yaw)) : view.yaw;
      this.aim.multiply(this.turn.setFromAxisAngle(UP, -reach - (view.behind ? Math.PI : 0)));
      // Only when facing forward.
      const bow = inside && !view.behind ? this.bow * Math.max(0, Math.cos(reach)) * (1 - this.tracking) : 0;
      this.aim.multiply(this.turn.setFromAxisAngle(RIGHT, view.pitch - bow));
      camera.quaternion.copy(this.aim);
      if (inside) {
        // Looking back, the pilot leans to that side.
        const back = this.direction.set(0, 0, -1).applyQuaternion(this.aim).applyQuaternion(this.turn.copy(subject.orientation).conjugate());
        offset.copy(this.eye);
        offset.x += Math.max(0, back.z) * (back.x < -1e-6 ? -LEAN : LEAN);
        offset.applyQuaternion(subject.orientation);
        fov = Math.max(25, Math.min(90, 70 * view.zoom));
      } else {
        offset.set(0, CHASE_HEIGHT, CHASE_DISTANCE * view.zoom).applyQuaternion(this.aim);
        fov = 58 + 14 * Math.min(1, subject.airspeed / 420);
      }
      camera.position.copy(subject.position).add(offset);
      const lowest = LOWEST + this.ground(camera.position.x, camera.position.z);
      const buried = lowest - camera.position.y;
      if (!inside && buried > 0) {
        // Stopped by the ground: tilt down instead, so the jet stays in the picture.
        camera.position.y = lowest;
        camera.quaternion.multiply(this.turn.setFromAxisAngle(RIGHT, -Math.atan2(buried, Math.max(4, Math.hypot(offset.x, offset.z)))));
      }
    }

    if (subject.buffet > 0 && this.mode !== 'flyby') {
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

  /** Swing `aim` towards the target, or back when there is none. */
  private turnToTarget(subject: CameraSubject, target: Vector3 | null, inside: boolean, dt: number): void {
    const blend = 1 - Math.exp(-TRACK_FOLLOW * dt);
    if (target) {
      this.direction.copy(target).sub(subject.position).normalize();
      // Outside, keep the horizon level; the pilot's head stays with the jet.
      this.lookUp.copy(UP);
      if (inside || Math.abs(this.direction.y) > 0.97) this.lookUp.applyQuaternion(subject.orientation);
      this.turn.setFromRotationMatrix(this.matrix.lookAt(NOWHERE, this.direction, this.lookUp));
      // From rest, start where the view already points.
      if (this.tracking === 0) this.tracked.copy(this.turn);
      this.tracked.slerp(this.turn, 1 - Math.exp(-2 * TRACK_FOLLOW * dt));
    }
    this.tracking += ((target ? 1 : 0) - this.tracking) * blend;
    if (this.tracking < 1e-3 && !target) this.tracking = 0;
    if (this.tracking > 0) this.aim.slerp(this.tracked, this.tracking);
  }

  /** A fixed camera beside the path, moved ahead again once the jet has gone by. Returns its lens angle. */
  private standBeside(subject: CameraSubject, zoom: number): number {
    const { camera, post, direction } = this;
    direction.set(subject.velocity.x, subject.velocity.y, subject.velocity.z);
    const speed = direction.length();
    if (speed < 3) direction.set(0, 0, -1).applyQuaternion(subject.orientation);
    else direction.divideScalar(speed);
    const gone = this.offset.copy(subject.position).sub(post);
    const distance = gone.length();
    if (!this.placed || (distance > Math.max(120, speed * 3.5) && gone.dot(direction) > 0) || distance > speed * 8 + 200) {
      if (this.placed) this.side = -this.side;
      this.placed = true;
      const ahead = Math.max(14, speed * 2.5);
      const wide = 16 + speed * 0.08;
      post.copy(subject.position).addScaledVector(direction, ahead);
      const flat = Math.hypot(direction.x, direction.z) || 1;
      post.x += (-direction.z / flat) * wide * this.side;
      post.z += (direction.x / flat) * wide * this.side;
      post.y = Math.max(LOWEST + 0.5 + this.ground(post.x, post.z), post.y - 1);
    }
    camera.position.copy(post);
    camera.quaternion.setFromRotationMatrix(this.matrix.lookAt(post, subject.position, UP));
    // Zoom in as it gets further away, so the jet stays easy to see.
    const away = post.distanceTo(subject.position);
    return Math.max(4, Math.min(70, ((2 * Math.atan(16 / away) * 180) / Math.PI) * zoom));
  }
}
