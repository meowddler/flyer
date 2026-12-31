import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE } from '../src/data/airfields';
import { CameraRig, PLAIN_VIEW } from '../src/render/cameras';
import { Dive, DIVE_TIME, DIVES } from '../src/render/dive';
import { SWING_TIME, TitleView } from '../src/render/title';
import { surfaceAt, timeToLand } from '../src/sim/airfield';
import { Simulation } from '../src/sim/simulation';
import { vapourOf } from '../src/sim/vapour';

const [WIDTH, HEIGHT] = [1440, 810];
const STAGE = { x: 480, y: 0, width: 960, height: 745 };
const SWING = SWING_TIME.dive;
const over = ({ x, y, z }: Vector3): number => y - surfaceAt(HOME_BASE, x, z);
const runs = DIVES.map((run, i) => [i, run] as const);

describe('the dive on the main screen, over the mountain base', () => {
  it.each(AIRCRAFT.map((a) => [a.name, a] as const))('is flown by a %s as a real turn, with real cloud', (_, spec) => {
    const dive = new Dive(spec);
    dive.begin(spec, DIVES[0]!);
    const [start, last, turn] = [dive.position.clone(), dive.position.clone(), dive.orientation.clone()];
    const speed = dive.airspeed;
    let cloudy = 0;
    for (let t = 0.02; t < DIVE_TIME; t += 0.02) {
      dive.step(0.02, 0);
      expect(dive.g).toBeGreaterThan(0.8);
      expect(dive.g).toBeLessThan(8.5);
      expect(dive.position.distanceTo(last) / 0.02).toBeCloseTo(dive.airspeed, -1);
      // No jump and no faster roll than a fighter's, 200 degrees a second.
      expect(turn.angleTo(dive.orientation) / 0.02).toBeLessThan(3.5);
      const v = vapourOf(spec, dive);
      if (v.wing > v.need) cloudy += 0.02;
      last.copy(dive.position);
      turn.copy(dive.orientation);
    }
    expect(cloudy).toBeGreaterThan(8);
    expect(start.y - dive.position.y).toBeGreaterThan(700);
    expect(dive.airspeed).toBeGreaterThan(speed + 50);
    // Leaning into the turn, with the top of the wings towards the inside.
    expect(new Vector3(0, 1, 0).applyQuaternion(dive.orientation).dot(new Vector3(Math.cos(dive.heading), 0, Math.sin(dive.heading))) * DIVES[0]!.side).toBeGreaterThan(0.8);
  });

  it.each(runs)('dive %i keeps off the mountains, the camera too, even when nobody cuts it short', (_, run) => {
    const [dive, title] = [new Dive(AIRCRAFT[0]!), new TitleView()];
    dive.begin(AIRCRAFT[0]!, run);
    for (let t = 0; t < DIVE_TIME + 3; t += 0.1) {
      dive.step(0.1, 0);
      expect(over(dive.position)).toBeGreaterThan(150);
      title.update(0.1, dive.position, new CameraRig().camera, 0, STAGE, WIDTH, HEIGHT, dive.heading, { shot: dive.shot, ground: 0, aloft: true, walled: false });
      expect(over(title.camera.position)).toBeGreaterThan(80);
      expect(title.camera.position.distanceTo(dive.position)).toBeGreaterThan(14);
    }
  });

  it.each(runs)('dive %i can be left at any moment for a flight that goes on from exactly there, with 8 s before any mountain', (i, run) => {
    const spec = AIRCRAFT[i % AIRCRAFT.length]!;
    for (let from = 0; from <= DIVE_TIME + 1; from += 0.25) {
      const [dive, title, rig] = [new Dive(spec), new TitleView(), new CameraRig()];
      rig.camera.aspect = WIDTH / HEIGHT;
      const behind = (at: { position: Vector3; orientation: Quaternion; airspeed: number; alpha: number }): void => {
        rig.snap(at.orientation);
        rig.update({ position: at.position, orientation: at.orientation, airspeed: at.airspeed, alpha: at.alpha, velocity: { x: 0, y: 0, z: 0 }, gear: 0, buffet: 0 }, PLAIN_VIEW, 0);
      };
      dive.begin(spec, run, from);
      let last: Vector3 | null = null;
      for (let k = 0; k <= 168; k++) {
        if (k) dive.step(SWING / 168, k / 168);
        behind(dive);
        title.update(0, dive.position, rig.camera, k / 168, STAGE, WIDTH, HEIGHT, dive.heading, { shot: dive.shot, ground: 0, aloft: true, walled: false });
        const gap = title.camera.position.clone().sub(dive.position);
        expect(gap.length()).toBeGreaterThan(12);
        if (last) expect(gap.distanceTo(last)).toBeLessThan(2.5);
        last = gap;
        expect(over(dive.position)).toBeGreaterThan(140);
        expect(dive.g).toBeLessThan(9);
      }
      const { x, y, z } = dive.position;
      const { flight } = new Simulation(spec, { ...HOME_BASE.starts.air, position: { x, y, z }, heading: dive.heading, airspeed: dive.airspeed }, HOME_BASE);
      expect(dive.orientation.angleTo(new Quaternion().copy(flight.orientation))).toBeLessThan(0.01);
      behind({ position: new Vector3().copy(flight.position), orientation: new Quaternion().copy(flight.orientation), airspeed: flight.airspeed, alpha: flight.alpha });
      expect(title.camera.position.distanceTo(rig.camera.position)).toBeLessThan(0.2);
      expect(timeToLand(HOME_BASE, flight.position, flight.velocity, 8)).toBe(Infinity);
    }
  });
});
