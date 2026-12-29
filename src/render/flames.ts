import { AdditiveBlending, Color, ConeGeometry, Group, Mesh, MeshBasicMaterial } from 'three';

export interface Flame {
  root: Group;
  update(afterburner: number, time: number): void;
}

/** An afterburner flame pointing back from the origin: a wide orange cone round a thin blue one. */
export function createFlame(radius: number, length: number): Flame {
  const root = new Group();
  const cone = (r: number, l: number, color: Color): void => {
    const geometry = new ConeGeometry(r, l, 16, 1, true).translate(0, l / 2, 0).rotateX(Math.PI / 2);
    root.add(new Mesh(geometry, new MeshBasicMaterial({
      color, transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false, fog: false,
    })));
  };
  cone(radius, length, new Color(1, 0.42, 0.12));
  cone(radius * 0.6, length * 0.6, new Color(0.65, 0.75, 1));
  return {
    root,
    update(afterburner, time) {
      const flicker = 0.92 + 0.08 * Math.sin(time * 70);
      root.visible = afterburner > 0.02;
      root.scale.set(0.8 + 0.2 * afterburner, 0.8 + 0.2 * afterburner, (0.35 + 0.65 * afterburner) * flicker);
    },
  };
}
