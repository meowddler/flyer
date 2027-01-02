import {
  DataTexture, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, RepeatWrapping, ShaderMaterial, Vector3,
} from 'three';

import { FOG_DENSITY, HORIZON_GLSL, type Palette } from './haze';

/** The most puffs at one time. */
const MOST = 16_000;
/** Four different puffs on one sheet, this many pixels wide each. */
const WIDE = 128;

/** One puff of smoke or fire. Its whole life is worked out on the graphics card: here it is only written down once. */
export interface Puff {
  at: Vector3;
  velocity: Vector3;
  /** How long it lasts, s, and its size at first and in the end, m. */
  life: number; from: number; to: number;
  /** 0 is soot, 1 is white smoke. */
  pale: number;
  /** 1 is burning fuel, which cools into smoke. */
  heat: number;
  /** How much of what is behind it can be seen, 0 to 1. */
  thick: number;
  /** How fast the air stops it, 1/s, and how fast it rises, m/s. */
  drag: number; rise: number;
  /** How much of its life goes by before it can be seen in full. */
  slow: number;
}

/** Cauliflower shapes: how thick the smoke is (red), and which way its surface faces (green, blue). In alpha, billows that repeat without a seam, for what moves inside. */
function puffSheet(): DataTexture {
  const side = WIDE * 2;
  const hash = (x: number, y: number): number => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x: number, y: number, round = 1e9): number => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [f, g] = [x - i, y - j];
    const [u, v] = [f * f * (3 - 2 * f), g * g * (3 - 2 * g)];
    const [k, l] = [(i + 1) % round, (j + 1) % round];
    return (hash(i % round, j % round) * (1 - u) + hash(k, j % round) * u) * (1 - v) + (hash(i % round, l) * (1 - u) + hash(k, l) * u) * v;
  };
  const high = new Float32Array(side * side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const [u, v] = [((x % WIDE) + 0.5) / WIDE * 2 - 1, ((y % WIDE) + 0.5) / WIDE * 2 - 1];
    const which = (x >= WIDE ? 17 : 0) + (y >= WIDE ? 41 : 0);
    let billow = 0;
    for (let k = 0, size = 2.2, much = 0.5; k < 5; k++, size *= 2.1, much *= 0.52) billow += much * (1 - Math.abs(2 * noise(u * size + which + k * 9, v * size + which) - 1));
    const r = Math.hypot(u, v);
    // Nothing at the edge of its square, whatever the noise says.
    high[y * side + x] = Math.max(0, 1 - r * r - 0.85 * (1 - billow) * (0.35 + r)) * Math.min(1, (1 - r) * 6 > 0 ? (1 - r) * 6 : 0);
  }
  const data = new Uint8Array(side * side * 4);
  const at = (x: number, y: number): number => high[Math.min(side - 1, Math.max(0, y)) * side + Math.min(side - 1, Math.max(0, x))]!;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const n = (y * side + x) * 4;
    const slope = [at(x - 2, y) - at(x + 2, y), at(x, y - 2) - at(x, y + 2)].map((s) => Math.min(1, Math.max(-1, s * 4)));
    data[n] = Math.min(255, high[n / 4]! * 280);
    data[n + 1] = 127.5 + 127.5 * slope[0]!;
    data[n + 2] = 127.5 + 127.5 * slope[1]!;
    let inside = 0;
    for (let k = 0, size = 5, much = 0.5; k < 5; k++, size *= 2, much *= 0.55) inside += much * (1 - Math.abs(2 * noise((x / side) * size, (y / side) * size, size) - 1));
    data[n + 3] = 255 * Math.min(1, Math.max(0, (inside - 0.3) / 0.62));
  }
  const sheet = new DataTexture(data, side, side);
  sheet.wrapS = sheet.wrapT = RepeatWrapping;
  sheet.generateMipmaps = true;
  sheet.minFilter = LinearMipmapLinearFilter;
  sheet.magFilter = LinearFilter;
  sheet.needsUpdate = true;
  return sheet;
}

/** All smoke and fire, drawn in one go. New puffs take the place of the oldest. */
export class Puffs {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly born = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly motion = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly look = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly air = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly uniforms;
  private next = 0;
  private time = 0;
  /** When the last of them will be gone. */
  private until = 0;

  constructor(palette: Palette) {
    const geometry = new InstancedBufferGeometry();
    const square = new PlaneGeometry(1, 1);
    geometry.setIndex(square.index);
    geometry.setAttribute('position', square.getAttribute('position'));
    for (const [name, a] of Object.entries({ born: this.born, motion: this.motion, look: this.look, air: this.air })) geometry.setAttribute(name, a.setUsage(DynamicDrawUsage));
    geometry.instanceCount = 0;
    this.uniforms = { ...palette, uNow: { value: 0 }, uSheet: { value: puffSheet() }, uFogDensity: { value: FOG_DENSITY } };
    this.mesh = new Mesh(geometry, new ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 born;
        attribute vec4 motion;
        attribute vec4 look;
        attribute vec4 air;
        uniform float uNow;
        uniform vec3 uSun;
        varying vec2 vSheet;
        varying vec3 vToSun;
        varying vec3 vLook;
        varying vec3 vTo;
        varying float vAge;
        varying vec2 vInside;
        void main() {
          float since = uNow - born.w;
          float age = since / motion.w;
          // Gone: all four corners in one place outside the picture.
          if (motion.w <= 0.0 || age >= 1.0 || age < 0.0) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
          float seed = fract(born.w * 7.31 + born.x * 0.37 + born.z * 0.73 + float(gl_InstanceID) * 0.618034);
          // The air stops it, and it drifts upwards.
          vec3 at = born.xyz + motion.xyz * (1.0 - exp(-air.x * since)) / air.x;
          at.y += air.y * since;
          float size = mix(look.x, look.y, 1.0 - exp(-3.2 * age)) * (0.8 + 0.4 * fract(seed * 13.7));
          vTo = at - cameraPosition;
          vec3 seen = mat3(viewMatrix) * vTo;
          float turn = seed * 6.28 + (fract(seed * 5.3) - 0.5) * since * 1.1;
          mat2 roll = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
          float mirror = fract(seed * 3.1) > 0.5 ? 1.0 : -1.0;
          // One that the eye flies through melts away before it reaches it.
          float close = smoothstep(0.25, 1.1, -seen.z / size);
          seen.xy += roll * position.xy * size;
          gl_Position = projectionMatrix * vec4(seen, 1.0);
          vSheet = (vec2(position.x * mirror, position.y) + 0.5) * 0.5 + 0.5 * vec2(step(0.5, fract(seed * 11.0)), step(0.5, fract(seed * 23.0)));
          vec3 sun = mat3(viewMatrix) * uSun;
          sun.xy = sun.xy * roll;
          sun.x *= mirror;
          vToSun = sun;
          vLook = vec3(look.z, look.w, air.z * close * smoothstep(0.0, air.w, age + 0.3 * air.w));
          vAge = age;
          vInside = position.xy * (0.5 + 0.2 * fract(seed * 7.0)) + vec2(seed * 3.7, seed * 8.3 - age * 0.16);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uSheet;
        uniform vec3 uZenith;
        uniform float uNight;
        uniform float uFogDensity;
        ${HORIZON_GLSL}
        varying vec2 vSheet;
        varying vec3 vToSun;
        varying vec3 vLook;
        varying vec3 vTo;
        varying float vAge;
        varying vec2 vInside;
        void main() {
          float billow = texture2D(uSheet, vInside).a;
          vec4 puff = texture2D(uSheet, vSheet);
          // It wears away from its thin edge.
          float gone = vAge * vAge;
          float a = smoothstep(gone * 0.5, gone * 0.5 + 0.5, puff.r * (0.5 + billow)) * vLook.z * (1.0 - gone);
          if (a < 0.004) { discard; return; }
          vec3 n = vec3(puff.gb * 2.0 - 1.0, 0.0);
          n.xy += (fract(vSheet * 2.0) * 2.0 - 1.0) * 0.55;
          n.z = sqrt(max(0.05, 1.0 - dot(n.xy, n.xy)));
          // White smoke lets light through, soot does not.
          float lit = clamp(dot(normalize(n), vToSun) * mix(0.75, 0.5, vLook.x) + mix(0.25, 0.5, vLook.x), 0.0, 1.0);
          vec3 sun = mix(vec3(1.0), uGlow, 0.55 + 0.45 * uNight) * (1.15 - 0.35 * uNight);
          vec3 sky = mix(uHorizon, uZenith, 0.35) * 0.55;
          vec3 color = mix(vec3(0.085, 0.075, 0.066), vec3(0.74, 0.74, 0.75), vLook.x) * (sun * lit + sky) * (0.7 + 0.5 * billow);
          // Burning fuel: white hot, then orange, then dark red between the clouds of soot.
          if (vLook.y > 0.0) {
            float heat = clamp(vLook.y * (1.3 - 2.3 * vAge) - (0.45 + 1.3 * vAge) * (1.0 - billow) - 0.3 * (1.0 - puff.r), 0.0, 1.3);
            color += vec3(7.5, 2.3, 0.42) * pow(heat, 2.2) + vec3(0.0, 1.6, 1.5) * pow(heat, 7.0);
          }
          float away = length(vTo) * uFogDensity;
          gl_FragColor = vec4(mix(horizon(vTo), color, exp(-away * away)), a);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.name = 'puffs';
    // They are all over the sky.
    this.mesh.frustumCulled = false;
  }

  add({ at, velocity, life, from, to, pale, heat, thick, drag, rise, slow }: Puff): void {
    const i = this.next;
    this.next = (i + 1) % MOST;
    this.born.setXYZW(i, at.x, at.y, at.z, this.time);
    this.motion.setXYZW(i, velocity.x, velocity.y, velocity.z, life);
    this.look.setXYZW(i, from, to, pale, heat);
    this.air.setXYZW(i, Math.max(0.01, drag), rise, thick, slow);
    for (const a of [this.born, this.motion, this.look, this.air]) {
      // Only what is new goes to the card, in one piece where it can.
      const last = a.updateRanges[a.updateRanges.length - 1];
      if (last && last.start + last.count === i * 4) last.count += 4;
      else a.addUpdateRange(i * 4, 4);
      a.needsUpdate = true;
    }
    this.until = Math.max(this.until, this.time + life);
    this.mesh.geometry.instanceCount = Math.max(this.mesh.geometry.instanceCount, i + 1);
  }

  step(dt: number): void {
    this.time += dt;
    this.uniforms.uNow.value = this.time;
    if (this.time > this.until) this.mesh.geometry.instanceCount = this.next = 0;
  }

  clear(): void {
    this.until = this.time;
    this.mesh.geometry.instanceCount = this.next = 0;
  }
}
