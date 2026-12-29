import { CylinderGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { bridge, plain } from '../src/render/parts';

describe('a panel over a bay', () => {
  // A round body along z, 1 m in radius at z = -5 and 2 m at z = 5.
  const body = plain(new CylinderGeometry(2, 1, 10, 256, 1, true).rotateX(Math.PI / 2));

  it('follows the body between two places, just proud of it', () => {
    const position = bridge(body, { from: -1, to: 2, like: [-1, 2], angles: [0.3, 1.4], reach: 3 }).getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      expect(x).toBeGreaterThan(0);
      expect(y).toBeLessThan(0);
      expect(Math.hypot(x, y) - (1.5 + z / 10)).toBeCloseTo(0.004, 2);
    }
  });

  it('faces outwards on both sides', () => {
    for (const angles of [[0.3, 1.4], [-0.3, -1.4]] as [number, number][]) {
      const panel = bridge(body, { from: -1, to: 2, like: [-1, 2], angles, reach: 3 });
      const [position, normal] = [panel.getAttribute('position'), panel.getAttribute('normal')];
      for (let i = 0; i < position.count; i++) {
        expect(position.getX(i) * normal.getX(i) + position.getY(i) * normal.getY(i)).toBeGreaterThan(0);
      }
    }
  });

  it('carries on past the places it is copied from', () => {
    const position = bridge(body, { from: -4, to: 0, like: [0, 1], angles: [-0.2, 0.2], reach: 3 }).getAttribute('position');
    expect(Math.hypot(position.getX(0), position.getY(0))).toBeCloseTo(1.104, 2);
  });
});
