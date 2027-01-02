import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE } from '../src/data/airfields';
import { nearestTo, onEscape, type Place, stepTo } from '../src/hud/pages';
import { Simulation } from '../src/sim/simulation';
import { CameraRig, PLAIN_VIEW } from '../src/render/cameras';
import { Patrol, PATROL_RADIUS } from '../src/render/patrol';
import { Glide, SHOTS, TitleView } from '../src/render/title';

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

describe('main screen shots', () => {
  it.each([...SHOTS.runway.map((shot) => ['runway', shot, 0] as const), ...SHOTS.shelter.map((shot) => ['shelter', shot, 14] as const)])('%s %o keeps off the jet, the ground and the walls', (place, shot, ground) => {
    const jet = new Vector3(100, ground + 1.9, -60);
    const rig = new CameraRig();
    rig.camera.aspect = WIDTH / HEIGHT;
    rig.ground = () => ground;
    const heading = -Math.PI / 2;
    rig.snap(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -heading));
    rig.update({ position: jet, orientation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -heading), velocity: { x: 0, y: 0, z: 0 }, airspeed: 0, alpha: 0, gear: 1, buffet: 0 }, PLAIN_VIEW, 0);
    const title = new TitleView();
    for (const waited of [0, 17, 35]) {
      title.update(waited, jet, rig.camera, 0, STAGE, WIDTH, HEIGHT, heading, { shot, ground, aloft: false, walled: place === 'shelter' });
      const last = title.camera.position.clone();
      for (let i = 0; i <= 200; i++) {
        title.update(0, jet, rig.camera, i / 200, STAGE, WIDTH, HEIGHT, heading, { shot, ground, aloft: false, walled: place === 'shelter' });
        const at = title.camera.position;
        // The nose points west: ahead is -x, and to the side is z.
        const [ahead, aside] = [jet.x - at.x, Math.abs(at.z - jet.z)];
        expect(at.y - ground).toBeGreaterThan(1.4);
        expect(at.distanceTo(last)).toBeLessThan(2.6);
        // Past the wings (the widest is 14.7 m across), or over them.
        if (Math.abs(ahead) < 10) expect(aside).toBeGreaterThan(8);
        // The way in is 30 m wide, and the back wall 30 m behind the jet.
        if (place === 'shelter' && ahead < 15) expect(aside).toBeLessThan(14);
        if (place === 'shelter') expect(ahead).toBeGreaterThan(-28);
        last.copy(at);
      }
      expect(title.camera.position.distanceTo(rig.camera.position)).toBeLessThan(1e-6);
    }
  });

  it.each(Object.entries(SHOTS).flatMap(([place, shots]) => shots.map((shot, i) => [place, i, shot] as const)))('moves without a jerk or a shake from %s %i into the flight', (place, _, shot) => {
    const [title, end, jet] = [new TitleView(), chase(), JET.clone()];
    const setting = { shot, ground: place === 'air' ? 0 : JET.y - 1.9, aloft: place === 'air', walled: place === 'shelter' };
    const spots: Vector3[] = [];
    const turns: Quaternion[] = [];
    for (let i = -100; i <= 400; i++) {
      title.update(1 / 144, jet, end, Math.max(0, i / 400), STAGE, WIDTH, HEIGHT, 0, setting);
      spots.push(title.camera.position.clone());
      turns.push(title.camera.quaternion.clone());
    }
    let [far, turn] = [0, 0];
    for (let i = 1; i < spots.length; i++) {
      const [f, t] = [spots[i]!.distanceTo(spots[i - 1]!), turns[i]!.angleTo(turns[i - 1]!)];
      // From one picture to the next its pace changes by a centimetre or two and a twentieth of a degree at most. The old way into a shelter: ten times that.
      expect(Math.abs(f - far), `${i}`).toBeLessThan(0.02);
      expect(Math.abs(t - turn), `${i}`).toBeLessThan(0.0012);
      [far, turn] = [f, t];
    }
  });
});

describe('main screen in the air', () => {
  const middle = { x: 0, z: -1524 };
  const { air } = HOME_BASE.starts;

  it('flies round the airbase at its own speed, however long the player waits', () => {
    const patrol = new Patrol(middle, 1500, air.airspeed);
    const last = patrol.position.clone();
    for (let t = 0; t < 1200; t += 0.05) {
      patrol.step(0.05, 0);
      expect(patrol.position.distanceTo(last) / 0.05).toBeCloseTo(air.airspeed, 1);
      expect(Math.hypot(patrol.position.x - middle.x, patrol.position.z - middle.z)).toBeCloseTo(PATROL_RADIUS, 3);
      last.copy(patrol.position);
    }
  });

  it('swings in without cutting through the jet, and the flight goes on from exactly there', () => {
    for (const spec of AIRCRAFT) {
      for (const waited of [0, 40, 130, 210]) {
        const [patrol, title, rig] = [new Patrol(middle, 1500, air.airspeed), new TitleView(), new CameraRig()];
        rig.camera.aspect = WIDTH / HEIGHT;
        patrol.alpha = new Simulation(spec, air, HOME_BASE).flight.alpha;
        patrol.step(waited, 0);
        const behind = (at: { position: Vector3; orientation: Quaternion; airspeed: number; alpha: number }): void => {
          rig.snap(at.orientation);
          rig.update({ position: at.position, orientation: at.orientation, airspeed: at.airspeed, alpha: at.alpha, velocity: { x: 0, y: 0, z: 0 }, gear: 0, buffet: 0 }, PLAIN_VIEW, 0);
        };
        let last: Vector3 | null = null;
        for (let i = 0; i <= 100; i++) {
          if (i) patrol.step(0.015, i / 100);
          behind(patrol);
          title.update(0, patrol.position, rig.camera, i / 100, STAGE, WIDTH, HEIGHT, patrol.heading, { shot: SHOTS.air[0], ground: 0, aloft: true, walled: false });
          const from = title.camera.position.clone().sub(patrol.position);
          expect(from.length()).toBeGreaterThan(14);
          if (last) expect(from.distanceTo(last)).toBeLessThan(3);
          last = from;
        }
        const { flight } = new Simulation(spec, { ...air, position: { ...patrol.position }, heading: patrol.heading }, HOME_BASE);
        const facing = new Quaternion().copy(flight.orientation);
        expect(patrol.orientation.angleTo(facing)).toBeLessThan(1e-6);
        behind({ position: new Vector3().copy(flight.position), orientation: facing, airspeed: flight.airspeed, alpha: flight.alpha });
        expect(title.camera.position.distanceTo(rig.camera.position)).toBeLessThan(1e-4);
        expect(title.camera.quaternion.angleTo(rig.camera.quaternion)).toBeLessThan(1e-6);
        expect(title.camera.fov).toBeCloseTo(rig.camera.fov, 6);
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
    for (const page of ['plan', 'log', 'keys'] as const) expect(onEscape(at({ page }))).toBe('main-page');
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

  it('goes from tile to tile the way the arrow points', () => {
    const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });
    // A line of pages above; then a big tile, and two small ones on its right.
    const boxes = [box(200, 20, 50, 30), box(300, 20, 50, 30), box(50, 350, 360, 250), box(420, 350, 230, 120), box(420, 480, 230, 120)];
    expect(nearestTo(0, boxes, 'ArrowRight')).toBe(1);
    expect(nearestTo(2, boxes, 'ArrowRight')).toBe(3);
    expect(nearestTo(3, boxes, 'ArrowDown')).toBe(4);
    expect(nearestTo(4, boxes, 'ArrowUp')).toBe(3);
    expect(nearestTo(4, boxes, 'ArrowLeft')).toBe(2);
    expect(nearestTo(2, boxes, 'ArrowUp')).toBe(0);
    expect(nearestTo(4, boxes, 'ArrowDown')).toBeNull();
    expect(nearestTo(2, boxes, 'Enter')).toBeNull();
  });
});

describe('the free part of the window', () => {
  it('glides to its new place without a jerk, and never past it', () => {
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 720);
    const glide = new Glide();
    glide.to({ x: 0, y: 70, width: 1280, height: 250 }, 1 / 60);
    expect(glide.now.width).toBe(1280);
    let [last, fastest] = [0, 0];
    for (let t = 0; t < 2; t += 1 / 60) {
      glide.to({ x: 460, y: 0, width: 820, height: 660 }, 1 / 60);
      expect(glide.now.x).toBeGreaterThanOrEqual(last);
      expect(glide.now.x).toBeLessThanOrEqual(460);
      fastest = Math.max(fastest, glide.now.x - last);
      last = glide.now.x;
    }
    expect(last).toBeGreaterThan(459);
    expect(fastest).toBeLessThan(30);
    vi.unstubAllGlobals();
  });
});
