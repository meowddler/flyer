import { Group, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HOME_BASE } from '../src/data/airfields';
import { Apron, DISTANCE, STAND } from '../src/render/apron';
import { isPaved } from '../src/sim/airfield';

const STAGE = { x: 48, y: 90, width: 980, height: 480 };
const make = (): { apron: Apron; jet: Group; scene: Scene } => {
  const [scene, jet] = [new Scene(), new Group()];
  const apron = new Apron(scene);
  apron.show(jet, 2.4);
  apron.update(STAGE, 1440, 810);
  return { apron, jet, scene };
};

describe('the jet on the apron', () => {
  it('stands on concrete, with room for the camera all round it', () => {
    for (const x of [-11, 11]) for (const z of [-11, 11]) expect(isPaved(HOME_BASE, STAND.x + x, STAND.z + z)).toBe(true);
    for (const b of HOME_BASE.buildings) {
      const gap = Math.hypot(Math.max(0, Math.abs(b.x - STAND.x) - b.width / 2 - 1), Math.max(0, Math.abs(b.z - STAND.z) - b.depth / 2 - 1));
      expect(gap).toBeGreaterThan(DISTANCE.max);
    }
  });

  it('turns only by hand, and never lets the camera into the ground or the jet', () => {
    const { apron } = make();
    const from = apron.camera.position.clone();
    for (let i = 0; i < 100; i++) apron.update(STAGE, 1440, 810);
    expect(apron.camera.position.distanceTo(from)).toBe(0);
    for (const [across, down, wheel] of [[60, -90, -1], [-45, 80, -1], [90, -70, 1], [10, 200, 1], [0, -300, -1]] as const) {
      for (let i = 0; i < 60; i++) {
        apron.drag(across, down);
        apron.scroll(wheel);
        apron.update(STAGE, 1440, 810);
        const { position } = apron.camera;
        expect(position.y).toBeGreaterThan(0.59);
        const distance = position.distanceTo(new Vector3(STAND.x, 2.4, STAND.z));
        expect(distance).toBeGreaterThan(DISTANCE.min - 0.01);
        expect(distance).toBeLessThan(DISTANCE.max + 0.01);
      }
    }
  });

  it('answers at once when dragged back from the lowest view', () => {
    const { apron } = make();
    for (let i = 0; i < 50; i++) {
      apron.drag(0, -50);
      apron.update(STAGE, 1440, 810);
    }
    const low = apron.camera.position.y;
    apron.drag(0, 10);
    apron.update(STAGE, 1440, 810);
    expect(apron.camera.position.y).toBeGreaterThan(low + 0.5);
  });

  it('keeps the whole jet in the free part of the window, from every side', () => {
    for (const [stage, width, height] of [[STAGE, 1440, 810], [{ x: 16, y: 80, width: 450, height: 200 }, 480, 800]] as const) {
      const { apron, jet } = make();
      for (let i = 0; i < 24; i++) {
        apron.drag(45, 0);
        apron.update(stage, width, height);
        jet.updateMatrixWorld(true);
        for (const [x, z] of [[0, -8.5], [0, 8.5], [-6, 3], [6, 3]] as const) {
          const across = ((new Vector3(x, 0, z).applyMatrix4(jet.matrixWorld).project(apron.camera).x + 1) / 2) * width;
          expect(across).toBeGreaterThan(stage.x - 10);
          expect(across).toBeLessThan(stage.x + stage.width + 10);
        }
      }
    }
  });

  it('leaves nothing behind when the jet goes', () => {
    const { apron, scene } = make();
    apron.show(null);
    expect(scene.children).toHaveLength(0);
  });
});
