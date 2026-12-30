import { AIRCRAFT } from '../src/data/aircraft';
import { HOME_BASE } from '../src/data/airfields';
import { surfaceAt, timeToImpact } from '../src/sim/airfield';
import { CANYONS } from '../src/sim/canyons';
import { length, rotate, vec3 } from '../src/sim/math';
import { Simulation, STEP } from '../src/sim/simulation';
import { idle } from './pilot';

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/** A pilot who follows a canyon with a player's own stick and throttle, `up` m above its floor. */
export function flyCanyon(jet: string, run: number, speed: number, up: number, seconds = 400): { done: number; why: string; off: number; lowest: number; g: number; warned: number } {
  const { pieces } = CANYONS[run]!;
  const total = pieces.at(-1)!.at + pieces.at(-1)!.length;
  const spot = (at: number): { x: number; y: number; z: number } => {
    const p = pieces.findLast((q) => q.at <= at) ?? pieces[0]!;
    const along = clamp(at - p.at, 0, p.length);
    return { x: p.x + p.dx * along, y: p.floor + p.rise * along + up, z: p.z + p.dz * along };
  };
  // Begin where both walls stand, and stop before the sea or the plain.
  let at = 1500;
  const [a, b] = [spot(at), spot(at + 60)];
  const sim = new Simulation(AIRCRAFT.find((s) => s.id === jet)!, { position: vec3(a.x, a.y, a.z), heading: Math.atan2(b.x - a.x, a.z - b.z), airspeed: speed, throttle: 0.6 }, HOME_BASE);
  const f = sim.flight;
  let [off, lowest, g, throttle, warned, steps, course] = [0, Infinity, 0, 0.6, 0, 0, sim.spawn.heading];
  let turning = 0;
  for (let i = 0; i < seconds / STEP && at < total - 1200 && !f.crashed; i++) {
    // Where on the line it is now.
    while (at < total && Math.hypot(spot(at + 10).x - f.position.x, spot(at + 10).z - f.position.z) < Math.hypot(spot(at).x - f.position.x, spot(at).z - f.position.z)) at += 10;
    const here = spot(at);
    const now = Math.atan2(f.velocity.x, -f.velocity.z);
    turning += (Math.atan2(Math.sin(now - course), Math.cos(now - course)) / STEP - turning) * STEP * 6;
    course = now;
    if (i % 12 === 0) {
      steps++;
      if (timeToImpact(HOME_BASE, f, turning) < Infinity) warned++;
    }
    off = Math.max(off, Math.hypot(here.x - f.position.x, here.z - f.position.z));
    lowest = Math.min(lowest, f.position.y - surfaceAt(HOME_BASE, f.position.x, f.position.z));
    g = Math.max(g, f.g);
    const v = Math.max(80, length(f.velocity));
    const reach = v * 1.25;
    const aim = spot(at + reach);
    // The pull that a curve through that spot takes, sideways and up.
    const way = [aim.x - f.position.x, aim.y - f.position.y, aim.z - f.position.z] as const;
    const along = (way[0] * f.velocity.x + way[1] * f.velocity.y + way[2] * f.velocity.z) / v;
    const need = way.map((w, k) => (2 * v * v * (w - (along * [f.velocity.x, f.velocity.y, f.velocity.z][k]!) / v)) / (reach * reach));
    need[1]! += 9.81;
    const [right, top] = [rotate(vec3(), f.orientation, vec3(1, 0, 0)), rotate(vec3(), f.orientation, vec3(0, 1, 0))];
    const side = need[0]! * right.x + need[1]! * right.y + need[2]! * right.z;
    const lift = need[0]! * top.x + need[1]! * top.y + need[2]! * top.z;
    throttle = clamp(0.55 + (speed - f.airspeed) * 0.05, 0, 1);
    sim.step(idle({ gear: false, throttle, speedBrake: f.airspeed > speed + 12, roll: clamp(Math.atan2(side, Math.max(lift, 1)) * 2.2 + f.rates.z * 0.25, -1, 1), pitch: clamp((lift / 9.81 - f.g) * 0.22 + (lift / 9.81 - 1) * 0.11, -1, 1) }));
  }
  return { done: at / total, why: f.crashed ? f.crashReason ?? 'crashed' : at < total - 1200 ? 'too slow' : '', off, lowest, g, warned: warned / steps };
}
