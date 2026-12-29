import {
  BackSide, BoxGeometry, BufferGeometry, Color, ConeGeometry, DirectionalLight, FogExp2, Group, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, PlaneGeometry, Quaternion, type Scene, ShaderMaterial,
  Vector2, Vector3,
} from 'three';

import type { DayTime } from '../input/settings';
import type { Airfield } from '../sim/airfield';
import { Airbase } from './airbase';

/** The sky, the haze and the light at one time of day. `glow` is the horizon towards the sun, `ground` tints the unlit ground. */
interface Light {
  horizon: Color; glow: Color; zenith: Color; sun: Vector3; sunlight: Color; sunPower: number; sky: Color; earth: Color; skyPower: number; ground: Color;
}
const LIGHT: Record<DayTime, Light> = {
  /** A low, pale gold sun in the east, and blue haze. */
  morning: {
    horizon: new Color(0xb4c3d6), glow: new Color(0xffe0ae), zenith: new Color(0x4579b0), sun: new Vector3(0.93, 0.27, -0.25).normalize(),
    sunlight: new Color(0xffdcae), sunPower: 3, sky: new Color(0xb4cbea), earth: new Color(0x5f6350), skyPower: 1.45, ground: new Color(0.86, 0.88, 0.86),
  },
  /** The sun well down in the south-west, warm and clear. */
  afternoon: {
    horizon: new Color(0xbccad2), glow: new Color(0xf6dcae), zenith: new Color(0x2c66a6), sun: new Vector3(-0.72, 0.55, 0.42).normalize(),
    sunlight: new Color(0xffe6bd), sunPower: 3.3, sky: new Color(0xbcd3ec), earth: new Color(0x6a6547), skyPower: 1.4, ground: new Color(1.08, 1, 0.86),
  },
  /** The sun going down in the south, and a pink sky across from it. */
  evening: {
    horizon: new Color(0xc49c92), glow: new Color(0xffa258), zenith: new Color(0x2c4a80), sun: new Vector3(-0.1, 0.1, 1).normalize(),
    sunlight: new Color(0xffa05c), sunPower: 4, sky: new Color(0x9aa9d2), earth: new Color(0x6b5a58), skyPower: 1.7, ground: new Color(0.62, 0.51, 0.5),
  },
};
const FOG_DENSITY = 3.4e-5;

const GROUND_RADIUS = 200_000;
/** The ground follows the camera in jumps of this size, keeping shader numbers small. */
const GROUND_SNAP = 10_000;

/** What the sky and the ground are painted with. */
const createPalette = () => ({
  uHorizon: { value: new Color() }, uGlow: { value: new Color() }, uZenith: { value: new Color() }, uSun: { value: new Vector3() }, uTint: { value: new Color() },
});
type Palette = ReturnType<typeof createPalette>;

/** Shared by the sky and the haze over the ground, so that they meet without a seam. */
const HORIZON_GLSL = /* glsl */ `
      uniform vec3 uHorizon;
      uniform vec3 uGlow;
      uniform vec3 uSun;
      vec3 horizon(vec3 to) {
        float facing = max(dot(normalize(to.xz + 1e-5), normalize(uSun.xz)), 0.0);
        return mix(uHorizon, uGlow, facing * facing);
      }`;

/**
 * Add the sun, the sky's light and the haze. Returns a way to set them for a time of day. Nothing casts shadows, so `inside` a cockpit
 * a low sun, which the seat and the walls would block, is held back.
 */
export function addDaylight(scene: Scene, inside = false): (time: DayTime) => void {
  const haze = new FogExp2(0, FOG_DENSITY);
  scene.fog = haze;
  const sun = new DirectionalLight();
  const sky = new HemisphereLight();
  scene.add(sun, sky);
  return (time) => {
    const light = LIGHT[time];
    haze.color.copy(light.horizon);
    sun.position.copy(light.sun);
    sun.color.copy(light.sunlight);
    const reach = inside ? Math.min(1, 0.15 + light.sun.y * 1.5) : 1;
    sun.intensity = light.sunPower * reach;
    sky.color.copy(light.sky);
    sky.groundColor.copy(light.earth);
    sky.intensity = light.skyPower + (1 - reach) * 0.4;
  };
}

/** Endless flat ground. Patches and grid lines at several scales show speed and height. */
function createGround(palette: Palette): { mesh: Mesh; offset: Vector2 } {
  // Vertices bunch up near the centre so interpolation stays precise there.
  const geometry = new PlaneGeometry(2, 2, 64, 64).rotateX(-Math.PI / 2);
  const p = geometry.attributes['position']!;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) ** 3 * GROUND_RADIUS, 0, p.getZ(i) ** 3 * GROUND_RADIUS);

  const offset = new Vector2();
  const material = new ShaderMaterial({
    uniforms: { ...palette, uOffset: { value: offset }, uFogDensity: { value: FOG_DENSITY } },
    vertexShader: /* glsl */ `
      varying vec2 vPlane;
      varying float vDepth;
      varying vec3 vTo;
      void main() {
        vPlane = position.xz;
        vTo = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vDepth = -view.z;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uOffset;
      uniform vec3 uTint;
      ${HORIZON_GLSL}
      uniform float uFogDensity;
      varying vec2 vPlane;
      varying float vDepth;
      varying vec3 vTo;

      float hash(vec2 c) {
        vec3 p = fract(vec3(c.xyx) * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      // Cells of random brightness with edges of the given softness, blurred
      // to at least a pixel and faded to the mean once smaller than that.
      float cells(float size, float softness) {
        vec2 p = vPlane / size;
        vec2 c = floor(p);
        vec2 width = fwidth(p);
        vec2 f = clamp((p - c - 0.5) / max(vec2(softness), width) + 0.5, 0.0, 1.0);
        c += uOffset / size;
        float v = mix(mix(hash(c), hash(c + vec2(1, 0)), f.x), mix(hash(c + vec2(0, 1)), hash(c + 1.0), f.x), f.y);
        return mix(v, 0.5, smoothstep(0.35, 1.0, max(width.x, width.y)));
      }

      float lines(float size, float halfWidth) {
        vec2 p = vPlane / size;
        vec2 width = fwidth(p);
        vec2 distance = abs(fract(p - 0.5) - 0.5);
        vec2 half2 = vec2(halfWidth / size);
        vec2 line = 1.0 - smoothstep(half2, half2 + width * 1.5, distance);
        // A line thinner than a pixel dims instead of shimmering.
        line *= clamp(half2 * 2.0 / max(width, 1e-6) + 0.12, 0.0, 1.0) * (1.0 - smoothstep(0.2, 0.6, width));
        return max(line.x, line.y);
      }

      void main() {
        float field = cells(250.0, 0.02);
        vec3 color = mix(vec3(0.075, 0.13, 0.045), vec3(0.2, 0.2, 0.085), field);
        color *= 0.75 + 0.5 * cells(2000.0, 1.0);
        color *= 0.82 + 0.36 * cells(20.0, 1.0);
        color = mix(color, vec3(0.34, 0.36, 0.3), 0.5 * lines(1000.0, 4.0));
        float fog = 1.0 - exp(-pow(vDepth * uFogDensity, 2.0));
        gl_FragColor = vec4(mix(color * uTint, horizon(vTo), fog), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  // Before the runway paint and everything standing on it.
  mesh.renderOrder = -0.9;
  return { mesh, offset };
}

function createSky(palette: Palette): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    uniforms: palette,
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      ${HORIZON_GLSL}
      varying vec3 vDirection;
      void main() {
        vec3 d = normalize(vDirection);
        vec3 color = mix(mix(horizon(d), uHorizon, smoothstep(0.0, 0.6, d.y)), uZenith, pow(clamp(d.y, 0.0, 1.0), 0.55));
        float s = max(dot(d, uSun), 0.0);
        color += vec3(1.0, 0.85, 0.6) * (0.18 * pow(s, 24.0) + 0.5 * pow(s, 600.0));
        color = mix(color, vec3(1.0, 0.98, 0.92), smoothstep(0.99985, 0.99992, s));
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new BoxGeometry(100, 100, 100), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

const CELL = 500;
const CELL_REACH = 15;
const PER_CELL = 3;

/** Trees and sheds around the aircraft. Scenery only: nothing collides with them. */
class Markers {
  readonly root = new Group();
  private readonly trees: InstancedMesh;
  private readonly sheds: InstancedMesh;
  private cellX = NaN;
  private cellZ = NaN;

  /** `clear` keeps scenery off the airbase. */
  constructor(private readonly clear: (x: number, z: number) => boolean) {
    const count = (CELL_REACH * 2 + 1) ** 2 * PER_CELL;
    const make = (geometry: BufferGeometry, color: number): InstancedMesh => {
      const mesh = new InstancedMesh(geometry, new MeshLambertMaterial({ color }), count);
      mesh.frustumCulled = false;
      this.root.add(mesh);
      return mesh;
    };
    this.trees = make(new ConeGeometry(0.34, 1, 6).translate(0, 0.5, 0), 0x2f5230);
    this.sheds = make(new BoxGeometry(1, 0.5, 0.7).translate(0, 0.25, 0), 0xc3bcae);
  }

  update(x: number, z: number): void {
    const cx = Math.round(x / CELL);
    const cz = Math.round(z / CELL);
    if (cx === this.cellX && cz === this.cellZ) return;
    this.cellX = cx;
    this.cellZ = cz;
    this.root.position.set(cx * CELL, 0, cz * CELL);
    let trees = 0;
    let sheds = 0;
    for (let i = -CELL_REACH; i <= CELL_REACH; i++) {
      for (let j = -CELL_REACH; j <= CELL_REACH; j++) {
        for (let k = 0; k < PER_CELL; k++) {
          const h = hash(cx + i, cz + j, k);
          const position = scratchPosition.set((i + (h & 255) / 255 - 0.5) * CELL, 0, (j + ((h >>> 8) & 255) / 255 - 0.5) * CELL);
          if (this.clear(cx * CELL + position.x, cz * CELL + position.z)) continue;
          const size = 9 + ((h >>> 16) & 15);
          scratchTurn.setFromAxisAngle(UP, (h >>> 20) & 7);
          scratchMatrix.compose(position, scratchTurn, scratchScale.setScalar(size));
          if (h >>> 29 === 0) this.sheds.setMatrixAt(sheds++, scratchMatrix);
          else this.trees.setMatrixAt(trees++, scratchMatrix);
        }
      }
    }
    this.trees.count = trees;
    this.sheds.count = sheds;
    this.trees.instanceMatrix.needsUpdate = true;
    this.sheds.instanceMatrix.needsUpdate = true;
  }
}

const UP = new Vector3(0, 1, 0);
const scratchPosition = new Vector3();
const scratchScale = new Vector3();
const scratchTurn = new Quaternion();
const scratchMatrix = new Matrix4();

function hash(x: number, z: number, k: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ Math.imul(k + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export class Environment {
  private readonly palette = createPalette();
  private readonly ground = createGround(this.palette);
  private readonly sky = createSky(this.palette);
  private readonly markers: Markers;
  private readonly airbase: Airbase;
  private readonly light: (time: DayTime) => void;

  constructor(scene: Scene, field: Airfield) {
    const { runway } = field;
    const east = Math.max(...field.buildings.map((b) => b.x + b.width));
    this.markers = new Markers((x, z) =>
      x > runway.minX - 150 && x < east + 60 && z > runway.minZ - 1500 && z < runway.maxZ + 1500);
    this.airbase = new Airbase(field);
    this.light = addDaylight(scene);
    scene.add(this.ground.mesh, this.sky, this.markers.root, this.airbase.root);
  }

  setTime(time: DayTime): void {
    const { palette } = this;
    const { horizon, glow, zenith, sun, ground } = LIGHT[time];
    palette.uHorizon.value.copy(horizon);
    palette.uGlow.value.copy(glow);
    palette.uZenith.value.copy(zenith);
    palette.uSun.value.copy(sun);
    palette.uTint.value.copy(ground);
    this.airbase.tint(ground);
    this.light(time);
  }

  /** Keep the endless scenery centred on the camera. */
  update(camera: Vector3): void {
    this.sky.position.copy(camera);
    const x = Math.round(camera.x / GROUND_SNAP) * GROUND_SNAP;
    const z = Math.round(camera.z / GROUND_SNAP) * GROUND_SNAP;
    this.ground.mesh.position.set(x, 0, z);
    this.ground.offset.set(x, z);
    this.markers.update(camera.x, camera.z);
    this.airbase.update(camera);
  }
}
