import { Matrix4, Mesh, PerspectiveCamera, PlaneGeometry, Quaternion, ShaderMaterial, Vector3 } from 'three';

/** How long the camera takes to swing in behind the jet, s. */
export const SWING_TIME = 1.5;
/** Half the size of the biggest jet, m. */
const REACH = 11;
const FOV = 32;
/** Where the camera stands, seen from the jet: rad round from the nose towards the right wing. */
const BEARING = -0.55;
/** How far it drifts to each side of that, rad, and how fast, rad/s. */
const DRIFT = 0.32;
const DRIFT_RATE = 0.09;
const HEIGHT = 2.6;
/** In the air, how far above the jet. */
const HEIGHT_ALOFT = 2.2;
const UP = new Vector3(0, 1, 0);

/** The free part of the window, in pixels. */
export interface Stage { x: number; y: number; width: number; height: number }

/** Slow at both ends. */
export const ease = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Soft shade for the ground under a jet, with its nose towards -Z. `behind` lets things standing on the ground hide it. */
export const groundShade = (behind: boolean) => new Mesh(new PlaneGeometry(13, 21).rotateX(-Math.PI / 2), new ShaderMaterial({
  transparent: true, depthTest: behind, depthWrite: false, uniforms: { uDark: { value: 0 } },
  vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform float uDark; varying vec2 vAt; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uDark * (1.0 - smoothstep(0.1, 1.0, length(vAt)))); }',
}));

/** The first screen's view of the jet, parked or flying, and the move from there to the flight's own camera. */
export class TitleView {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.3, 300_000);
  /** Soft shade on the ground under the jet. */
  readonly shade = groundShade(false);
  private time = 0;
  private readonly look = new Quaternion();
  private readonly matrix = new Matrix4();

  /** `swing` runs from 0, on the title, to 1, exactly where `end` is. The jet is at `jet`, its nose towards `heading`, clockwise from -Z, rad. */
  update(dt: number, jet: Vector3, end: PerspectiveCamera, swing: number, stage: Stage, width: number, height: number, heading = 0, aloft = false): void {
    this.time += dt;
    const { camera, shade } = this;
    const k = ease(swing);
    shade.visible = !aloft;
    shade.position.set(jet.x, 0.02, jet.z);
    shade.rotation.y = -heading;
    shade.material.uniforms['uDark']!.value = 0.85 * (1 - k);
    const across = (REACH * height) / Math.max(stage.width, 1);
    const up = (REACH * 0.42 * height) / Math.max(stage.height, 1);
    const far = Math.max(across, up) / Math.tan((FOV * Math.PI) / 360);
    const bearing = BEARING + DRIFT * Math.sin(this.time * DRIFT_RATE);
    // Round the jet rather than straight there, which would go through it.
    const gap = end.position.clone().sub(jet);
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const behind = -Math.abs(Math.atan2(gap.x * cos + gap.z * sin, gap.x * sin - gap.z * cos));
    const angle = heading + mix(bearing, behind, k);
    const radius = mix(far, Math.hypot(gap.x, gap.z), k);
    camera.position.set(jet.x + Math.sin(angle) * radius, mix(aloft ? jet.y + HEIGHT_ALOFT : HEIGHT, end.position.y, k), jet.z - Math.cos(angle) * radius);
    this.look.setFromRotationMatrix(this.matrix.lookAt(camera.position, jet, UP));
    camera.quaternion.copy(this.look).slerp(end.quaternion, k * k);
    camera.fov = mix(FOV, end.fov, k);
    camera.aspect = width / height;
    // Slide the picture so that the jet stands clear of the menu.
    const right = (stage.x + stage.width / 2 - width / 2) * (1 - k);
    const down = (stage.y + stage.height / 2 - height / 2) * (1 - k);
    camera.setViewOffset(width, height, -right, -down, width, height);
    camera.updateMatrixWorld();
  }
}
