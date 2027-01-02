import {
  HalfFloatType, LinearMipmapLinearFilter, LinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RepeatWrapping, ShaderMaterial, type Texture, Vector4, WebGLRenderTarget, type WebGLRenderer,
} from 'three';

/** Pixels along each side of the picture. It repeats. */
const SIDE = 512;
/** So many waves run through it. */
const COUNT = 56;

/**
 * The waves in the picture: how often each fits along x and z, its height and where it starts. All whole numbers, so that it joins up. Most run with the wind, towards +x, the short ones more and more across it,
 * and the slope of all of them together is 1 on the mean (the root of the mean square), to be scaled by whoever draws them.
 */
export function swell(): Vector4[] {
  const waves: Vector4[] = [];
  let state = 20_011;
  const chance = (): number => (state = (state * 16_807) % 2_147_483_647) / 2_147_483_647;
  let slopes = 0;
  for (let n = 0; n < COUNT; n++) {
    const often = 3 * (64 / 3) ** ((n + chance()) / COUNT);
    const aside = (chance() + chance() + chance() - 1.5) * (0.7 + (0.9 * n) / COUNT);
    const [kx, kz] = [Math.round(often * Math.cos(aside)) || 1, Math.round(often * Math.sin(aside))];
    // Each size is about as steep as the next, as in a sea that the wind has blown over for a while; the longest lean a little less.
    const lean = 0.6 + 0.4 * Math.min(1, n / 14);
    waves.push(new Vector4(kx, kz, lean / Math.hypot(kx, kz), chance() * 2 * Math.PI));
    slopes += lean ** 2 / 2;
  }
  for (const wave of waves) wave.z /= Math.sqrt(slopes);
  return waves;
}

/** Red and green: the slope to the east and the south. Blue: its square, so that waves too small to be seen still spread the sun's light. Alpha: the height, for foam. */
export function swellMap(renderer: WebGLRenderer): Texture {
  const target = new WebGLRenderTarget(SIDE, SIDE, {
    type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: 8,
  });
  const sheet = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    depthTest: false, depthWrite: false, blending: NoBlending, uniforms: { uWaves: { value: swell() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.5, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec4 uWaves[${COUNT}];
      varying vec2 vUv;
      void main() {
        vec2 slope = vec2(0.0);
        float height = 0.0;
        for (int i = 0; i < ${COUNT}; i++) {
          vec4 w = uWaves[i];
          float turn = dot(w.xy, vUv) * 6.2831853 + w.w;
          // Crests are sharper than troughs.
          slope += w.xy * w.z * (cos(turn) - 0.35 * sin(2.0 * turn));
          height += w.z * length(w.xy) * sin(turn);
        }
        gl_FragColor = vec4(slope, dot(slope, slope), height);
      }`,
  }));
  sheet.frustumCulled = false;
  const fill = (): void => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(sheet, new OrthographicCamera());
    renderer.setRenderTarget(before);
  };
  fill();
  renderer.domElement.addEventListener('webglcontextrestored', () => setTimeout(fill));
  return target.texture;
}
