import { MouseFilter } from './stick';

const RADIANS_PER_PIXEL = 0.0035;
const MAX_PITCH = 1.45;
/** How quickly the view swings back when let go, 1/s. */
const RETURN = 7;
const ZOOM_STEP = 1.12;

/** Where the player is looking, away from the camera's own direction. */
export class FreeLook {
  /** Radians, positive looks right. */
  yaw = 0;
  /** Radians, positive looks up. */
  pitch = 0;
  /** Distance or lens factor, 1 is normal, less is closer. */
  zoom = 1;
  held = false;
  private readonly filter = new MouseFilter();
  /** How far round the view can turn, rad. It stops there. Infinity goes all the way round. */
  reach = Infinity;

  move(dx: number, dy: number, sensitivity: number): void {
    if (!this.held) return;
    const moved = this.filter.pass(dx, dy);
    const scale = RADIANS_PER_PIXEL * sensitivity;
    const yaw = this.yaw + moved.x * scale;
    // Going all the way round, it is kept within half a turn, so letting go always swings back the short way.
    this.yaw = this.reach < Math.PI ? Math.max(-this.reach, Math.min(this.reach, yaw)) : Math.atan2(Math.sin(yaw), Math.cos(yaw));
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch - moved.y * scale));
  }

  scroll(direction: number): void {
    if (this.held) this.zoom = Math.max(0.4, Math.min(4, this.zoom * ZOOM_STEP ** Math.sign(direction)));
  }

  update(dt: number): void {
    if (this.held) return;
    const left = Math.exp(-RETURN * dt);
    this.yaw = Math.abs(this.yaw) < 1e-3 ? 0 : this.yaw * left;
    this.pitch = Math.abs(this.pitch) < 1e-3 ? 0 : this.pitch * left;
    this.zoom = Math.abs(this.zoom - 1) < 1e-3 ? 1 : 1 + (this.zoom - 1) * left;
  }

  reset(): void {
    this.yaw = this.pitch = 0;
    this.zoom = 1;
    this.held = false;
  }
}
