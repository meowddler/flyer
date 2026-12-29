import {
  BackSide, BoxGeometry, BufferGeometry, Color, ConeGeometry, DirectionalLight, FogExp2, Group, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, PlaneGeometry, Quaternion, type Scene, ShaderMaterial,
  Vector2, Vector3,
} from 'three';

import type { Airfield } from '../sim/airfield';
import { Airbase } from './airbase';

const HORIZON = new Color(0xb9cfdf);
const ZENITH = new Color(0x2f6cae);
const SUN = new Vector3(0.45, 0.62, -0.5).normalize();
const FOG_DENSITY = 3.4e-5;

const GROUND_RADIUS = 200_000;
/** The ground follows the camera in jumps of this size, keeping shader numbers small. */
const GROUND_SNAP = 10_000;

/** The sun, the sky's light and the haze. */
export function addDaylight(scene: Scene): void {
  scene.fog = new FogExp2(HORIZON, FOG_DENSITY);
  const sun = new DirectionalLight(0xfff1dc, 2.6);
  sun.position.copy(SUN);
  scene.add(sun, new HemisphereLight(0xbfd8ee, 0x5a6045, 1.5));
}

/** Endless flat ground. Patches and grid lines at several scales show speed and height. */
function createGround(): { mesh: Mesh; offset: Vector2 } {
  // Vertices bunch up near the centre so interpolation stays precise there.
  const geometry = new PlaneGeometry(2, 2, 64, 64).rotateX(-Math.PI / 2);
  const p = geometry.attributes['position']!;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) ** 3 * GROUND_RADIUS, 0, p.getZ(i) ** 3 * GROUND_RADIUS);

  const offset = new Vector2();
  const material = new ShaderMaterial({
    uniforms: { uOffset: { value: offset }, uFogColor: { value: HORIZON }, uFogDensity: { value: FOG_DENSITY } },
    vertexShader: /* glsl */ `
      varying vec2 vPlane;
      varying float vDepth;
      void main() {
        vPlane = position.xz;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vDepth = -view.z;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uOffset;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vPlane;
      varying float vDepth;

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
        gl_FragColor = vec4(mix(color, uFogColor, fog), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  // Before the runway paint and everything standing on it.
  mesh.renderOrder = -0.9;
  return { mesh, offset };
}

function createSky(): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    uniforms: { uHorizon: { value: HORIZON }, uZenith: { value: ZENITH }, uSun: { value: SUN } },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizon;
      uniform vec3 uZenith;
      uniform vec3 uSun;
      varying vec3 vDirection;
      void main() {
        vec3 d = normalize(vDirection);
        vec3 color = mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), 0.55));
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
  private readonly ground = createGround();
  private readonly sky = createSky();
  private readonly markers: Markers;
  private readonly airbase: Airbase;

  constructor(scene: Scene, field: Airfield) {
    const { runway } = field;
    const east = Math.max(...field.buildings.map((b) => b.x + b.width));
    this.markers = new Markers((x, z) =>
      x > runway.minX - 150 && x < east + 60 && z > runway.minZ - 1500 && z < runway.maxZ + 1500);
    this.airbase = new Airbase(field);
    addDaylight(scene);
    scene.add(this.ground.mesh, this.sky, this.markers.root, this.airbase.root);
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
