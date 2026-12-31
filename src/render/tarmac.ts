import {
  AddEquation, BufferGeometry, CustomBlending, DoubleSide, Float32BufferAttribute, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, type Quaternion, RepeatWrapping, ShaderMaterial, SRGBColorSpace,
  SrcAlphaFactor, type Texture, TextureLoader, Vector2, Vector3, ZeroFactor,
} from 'three';
import { ARCH_BOARD, type Airfield, type Building, floorOf, middleOf, pavementOf, roadsOf, SHOULDER, type Spot } from '../sim/airfield';
import { FOG_DENSITY, HORIZON_GLSL, NOISE_GLSL, type Palette } from './haze';
import { markingsOf } from './markings';
import { weld } from './parts';

/** Above this a jet throws no shade that anyone would see, m. */
const SHADE_HEIGHT = 120;

/** How far, and which way, the shade of something one metre tall falls. A sun on the horizon would throw it for miles. */
function awayFrom(sun: Vector3): Vector2 {
  const flat = Math.hypot(sun.x, sun.z) || 1;
  const long = Math.min(4.5, flat / Math.max(sun.y, 0.05));
  return new Vector2((-sun.x / flat) * long, (-sun.z / flat) * long);
}

/** Everything flat lies exactly on the ground. Counted as a hair nearer to the eye, it wins over the grass, but not over a hill in front (depth is reversed: nearer is more). */
const LIFT_GLSL = 'gl_Position.z *= 1.004;';

/** What a painted shape is made of. The shader knows them by number. */
const KIND = { concrete: 0, runway: 1, road: 2, white: 3, yellow: 4, dirt: 5, shade: 6, lamp: 7 } as const;
type Kind = keyof typeof KIND;

/** CC0 photographs from Poly Haven, see `CREDITS.md`. */
export function groundTexture(name: 'asphalt' | 'concrete' | 'grass'): Texture {
  const texture = new TextureLoader().load(`${import.meta.env.BASE_URL}textures/${name}.jpg`);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const signedArea = (shape: readonly Spot[]): number => shape.reduce((sum, [x, z], i) => {
  const next = shape[(i + 1) % shape.length]!;
  return sum + x * next[1] - next[0] * z;
}, 0);
export const middleOfShape = (shape: readonly Spot[]): Spot => [0, 1].map((k) => shape.reduce((sum, p) => sum + p[k]!, 0) / shape.length) as [number, number];
/** Seen from above, all go round the same way. */
const wound = (shape: readonly Spot[]): readonly Spot[] => (signedArea(shape) < 0 ? shape : [...shape].reverse());

/** The smallest convex shape round some spots. */
export function hull(spots: readonly Spot[]): Spot[] {
  const sorted = [...spots].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: readonly Spot[]): Spot[] => {
    const out: Spot[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out.at(-2)!, out.at(-1)!];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** These stand in yards, where no dirt gathers round them. */
const ON_CONCRETE = new Set<Building['kind']>(['helicopter', 'armour', 'container', 'truck', 'plough']);

/** Collects flat shapes, drawn in the order they come. */
class Ground {
  private readonly position: number[] = [];
  /** What it is made of, and how much of it there is, 0 to 1. */
  private readonly stuff: number[] = [];

  private put(kind: Kind, ...corners: [Spot, number][]): void {
    for (const [[x, z], much] of corners) {
      this.position.push(x, 0, z);
      this.stuff.push(KIND[kind], much);
    }
  }

  fill(kind: Kind, shape: readonly Spot[], much = 1): void {
    const round = wound(shape);
    for (let i = 2; i < round.length; i++) this.put(kind, [round[0]!, much], [round[i - 1]!, much], [round[i]!, much]);
  }

  /** A border round a shape that fades outwards. */
  fringe(kind: Kind, shape: readonly Spot[], wide: number, much = 1): void {
    const round = wound(shape);
    const out = round.map((p, i): Spot => {
      const [a, b] = [round.at(i - 1)!, round[(i + 1) % round.length]!];
      const [la, lb] = [Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, Math.hypot(b[0] - p[0], b[1] - p[1]) || 1];
      const [na, nb]: [Spot, Spot] = [[-(p[1] - a[1]) / la, (p[0] - a[0]) / la], [-(b[1] - p[1]) / lb, (b[0] - p[0]) / lb]];
      const [x, z] = [na[0] + nb[0], na[1] + nb[1]];
      const k = wide / Math.max(0.6, (x * x + z * z) / 2);
      return [p[0] + x * k, p[1] + z * k];
    });
    round.forEach((p, i) => {
      const j = (i + 1) % round.length;
      this.put(kind, [p, much], [out[i]!, 0], [out[j]!, 0], [p, much], [out[j]!, 0], [round[j]!, much]);
    });
  }

  mesh(material: ShaderMaterial, order: number): Mesh<BufferGeometry, ShaderMaterial> {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('stuff', new Float32BufferAttribute(this.stuff, 2));
    const mesh = new Mesh(weld(geometry), material);
    mesh.renderOrder = order;
    return mesh;
  }
}

/** The shade under a low jet: a body and swept wings, thrown on the ground by the sun, softer and fainter with height. */
export class JetShade {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly away = new Vector2();
  private readonly ground = { value: 0 };
  private readonly soft = { value: 0 };
  private readonly dark = { value: 0 };

  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(1.5, 1.9).rotateX(-Math.PI / 2), new ShaderMaterial({
      depthWrite: false, side: DoubleSide,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      uniforms: { uAway: { value: this.away }, uGround: this.ground, uSoft: this.soft, uDark: this.dark },
      vertexShader: /* glsl */ `
        uniform vec2 uAway;
        uniform float uGround;
        varying vec2 vOn;
        void main() {
          vOn = position.xz;
          vec4 at = modelMatrix * vec4(position, 1.0);
          at.xz += uAway * (at.y - uGround);
          at.y = uGround;
          gl_Position = projectionMatrix * viewMatrix * at;
          ${LIFT_GLSL}
        }`,
      fragmentShader: /* glsl */ `
        uniform float uSoft;
        uniform float uDark;
        varying vec2 vOn;
        void main() {
          // In wing spans, the nose at -0.75.
          float x = abs(vOn.x);
          float z = vOn.y;
          float body = max(x - 0.075 * smoothstep(-0.78, -0.35, z), abs(z) - 0.72);
          float wing = max(max(x - 0.5, z - 0.3), (x * 0.95 - z - 0.22) * 0.72);
          float tail = max(max(x - 0.24, z - 0.68), (x * 0.8 - z + 0.42) * 0.78);
          gl_FragColor = vec4(0.004, 0.006, 0.012, uDark * (1.0 - smoothstep(-uSoft, uSoft, min(body, min(wing, tail)))));
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.renderOrder = -0.3;
    this.mesh.frustumCulled = false;
  }

  setSun(sun: Vector3): void {
    this.away.copy(awayFrom(sun));
  }

  /** `ground` is the height of the level ground below. */
  update(at: { x: number; y: number; z: number }, facing: Quaternion, span: number, ground = 0): void {
    const { mesh } = this;
    const up = at.y - ground;
    this.ground.value = ground;
    mesh.visible = up < SHADE_HEIGHT;
    mesh.position.set(at.x, at.y, at.z);
    mesh.quaternion.copy(facing);
    mesh.scale.setScalar(span);
    this.soft.value = 0.02 + up * 0.0025;
    this.dark.value = 0.62 * Math.max(0, 1 - up / SHADE_HEIGHT);
  }
}

/** Asphalt, concrete, paint, worn edges and shadows, all lying on the ground and drawn before anything that stands on it, so that none of it flickers. */
export class Tarmac {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  /** Redrawn for each time of day. */
  shadows: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly material: ShaderMaterial;

  constructor(private readonly field: Airfield, palette: Palette, private readonly trees: readonly { x: number; z: number; size: number }[]) {
    const strip = (i: number): Vector3 => {
      const r = field.runways[i];
      // One that is not there lies where nobody comes.
      return r ? new Vector3(middleOf(r).x, r.minZ, r.maxZ) : new Vector3(1e6, 0, 0);
    };
    this.material = new ShaderMaterial({
      depthWrite: false,
      // Blended without being "transparent", which would put it after the jets.
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      uniforms: {
        ...palette, uFogDensity: { value: FOG_DENSITY }, uAsphalt: { value: groundTexture('asphalt') }, uConcrete: { value: groundTexture('concrete') },
        uStrips: { value: [strip(0), strip(1)] }, uSnow: { value: field.snowy ? 1 : 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec2 stuff;
        varying vec2 vAt;
        varying vec2 vStuff;
        varying float vDepth;
        varying vec3 vTo;
        void main() {
          vAt = position.xz;
          vStuff = stuff;
          vTo = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vDepth = -view.z;
          gl_Position = projectionMatrix * view;
          ${LIFT_GLSL}
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAsphalt;
        uniform sampler2D uConcrete;
        uniform vec3 uTint;
        uniform vec3 uStrips[2];
        uniform float uFogDensity;
        uniform float uNight;
        uniform float uSnow;
        ${HORIZON_GLSL}
        ${NOISE_GLSL}
        varying vec2 vAt;
        varying vec2 vStuff;
        varying float vDepth;
        varying vec3 vTo;

        // From one pixel to the next, worked out before the ways part: where neighbouring pixels are compared inside a branch, every branch is worked out for every pixel.
        vec2 dx;
        vec2 dy;
        const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);
        // A photograph as light and dark round 1. Two sizes and a turn hide that it repeats.
        vec3 grain(sampler2D photo, float size) {
          float wide = size * 4.3;
          vec3 mean = textureLod(photo, vec2(0.5), 12.0).rgb;
          return textureGrad(photo, vAt / size, dx / size, dy / size).rgb / mean * mix(vec3(1.0), textureGrad(photo, TURN * vAt / wide, TURN * dx / wide, TURN * dy / wide).rgb / mean, 0.7);
        }
        // Lines this far apart. One thinner than a pixel dims instead of shimmering.
        float lines(float at, float spread, float apart, float wide) {
          float p = at / apart;
          float pixel = spread / apart;
          float d = abs(fract(p - 0.5) - 0.5);
          float half2 = wide * 0.5 / apart;
          return (1.0 - smoothstep(half2, half2 + pixel * 1.2, d)) * clamp(half2 * 2.0 / max(pixel, 1e-6), 0.0, 1.0);
        }
        // Black rubber where wheels touch down, and two faint tracks all along.
        float rubber() {
          float sum = 0.0;
          for (int i = 0; i < 2; i++) {
            float across = vAt.x - uStrips[i].x;
            if (abs(across) > 23.0 || vAt.y < uStrips[i].y || vAt.y > uStrips[i].z) continue;
            float in2 = min(vAt.y - uStrips[i].y, uStrips[i].z - vAt.y);
            float zone = smoothstep(130.0, 330.0, in2) * (1.0 - smoothstep(480.0, 1000.0, in2));
            float lane = exp(-pow((abs(across) - 2.6) / 3.4, 2.0));
            float streak = noise(vec2(across * 2.6, vAt.y / 70.0)) * 0.6 + noise(vec2(across * 7.0, vAt.y / 25.0)) * 0.4;
            sum += lane * (zone * smoothstep(0.2, 0.75, streak) * 0.95 + 0.14 * streak);
          }
          return min(sum, 0.9);
        }

        void main() {
          int kind = int(vStuff.x + 0.5);
          float much = vStuff.y;
          dx = dFdx(vAt);
          dy = dFdy(vAt);
          vec2 spread = abs(dx) + abs(dy);
          float broad = kind < 3 ? noise(vAt / 95.0) * 0.6 + noise(vAt / 27.0) * 0.4 : 0.0;
          // Shade and lamplight, over most of the base, need none of it.
          float fine = kind < 6 ? noise(vAt / 6.0) : 0.0;
          vec3 color = vec3(0.0);
          float alpha = 1.0;
          if (kind == 0) {
            // Poured in slabs, each a little different; some have been replaced.
            vec2 slab = floor(vAt / 6.0);
            float one = hash(slab);
            color = vec3(0.235, 0.228, 0.21) * grain(uConcrete, 6.0) * (0.86 + 0.16 * one + 0.2 * broad);
            float close = 1.0 - smoothstep(0.15, 0.5, (spread.x + spread.y) / 6.0);
            color *= mix(1.0, one > 0.965 ? 1.22 : one < 0.03 ? 0.8 : 1.0, close);
            float joint = max(lines(vAt.x, spread.x, 6.0, 0.07), lines(vAt.y, spread.y, 6.0, 0.07));
            color *= 1.0 - 0.55 * joint;
            float oil = smoothstep(0.76, 0.95, noise(vAt / 1.4 + 40.0) * 0.5 + noise(vAt / 11.0) * 0.55);
            color *= 1.0 - 0.32 * oil;
          } else if (kind == 1) {
            color = vec3(0.066, 0.068, 0.072) * grain(uAsphalt, 9.0) * (0.78 + 0.5 * broad);
            // Laid in lanes, with a seam between them, and mended here and there.
            color *= 1.0 - 0.3 * lines(vAt.x, spread.x, 7.62, 0.12);
            vec2 mend = floor(vec2(vAt.x / 7.62, vAt.y / 31.0));
            float fixed2 = hash(mend + 7.0);
            color *= fixed2 > 0.95 ? 0.7 : fixed2 < 0.04 ? 1.22 : 1.0;
          } else if (kind == 2) {
            color = vec3(0.085, 0.083, 0.08) * grain(uAsphalt, 7.0) * (0.8 + 0.5 * broad);
          } else if (kind == 3 || kind == 4) {
            color = kind == 3 ? vec3(0.72, 0.72, 0.68) : vec3(0.62, 0.39, 0.035);
            // Worn through where the asphalt is rough.
            float worn = noise(vAt * 2.3) * 0.45 + fine * 0.35 + textureGrad(uAsphalt, vAt / 9.0, dx / 9.0, dy / 9.0).g * 1.2;
            alpha = 0.93 * smoothstep(0.22, 0.6, worn + 0.1);
            color *= 0.85 + 0.2 * fine;
          } else if (kind == 5) {
            // Dust and dead grass along the edges.
            color = mix(vec3(0.17, 0.14, 0.085), vec3(0.14, 0.145, 0.06), fine) * (0.8 + 0.4 * noise(vAt));
            alpha = 0.85 * smoothstep(0.25, 0.95, much + (noise(vAt / 1.7) - 0.5) * 0.7 + (fine - 0.5) * 0.4) * step(0.001, much);
          } else if (kind == 6) {
            color = vec3(0.004, 0.006, 0.012);
            alpha = much * much;
          } else {
            color = vec3(1.0, 0.72, 0.36);
            alpha = uNight * 0.5 * much * much;
          }
          // Ploughed snow along the edges, and a little blown over what has been cleared.
          if (uSnow > 0.0) {
            vec3 white = vec3(0.7, 0.74, 0.8) * (0.86 + 0.2 * fine);
            if (kind == 5) color = mix(color, white, uSnow);
            else if (kind < 3) color = mix(color, white, uSnow * (kind == 1 ? 0.1 : 0.22) * smoothstep(0.5, 0.85, broad * 0.6 + noise(vAt / vec2(3.0, 9.0)) * 0.5));
          }
          if (kind == 1 || kind == 3) color = mix(color, vec3(0.012), rubber());
          float fog = 1.0 - exp(-pow(vDepth * uFogDensity, 2.0));
          vec3 lit = kind == 7 ? color : color * uTint * 1.12;
          gl_FragColor = vec4(mix(lit, horizon(vTo), fog), alpha * (kind >= 6 ? 1.0 - fog : 1.0));
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = this.lay().mesh(this.material, -0.5);
    this.shadows = new Ground().mesh(this.material, -0.4);
  }

  private lay(): Ground {
    const { field } = this;
    const ground = new Ground();
    const runways = field.runways.map((r): Spot[] => [[r.minX, r.maxZ], [r.maxX, r.maxZ], [r.maxX, r.minZ], [r.minX, r.minZ]]);
    const shoulders = field.runways.map((r): Spot[] => [
      [r.minX - SHOULDER, r.maxZ + 45], [r.maxX + SHOULDER, r.maxZ + 45], [r.maxX + SHOULDER, r.minZ - 45], [r.minX - SHOULDER, r.minZ - 45],
    ]);
    const [concrete, roads] = [pavementOf(field), roadsOf(field)];
    for (const b of field.buildings) if (!b.up && b.kind !== 'cavern' && b.kind !== 'wall' && b.kind !== 'mast' && b.kind !== 'arch' && !ON_CONCRETE.has(b.kind)) ground.fringe('dirt', floorOf(b), 3);
    for (const s of concrete) ground.fringe('dirt', s, 5);
    for (const s of shoulders) ground.fringe('dirt', s, 7);
    for (const s of roads) ground.fringe('dirt', s, 2.5);
    for (const s of roads) ground.fill('road', s);
    for (const s of concrete) ground.fill('concrete', s);
    for (const s of shoulders) ground.fill('road', s);
    for (const s of runways) ground.fill('runway', s);
    for (const { shape, color } of markingsOf(field)) ground.fill(color, shape);
    return ground;
  }

  /** The shade everything throws, for a sun in this direction. */
  shade(sun: Vector3): void {
    const ground = new Ground();
    const fall = awayFrom(sun);
    const away: Spot = [fall.x, fall.y];
    const long = fall.length();
    const dark = 0.78;
    const cast = (shape: readonly Spot[], height: number): void => {
      const whole = hull([...shape, ...shape.map(([x, z]): Spot => [x + away[0] * height, z + away[1] * height])]);
      ground.fill('shade', whole, dark);
      ground.fringe('shade', whole, 0.4 + height * 0.05, dark);
    };
    for (const b of this.field.buildings) {
      // Up on a slope there is no level ground to paint it on.
      if (b.up) continue;
      const top = ['shelter', 'radar', 'bunker', 'bank'].includes(b.kind) ? b.height * 0.8 : b.height;
      if (b.kind === 'mast') cast(floorOf({ ...b, width: 0.4, depth: 0.4 }), top);
      else if (b.kind === 'cavern') ground.fill('shade', floorOf(b), 0.6);
      else if (b.kind === 'arch') {
        // The board hangs in the air, so its shade lies away from it.
        const low = floorOf({ ...b, depth: 0.3 }).map(([x, z]): Spot => [x + away[0] * (top - ARCH_BOARD), z + away[1] * (top - ARCH_BOARD)]);
        ground.fill('shade', hull([...low, ...low.map(([x, z]): Spot => [x + away[0] * ARCH_BOARD, z + away[1] * ARCH_BOARD])]), dark);
      } else if (b.kind === 'helicopter') {
        // Its body, and the thin blades over it.
        cast(floorOf({ ...b, width: 2.8, depth: 13.5 }), 2.8);
        for (const turn of [0, 90]) cast(floorOf({ ...b, width: b.width, depth: 0.5, facing: b.facing - 23 + turn }).map(([x, z]): Spot => [x + away[0] * 4.6, z + away[1] * 4.6]), 0.1);
      } else if (b.open) this.openHangar(ground, b, away);
      else cast(floorOf(b), top);
      if (b.kind !== 'wall' && b.kind !== 'mast' && b.kind !== 'arch' && b.kind !== 'helicopter' && !b.open) ground.fringe('shade', floorOf(b), 2.5, 0.55);
      if (b.kind === 'mast') {
        // The pool of light before it.
        const a = (b.facing * Math.PI) / 180;
        const ring = (r: number): Spot[] => Array.from({ length: 20 }, (_, k): Spot => [
          b.x - Math.sin(a) * 26 + Math.cos((k * Math.PI) / 10) * r, b.z + Math.cos(a) * 26 + Math.sin((k * Math.PI) / 10) * r]);
        ground.fill('lamp', ring(6));
        ground.fringe('lamp', ring(6), 34);
      }
    }
    for (const { x, z, size } of this.trees) {
      const [r, up] = [size * 0.3, size * 0.55];
      const [cx, cz] = [x + away[0] * up, z + away[1] * up];
      const stretch = 1 + long * 0.35;
      const [ux, uz] = [away[0] / long, away[1] / long];
      const crown = (k: number): Spot[] => Array.from({ length: 8 }, (_, i): Spot => {
        const [c, s] = [Math.cos((i * Math.PI) / 4) * r * k * stretch, Math.sin((i * Math.PI) / 4) * r * k];
        return [cx + ux * c - uz * s, cz + uz * c + ux * s];
      });
      ground.fill('shade', crown(0.6), 0.6);
      ground.fringe('shade', crown(0.6), r * 0.55, 0.6);
    }
    const next = ground.mesh(this.material, -0.4);
    this.shadows.geometry.dispose();
    this.shadows.geometry = next.geometry;
  }

  /** Inside it is dim, and outside the shade falls as from any other. */
  private openHangar(ground: Ground, b: Building, away: Spot): void {
    const floor = floorOf(b);
    ground.fill('shade', floor, 0.6);
    const whole = hull([...floor, ...floor.map(([x, z]): Spot => [x + away[0] * b.height, z + away[1] * b.height])]);
    ground.fill('shade', whole, 0.76);
    ground.fringe('shade', whole, 1, 0.76);
  }
}
