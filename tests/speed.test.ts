import { readFileSync } from 'node:fs';
import { BoxGeometry, BufferAttribute, type BufferGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { sendUsed, weld } from '../src/render/parts';

describe('drawing fast', () => {
  /** Every corner of every triangle, in order, with all that belongs to it. */
  const corners = (g: BufferGeometry): string[] => {
    const index = g.getIndex();
    const count = index?.count ?? g.getAttribute('position').count;
    return Array.from({ length: count }, (_, n) => Object.keys(g.attributes).map((name) => {
      const a = g.getAttribute(name) as BufferAttribute;
      return Array.from({ length: a.itemSize }, (_k, k) => a.getComponent(index ? index.getX(n) : n, k)).join(' ');
    }).join(' | '));
  };

  it('keeps equal corners once without changing a triangle', () => {
    const loose = new BoxGeometry(2, 3, 4, 5, 6, 7).toNonIndexed();
    const tight = weld(loose);
    expect(corners(tight)).toEqual(corners(loose));
    expect(tight.getAttribute('position').count).toBeLessThan(loose.getAttribute('position').count / 2);
    expect(corners(weld(tight))).toEqual(corners(loose));
  });

  it('sends only what is in use to the graphics card', () => {
    const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 10_000);
    mesh.setColorAt(0, new Color());
    mesh.setMatrixAt(2, new Matrix4());
    const before = mesh.instanceMatrix.version;
    mesh.count = 0;
    sendUsed(mesh);
    expect(mesh.instanceMatrix.version).toBe(before);
    mesh.count = 3;
    for (let k = 0; k < 2; k++) sendUsed(mesh);
    expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 48 }]);
    expect(mesh.instanceColor!.updateRanges).toEqual([{ start: 0, count: 9 }]);
  });

  it('compares neighbouring pixels only before the ways part, in the shaders that skip work', () => {
    // A plain texture read or fwidth inside a branch makes Windows work out every branch for every pixel, two to three times as slow on a weak card.
    for (const [file, from] of [['land', 'landMaterial('], ['vapour', 'precision highp sampler3D'], ['tarmac', 'this.material = new ShaderMaterial']] as const) {
      const code = readFileSync(`src/render/${file}.ts`, 'utf8');
      expect(code.slice(code.indexOf(from)).match(/\btexture(2D)?\(/g), file).toBeNull();
    }
  });
});

describe('the loading screen', () => {
  const page = readFileSync('index.html', 'utf8');

  it('is dark from the first picture on, before anything else has arrived', () => {
    const [style, body, script] = [page.indexOf('<style>'), page.indexOf('<body>'), page.indexOf('<script')];
    expect(style).toBeGreaterThan(0);
    expect(style).toBeLessThan(body);
    expect(page.slice(style, body)).toMatch(/html, body \{[^}]*background: #070d16/);
    expect(page.slice(body, body + 60)).toContain('id="boot"');
    expect(body).toBeLessThan(script);
    expect(page).toContain('<meta name="color-scheme" content="dark" />');
  });

  it('needs no other file', () => {
    expect(page.slice(0, page.indexOf('<canvas'))).not.toMatch(/url\(|<img|stylesheet/);
  });
});
