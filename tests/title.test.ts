import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { onEscape, type Place, stepTo } from '../src/hud/pages';
import { CameraRig, PLAIN_VIEW } from '../src/render/cameras';
import { TitleView } from '../src/render/title';

const JET = new Vector3(0, 1.9, -60);
const [WIDTH, HEIGHT] = [1440, 810];
const STAGE = { x: 560, y: 0, width: 880, height: 810 };

/** The camera the flight begins with. */
const chase = (): PerspectiveCamera => {
  const rig = new CameraRig();
  rig.camera.aspect = WIDTH / HEIGHT;
  rig.update({
    position: JET, orientation: new CameraRig().camera.quaternion, velocity: { x: 0, y: 0, z: 0 }, airspeed: 0, alpha: 0, gear: 1, buffet: 0,
  }, PLAIN_VIEW, 0);
  return rig.camera;
};

describe('main screen camera', () => {
  it('ends exactly where the flight begins', () => {
    const [title, end] = [new TitleView(), chase()];
    title.update(0, JET, end, 1, STAGE, WIDTH, HEIGHT);
    end.updateProjectionMatrix();
    expect(title.camera.position.distanceTo(end.position)).toBeLessThan(1e-6);
    expect(title.camera.quaternion.angleTo(end.quaternion)).toBeLessThan(1e-6);
    title.camera.projectionMatrix.elements.forEach((v, i) => expect(v).toBeCloseTo(end.projectionMatrix.elements[i]!, 6));
  });

  it('never cuts through the jet or the ground, and never jumps', () => {
    for (const waited of [0, 17, 52]) {
      const [title, end] = [new TitleView(), chase()];
      title.update(waited, JET, end, 0, STAGE, WIDTH, HEIGHT);
      const last = title.camera.position.clone();
      for (let i = 1; i <= 200; i++) {
        title.update(0, JET, end, i / 200, STAGE, WIDTH, HEIGHT);
        const at = title.camera.position;
        expect(Math.hypot(at.x - JET.x, at.z - JET.z)).toBeGreaterThan(14);
        expect(at.y).toBeGreaterThan(2);
        expect(at.distanceTo(last)).toBeLessThan(1.5);
        last.copy(at);
      }
    }
  });

  it('keeps the whole jet in the free part of the window while it drifts', () => {
    for (const [stage, width, height] of [[STAGE, WIDTH, HEIGHT], [{ x: 0, y: 0, width: 480, height: 320 }, 480, 800]] as const) {
      const title = new TitleView();
      for (let t = 0; t < 80; t += 4) {
        title.update(4, JET, chase(), 0, stage, width, height);
        for (const [x, z] of [[0, -9], [0, 9], [-6, 3], [6, 3]] as const) {
          const p = JET.clone().add(new Vector3(x, 0, z)).project(title.camera);
          const across = ((p.x + 1) / 2) * width;
          expect(across).toBeGreaterThan(stage.x - 10);
          expect(across).toBeLessThan(stage.x + stage.width + 10);
        }
      }
    }
  });
});

describe('menu pages', () => {
  const at = (over: Partial<Place>): Place => ({ opening: false, choosing: false, page: null, started: true, ...over });

  it('goes one step back with Esc, wherever the player is', () => {
    expect(onEscape(at({}))).toBe('pause');
    expect(onEscape(at({ page: 'main' }))).toBe('resume');
    expect(onEscape(at({ page: 'settings' }))).toBe('main-page');
    expect(onEscape(at({ choosing: true }))).toBe('leave-chooser');
    expect(onEscape(at({ page: 'main', started: false }))).toBe('none');
    expect(onEscape(at({ page: 'settings', started: false }))).toBe('main-page');
    expect(onEscape(at({ opening: true }))).toBe('none');
  });

  it('walks round the items with the arrow keys', () => {
    expect(stepTo(0, 4, 'ArrowDown')).toBe(1);
    expect(stepTo(3, 4, 'ArrowDown')).toBe(0);
    expect(stepTo(0, 4, 'ArrowUp')).toBe(3);
    expect(stepTo(-1, 4, 'ArrowDown')).toBe(0);
    expect(stepTo(-1, 4, 'ArrowUp')).toBe(3);
    expect(stepTo(1, 4, 'Enter')).toBeNull();
    expect(stepTo(0, 0, 'ArrowDown')).toBeNull();
  });
});
