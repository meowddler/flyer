import {
  DoubleSide, HalfFloatType, type InstancedMesh, LinearFilter, LinearMipmapLinearFilter, type Material, Matrix4, Mesh, NoBlending, type Object3D, OrthographicCamera,
  type PerspectiveCamera, type Quaternion, RGFormat, Scene, ShaderChunk, ShaderMaterial, Sphere, Vector3, Vector4, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { type Airfield, inBuilding, surfaceAt } from '../sim/airfield';
import { ownCompile, SUN_GLSL, sunUniforms } from './sunlight';

/*
 * The shade that jets throw. Each jet is drawn as the sun sees it into a small picture of its own: how much of the light it stops, and how near to
 * the sun each part is. Everything that is lit looks itself up in the two pictures. The sun is a disc and not a point, so the edge of the shade
 * grows softer with the way behind the jet, and high up nothing is left of it. Nothing else throws a shade this way: that of buildings is painted.
 */

/** Jets that throw a shade: the player's, and the enemy's. */
const JETS = 2;
/** Pixels across each picture. The enemy is seldom as near. */
const SIZE = [1024, 512] as const;
/** What is drawn into them. */
const LAYER = 1;
/** Further along the light than this nothing can be seen of it, m. */
export const REACH = 1500;
/** Eyes further from the shade than this see only a few pixels of it, m. */
const SEEN = 2500;
/** Eyes further than this from a jet and its shade see no difference if its picture is drawn anew only for every third picture of the game, m. */
const CLOSE = 500;
/** Up to here a jet's own parts shade each other in the picture, m from the eye. */
const OWN_SEEN = 450;
/** How much of the light on level ground is the sun's: as dark as the painted shade of the buildings. */
const SUN_SHARE = 0.61;

/** Shared by every material that shows shade. */
const uniforms = {
  uJetMap0: { value: null as unknown }, uJetMap1: { value: null as unknown },
  /** From a place seen from the camera to the picture: across it, -1 to 1, and m behind the middle of the jet. */
  uJetTo: { value: Array.from({ length: JETS }, () => new Matrix4()) },
  /** Half its width, m, how dark, how far along the light, m, and the size of its pixels, m. */
  uJetIs: { value: Array.from({ length: JETS }, () => new Vector4(1, 0, 0, 1)) },
  /** Each jet from the camera, m, and the square of how far from the line behind it its shade can be. */
  uJetAt: { value: Array.from({ length: JETS }, () => new Vector4()) },
  /** The way to the sun. */
  uJetSun: { value: new Vector3() },
  /** How much of the sky the player's jet hides from the ground right under it. */
  uJetSky: { value: 0 },
  /** The way its nose points, seen from above, and half its span and length, m. */
  uJetLies: { value: new Vector4(0, -1, 5, 8) },
  /** How wide a pixel of the screen is, 1 m away. */
  uPixel: { value: 0.001 },
};
export const shadeUniforms = uniforms;

/** `jetSun`: how much of the sun reaches a place `to`, seen from the camera, past the jets: 0 to 1. `jetSky`: the same for the light of the sky on the ground. */
export const JET_SHADE_GLSL = /* glsl */ `
      #ifndef JET_SHADE
      float jetSun(vec3 to) { return 1.0; }
      float jetGround(vec3 to, vec3 n, vec3 sun) { return 1.0; }
      #else
      uniform sampler2D uJetMap0;
      uniform sampler2D uJetMap1;
      uniform mat4 uJetTo[${JETS}];
      uniform vec4 uJetIs[${JETS}];
      uniform vec4 uJetAt[${JETS}];
      uniform vec3 uJetSun;
      uniform float uJetSky;
      uniform vec4 uJetLies;
      uniform float uPixel;
      // Is a part of the jet between this place and the sun? Smooth between the pixels of the picture.
      float jetBefore(sampler2D map, vec2 at, float deep, float size) {
        vec2 p = clamp(at * 0.5 + 0.5, 0.0, 1.0) * size - 0.5;
        ivec2 c = ivec2(floor(p));
        vec2 f = p - floor(p);
        ivec2 most = ivec2(int(size) - 1);
        vec4 near = vec4(texelFetch(map, clamp(c, ivec2(0), most), 0).g, texelFetch(map, clamp(c + ivec2(1, 0), ivec2(0), most), 0).g,
          texelFetch(map, clamp(c + ivec2(0, 1), ivec2(0), most), 0).g, texelFetch(map, clamp(c + 1, ivec2(0), most), 0).g);
        vec4 hid = step(vec4(64.0 - deep), near);
        return mix(mix(hid.x, hid.y, f.x), mix(hid.z, hid.w, f.x), f.y);
      }
      float jetHides(sampler2D map, vec4 is, vec3 p, float away) {
        // The sun is 0.53 degrees wide. Nothing is sharper than a pixel of the screen.
        float soft = max(max(p.z, 0.0) * 0.0093, away * uPixel * 1.5);
        if (is.y <= 0.0 || p.z < -is.x || p.z > is.z || max(abs(p.x), abs(p.y)) > 1.0 + soft / is.x) return 0.0;
        float wide = max(soft * 0.5, is.w * 0.8) / is.x;
        float sum = 0.0;
        if (p.z < is.x) {
          // Beside the jet, and on it: only what is nearer to the sun counts.
          float size = 2.0 * is.x / is.w;
          for (int i = 0; i < 4; i++) {
            float a = 0.6 + float(i) * 1.5708;
            sum += jetBefore(map, p.xy + vec2(cos(a), sin(a)) * wide * 0.62, p.z - 0.05, size);
          }
          sum *= 0.25;
        } else {
          float level = max(0.0, log2(wide * is.x * 0.75 / is.w));
          float edge = exp2(level) * is.w / is.x;
          for (int i = 0; i < 8; i++) {
            float a = float(i) * 2.39996;
            vec2 at = p.xy + vec2(cos(a), sin(a)) * wide * sqrt((float(i) + 0.5) / 8.0);
            vec2 in2 = clamp((1.0 + edge - abs(at)) / edge, 0.0, 1.0);
            sum += textureLod(map, at * 0.5 + 0.5, level).r * in2.x * in2.y;
          }
          sum *= 0.125;
        }
        return sum * is.y * (1.0 - smoothstep(0.65, 1.0, p.z / is.z));
      }
      float jetSun(vec3 to) {
        // Nearly every pixel is nowhere near the beam behind a jet, and must cost next to nothing.
        float lit = 1.0;
        vec3 c = cross(to - uJetAt[0].xyz, uJetSun);
        if (dot(c, c) < uJetAt[0].w) lit = 1.0 - jetHides(uJetMap0, uJetIs[0], (uJetTo[0] * vec4(to, 1.0)).xyz, length(to));
        c = cross(to - uJetAt[1].xyz, uJetSun);
        if (dot(c, c) < uJetAt[1].w) lit *= 1.0 - jetHides(uJetMap1, uJetIs[1], (uJetTo[1] * vec4(to, 1.0)).xyz, length(to));
        return lit;
      }
      float jetSky(vec3 to) {
        vec3 off = to - uJetAt[0].xyz;
        if (uJetSky <= 0.0 || off.y > 0.0 || dot(off, off) > 500.0) return 1.0;
        vec2 on = vec2(dot(off.xz, vec2(-uJetLies.y, uJetLies.x)), dot(off.xz, uJetLies.xy)) / uJetLies.zw;
        return 1.0 - uJetSky * (1.0 - smoothstep(0.1, 1.05, length(on))) * (1.0 - smoothstep(1.0, 9.0, -off.y));
      }
      // For the ground, whose normal is n, with the sun in this direction.
      float jetGround(vec3 to, vec3 n, vec3 sun) {
        float lit = jetSun(to);
        return (lit < 1.0 ? 1.0 - ${SUN_SHARE.toFixed(2)} * (1.0 - lit) * smoothstep(0.0, 0.07, dot(n, sun)) : 1.0) * jetSky(to);
      }
      #endif`;

const LIT = 'getDirectionalLightInfo( directionalLight, directLight );';
/** Let one of three's own lit materials show the shade of the jets. Its other changes stay. */
export function takeShade<T extends Material>(material: T): T {
  if (material.userData['shaded'] || !('isMeshStandardMaterial' in material || 'isMeshLambertMaterial' in material)) return material;
  material.userData['shaded'] = true;
  const own = material.onBeforeCompile;
  const key = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey() : own.toString();
  material.onBeforeCompile = (shader, renderer) => {
    own.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms, sunUniforms);
    if (!ShaderChunk.lights_fragment_begin.includes(LIT)) throw new Error('This version of three lights its materials in another way');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `#define JET_SHADE\n${JET_SHADE_GLSL}\n${SUN_GLSL}\nvoid main() {`)
      .replace('#include <lights_fragment_begin>', `
        // Moved out along the surface's normal, or it would shade itself.
        vec3 jetPlace = (-vViewPosition + normalize(normal) * 0.05) * mat3(viewMatrix);
        float jetLight = jetSun(jetPlace) * sunAt(cameraPosition + jetPlace);
        ${ShaderChunk.lights_fragment_begin.replace(LIT, `${LIT}\n\t\tdirectLight.color *= jetLight;`)}`);
  };
  material.customProgramCacheKey = () => `${key} shade`;
  return material;
}

/** The same material, showing the shade of the jets. */
const twins = new WeakMap<Material, Material>();
function twinOf(material: Material): Material {
  let twin = twins.get(material);
  if (twin) return twin;
  if (material instanceof ShaderMaterial) {
    // The same numbers, not copies of them.
    const { uniforms: shared } = material;
    material.uniforms = {};
    twin = material.clone();
    (twin as ShaderMaterial).uniforms = material.uniforms = shared;
    (twin as ShaderMaterial).defines = { ...material.defines, JET_SHADE: '' };
  } else {
    twin = material.clone();
    // `takeShade` asks for mountains and clouds itself.
    twin.onBeforeCompile = ownCompile(material);
    if (Object.hasOwn(material, 'customProgramCacheKey')) twin.customProgramCacheKey = material.customProgramCacheKey;
    takeShade(twin);
  }
  twins.set(material, twin);
  return twin;
}

/** Build a shader of ours anew with other `#define`s, and its twin with it. */
export function define(material: ShaderMaterial, defines: Record<string, string>): void {
  const twin = twins.get(material) as ShaderMaterial | undefined;
  material.defines = defines;
  material.needsUpdate = true;
  if (!twin) return;
  twin.defines = { ...defines, JET_SHADE: '' };
  twin.needsUpdate = true;
}

/**
 * The scenery that can show shade. A weak graphics card takes a sixth longer for a picture when every pixel only has the sums for it, so each piece
 * has them only while the shade of a jet touches it.
 */
class Scenery {
  private readonly shaded = new Map<Mesh, Material>();
  private readonly balls = new WeakMap<Mesh, { center: Vector3; radius: number }>();

  constructor(private readonly roots: readonly Object3D[]) {}

  /** `touches` says whether the shade of a jet can reach into a ball. */
  update(touches: (center: Vector3, radius: number) => boolean): void {
    for (const root of this.roots) this.visit(root, touches);
    for (const [mesh, plain] of this.shaded) if (!this.touched.has(mesh)) {
      mesh.material = plain;
      this.shaded.delete(mesh);
    }
    this.touched.clear();
  }

  private readonly touched = new Set<Mesh>();
  private visit(thing: Object3D, touches: (center: Vector3, radius: number) => boolean): void {
    if (!thing.visible) return;
    if (thing instanceof Mesh && (this.shaded.has(thing) || canShow(thing.material as Material))) {
      const { center, radius } = this.ballOf(thing);
      if (touches(center, radius)) {
        this.touched.add(thing);
        if (!this.shaded.has(thing)) {
          this.shaded.set(thing, thing.material as Material);
          thing.material = twinOf(thing.material as Material);
        }
      }
    }
    for (const child of thing.children) this.visit(child, touches);
  }

  private ballOf(mesh: Mesh): { center: Vector3; radius: number } {
    let ball = this.balls.get(mesh);
    if (ball) return ball;
    // What moves along with the camera is everywhere.
    if (!mesh.frustumCulled) ball = { center: new Vector3(), radius: Infinity };
    else {
      const own = (mesh as Partial<InstancedMesh>).isInstancedMesh ? (mesh as unknown as InstancedMesh).boundingSphere : mesh.geometry.boundingSphere;
      if (!own) mesh.geometry.computeBoundingSphere();
      mesh.updateWorldMatrix(true, false);
      const { center, radius } = (own ?? mesh.geometry.boundingSphere!).clone().applyMatrix4(mesh.matrixWorld);
      ball = { center, radius };
    }
    this.balls.set(mesh, ball);
    return ball;
  }
}
const canShow = (material: Material): boolean => material instanceof ShaderMaterial ? 'uJetIs' in material.uniforms : 'isMeshLambertMaterial' in material;

/** Parts that never show from the sun, or are glass, fire or people: they throw no shade. */
const NO_SHADE = new Set(['crew', 'file-cockpit', 'instruments']);
/** Let what is solid of a thing throw shade, and all of it show shade. */
export function giveShade(thing: Object3D, skip: Object3D | undefined = undefined): void {
  const visit = (part: Object3D, casts: boolean): void => {
    casts &&= part !== skip && !NO_SHADE.has(part.name);
    if (part instanceof Mesh) {
      const materials = [part.material].flat() as Material[];
      materials.forEach(takeShade);
      if (casts && !materials.some((m) => m.transparent)) part.layers.enable(LAYER);
    }
    for (const child of part.children) visit(child, casts);
  };
  visit(thing, true);
}

/** Half as wide as the picture of a jet must be, m from its origin. */
export function reachOf(root: Object3D): number {
  let most = 0;
  const [home, place, ball] = [new Matrix4(), new Matrix4(), new Sphere()];
  root.updateWorldMatrix(true, true);
  home.copy(root.matrixWorld).invert();
  const corner = new Vector3();
  root.traverse((part) => {
    if (!(part instanceof Mesh) || !part.layers.isEnabled(LAYER)) return;
    place.multiplyMatrices(home, part.matrixWorld);
    const { geometry } = part as Mesh;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    if (ball.copy(geometry.boundingSphere!).applyMatrix4(place).center.length() + ball.radius <= most) return;
    const at = geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) most = Math.max(most, corner.fromBufferAttribute(at, i).applyMatrix4(place).length());
  });
  return most;
}

/** How far along the light from `at` the land is, m, or null. */
export function wayToLand(ground: (x: number, z: number) => number, at: Vector3, sun: Vector3): number | null {
  const over = (way: number): number => at.y - sun.y * way - ground(at.x - sun.x * way, at.z - sun.z * way);
  let [before, way] = [0, 0];
  for (let i = 0; i < 60 && way < REACH; i++) {
    const gap = over(way);
    if (gap > 0.5) {
      before = way;
      // Land seldom rises faster than this towards the light.
      way += Math.max(3, gap * 0.6);
      continue;
    }
    // Between the last spot in the air and the first in the ground.
    for (let k = 0; k < 7; k++) {
      const middle = (before + way) / 2;
      if (over(middle) > 0) before = middle;
      else way = middle;
    }
    return way;
  }
  return null;
}

export interface ShadedJet { root: Object3D; position: Vector3; orientation: Quaternion; span: number; /** How much of it is under a roof, where there is no sun, 0 to 1. */ covered: number }

/** How much of a jet is under a roof, 0 to 1, from its nose to its tail, so that rolling out of a shelter brings its shade out bit by bit. */
export function roofOver(field: Airfield, { x, y, z }: Vector3, nose: Vector3): number {
  if (y - surfaceAt(field, x, z) > 6) return 0;
  let under = 0;
  for (let i = -5; i <= 5; i++) {
    const [a, b] = [x + nose.x * i * 1.5, z + nose.z * i * 1.5];
    if ([3, 5, 7, 9, 12, 15].some((up) => inBuilding(field, a, y + up, b))) under++;
  }
  return under / 11;
}

export class SunShade {
  /** How often a jet was drawn, for tests. */
  drawn = 0;
  private readonly scenery: Scenery;
  /** The beams behind the jets: from where, how wide, and how long, m. */
  private readonly beams = [0, 1].map(() => ({ from: new Vector3(), wide: 0, long: 0 }));
  private readonly targets: WebGLRenderTarget[];
  private readonly camera = new OrthographicCamera();
  private readonly scene = new Scene();
  private readonly size = new WeakMap<Object3D, number>();
  private readonly strength = [0, 0];
  /** Whose picture was drawn last, and how many pictures of the game ago. */
  private readonly last: { root: Object3D | null; age: number }[] = [{ root: null, age: 0 }, { root: null, age: 0 }];
  private readonly nose = new Vector3();
  private readonly spot = new Vector3();
  private readonly matrix = new Matrix4();

  /** `scenery` is what the shade can fall on besides the jets. */
  constructor(private readonly renderer: WebGLRenderer, private readonly ground: (x: number, z: number) => number, scenery: readonly Object3D[] = []) {
    this.scenery = new Scenery(scenery);
    this.targets = SIZE.map((size) => new WebGLRenderTarget(size, size, {
      type: HalfFloatType, format: RGFormat, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
    }));
    [uniforms.uJetMap0.value, uniforms.uJetMap1.value] = this.targets.map((t) => t.texture);
    this.camera.layers.set(LAYER);
    this.scene.overrideMaterial = new ShaderMaterial({
      side: DoubleSide, blending: NoBlending,
      uniforms: { uHalf: { value: 1 } },
      vertexShader: 'varying float vDeep; void main() { vec4 at = vec4(position, 1.0);\n#ifdef USE_INSTANCING\nat = instanceMatrix * at;\n#endif\nvec4 view = modelViewMatrix * at; vDeep = -view.z; gl_Position = projectionMatrix * view; }',
      // Nearness, so that where there is nothing is 0.
      fragmentShader: 'uniform float uHalf; varying float vDeep; void main() { gl_FragColor = vec4(1.0, 64.0 - (vDeep - uHalf), 0.0, 1.0); }',
    });
  }

  /** Draw the shade of the player's jet and the enemy's, or null, for a picture from this camera. */
  update(jets: readonly (ShadedJet | null)[], sun: Vector3, camera: PerspectiveCamera, height: number): void {
    uniforms.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
    for (const beam of this.beams) beam.long = 0;
    for (let i = 0; i < JETS; i++) this.cast(i, jets[i] ?? null, sun, camera.position);
    this.scenery.update((center, radius) => this.beams.some(({ from, wide, long }) => {
      if (long <= 0) return false;
      if (radius === Infinity) return true;
      const off = this.spot.copy(center).sub(from);
      const along = -off.dot(sun);
      return along > -radius - wide && along < long + radius && off.lengthSq() - along * along < (radius + wide) ** 2;
    }));
    const { uJetSky, uJetSun, uJetLies } = uniforms;
    uJetSun.value.copy(sun);
    const own = jets[0];
    uJetSky.value = 0;
    if (!own) return;
    const { position: at } = own;
    uJetSky.value = at.y - this.ground(at.x, at.z) < 9 ? 0.5 : 0;
    this.nose.set(0, 0, -1).applyQuaternion(own.orientation).setY(0).normalize();
    uJetLies.value.set(this.nose.x, this.nose.z, own.span * 0.42, this.sizeOf(own.root) * 0.85);
  }

  /** Make the shaders of all the scenery with shade on it, before a flight needs them. */
  async prepare(make: () => Promise<unknown>): Promise<void> {
    this.scenery.update(() => true);
    // It looks through the scene before it begins to wait.
    const made = make();
    this.scenery.update(() => false);
    await made;
  }

  /** From the seat the inside is lit in a way of its own: the player's own jet throws no shade there. */
  inSeat(seated: boolean): void {
    uniforms.uJetIs.value[0]!.y = seated ? 0 : this.strength[0]!;
  }

  private sizeOf(root: Object3D): number {
    let half = this.size.get(root);
    if (half === undefined) this.size.set(root, half = reachOf(root) * 1.03);
    return half;
  }

  private cast(i: number, jet: ShadedJet | null, sun: Vector3, eye: Vector3): void {
    const is = uniforms.uJetIs.value[i]!;
    const at = uniforms.uJetAt.value[i]!;
    this.strength[i] = is.y = at.w = 0;
    if (jet) at.set(jet.position.x - eye.x, jet.position.y - eye.y, jet.position.z - eye.z, 0);
    if (!jet || jet.covered >= 1) return;
    const { root, position } = jet;
    const half = this.sizeOf(root);
    const land = wayToLand(this.ground, position, sun);
    const away = position.distanceTo(eye);
    const falls = land === null ? Infinity : this.spot.copy(position).addScaledVector(sun, -land).distanceTo(eye);
    if (falls > SEEN && away > OWN_SEEN) return;
    const target = this.targets[i]!;
    const { camera, scene, renderer } = this;
    camera.left = camera.bottom = -half;
    camera.right = camera.top = half;
    camera.near = 0;
    camera.far = 2 * half;
    camera.position.copy(position).addScaledVector(sun, half);
    camera.lookAt(position);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    (scene.overrideMaterial as ShaderMaterial).uniforms['uHalf']!.value = half;
    const last = this.last[i]!;
    if (last.root !== root || Math.min(away, falls) < CLOSE || ++last.age > 2) {
      // The jet stays where it hangs: it is only lent to this scene.
      scene.children = [root];
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(before);
      scene.children = [];
      this.drawn++;
      [last.root, last.age] = [root, 0];
    }
    // Behind the land that it falls on, there is none; a low sun draws it out.
    this.strength[i] = 1 - jet.covered;
    is.set(half, this.strength[i]!, Math.min(REACH, land === null ? REACH : (land * 1.2 + 30 + (half * 1.6) / Math.max(sun.y, 0.09)) / 0.65), (2 * half) / target.width);
    // The corners of the picture, and the softness of the furthest shade.
    at.w = (half * Math.SQRT2 + 10) ** 2;
    const beam = this.beams[i]!;
    beam.from.copy(position);
    // With nothing on the ground to see, only the jets show it.
    [beam.wide, beam.long] = [half * Math.SQRT2 + 10, falls > SEEN ? 0 : is.z];
    // From the camera's place to the picture. Taken from the difference, or the numbers would be too coarse far from the middle of the map.
    this.matrix.extractRotation(camera.matrixWorld).transpose();
    const off = this.spot.copy(eye).sub(position).applyMatrix4(this.matrix);
    uniforms.uJetTo.value[i]!.copy(this.matrix).setPosition(off).premultiply(new Matrix4().makeScale(1 / half, 1 / half, -1));
  }
}
