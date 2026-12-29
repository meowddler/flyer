import {
  CircleGeometry, Color, DirectionalLight, FogExp2, GridHelper, HemisphereLight, type Material, Mesh, MeshStandardMaterial, type Object3D,
  PerspectiveCamera, Scene,
} from 'three';

const BACKDROP = 0x1d1e30;
/** Half the size of the biggest jet, m. All are shown at one scale, so their sizes compare. */
const REACH = 11.5;
const FOV = 28;
/** Radians a second. */
const TURN = 0.3;

/** The floor a jet turns on while it is being chosen. The lights match the sky's in kind, so shaders are shared with the flight. */
export class Hangar {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 400);
  private readonly floor = new Mesh(new CircleGeometry(120, 48).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: 0x2c2d42, roughness: 1 }));
  private readonly grid = new GridHelper(120, 40, 0x55506b, 0x3a3a52);
  private readonly fog = new FogExp2(BACKDROP);
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)');
  private jet: Object3D | null = null;
  /** Starts with the nose towards the player. */
  private angle = 2.3;

  constructor() {
    this.scene.background = new Color(BACKDROP);
    this.scene.fog = this.fog;
    const sun = new DirectionalLight(0xffe2c4, 3);
    sun.position.set(6, 9, 7);
    (this.grid.material as Material).depthWrite = false;
    this.scene.add(new HemisphereLight(0xdfeaf5, 0x4a4f4c, 2), sun, this.floor, this.grid);
  }

  /** Put a jet on the floor, or none. `height` is its middle above the ground with the wheels down. */
  show(jet: Object3D | null, height = 0): void {
    if (this.jet) this.scene.remove(this.jet);
    this.jet = jet;
    if (!jet) return;
    jet.visible = true;
    jet.position.set(0, 0, 0);
    this.floor.position.y = -height;
    this.grid.position.y = -height + 0.01;
    this.scene.add(jet);
  }

  /** Turn the jet, and keep it in the free part of the window, given in pixels. */
  update(dt: number, stage: { x: number; y: number; width: number; height: number }, width: number, height: number): void {
    if (!this.still.matches) this.angle += TURN * dt;
    this.jet?.rotation.set(0, this.angle, 0);
    const across = (REACH * height) / Math.max(stage.width, 1);
    const up = (REACH * 0.5 * height) / Math.max(stage.height, 1);
    const distance = Math.max(across, up) / Math.tan((FOV * Math.PI) / 360);
    // The same haze on the jet however far back a small window puts the camera.
    this.fog.density = 0.5 / distance;
    this.camera.aspect = width / height;
    this.camera.position.set(0, distance * 0.24, distance * 0.97);
    this.camera.lookAt(0, 0, 0);
    // Slide the picture so that the jet sits in the middle of the free part.
    const right = stage.x + stage.width / 2 - width / 2;
    const down = stage.y + stage.height / 2 - height / 2;
    this.camera.setViewOffset(width, height, -right, -down, width, height);
  }
}
