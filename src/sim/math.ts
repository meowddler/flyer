/**
 * Minimal vector and quaternion maths for the simulation.
 *
 * Axes (world and body): +X right, +Y up, -Z forward. Right-handed, metres,
 * seconds, radians. Functions write into `out` so a step allocates nothing.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const DEG = Math.PI / 180;

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const quat = (x = 0, y = 0, z = 0, w = 1): Quat => ({ x, y, z, w });

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function copyVec(out: Vec3, a: Vec3): Vec3 {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}

export function copyQuat(out: Quat, a: Quat): Quat {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  out.w = a.w;
  return out;
}

export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const length = (a: Vec3): number => Math.sqrt(dot(a, a));

export function addScaled(out: Vec3, a: Vec3, s: number): Vec3 {
  out.x += a.x * s;
  out.y += a.y * s;
  out.z += a.z * s;
  return out;
}

export function cross(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  const x = a.y * b.z - a.z * b.y;
  const y = a.z * b.x - a.x * b.z;
  const z = a.x * b.y - a.y * b.x;
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export function normalize(out: Vec3): Vec3 {
  const l = length(out);
  if (l > 1e-9) {
    out.x /= l;
    out.y /= l;
    out.z /= l;
  }
  return out;
}

/** Rotate `v` from body to world by `q`. */
export function rotate(out: Vec3, q: Quat, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  const x = v.x + q.w * tx + (q.y * tz - q.z * ty);
  const y = v.y + q.w * ty + (q.z * tx - q.x * tz);
  const z = v.z + q.w * tz + (q.x * ty - q.y * tx);
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

/** Rotate `v` from world to body by the inverse of `q`. */
export function rotateInverse(out: Vec3, q: Quat, v: Vec3): Vec3 {
  const tx = 2 * (v.y * q.z - v.z * q.y);
  const ty = 2 * (v.z * q.x - v.x * q.z);
  const tz = 2 * (v.x * q.y - v.y * q.x);
  const x = v.x + q.w * tx + (ty * q.z - tz * q.y);
  const y = v.y + q.w * ty + (tz * q.x - tx * q.z);
  const z = v.z + q.w * tz + (tx * q.y - ty * q.x);
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

/** Advance orientation `q` by body-frame angular velocity `w` over `dt`. */
export function integrateBodyRates(q: Quat, w: Vec3, dt: number): Quat {
  const rate = length(w);
  const angle = rate * dt;
  if (angle < 1e-12) return q;
  const s = Math.sin(angle / 2) / rate;
  const dx = w.x * s;
  const dy = w.y * s;
  const dz = w.z * s;
  const dw = Math.cos(angle / 2);
  const x = q.w * dx + q.x * dw + q.y * dz - q.z * dy;
  const y = q.w * dy - q.x * dz + q.y * dw + q.z * dx;
  const z = q.w * dz + q.x * dy - q.y * dx + q.z * dw;
  const ww = q.w * dw - q.x * dx - q.y * dy - q.z * dz;
  const n = 1 / Math.sqrt(x * x + y * y + z * z + ww * ww);
  q.x = x * n;
  q.y = y * n;
  q.z = z * n;
  q.w = ww * n;
  return q;
}

/** Heading clockwise from north (-Z), then nose-up pitch, then right roll. */
export function setFromHeadingPitchRoll(out: Quat, heading: number, pitch: number, roll: number): Quat {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  out.w = 1;
  integrateBodyRates(out, vec3(0, -heading, 0), 1);
  integrateBodyRates(out, vec3(pitch, 0, 0), 1);
  integrateBodyRates(out, vec3(0, 0, -roll), 1);
  return out;
}

/** Shortest-path normalised lerp, accurate for the tiny angles between two steps. */
export function nlerpQuat(out: Quat, a: Quat, b: Quat, t: number): Quat {
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const x = lerp(a.x, b.x * sign, t);
  const y = lerp(a.y, b.y * sign, t);
  const z = lerp(a.z, b.z * sign, t);
  const w = lerp(a.w, b.w * sign, t);
  const n = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  out.x = x * n;
  out.y = y * n;
  out.z = z * n;
  out.w = w * n;
  return out;
}

/** Piecewise-linear curve: [x, y] points with strictly increasing x. */
export type Curve = readonly (readonly [number, number])[];

/** Sample a curve, holding the end values outside its range. */
export function sampleCurve(curve: Curve, x: number): number {
  const first = curve[0]!;
  if (x <= first[0]) return first[1];
  for (let i = 1; i < curve.length; i++) {
    const b = curve[i]!;
    if (x <= b[0]) {
      const a = curve[i - 1]!;
      return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    }
  }
  return curve[curve.length - 1]![1];
}

/** Numbers from 0 up to 1 that look random and are the same again for the same seed (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
