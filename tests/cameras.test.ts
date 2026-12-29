import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FreeLook } from '../src/input/look';
import { CameraRig, type CameraSubject, NECK, PLAIN_VIEW, type View } from '../src/render/cameras';

const DT = 1 / 60;
const subject = (over: Partial<CameraSubject> = {}): CameraSubject => ({
  position: new Vector3(0, 1000, 0), orientation: new Quaternion(), velocity: { x: 0, y: 0, z: -150 }, airspeed: 150,
  alpha: 0, gear: 0, buffet: 0, ...over,
});
const settle = (rig: CameraRig, s: CameraSubject, view: Partial<View> = {}, seconds = 3): Vector3 => {
  for (let t = 0; t < seconds; t += DT) rig.update(s, { ...PLAIN_VIEW, ...view }, DT);
  return rig.camera.getWorldDirection(new Vector3());
};
/** Whether a point is inside the picture. */
const seen = (rig: CameraRig, point: Vector3): boolean => {
  rig.camera.updateProjectionMatrix();
  const p = point.clone().applyMatrix4(rig.camera.matrixWorldInverse.copy(rig.camera.matrixWorld).invert());
  const reach = Math.tan((rig.camera.fov * Math.PI) / 360) * -p.z;
  return p.z < 0 && Math.abs(p.x) < reach && Math.abs(p.y) < reach;
};
const inMode = (mode: CameraRig['mode']): CameraRig => {
  const rig = new CameraRig();
  while (rig.mode !== mode) rig.toggle();
  return rig;
};

describe('free look', () => {
  it('moves only while held, stays in limits, and swings back when let go', () => {
    const look = new FreeLook();
    look.move(100, 0, 1);
    look.scroll(1);
    expect([look.yaw, look.zoom]).toEqual([0, 1]);
    look.held = true;
    look.move(100, -50, 1);
    expect(look.yaw).toBeGreaterThan(0.2);
    expect(look.pitch).toBeGreaterThan(0.1);
    for (let i = 0; i < 100; i++) {
      look.move(150, -150, 3);
      look.scroll(1);
      expect(Math.abs(look.yaw)).toBeLessThanOrEqual(Math.PI);
    }
    expect(look.pitch).toBeLessThan(Math.PI / 2);
    expect(look.zoom).toBeLessThanOrEqual(4);
    look.update(1);
    expect(look.zoom).toBe(4);
    look.held = false;
    let last = Math.abs(look.yaw);
    for (let t = 0; t < 1.5; t += DT) {
      look.update(DT);
      expect(Math.abs(look.yaw)).toBeLessThanOrEqual(last);
      last = Math.abs(look.yaw);
    }
    expect([look.yaw, look.pitch, look.zoom]).toEqual([0, 0, 1]);
  });
});

describe('cameras', () => {
  it('cycles chase, cockpit, fly-by', () => {
    const rig = new CameraRig();
    const seenModes = [0, 1, 2, 3].map(() => {
      const { mode } = rig;
      rig.toggle();
      return mode;
    });
    expect(seenModes).toEqual(['chase', 'cockpit', 'flyby', 'chase']);
  });

  it.each(['chase', 'cockpit'] as const)('%s looks right, up and behind as asked', (mode) => {
    const rig = inMode(mode);
    const s = subject();
    expect(settle(rig, s).z).toBeCloseTo(-1);
    expect(settle(rig, s, { yaw: Math.PI / 2 }).x).toBeCloseTo(1);
    expect(settle(rig, s, { pitch: 1 }).y).toBeCloseTo(Math.sin(1));
    expect(settle(rig, s, { behind: true }).z).toBeCloseTo(1);
    expect(settle(rig, s).z).toBeCloseTo(-1);
  });

  it('circles the jet from outside, but the pilot can not look through the seat', () => {
    const outside = inMode('chase');
    for (let yaw = -3; yaw <= 3; yaw += 0.5) {
      settle(outside, subject(), { yaw });
      expect(seen(outside, subject().position), `${yaw}`).toBe(true);
    }
    expect(settle(inMode('cockpit'), subject(), { yaw: Math.PI }).z).toBeLessThan(0.95);
  });

  it('zooms: closer or further outside, a longer lens inside', () => {
    const outside = inMode('chase');
    settle(outside, subject(), { zoom: 2 });
    expect(outside.camera.position.distanceTo(subject().position)).toBeGreaterThan(35);
    const inside = inMode('cockpit');
    settle(inside, subject(), { zoom: 0.5 });
    expect(inside.camera.fov).toBeCloseTo(35);
  });

  it('never goes below the ground, and keeps the jet in the picture there', () => {
    const rig = inMode('chase');
    const parked = subject({ position: new Vector3(0, 2.4, 0), airspeed: 0, velocity: { x: 0, y: 0, z: 0 }, gear: 1 });
    for (let pitch = -1.4; pitch <= 1.4; pitch += 0.1) {
      settle(rig, parked, { pitch, zoom: 2 }, 0.1);
      expect(rig.camera.position.y).toBeGreaterThanOrEqual(1.5);
      expect(seen(rig, parked.position), pitch.toFixed(1)).toBe(true);
    }
  });

  it.each([[4000, 0, 0], [-300, 900, 4000], [0, 0, 5000], [100, 6000, -100]])('tracks a target at %i, %i, %i with the jet in view', (x, y, z) => {
    const target = new Vector3(x, y, z);
    const s = subject();
    const outside = inMode('chase');
    settle(outside, s, { target });
    expect(seen(outside, target)).toBe(true);
    expect(seen(outside, s.position)).toBe(true);
    // Let go, and the view comes back.
    expect(settle(outside, s).z).toBeCloseTo(-1, 2);
  });

  it('turns to a target smoothly', () => {
    const rig = inMode('chase');
    settle(rig, subject());
    const before = rig.camera.quaternion.clone();
    rig.update(subject(), { ...PLAIN_VIEW, target: new Vector3(0, 0, 5000) }, DT);
    expect(before.angleTo(rig.camera.quaternion)).toBeLessThan(0.5);
  });

  it('fly-by stands still while the jet goes past, then moves ahead', () => {
    const rig = inMode('flyby');
    const places = new Set<string>();
    const s = subject();
    for (let t = 0; t < 20; t += DT) {
      s.position.z -= 150 * DT;
      rig.update(s, PLAIN_VIEW, DT);
      places.add(rig.camera.position.toArray().map((v) => v.toFixed(3)).join());
      expect(seen(rig, s.position)).toBe(true);
    }
    expect(places.size).toBeGreaterThan(1);
    expect(places.size).toBeLessThan(6);
  });

  it('never changes the jet', () => {
    const s = subject();
    const before = JSON.stringify(s);
    for (const mode of ['chase', 'cockpit', 'flyby'] as const) settle(inMode(mode), s, { yaw: 1, behind: true, target: new Vector3(1, 2, 3) }, 0.5);
    expect(JSON.stringify(s)).toBe(before);
  });
});

it('a pilot looking fully to one side stops there, and comes back only when the mouse does', () => {
  const look = new FreeLook();
  look.reach = NECK;
  look.held = true;
  for (let i = 0; i < 60; i++) {
    look.move(100, 0, 1);
    expect(look.yaw).toBeGreaterThan(0);
  }
  expect(look.yaw).toBe(NECK);
  look.move(-100, 0, 1);
  expect(look.yaw).toBeLessThan(NECK);
  for (let i = 0; i < 60; i++) look.move(-100, 0, 1);
  expect(look.yaw).toBe(-NECK);
});
