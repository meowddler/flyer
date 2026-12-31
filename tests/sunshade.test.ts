import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, ShaderChunk, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HOME_BASE } from '../src/data/airfields';
import { giveShade, reachOf, REACH, roofOver, takeShade, wayToLand } from '../src/render/sunshade';
import { surfaceAt } from '../src/sim/airfield';

const SUN = new Vector3(-0.72, 0.55, 0.42).normalize();

describe('where the shade of a jet falls', () => {
  it('lies away from the sun, further the higher the jet is', () => {
    for (const height of [2, 50, 400]) expect(wayToLand(() => 0, new Vector3(0, height, 0), SUN)!).toBeCloseTo(height / SUN.y, -0.5);
  });
  it('is found on a hillside, and not where there is no land in reach', () => {
    const hill = (x: number): number => Math.max(0, x * 0.5);
    const way = wayToLand(hill, new Vector3(0, 100, 0), SUN)!;
    expect(Math.abs(100 - SUN.y * way - hill(-SUN.x * way))).toBeLessThan(2);
    expect(wayToLand(() => 0, new Vector3(0, REACH, 0), SUN)).toBeNull();
  });
  it('is found all over the real land', () => {
    const ground = (x: number, z: number): number => surfaceAt(HOME_BASE, x, z);
    for (let i = 0; i < 200; i++) {
      const [x, z] = [8000 + 25_000 * Math.sin(i * 1.7), -6000 + 25_000 * Math.sin(i * 2.9)];
      const at = new Vector3(x, ground(x, z) + 60, z);
      const way = wayToLand(ground, at, SUN);
      if (way === null) continue;
      expect(Math.abs(at.y - SUN.y * way - ground(at.x - SUN.x * way, at.z - SUN.z * way))).toBeLessThan(6);
    }
  });
  it('comes out bit by bit as a jet rolls out of its hangar', () => {
    const hangar = HOME_BASE.buildings.find((b) => b.open)!;
    const a = (hangar.facing * Math.PI) / 180;
    const nose = new Vector3(Math.sin(a), 0, -Math.cos(a));
    const under = Array.from({ length: 60 }, (_, i) => roofOver(HOME_BASE, new Vector3(hangar.x + nose.x * i, 2, hangar.z + nose.z * i), nose));
    expect(under[0]).toBeGreaterThan(0.7);
    expect(under.at(-1)).toBe(0);
    under.slice(1).forEach((k, i) => { expect(Math.abs(k - under[i]!)).toBeLessThan(0.2); });
    expect(roofOver(HOME_BASE, new Vector3(hangar.x, 60, hangar.z), nose)).toBe(0);
  });
});

describe('what throws shade and shows it', () => {
  const box = (material = new MeshStandardMaterial(), at = 0): Mesh => { const m = new Mesh(new BoxGeometry(1, 1, 1), material); m.position.x = at; return m; };
  it('is what is solid, not the glass or the people', () => {
    const [jet, wing, pane, crew, pilot, inside, dash] = [new Group(), box(undefined, 4), box(new MeshStandardMaterial({ transparent: true }), 9), new Group(), box(undefined, 20), new Group(), box(undefined, 30)];
    crew.name = 'crew';
    jet.add(wing, pane, crew.add(pilot), inside.add(dash));
    giveShade(jet, inside);
    expect([wing, pane, pilot, dash].map((m) => m.layers.isEnabled(1))).toEqual([true, false, false, false]);
    // All of them can still be seen, and are shaded.
    expect([wing, pane, pilot, dash].every((m) => m.layers.isEnabled(0) && (m.material as MeshStandardMaterial).userData['shaded'])).toBe(true);
    expect(reachOf(jet)).toBeCloseTo(Math.hypot(4.5, 0.5, 0.5));
  });
  it('changes the sun in the light of this version of three, once, and keeps what a material changed before', () => {
    const material = new MeshLambertMaterial();
    material.onBeforeCompile = (shader) => { shader.fragmentShader = `// own\n${shader.fragmentShader}`; };
    const before = material.customProgramCacheKey();
    takeShade(takeShade(material));
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader: '', fragmentShader: 'void main() {\n#include <lights_fragment_begin>\n}' };
    material.onBeforeCompile(shader as never, null as never);
    expect(shader.fragmentShader).toContain('// own');
    expect(shader.fragmentShader.match(/directLight\.color \*= jetLight/g)!.length).toBe(ShaderChunk.lights_fragment_begin.split('getDirectionalLightInfo( directionalLight, directLight );').length - 1);
    expect(shader.uniforms['uJetMap0']).toBeDefined();
    expect(material.customProgramCacheKey()).not.toBe(before);
    // Two with other changes must not share a shader.
    const other = takeShade(new MeshLambertMaterial());
    expect(other.customProgramCacheKey()).not.toBe(material.customProgramCacheKey());
    expect(takeShade(new MeshBasicMaterial()).userData['shaded']).toBeUndefined();
  });
});
