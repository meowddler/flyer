import {
  BackSide, BoxGeometry, BufferGeometry, Color, DirectionalLight, DynamicDrawUsage, FogExp2, Group, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, type Object3D, type PerspectiveCamera, PMREMGenerator, Quaternion, Scene, ShaderMaterial,
  Vector3, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';

import type { DayTime, Graphics } from '../input/settings';
import { type Airfield, inOutline, isPaved, middleOf, surfaceAt } from '../sim/airfield';
import { type Air, airOf, HAZE_HEIGHT, sunThrough } from './air';
import { Airbase } from './airbase';
import { Clouds } from './clouds';
import { darkness } from './flames';
import { createPalette, HORIZON_GLSL, horizonAt, type Palette, takeAir } from './haze';
import { FARTHEST_GLSL, Land, ORDER } from './land';
import { sendUsed } from './parts';
import { Sunlight, takeSun } from './sunlight';
import { COLD, DRY, SEA } from '../sim/terrain';
import { isInCanyon } from '../sim/canyons';
import { hash, treeMaterial, treeShape } from './trees';

/** The sky, the haze and the light at one time of day. `glow` is the horizon towards the sun, `ground` tints the unlit ground. */
interface Light {
  horizon: Color; glow: Color; zenith: Color; sun: Vector3; sunlight: Color; sunPower: number; sky: Color; earth: Color; skyPower: number; ground: Color;
  /** How much mist a km of air has, and how bright the film makes the sky. */
  mist: number; power: number;
}
const LIGHT: Record<DayTime, Light> = {
  /** A low, pale gold sun in the east, and blue haze. */
  morning: {
    horizon: new Color(0xb4c3d6), glow: new Color(0xffe0ae), zenith: new Color(0x4579b0), sun: new Vector3(0.93, 0.27, -0.25).normalize(),
    sunlight: new Color(0xffdcae), sunPower: 3, sky: new Color(0xb4cbea), earth: new Color(0x5f6350), skyPower: 1.45, ground: new Color(0.86, 0.88, 0.86), mist: 5.5e-3, power: 15.5,
  },
  /** The sun well down in the south-west, warm and clear. */
  afternoon: {
    horizon: new Color(0xbccad2), glow: new Color(0xf6dcae), zenith: new Color(0x2c66a6), sun: new Vector3(-0.72, 0.55, 0.42).normalize(),
    sunlight: new Color(0xffe6bd), sunPower: 3.3, sky: new Color(0xbcd3ec), earth: new Color(0x6a6547), skyPower: 1.4, ground: new Color(1.08, 1, 0.86), mist: 4e-3, power: 15,
  },
  /** The sun going down in the south, and a pink sky across from it. */
  evening: {
    horizon: new Color(0xc49c92), glow: new Color(0xffa258), zenith: new Color(0x2c4a80), sun: new Vector3(-0.1, 0.1, 1).normalize(),
    sunlight: new Color(0xffa05c), sunPower: 4, sky: new Color(0x9aa9d2), earth: new Color(0x6b5a58), skyPower: 1.7, ground: new Color(0.62, 0.51, 0.5), mist: 6e-3, power: 22,
  },
};
/** How much the lamps count. */
const NIGHT: Record<DayTime, number> = { morning: 0, afternoon: 0, evening: 1 };

/** The ground follows the camera in jumps of this size, keeping shader numbers small. */
const GROUND_SNAP = 10_000;

/**
 * Add the sun, the sky's light and the haze. Returns a way to set them for a time of day. Nothing casts shadows into a cockpit, so `inside` one
 * a low sun, which the seat and the walls would block, is held back. `reaches` is how much of the sun gets past mountains and clouds.
 */
export function addDaylight(scene: Scene, inside = false): (time: DayTime, reaches?: number) => void {
  // None inside, but asked for all the same: a jet then has the same shaders in both scenes, and none is made in the middle of a flight.
  scene.fog = new FogExp2(0, inside ? 0 : 1);
  const sun = new DirectionalLight();
  const sky = new HemisphereLight();
  scene.add(sun, sky);
  return (time, reaches = 1) => {
    const light = LIGHT[time];
    sun.position.copy(light.sun);
    sun.color.copy(light.sunlight);
    const reach = inside ? Math.min(1, 0.15 + light.sun.y * 1.5) : 1;
    sun.intensity = light.sunPower * reach * reaches;
    sky.color.copy(light.sky);
    sky.groundColor.copy(light.earth);
    sky.intensity = light.skyPower + (1 - reach) * 0.4;
  };
}

function createSky(palette: Palette): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: palette,
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        ${FARTHEST_GLSL}
      }`,
    fragmentShader: /* glsl */ `
      ${HORIZON_GLSL}
      varying vec3 vDirection;
      void main() {
        vec3 d = normalize(vDirection);
        vec3 color = skyAt(d.y, dot(d, uSun));
        float s = max(dot(d, uSun), 0.0);
        color += vec3(1.0, 0.85, 0.6) * 0.4 * pow(s, 900.0);
        color = mix(color, vec3(9.0, 8.2, 6.8), smoothstep(0.99985, 0.99992, s));
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new BoxGeometry(100, 100, 100), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = ORDER.sky;
  return mesh;
}

/** The sky as it shows in the jets, with the land below it. */
function mirrorSky(palette: Palette): Mesh {
  return new Mesh(new BoxGeometry(100, 100, 100), new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: palette,
    vertexShader: 'varying vec3 vDirection; void main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      ${HORIZON_GLSL}
      varying vec3 vDirection;
      void main() {
        vec3 d = normalize(vDirection);
        vec3 land = mix(horizon(d), vec3(0.1, 0.115, 0.06) * uTint, smoothstep(0.0, 0.3, -d.y));
        gl_FragColor = vec4(mix(land, skyAt(d.y, dot(d, uSun)), smoothstep(-0.015, 0.015, d.y)), 1.0);
      }`,
  }));
}

const CELL = 500;
const CELL_REACH = 15;
const PER_CELL = 3;

/** Low, gentle, green ground, by the user's choice the only kind with trees: no sea, beach, canyon country, hillside, mountain or snow. */
export function isPlain(field: Airfield, x: number, z: number): boolean {
  const y = surfaceAt(field, x, z);
  if (y < SEA + 4 || y > 220 || isInCanyon(x, y + 1, z)) return false;
  if (DRY.some((d) => ((x / 1000 - d.x) / d.rx) ** 2 + ((z / 1000 - d.z) / d.rz) ** 2 < 1)) return false;
  if (Math.hypot(x - COLD.x, z - COLD.z) < COLD.far) return false;
  return [[40, 0], [-40, 0], [0, 40], [0, -40]].every(([a, b]) => Math.abs(surfaceAt(field, x + a!, z + b!) - y) < 5);
}

/** Up to this many cells away trees are drawn with more triangles, about 70 and not 20: beyond, they are a few pixels high. */
const NEAR_CELLS = 4;

/** Something that stands in a field: a place on the map, a size, m, and a turn, rad. */
interface Marker { x: number; y: number; z: number; size: number; turn: number; shed: boolean }

/** Trees and sheds round the aircraft. Scenery only: nothing collides with them. */
class Markers {
  readonly root = new Group();
  private readonly near: InstancedMesh;
  private readonly far: InstancedMesh;
  private readonly sheds: InstancedMesh;
  /** What stands in each cell in reach. Looking at the ground for all of them again, every 500 m, would hold up the picture. */
  private readonly cells = new Map<number, { i: number; j: number; things: Marker[] }>();
  private cellX = NaN;
  private cellZ = NaN;

  /** `clear` keeps scenery off the airbase. */
  constructor(private readonly clear: (x: number, z: number) => boolean, private readonly field: Airfield) {
    const make = (geometry: BufferGeometry, material: MeshLambertMaterial, reach: number): InstancedMesh => {
      const mesh = new InstancedMesh(geometry, material, (reach * 2 + 1) ** 2 * PER_CELL);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.root.add(mesh);
      return mesh;
    };
    const leaves = treeMaterial();
    this.near = make(treeShape(1), leaves, NEAR_CELLS);
    this.far = make(treeShape(2), leaves, CELL_REACH);
    this.sheds = make(new BoxGeometry(1, 0.5, 0.7).translate(0, 0.25, 0), new MeshLambertMaterial({ color: 0xc3bcae }), CELL_REACH);
  }

  private fill(i: number, j: number): Marker[] {
    const things: Marker[] = [];
    for (let k = 0; k < PER_CELL; k++) {
      const h = hash(i, j, k);
      const [x, z] = [(i + (h & 255) / 255 - 0.5) * CELL, (j + ((h >>> 8) & 255) / 255 - 0.5) * CELL];
      if (this.clear(x, z) || !isPlain(this.field, x, z)) continue;
      things.push({ x, y: surfaceAt(this.field, x, z) - 0.3, z, size: 9 + ((h >>> 16) & 15), turn: (h >>> 20) & 7, shed: h >>> 29 === 0 });
    }
    return things;
  }

  update(x: number, z: number): void {
    const cx = Math.round(x / CELL);
    const cz = Math.round(z / CELL);
    if (cx === this.cellX && cz === this.cellZ) return;
    this.cellX = cx;
    this.cellZ = cz;
    this.root.position.set(cx * CELL, 0, cz * CELL);
    for (const [key, { i, j }] of this.cells) if (Math.max(Math.abs(i - cx), Math.abs(j - cz)) > CELL_REACH) this.cells.delete(key);
    this.near.count = this.far.count = this.sheds.count = 0;
    for (let i = cx - CELL_REACH; i <= cx + CELL_REACH; i++) {
      for (let j = cz - CELL_REACH; j <= cz + CELL_REACH; j++) {
        const key = i * 65_536 + j;
        let cell = this.cells.get(key);
        if (!cell) this.cells.set(key, cell = { i, j, things: this.fill(i, j) });
        const trees = Math.max(Math.abs(i - cx), Math.abs(j - cz)) <= NEAR_CELLS ? this.near : this.far;
        for (const { x: ex, y, z: ez, size, turn, shed } of cell.things) {
          const mesh = shed ? this.sheds : trees;
          scratchPosition.set(ex - cx * CELL, y, ez - cz * CELL);
          mesh.setMatrixAt(mesh.count++, scratchMatrix.compose(scratchPosition, scratchTurn.setFromAxisAngle(UP, turn), scratchScale.setScalar(size)));
        }
      }
    }
    for (const mesh of [this.near, this.far, this.sheds]) sendUsed(mesh);
  }
}

const UP = new Vector3(0, 1, 0);
const scratchPosition = new Vector3();
const scratchScale = new Vector3();
const scratchTurn = new Quaternion();
const scratchMatrix = new Matrix4();

export class Environment {
  readonly palette = createPalette();
  private readonly land: Land;
  private readonly sky = createSky(this.palette);
  private readonly markers: Markers;
  readonly airbase: Airbase;
  private readonly bases: readonly Airbase[];
  private readonly light: (time: DayTime) => void;
  readonly sunlight = new Sunlight(Object.fromEntries(Object.entries(LIGHT).map(([time, { sun }]) => [time, sun])), (heights, water) => this.land.relief.take(heights, water));
  readonly clouds = new Clouds(this.palette);
  /** What smooth paint, metal and glass show of the sky and the land, one picture for each time of day. */
  private readonly airs = new Map<DayTime, Air>();
  private readonly mirrored = new Map<DayTime, WebGLRenderTarget>();
  private time: DayTime = 'afternoon';
  private level: Graphics = 'low';

  constructor(private readonly renderer: WebGLRenderer, private readonly scene: Scene, field: Airfield) {
    // Clear approaches too, and the road that leads away.
    const near = (x: number, z: number): boolean => field.runways.some((r) =>
      Math.abs(x - middleOf(r).x) < 170 && z > r.minZ - 1500 && z < r.maxZ + 1500);
    this.markers = new Markers((x, z) => inOutline(field.boundary, x, z) || near(x, z) || isPaved(field, x, z) || (field.others ?? []).some((o) => Math.hypot(x - o.x, z - o.z) < 3500), field);
    this.land = new Land(renderer, field, this.palette, (x, z) => surfaceAt(field, x, z));
    this.airbase = new Airbase(field, this.palette);
    this.bases = [this.airbase, ...(field.others ?? []).map((o) => new Airbase(o.field, this.palette, o))];
    this.light = addDaylight(scene);
    scene.add(this.land.root, this.sky, this.clouds.root, this.markers.root, ...this.bases.map((b) => b.root));
    for (const root of this.scenery) root.traverse((part) => {
      if (part instanceof Mesh) for (const m of [part.material].flat()) if (m instanceof MeshLambertMaterial) takeSun(m);
    });
  }

  /** What the shade of a jet can fall on. */
  get scenery(): Object3D[] {
    return [this.land.root, this.markers.root, ...this.bases.map((b) => b.root)];
  }

  /** Low has neither clouds nor reflections. */
  set graphics(level: Graphics) {
    this.level = level;
    this.clouds.quality = level === 'low' ? null : level;
    this.sunlight.clouds = level !== 'low';
    this.land.rich = level !== 'low';
    this.mirror();
  }

  private mirror(): void {
    if (this.level === 'low') { this.scene.environment = null; return; }
    // All at once, while the game loads: later each would hold up the picture.
    if (!this.mirrored.size) {
      const before = this.renderer.getRenderTarget();
      const maker = new PMREMGenerator(this.renderer);
      const round = new Scene();
      round.add(mirrorSky(this.palette));
      for (const time of Object.keys(LIGHT) as DayTime[]) {
        this.takeSky(time);
        this.mirrored.set(time, maker.fromScene(round, 0, 1, 200));
      }
      maker.dispose();
      this.takeSky(this.time);
      this.renderer.setRenderTarget(before);
    }
    this.scene.environment = this.mirrored.get(this.time)!.texture;
  }

  private airAt(time: DayTime): Air {
    let air = this.airs.get(time);
    if (!air) this.airs.set(time, air = airOf(LIGHT[time].sun, LIGHT[time].mist, LIGHT[time].power));
    return air;
  }
  private takeSky(time: DayTime): void {
    const { palette } = this;
    takeAir(palette, this.airAt(time));
    palette.uSun.value.copy(LIGHT[time].sun);
    palette.uTint.value.copy(LIGHT[time].ground);
  }

  /** Draw the clouds for a picture from this camera, just before the scene. */
  drawClouds(camera: PerspectiveCamera): void {
    this.clouds.draw(this.renderer, camera);
  }

  setTime(time: DayTime): void {
    const { palette } = this;
    this.time = time;
    const { horizon, glow, zenith, sun, mist, power, earth } = LIGHT[time];
    const air = this.airAt(time);
    this.takeSky(time);
    palette.uHorizon.value.copy(horizon);
    palette.uGlow.value.copy(glow);
    palette.uZenith.value.copy(zenith);
    palette.uNight.value = darkness.value = NIGHT[time];
    for (const base of this.bases) base.setLight(sun, NIGHT[time]);
    this.light(time);
    this.scene.fog!.color.copy(horizonAt(air, 0));
    this.sunlight.setTime(time, sun);
    const up = new Color().setRGB(...sunThrough(3, sun.y, mist));
    const sky = horizonAt(air, 0).lerp(zenith, 0.45);
    this.clouds.setLight(up.multiplyScalar(power * 0.74), sky.clone().multiplyScalar(0.8), sky.clone().multiplyScalar(0.42).lerp(earth, 0.25));
    this.mirror();
  }

  /** Keep the endless scenery centred on the camera. Returns whether all the land it needs is there. */
  update(camera: Vector3): boolean {
    this.sky.position.copy(camera);
    this.sunlight.update(performance.now() / 1000);
    (this.scene.fog as FogExp2).density = Math.exp(-Math.max(0, camera.y) / (HAZE_HEIGHT * 1000));
    this.markers.update(camera.x, camera.z);
    for (const base of this.bases) base.update(camera);
    return this.land.update(camera, performance.now() / 1000, GROUND_SNAP);
  }

  drawMap(size: number, tell: (from: number, pixels: Uint8ClampedArray<ArrayBuffer>) => void): void {
    this.land.drawMap(size, tell);
  }

  /** The land round the airbase, kept for good. Done when there is enough for a first picture; the finest follows by itself. */
  async begin(eye: Vector3): Promise<void> {
    const all = this.prepare(eye).then(() => this.land.pin());
    while (!this.land.rough) await Promise.race([all, new Promise((done) => setTimeout(done, 8))]);
  }

  /** The land as seen from a spot, all of it. */
  async prepare(eye: Vector3): Promise<void> {
    while (!this.land.update(eye, 0, GROUND_SNAP, 30)) await new Promise((done) => setTimeout(done, 8));
  }
}
