import { type InstancedBufferAttribute, ShaderChunk, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { readSettings } from '../src/input/settings';
import '../src/render/film';
import { createPalette } from '../src/render/haze';
import { type Puff, Puffs } from '../src/render/puffs';

describe('smoke and fire', () => {
  const puff = (x: number, life = 2): Puff => ({ at: new Vector3(x, 0, 0), velocity: new Vector3(), life, from: 1, to: 2, pale: 0, heat: 0, thick: 1, drag: 1, rise: 0, slow: 0 });

  it('sends only new puffs to the graphics card, in one piece', () => {
    const puffs = new Puffs(createPalette());
    const born = puffs.mesh.geometry.getAttribute('born') as InstancedBufferAttribute;
    for (let i = 0; i < 5; i++) puffs.add(puff(i));
    expect(born.updateRanges).toEqual([{ start: 0, count: 20 }]);
    expect(born.getX(4)).toBe(4);
    expect(puffs.mesh.geometry.instanceCount).toBe(5);
  });

  it('draws nothing once the last one is gone, and never more than there is room for', () => {
    const puffs = new Puffs(createPalette());
    puffs.add(puff(0, 1));
    puffs.add(puff(0, 3));
    puffs.step(2);
    expect(puffs.mesh.geometry.instanceCount).toBe(2);
    puffs.step(1.1);
    expect(puffs.mesh.geometry.instanceCount).toBe(0);
    const room = puffs.mesh.geometry.getAttribute('born').count;
    for (let i = 0; i < room + 7; i++) puffs.add(puff(i));
    expect(puffs.mesh.geometry.instanceCount).toBe(room);
    expect(puffs.mesh.geometry.getAttribute('born').getX(6)).toBe(room + 6);
  });

  it('never takes the root of a colour below nothing, which would draw black dots along edges', () => {
    expect(ShaderChunk.colorspace_pars_fragment).toContain('pow( max( value.rgb, 0.0 ), vec3( 0.41666 ) )');
  });

  it('keeps the chosen graphics, and leaves it to the card when there is none', () => {
    expect([null, '{"graphics":"low"}', '{"graphics":"ultra"}'].map((json) => readSettings(json).graphics)).toEqual([null, 'low', null]);
  });
});
