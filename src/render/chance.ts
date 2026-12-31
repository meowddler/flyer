import {
  LinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RedFormat, RepeatWrapping, ShaderMaterial, type Texture, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { NOISE_GLSL } from './haze';

/** Numbers along each side of the table: enough for squares of 20 m all over the map. One byte each, 16 MB. */
const SIDE = 4096;

/**
 * The random numbers behind the fields, meadows, rock and snow, worked out once by the graphics card and then only looked up. They are those of `hash`
 * in `NOISE_GLSL` for whole numbers from -2048 to 2047, so the land looks as it does when every pixel works them out again, at a fraction of the cost.
 */
export function chanceTable(renderer: WebGLRenderer): Texture {
  const target = new WebGLRenderTarget(SIDE, SIDE, {
    format: RedFormat, depthBuffer: false, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping,
  });
  const sheet = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    depthTest: false, depthWrite: false, blending: NoBlending,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.5, 1.0); }',
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      void main() { gl_FragColor = vec4(hash(floor(gl_FragCoord.xy) - ${(SIDE / 2).toFixed(1)}), 0.0, 0.0, 1.0); }`,
  }));
  sheet.frustumCulled = false;
  const fill = (): void => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(sheet, new OrthographicCamera());
    renderer.setRenderTarget(before);
  };
  fill();
  // A graphics card that was reset has forgotten it.
  renderer.domElement.addEventListener('webglcontextrestored', () => setTimeout(fill));
  return target.texture;
}

/** `chanceAt` gives what lies between the four numbers round a place, and `softNoise` the same as `noise`, in one look at the table each. */
export const CHANCE_GLSL = /* glsl */ `
      uniform sampler2D uChance;
      float chanceAt(vec2 p) { return textureLod(uChance, (p + 0.5) / ${SIDE.toFixed(1)} + 0.5, 0.0).r; }
      float softNoise(vec2 p) {
        vec2 f = fract(p);
        return chanceAt(floor(p) + f * f * (3.0 - 2.0 * f));
      }`;
