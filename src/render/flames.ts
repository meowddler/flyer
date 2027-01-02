import { AddEquation, CustomBlending, CylinderGeometry, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial } from 'three';

export interface Flame {
  root: Group;
  update(afterburner: number, time: number): void;
}

/** How wide the space is in which a flame is worked out, in radii of its nozzle. */
const ROOM = 1.5;
const STEPS = 14;
/** The same for all flames: how dark it is, 0 to 1. By day most of a flame is too faint to see against the sky. */
export const darkness = { value: 0 };

const shape = new CylinderGeometry(ROOM, ROOM, 1, 20, 1).rotateX(Math.PI / 2).translate(0, 0, 0.5);

/**
 * An afterburner's flame pointing back from the origin: burning gas with no hard edge, worked out along each line of sight. The gas leaves faster
 * than sound and is squeezed and let go again and again, which lights up a row of shock diamonds, each weaker than the one before.
 */
export function createFlame(radius: number, length: number): Flame {
  const uniforms = { uPower: { value: 0 }, uTime: { value: 0 }, uLong: { value: length / radius }, uNight: darkness };
  const material = new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    // The brighter the gas, the less is seen through it.
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      varying vec3 vAt;
      varying vec3 vEye;
      void main() {
        vAt = position;
        vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower;
      uniform float uTime;
      uniform float uLong;
      uniform float uNight;
      varying vec3 vAt;
      varying vec3 vEye;
      void main() {
        // In nozzle radii, the way through: from this side of the room to the other.
        vec3 stretch = vec3(1.0, 1.0, uLong);
        vec3 way = normalize((vAt - vEye) * stretch) / stretch;
        float a = dot(way.xy, way.xy);
        float b = dot(vAt.xy, way.xy);
        float far = a > 1e-5 ? (-b + sqrt(max(b * b - a * (dot(vAt.xy, vAt.xy) - ${(ROOM * ROOM).toFixed(2)}), 0.0))) / a : 1e3;
        if (abs(way.z) > 1e-5) far = min(far, ((way.z > 0.0 ? 1.0 : 0.0) - vAt.z) / way.z);
        float part = max(far, 0.0) / ${STEPS.toFixed(1)};
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec3 sum = vec3(0.0);
        for (int i = 0; i < ${STEPS}; i++) {
          vec3 p = vAt + way * part * (float(i) + grain);
          float r = length(p.xy);
          // Never past either end, where the sums below have no answer.
          float z = clamp(p.z, 0.0, 1.0);
          // Licks that run back with the gas, and more of them towards the end.
          float lick = sin(z * 31.0 - uTime * 83.0 + p.x * 3.0) * sin(z * 17.0 - uTime * 61.0 + p.y * 4.0 + 1.7);
          float wide = (0.8 - 0.28 * z) * (1.0 + 0.16 * lick * z);
          float body = exp(-pow(r / wide, 2.0) * 2.6) * pow(1.0 - z, 1.3) * smoothstep(0.0, 0.03, z);
          // Blue and violet where it leaves the nozzle, orange behind.
          vec3 hue = mix(vec3(0.5, 0.36, 1.0), vec3(1.0, 0.36, 0.09), smoothstep(0.02, 0.38, z));
          sum += hue * body * (0.36 + 0.16 * lick) * (0.75 + 0.9 * uNight);
          // The diamonds stand still behind the nozzle, 2.5 radii apart.
          float row = z * uLong / 2.5;
          float off = abs(fract(row) - 0.5) * 2.0;
          float slim = 0.42 * (1.0 - off) + 0.05;
          float gem = exp(-pow(r / slim, 2.0) * 2.0) * (1.0 - 0.75 * off) * exp(-row * 0.4) * (1.0 - z);
          sum += mix(vec3(1.0, 0.72, 0.62), vec3(1.0, 0.62, 0.26), smoothstep(0.0, 0.4, z)) * gem * (4.2 + 0.12 * lick);
        }
        sum *= part * uPower * 2.3;
        float bright = max(sum.r, max(sum.g, sum.b));
        if (bright < 0.004) { discard; return; }
        gl_FragColor = vec4(sum, 1.0 - exp(-bright * 1.5));
        #include <colorspace_fragment>
      }`,
  });
  const root = new Group();
  const gas = new Mesh(shape, material);
  gas.name = 'flame';
  root.add(gas);
  return {
    root,
    update(afterburner, time) {
      root.visible = afterburner > 0.02;
      uniforms.uPower.value = 0.35 + 0.65 * afterburner;
      // Kept small, or the licks would come in steps after a long flight.
      uniforms.uTime.value = time % 628.318;
      const long = length * (0.4 + 0.6 * afterburner) * (0.985 + 0.015 * Math.sin(time * 70));
      uniforms.uLong.value = long / radius;
      root.scale.set(radius, radius, long);
    },
  };
}
