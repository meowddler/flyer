import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MISSILE_FILE, shapeMissile } from '../src/render/missiles';
import { loadShapes } from './shapes';

describe('the missile model', () => {
  it('is one body and one fin at the tail, 3.4 m long, nose forward', async () => {
    const { body, fin, hinge } = shapeMissile((await loadShapes(`public/${MISSILE_FILE}`)).scene);
    const size = (g: typeof body): Vector3 => { g.computeBoundingBox(); return (g.boundingBox as Box3).getSize(new Vector3()); };
    expect(size(body).z).toBeCloseTo(3.4, 1);
    expect(size(body).x).toBeLessThan(0.35);
    expect(size(fin).z).toBeLessThan(0.4);
    expect(hinge.z).toBeGreaterThan(1.4);
    expect(hinge.x).toBeCloseTo(hinge.y, 3);
  });
});
