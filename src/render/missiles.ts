import {
  BoxGeometry, BufferGeometry, CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, type Object3D, Quaternion, type Scene, Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AircraftSpec } from '../sim/aircraft';
import type { Combat } from '../sim/combat';
import { stationOf } from '../sim/missile';
import { plain, sendUsed } from './parts';
import { giveShade, takeShade } from './sunshade';

/** PL-15 by xFORTUNAx, CC BY 4.0. See CREDITS.md. Four metres long in the file; these jets' wings suit a shorter one. */
export const MISSILE_FILE = 'models/missile_animated.glb';
const SCALE = 0.85;
/** One of its four tail fins, which stand at the corners: where it turns, and the line it turns about. */
const FIN = 'P15_fin_1_0';
const OUTWARD = new Vector3(1, 1, 0).normalize();
/** Most a fin turns, rad. */
const FIN_THROW = 0.35;
const AHEAD = new Vector3(0, 0, -1);
const BACK = new Vector3(0, 0, 1);

export interface MissileShape { body: BufferGeometry; fin: BufferGeometry; hinge: Vector3; material: MeshStandardMaterial }

/** Take the file apart into the body and one fin; the other three are the same, a quarter turn on. */
export function shapeMissile(scene: Object3D): MissileShape {
  scene.scale.multiplyScalar(SCALE);
  scene.updateMatrixWorld(true);
  const pivot = scene.getObjectByName(FIN);
  if (!pivot) throw new Error(`The missile file has no part "${FIN}"`);
  const hinge = pivot.getWorldPosition(new Vector3());
  const bodies: BufferGeometry[] = [];
  let fin: BufferGeometry | null = null;
  let material: MeshStandardMaterial | null = null;
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const geometry = plain(object.geometry as BufferGeometry).applyMatrix4(object.matrixWorld);
    material ??= object.material as MeshStandardMaterial;
    if (object.parent === pivot) fin = geometry.translate(-hinge.x, -hinge.y, -hinge.z);
    else if (!/fin/.test(object.parent?.name ?? '')) bodies.push(geometry);
  });
  if (!fin || !material || !bodies.length) throw new Error('The missile file is not as expected');
  const { map, normalMap, roughnessMap, side } = material as MeshStandardMaterial;
  // Bare metal would be black, with nothing round it to reflect.
  return { body: mergeGeometries(bodies), fin, hinge, material: new MeshStandardMaterial({ map, normalMap, roughnessMap, side, metalness: 0 }) };
}

/** Stands in until the file is here, or when it is missing. */
function plainShape(): MissileShape {
  return {
    body: plain(new CylinderGeometry(0.09, 0.09, 3.4, 10).rotateX(Math.PI / 2)), fin: plain(new BoxGeometry(0.01, 0.12, 0.24).rotateZ(-Math.PI / 4).translate(0.04, 0.04, 0)),
    hinge: new Vector3(0.068, 0.068, 1.54), material: new MeshStandardMaterial({ color: 0xd8dad8, roughness: 0.6 }),
  };
}

const quarter = (k: number): Matrix4 => new Matrix4().makeRotationZ((k * Math.PI) / 2);

/** The homing missiles: those of both sides in the air, and those still hanging under the player's wings. */
export class Missiles {
  private shape = plainShape();
  private readonly bodies: InstancedMesh;
  private readonly fins: InstancedMesh;
  private readonly rack = new Group();
  private readonly hung: InstancedMesh;
  private readonly pylons: Mesh;
  private jet = '';
  private readonly matrix = new Matrix4();
  private readonly part = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly at = new Vector3();
  private readonly way = new Vector3();
  private readonly pull = new Vector3();
  private readonly one = new Vector3(1, 1, 1);

  constructor(scene: Scene, private readonly count: number) {
    const { body, fin, material } = this.shape;
    this.bodies = new InstancedMesh(body, material, count * 2);
    this.fins = new InstancedMesh(fin, material, count * 8);
    this.hung = new InstancedMesh(this.whole(), material, count);
    this.pylons = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ color: 0x6f777c, roughness: 0.8 }));
    for (const mesh of [this.bodies, this.fins]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      scene.add(mesh);
    }
    for (const mesh of [this.bodies, this.fins, this.hung]) mesh.frustumCulled = false;
    this.rack.add(this.hung, this.pylons);
    giveShade(this.rack);
    takeShade(material);
    // A jet that is thrown away must not take these with it.
    this.rack.traverse((o) => { o.userData['shared'] = true; });
  }

  async load(): Promise<void> {
    try {
      const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + MISSILE_FILE);
      const old = this.shape;
      this.shape = shapeMissile(scene);
      const { body, fin, material } = this.shape;
      this.hung.geometry.dispose();
      [this.bodies.geometry, this.fins.geometry, this.hung.geometry] = [body, fin, this.whole()];
      for (const mesh of [this.bodies, this.fins, this.hung]) mesh.material = takeShade(material);
      for (const thing of [old.body, old.fin, old.material]) thing.dispose();
    } catch (error) {
      console.warn('Could not load the missile. A simple shape takes its place.', error);
    }
  }

  /** Hang what is left under this jet's wings, or nothing. */
  hang(root: Object3D | null, jet: AircraftSpec, left: number): void {
    if (!root) {
      this.rack.removeFromParent();
      return;
    }
    if (this.rack.parent !== root) root.add(this.rack);
    // The first to leave is the last in the list, so that the count alone takes it away.
    this.hung.count = Math.min(left, this.count);
    if (this.jet === jet.id) return;
    this.jet = jet.id;
    const boxes: BufferGeometry[] = [];
    for (let n = 0; n < this.count; n++) {
      const [x, y, z] = stationOf(jet.pylons, n);
      this.hung.setMatrixAt(this.count - 1 - n, this.matrix.makeTranslation(x, y, z));
      boxes.push(plain(new BoxGeometry(0.06, 0.24, 1)).translate(x, y + 0.19, z + 0.5));
    }
    this.hung.instanceMatrix.needsUpdate = true;
    this.pylons.geometry.dispose();
    this.pylons.geometry = mergeGeometries(boxes);
  }

  /** Draw those in the air. `late` is how far this frame lags the latest step, s. */
  fly(combat: Combat | null, late: number): void {
    let n = 0;
    for (const { live, position, velocity, steer } of combat ? [...combat.mine.missiles, ...combat.theirs.missiles] : []) {
      if (!live) continue;
      this.at.copy(position).addScaledVector(this.way.copy(velocity), -late);
      this.turn.setFromUnitVectors(AHEAD, this.way.normalize());
      this.matrix.compose(this.at, this.turn, this.one);
      this.bodies.setMatrixAt(n, this.matrix);
      this.pull.copy(steer).applyQuaternion(this.turn.invert());
      for (let k = 0; k < 4; k++) {
        const outward = OUTWARD.clone().applyAxisAngle(BACK, (k * Math.PI) / 2);
        const angle = Math.max(-1, Math.min(1, 2 * this.pull.dot(outward.cross(BACK)))) * FIN_THROW;
        this.part.copy(this.matrix).multiply(quarter(k)).multiply(new Matrix4().makeTranslation(this.shape.hinge)).multiply(new Matrix4().makeRotationAxis(OUTWARD, angle));
        this.fins.setMatrixAt(n * 4 + k, this.part);
      }
      n++;
    }
    this.bodies.count = n;
    this.fins.count = n * 4;
    for (const mesh of [this.bodies, this.fins]) sendUsed(mesh);
  }

  /** Body and fins in one, for under the wing. */
  private whole(): BufferGeometry {
    const { body, fin, hinge } = this.shape;
    return mergeGeometries([body, ...[0, 1, 2, 3].map((k) => fin.clone().translate(hinge.x, hinge.y, hinge.z).applyMatrix4(quarter(k)))]);
  }
}
