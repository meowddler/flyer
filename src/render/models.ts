import {
  BoxGeometry, type BufferGeometry, CircleGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, LatheGeometry, type Material, Mesh,
  MeshStandardMaterial, type Object3D, Shape, SphereGeometry, Texture, TorusGeometry, Vector2,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Point } from '../sim/aircraft';
import { EYE } from './cameras';
import { type Cockpit, fitInstruments } from './cockpits';
import type { CrewMotion } from './crew';
import { FLANKER_FILE, rigFlanker } from './flanker';
import { createFlame } from './flames';
import { RAFALE_FILE, rigRafale } from './rafale';
import { rigSuperHornet, SUPER_HORNET_FILE } from './super-hornet';
import { giveShade } from './sunshade';
import type { Moving } from './surfaces';
import { rigTejas, TEJAS_FILE } from './tejas';
import { spread, type Steps } from './steps';

const WHEEL_RADIUS = 0.35;

export interface JetPose {
  pitch: number;
  roll: number;
  yaw: number;
  /** 0 closed to 1 open. */
  throttle: number;
  afterburner: number;
  /** 0 shut to 1 open. */
  speedBrake: number;
  /** 0 up to 1 down. */
  gear: number;
  /** 0 in to 1 out. */
  flaps: number;
  /** Strut compression of the nose, left and right wheels, m. */
  compression: readonly [number, number, number];
  /** Nose-wheel angle, rad, positive right. */
  steer: number;
  /** How far the wheels have rolled, m. */
  rolled: number;
  time: number;
  /** Where the surfaces really stand, from `Jacks`. The sticks in the cockpit follow the pose itself. */
  moving?: Moving;
  /** What the crew look at and feel. Without it they hold still. */
  crew?: CrewMotion;
}

export interface JetModel {
  /** Nose along -Z, up +Y, metres, origin at the centre of mass. */
  root: Group;
  cockpit: Cockpit;
  update(pose: JetPose): void;
}

/** Models by the key aircraft files use: the file, and what makes it move. */
const MODELS: Record<string, { file: string; rig: (scene: Object3D, wheels: readonly Point[]) => Steps<JetModel> }> = {
  'super-hornet': { file: SUPER_HORNET_FILE, rig: rigSuperHornet },
  rafale: { file: RAFALE_FILE, rig: rigRafale },
  tejas: { file: TEJAS_FILE, rig: rigTejas },
  flanker: { file: FLANKER_FILE, rig: rigFlanker },
};

/** Load a jet, built a little at a time with a pause of `rest` ms in between, because a whole one stopped the picture for a third of a second. `onProgress` gets 0 to 1, or null if the size is unknown. Fails if the file is missing or not as expected. */
export async function loadJetModel(
  key: string, wheels: readonly Point[], hudGlass: readonly Point[] | null, onProgress: (done: number | null) => void, rest = 0,
): Promise<JetModel> {
  const model = MODELS[key];
  if (!model) throw new Error(`Unknown aircraft model "${key}"`);
  const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + model.file, ({ lengthComputable, loaded, total }) => {
    onProgress(lengthComputable && total > 0 ? Math.min(1, loaded / total) : null);
  });
  const jet = await spread(model.rig(scene, wheels), rest);
  await spread(fitInstruments(jet.cockpit, hudGlass), rest);
  giveShade(jet.root, jet.cockpit.inside);
  return jet;
}

/** Further away than this the inside of a cockpit is smaller than two pixels, m. */
const INSIDE_SEEN = 1500;
const insides = new WeakMap<JetModel, Object3D[]>();
/** Draw the seats, the instruments and the pilots of another jet only from where they can be seen: they are half of its triangles. */
export function showInside(jet: JetModel, away: number): void {
  let parts = insides.get(jet);
  if (!parts) insides.set(jet, parts = ['crew', 'file-cockpit', 'instruments'].flatMap((name) => jet.root.getObjectByName(name) ?? []).filter((part) => part.visible));
  for (const part of parts) part.visible = away < INSIDE_SEEN;
}

/** Free the memory a jet holds on the graphics card. */
export function disposeJet({ root, cockpit }: JetModel): void {
  for (const part of new Set([root, cockpit.view])) free(part);
}

function free(part: Object3D): void {
  part.removeFromParent();
  part.traverse((object) => {
    if (!(object instanceof Mesh) || object.userData['shared']) return;
    (object.geometry as BufferGeometry).dispose();
    for (const material of [object.material].flat() as Material[]) {
      for (const value of Object.values(material)) {
        if (!(value instanceof Texture)) continue;
        value.dispose();
        if (value.source.data instanceof ImageBitmap) value.source.data.close();
      }
      material.dispose();
    }
  });
}

/** A flat panel from [right, forward] points, lying level. */
function panel(points: [number, number][], thickness: number): BufferGeometry {
  return slab(points, thickness).rotateX(-Math.PI / 2);
}

/** An upright fin from [forward, up] points. */
function fin(points: [number, number][], thickness: number): BufferGeometry {
  return slab(points, thickness).rotateY(Math.PI / 2);
}

function slab(points: [number, number][], thickness: number): BufferGeometry {
  const shape = new Shape(points.map(([x, y]) => new Vector2(x, y)));
  return new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }).translate(0, 0, -thickness / 2);
}

const mirror = (points: [number, number][]): [number, number][] => points.map(([x, y]): [number, number] => [-x, y]);

/** The simple jet that stands in when a model cannot be loaded. */
export function buildDelta(wheels: readonly Point[]): JetModel {
  const root = new Group();
  const skin = new MeshStandardMaterial({ color: 0x8b98a5, roughness: 0.55, metalness: 0.25 });
  const accent = new MeshStandardMaterial({ color: 0x46535f, roughness: 0.6, metalness: 0.25 });
  const dark = new MeshStandardMaterial({ color: 0x23272b, roughness: 0.5, metalness: 0.5, side: DoubleSide });
  const glass = new MeshStandardMaterial({ color: 0x1c2a33, roughness: 0.08, metalness: 0.7 });
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial, x = 0, y = 0, z = 0): Mesh => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };

  // [radius, distance forward]
  const profile: [number, number][] = [
    [0.62, -6.6], [0.8, -5.2], [0.95, -2], [0.95, 1.5], [0.78, 4], [0.5, 6.2], [0.2, 7.9], [0, 8.5],
  ];
  const body = new LatheGeometry(profile.map(([r, z]) => new Vector2(r, z)), 20).rotateX(-Math.PI / 2);
  add(body, skin).scale.set(1.12, 0.95, 1);
  const canopy = add(new SphereGeometry(1, 20, 12), glass, 0, 0.68, -3.5);
  canopy.scale.set(0.5, 0.55, 1.7);

  const wing: [number, number][] = [[0.8, 2.6], [5, -2.6], [5, -3.7], [0.8, -4.4]];
  add(panel(wing, 0.14), skin);
  add(panel(mirror(wing), 0.14), skin);
  const strake: [number, number][] = [[0.6, 5], [1.5, 1.6], [0.6, 1.6]];
  add(panel(strake, 0.1), accent, 0, 0.12);
  add(panel(mirror(strake), 0.1), accent, 0, 0.12);

  const intake = slab([[-0.38, -0.48], [0.38, -0.48], [0.38, 0.42], [-0.38, 0.42]], 5.2);
  add(intake, accent, 1.05, -0.32, -0.1);
  add(intake, accent, -1.05, -0.32, -0.1);

  const tail: [number, number][] = [[0, 0], [-1.7, 2.3], [-2.6, 2.3], [-2.5, 0]];
  const rudders = [-1, 1].map((side) => {
    const mesh = add(fin(tail, 0.1), accent, side * 0.9, 0.45, 3.4);
    mesh.rotation.z = -side * 0.32;
    return mesh;
  });

  const stab: [number, number][] = [[0, 0.8], [2.2, -0.8], [2.2, -1.5], [0, -1.2]];
  const stabs = [-1, 1].map((side) => add(panel(side > 0 ? stab : mirror(stab), 0.1), accent, side * 0.75, 0, 5.4));

  // Speed brake: panels above and below the tail, hinged at their front edge.
  const brakePanel: [number, number][] = [[-0.3, 0], [0.3, 0], [0.3, -1.7], [-0.3, -1.7]];
  const brakes = [-1, 1].flatMap((side) => [1, -1].map((face) => {
    const mesh = add(panel(brakePanel, 0.06), accent, side * 0.36, face * 0.8, 4.3);
    mesh.name = 'speed-brake';
    return { mesh, face };
  }));

  // Flaps along the back of the wing, hinged at their front edge.
  const flapPanel: [number, number][] = [[1, 0], [3.5, 0], [3.5, -0.75], [1, -0.75]];
  const flapPanels = [flapPanel, mirror(flapPanel)].map((shape) => add(panel(shape, 0.1), accent, 0, -0.02, 3.85));

  // Landing gear: each leg swings forward and up into the body, and slides on its strut.
  const strut = new MeshStandardMaterial({ color: 0xd5dade, roughness: 0.4, metalness: 0.4 });
  const rubber = new MeshStandardMaterial({ color: 0x17191b, roughness: 0.9 });
  const tyre = new CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.24, 18).rotateZ(Math.PI / 2);
  const hub = new BoxGeometry(0.26, 0.4, 0.09);
  const legs = wheels.map(([x, y, z], i) => {
    const top = -0.55;
    const pivot = new Group();
    pivot.position.set(i === 0 ? x : x * 0.72, top, z);
    const slide = new Group();
    const reach = y + WHEEL_RADIUS - top;
    const lean = x - pivot.position.x;
    const leg = new Mesh(new CylinderGeometry(0.07, 0.09, Math.hypot(reach, lean), 10), strut);
    leg.position.set(lean / 2 - Math.sign(lean) * 0.08, reach / 2, 0);
    leg.rotation.z = Math.atan2(lean, -reach);
    const axle = new Group();
    axle.position.set(lean, reach, 0);
    const wheel = new Group().add(new Mesh(tyre, rubber), new Mesh(hub, strut));
    axle.add(wheel);
    slide.add(leg, axle);
    pivot.add(slide);
    pivot.name = 'landing-gear';
    root.add(pivot);
    return { pivot, slide, axle, wheel };
  });

  const nozzle = new LatheGeometry([new Vector2(0.66, 0), new Vector2(0.5, 1)], 20, 0, Math.PI * 2).rotateX(Math.PI / 2);
  add(nozzle, dark, 0, 0, 6.5);
  // The turbine face closes the tail and glows with the afterburner.
  const hot = new MeshStandardMaterial({ color: 0x15181a, roughness: 0.9, emissive: 0xff7a2e, emissiveIntensity: 0 });
  add(new CircleGeometry(0.68, 20), hot, 0, 0, 6.62);

  const flame = createFlame(0.46, 5);
  flame.root.position.z = 7.3;
  root.add(flame.root);
  giveShade(root);

  return {
    root,
    cockpit: plainCockpit(),
    update({ pitch, roll, yaw, afterburner, speedBrake, gear, flaps, compression, steer, rolled, time }) {
      stabs.forEach((mesh, i) => { mesh.rotation.x = -pitch * 0.3 + (i === 0 ? 1 : -1) * roll * 0.15; });
      rudders.forEach((mesh) => { mesh.rotation.y = yaw * 0.12; });
      for (const { mesh, face } of brakes) mesh.rotation.x = face * (0.06 - speedBrake * 1.05);
      for (const mesh of flapPanels) mesh.rotation.x = flaps * 0.35;
      legs.forEach(({ pivot, slide, axle, wheel }, i) => {
        pivot.visible = gear > 0;
        pivot.rotation.x = (1 - gear) * 1.5;
        slide.position.y = compression[i]!;
        axle.rotation.y = i === 0 ? -steer : 0;
        wheel.rotation.x = -(rolled / WHEEL_RADIUS) % (2 * Math.PI);
      });
      hot.emissiveIntensity = 0.08 + afterburner * 1.6;
      flame.update(afterburner, time);
    },
  };
}

/** Dashboard and canopy frame, seen only from the pilot's eye at `eye`. */
export function plainCockpit(): Cockpit {
  const cockpit = new Group();
  cockpit.position.set(EYE.x, EYE.y, EYE.z);
  const frame = new MeshStandardMaterial({ color: 0x1b2024, roughness: 0.8, side: DoubleSide });
  const block = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
    const half = w / 2;
    const mesh = new Mesh(slab([[-half, -h / 2], [half, -h / 2], [half, h / 2], [-half, h / 2]], d), frame);
    mesh.position.set(x, y, z);
    cockpit.add(mesh);
  };
  block(1.7, 0.5, 0.4, 0, -0.8, -1);
  block(0.5, 0.12, 0.3, 0, -0.51, -1);
  // The canopy bow: a thin arch ahead of the pilot.
  const bow = new Mesh(new TorusGeometry(1, 0.028, 8, 48, Math.PI), frame);
  bow.position.set(0, -0.42, -0.85);
  cockpit.add(bow);
  return { eye: cockpit.position.clone(), view: new Group().add(cockpit), glass: [] };
}
