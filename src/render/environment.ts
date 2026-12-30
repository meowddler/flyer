import {
  BackSide, BoxGeometry, BufferGeometry, Color, DataTexture, DirectionalLight, FogExp2, Group, HemisphereLight,
  InstancedMesh, LinearFilter, Matrix4, Mesh, MeshLambertMaterial, PlaneGeometry, Quaternion, type Scene, ShaderMaterial,
  Vector2, Vector3, Vector4,
} from 'three';

import type { DayTime } from '../input/settings';
import { type Airfield, inOutline, isPaved, middleOf } from '../sim/airfield';
import { Airbase } from './airbase';
import { createPalette, FOG_DENSITY, HORIZON_GLSL, NOISE_GLSL, type Palette } from './haze';
import { groundTexture } from './tarmac';
import { hash, treeMaterial, treeShape } from './trees';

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
/** How much the lamps count. */
const NIGHT: Record<DayTime, number> = { morning: 0, afternoon: 0, evening: 1 };

const GROUND_RADIUS = 200_000;
/** The ground follows the camera in jumps of this size, keeping shader numbers small. */
const GROUND_SNAP = 10_000;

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

/** Where the base's own mown grass is, softened at the edge: a picture seen from above, and the ground it covers. */
function baseMask(field: Airfield): { map: DataTexture; box: Vector4 } {
  const size = 512;
  const [xs, zs] = [field.boundary.map((p) => p[0]), field.boundary.map((p) => p[1])];
  const [x0, z0] = [Math.min(...xs) - 40, Math.min(...zs) - 40];
  const [w, d] = [Math.max(...xs) + 40 - x0, Math.max(...zs) + 40 - z0];
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const [x, z] = [x0 + ((i + 0.5) / size) * w, z0 + ((j + 0.5) / size) * d];
    if (inOutline(field.boundary, x, z)) data[(j * size + i) * 4] = 255;
    if (inOutline(field.homes, x, z)) data[(j * size + i) * 4 + 1] = 255;
  }
  const map = new DataTexture(data, size, size);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return { map, box: new Vector4(x0, z0, w, d) };
}

/** Endless flat ground: farmland, and grass inside the airbase. Patches at several scales show speed and height. */
function createGround(palette: Palette, field: Airfield): { mesh: Mesh; offset: Vector2 } {
  // Vertices bunch up near the centre so interpolation stays precise there.
  const geometry = new PlaneGeometry(2, 2, 64, 64).rotateX(-Math.PI / 2);
  const p = geometry.attributes['position']!;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) ** 3 * GROUND_RADIUS, 0, p.getZ(i) ** 3 * GROUND_RADIUS);

  const offset = new Vector2();
  const base = baseMask(field);
  const material = new ShaderMaterial({
    uniforms: { ...palette, uOffset: { value: offset }, uFogDensity: { value: FOG_DENSITY }, uGrass: { value: groundTexture('grass') }, uBase: { value: base.map }, uBox: { value: base.box } },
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
      uniform sampler2D uGrass;
      uniform sampler2D uBase;
      uniform vec4 uBox;
      uniform vec3 uTint;
      ${HORIZON_GLSL}
      uniform float uFogDensity;
      varying vec2 vPlane;
      varying float vDepth;
      varying vec3 vTo;

      ${NOISE_GLSL}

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
        vec2 at = vPlane + uOffset;
        vec2 seen = (at - uBox.xy) / uBox.zw;
        vec2 own = all(lessThan(abs(seen - 0.5), vec2(0.5))) ? texture2D(uBase, seen).rg : vec2(0.0);
        float inside = smoothstep(0.35, 0.65, own.r);

        float field = cells(250.0, 0.02);
        vec3 farm = mix(vec3(0.075, 0.13, 0.045), vec3(0.2, 0.2, 0.085), field);
        farm *= 0.82 + 0.36 * cells(20.0, 1.0);
        farm = mix(farm, vec3(0.34, 0.36, 0.3), 0.5 * lines(1000.0, 4.0));

        // Airfield grass: dry and green in turn, mown in stripes, greener where people water it.
        float dry = cells(140.0, 1.0) * 0.5 + cells(38.0, 1.0) * 0.35 + cells(9.0, 1.0) * 0.15;
        vec3 lawn = mix(vec3(0.085, 0.13, 0.04), vec3(0.205, 0.19, 0.085), smoothstep(0.25, 0.75, dry));
        lawn = mix(lawn, vec3(0.08, 0.145, 0.042) * (0.75 + 0.5 * dry), 0.6 * own.g);
        float stripe = vPlane.x / 18.0;
        lawn *= 1.0 + 0.07 * (step(0.5, fract(stripe)) - 0.5) * (1.0 - smoothstep(0.05, 0.4, fwidth(stripe))) * (1.0 - own.g);

        vec3 color = mix(farm, lawn, inside) * (0.75 + 0.5 * cells(2000.0, 1.0));
        // Blades close by, tufts further off.
        vec3 mean = textureLod(uGrass, vec2(0.5), 12.0).rgb;
        vec2 turned = vec2(vPlane.x * 0.8 - vPlane.y * 0.6, vPlane.x * 0.6 + vPlane.y * 0.8);
        vec3 blades = texture2D(uGrass, vPlane / 2.5).rgb / mean;
        vec3 tufts = texture2D(uGrass, turned / 12.5).rgb / mean;
        color *= mix(vec3(1.0), blades, 0.75 * exp(-vDepth / 60.0)) * mix(vec3(1.0), tufts, 0.7 * exp(-vDepth / 450.0));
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

/** Trees and sheds round the aircraft. Scenery only: nothing collides with them. */
class Markers {
  readonly root = new Group();
  private readonly trees: InstancedMesh;
  private readonly sheds: InstancedMesh;
  private cellX = NaN;
  private cellZ = NaN;

  /** `clear` keeps scenery off the airbase. */
  constructor(private readonly clear: (x: number, z: number) => boolean) {
    const count = (CELL_REACH * 2 + 1) ** 2 * PER_CELL;
    const make = (geometry: BufferGeometry, material: MeshLambertMaterial): InstancedMesh => {
      const mesh = new InstancedMesh(geometry, material, count);
      mesh.frustumCulled = false;
      this.root.add(mesh);
      return mesh;
    };
    this.trees = make(treeShape(), treeMaterial());
    this.sheds = make(new BoxGeometry(1, 0.5, 0.7).translate(0, 0.25, 0), new MeshLambertMaterial({ color: 0xc3bcae }));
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

export class Environment {
  private readonly palette = createPalette();
  private readonly ground: ReturnType<typeof createGround>;
  private readonly sky = createSky(this.palette);
  private readonly markers: Markers;
  readonly airbase: Airbase;
  private readonly light: (time: DayTime) => void;

  constructor(scene: Scene, field: Airfield) {
    // Clear approaches too, and the road that leads away.
    const near = (x: number, z: number): boolean => field.runways.some((r) =>
      Math.abs(x - middleOf(r).x) < 170 && z > r.minZ - 1500 && z < r.maxZ + 1500);
    this.markers = new Markers((x, z) => inOutline(field.boundary, x, z) || near(x, z) || isPaved(field, x, z));
    this.ground = createGround(this.palette, field);
    this.airbase = new Airbase(field, this.palette);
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
    palette.uNight.value = NIGHT[time];
    this.airbase.setLight(sun, NIGHT[time]);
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
