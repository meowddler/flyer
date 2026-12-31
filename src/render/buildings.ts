import {
  BoxGeometry, BufferGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, type Material, Mesh, MeshLambertMaterial,
  Float32BufferAttribute, type Object3D, PlaneGeometry, Shape, SphereGeometry, SRGBColorSpace,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { weld } from './parts';
import { ARCH_BOARD, type Airfield, type Building, DOORWAY, isPaved, SHOULDER } from '../sim/airfield';
import { NOISE_GLSL } from './haze';

/** Lit windows and lamps: 0 by day, 1 in the evening. Shared by every material here. */
export const night = { value: 0 };

/** What each surface adds to its plain colour. `h` runs along a wall and `v` up it, m; on roofs they are the ground's. */
const SURFACE = {
  // Ribbed sheets, with rust running down from the joints.
  metal: `float rib = h / 0.9; float seen = 1.0 - smoothstep(0.2, 0.7, fwidth(rib));
    c *= 1.0 + seen * 0.13 * sin(rib * 6.2832);
    c *= 1.0 - 0.18 * line(v, 5.0, 0.1);
    c = mix(c, c * vec3(0.72, 0.56, 0.44), 0.7 * smoothstep(0.62, 0.9, noise(vec2(h * 1.3, v * 0.16)) * 0.6 + noise(vec2(h, v) * 0.2) * 0.5));`,
  // Cast panels, stained by rain.
  concrete: `c *= 1.0 - 0.4 * max(line(h, 3.0, 0.07), upright * line(v - 0.02, 2.2, 0.05));
    c *= 0.84 + 0.24 * noise(vec2(h, v) * 0.35) + 0.08 * noise(vec2(h, v) * 3.0);
    c *= 1.0 - upright * 0.35 * smoothstep(0.55, 0.9, noise(vec2(h * 1.7, v * 0.12)));`,
  // Painted walls: windows in rows, some of them lit in the evening, and dirt at the foot.
  plaster: `c *= 0.9 + 0.16 * noise(vec2(h, v) * 0.5);
    c *= 1.0 - upright * 0.3 * exp(-v * 1.6);
    vec2 cell = vec2(h / 2.7, (v - 0.2) / 3.1); vec2 f = fract(cell);
    float glass = upright * step(0.24, f.x) * step(f.x, 0.76) * step(0.3, f.y) * step(f.y, 0.74);
    float frame = glass * (1.0 - step(0.29, f.x) * step(f.x, 0.71) * step(0.345, f.y) * step(f.y, 0.695) * step(0.02, abs(f.x - 0.5)));
    float one = hash(floor(cell) + floor(vPlace.xz / 40.0));
    c = mix(c, vec3(0.02, 0.03, 0.04) + 0.05 * one, glass);
    c = mix(c, vec3(0.4, 0.38, 0.33), frame);
    glow = (glass - frame) * step(0.52, one) * vec3(1.0, 0.68, 0.34) * (0.35 + 0.5 * fract(one * 7.0));`,
  roof: `c *= 0.8 + 0.3 * noise(vec2(h, v) * 0.4) + 0.1 * noise(vec2(h, v) * 2.5);`,
  earth: `c = mix(c, vec3(0.13, 0.115, 0.06), smoothstep(0.35, 0.75, noise(vec2(h, v) * 0.22))); c *= 0.65 + 0.7 * noise(vec2(h, v) * 1.9);`,
  glass: `c *= 0.6 + 0.5 * noise(vec2(h, v) * 0.3); glow = vec3(0.55, 0.75, 0.6) * 0.16;`,
  lamp: `glow = vec3(1.0, 0.86, 0.6) * 2.2;`,
  // Seen inside the open hangars, where some lamps are on even by day.
  inside: `c *= 1.0 - 0.25 * line(h, 5.0, 0.35); c *= 0.8 + 0.3 * noise(vec2(h, v) * 0.6); c *= 0.42; glow = c * vec3(1.0, 0.8, 0.55) * 1.6;`,
} as const;

/** Each surface with snow lying on whatever looks up. */
const SNOWED = new Map<Material, MeshLambertMaterial>();
const NEVER_SNOWED = new Set<keyof typeof SURFACE>(['inside', 'lamp', 'glass']);

function surface(color: number, kind: keyof typeof SURFACE, snowy = false): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ color });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uNight'] = night;
    // Buildings are merged where they stand, so a corner's own place is its place in the world.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace;\nvarying vec3 vWay;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position;\nvWay = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPlace;
        varying vec3 vWay;
        uniform float uNight;
        ${NOISE_GLSL}
        // Thinner than a pixel, a line dims instead of shimmering.
        float line(float at, float apart, float wide) {
          float p = at / apart;
          float pixel = fwidth(p);
          float half2 = wide * 0.5 / apart;
          return (1.0 - smoothstep(half2, half2 + pixel * 1.2, abs(fract(p - 0.5) - 0.5))) * clamp(half2 * 2.0 / max(pixel, 1e-6), 0.0, 1.0);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 glow = vec3(0.0);
        {
          vec3 way = normalize(vWay);
          float upright = step(abs(way.y), 0.6);
          vec2 along = normalize(vec2(-way.z, way.x) + 1e-5);
          float h = upright > 0.5 ? dot(vPlace.xz, along) : vPlace.x;
          float v = upright > 0.5 ? vPlace.y : vPlace.z;
          vec3 c = diffuseColor.rgb;
          ${SURFACE[kind]}
          ${snowy ? `float lies = smoothstep(0.45, 0.8, way.y) * smoothstep(0.12, 0.42, noise(vPlace.xz * 0.35) * 0.6 + noise(vPlace.xz * 1.7) * 0.4);
          c = mix(c, vec3(0.74, 0.78, 0.84), lies);
          glow *= 1.0 - lies;` : ''}
          diffuseColor.rgb = c;
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n        totalEmissiveRadiance += glow * ${kind === 'inside' ? '(0.35 + 0.65 * uNight)' : 'uNight'};`);
  };
  material.customProgramCacheKey = () => `${kind}${snowy ? ' snow' : ''}`;
  if (!snowy && !NEVER_SNOWED.has(kind)) SNOWED.set(material, surface(color, kind, true));
  return material;
}

const SHEET = surface(0x8d989c, 'metal');
const SHEET_ROOF = surface(0x6b7d84, 'metal');
const DOORS = surface(0x56646b, 'metal');
const CONCRETE = surface(0xb0ab9e, 'concrete');
const PLASTER = surface(0xd6c7a4, 'plaster');
const WHITEWASH = surface(0xd9d6cc, 'concrete');
const ROOF = surface(0x7b7a74, 'roof');
const EARTH = surface(0x64703a, 'earth');
const GLASS = surface(0x1b2a30, 'glass');
const LAMP = surface(0xe8e2d0, 'lamp');
const INSIDE = surface(0xb9b7ae, 'inside');
const PAINTED = surface(0xd3d2c8, 'roof');
const DARK = surface(0x2b2f31, 'roof');
const RED = surface(0xb23a22, 'roof');
const OLIVE = surface(0x55603c, 'roof');
const CAMO = surface(0x6b6a45, 'roof');
const ORANGE = surface(0xd2691a, 'roof');
const DRIFT = surface(0xd9dfe8, 'roof');
const BOXES = [0x8a4a32, 0x3f5d74, 0x5d6b48, 0x8d8a7e].map((c) => surface(c, 'metal'));

/** A roof that slopes to all four sides, or to two (`gable`), with a ridge along its longer way. */
function pitched(w: number, d: number, up: number, gable = false): BufferGeometry {
  const ridge = gable ? w / 2 : Math.max(0, (w - d) / 2);
  const [a, b, c, e, f, g] = [[-w / 2, 0, d / 2], [w / 2, 0, d / 2], [w / 2, 0, -d / 2], [-w / 2, 0, -d / 2], [-ridge, up, 0], [ridge, up, 0]] as const;
  const at = [a, b, g, a, g, f, c, e, f, c, f, g, b, c, g, e, a, f, a, e, c, a, c, b].flatMap((p) => [...p!]);
  const roof = new BufferGeometry();
  roof.setAttribute('position', new Float32BufferAttribute(at, 3));
  roof.computeVertexNormals();
  return roof;
}

/** A curved board, highest in the middle, with its top at `top`: thick for the board itself, or 0 for what is painted on it. */
function bent(width: number, top: number, thick: number): BufferGeometry {
  const sheet = new BoxGeometry(width, ARCH_TALL, thick || 0.001, 24, 1, 1);
  const p = sheet.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + top - ARCH_TALL / 2 - ARCH_RISE * (2 * p.getX(i) / width) ** 2);
  sheet.computeVertexNormals();
  return sheet;
}
const ARCH_RISE = 1.6;
const ARCH_TALL = ARCH_BOARD - ARCH_RISE;

/** One building, its front to the north before it is turned. What stands out from it is thin or small: the solid part is what the simulation has. In the snow masts are red and white. */
export function build({ x, z, width, depth, height, facing, kind, site, up: shelf = 0, open = false }: Building, snowy = false): Group {
  const root = new Group();
  root.position.set(x, shelf, z);
  root.rotation.y = (-facing * Math.PI) / 180;
  /** `up` is its middle, `ahead` towards the front. */
  const put = (material: Material, geometry: BufferGeometry, right: number, up: number, ahead: number): Mesh => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(right, up, -ahead);
    root.add(mesh);
    return mesh;
  };
  const block = (material: Material, w: number, h: number, d: number, up: number, ahead = 0, right = 0): Mesh => put(material, new BoxGeometry(w, h, d), right, up, ahead);

  if (kind === 'hangar') {
    // Walls to the eaves, and a low curved roof over them.
    const eaves = height * 0.74;
    const door = { w: width * DOORWAY.width, h: height * DOORWAY.height };
    const rise = height - eaves;
    const vault = (w: number, up: number): Shape => {
      const shape = new Shape();
      shape.moveTo(-w / 2, 0);
      for (let i = 0; i <= 20; i++) shape.lineTo(-w / 2 + (w * i) / 20, up * (1 - ((i - 10) / 10) ** 2));
      shape.lineTo(w / 2, 0);
      return shape;
    };
    const roof = new ExtrudeGeometry(vault(width + 1.2, rise), { depth: depth + 1.4, bevelEnabled: false });
    roof.translate(0, 0, -(depth + 1.4) / 2);
    put(SHEET_ROOF, roof, 0, eaves, 0);
    const side = (width - door.w) / 2;
    for (const s of [-1, 1]) block(SHEET, side, eaves, depth, eaves / 2, 0, s * (width / 2 - side / 2));
    block(SHEET, width - 0.2, eaves, DOORWAY.back, eaves / 2, -depth / 2 + DOORWAY.back / 2);
    block(SHEET, door.w, eaves - door.h, depth - 0.4, (eaves + door.h) / 2);
    // The rail the doors hang from, and a concrete foot.
    block(DARK, width - 1, 0.5, 0.5, door.h + 0.3, depth / 2 + 0.2);
    for (const s of [-1, 1]) block(CONCRETE, side + 0.3, 1.1, depth + 0.3, 0.55, 0, s * (width / 2 - side / 2));
    const leaves = 6;
    const leaf = door.w / leaves;
    for (let i = 0; i < leaves; i++) {
      // Open doors are slid behind the wall at each side.
      const right = open ? (i < leaves / 2 ? -1 : 1) * (door.w / 2 + side * 0.45) : -door.w / 2 + leaf * (i + 0.5);
      if (open && i % 3) continue;
      block(DOORS, open ? side * 0.8 : leaf - 0.15, door.h, 0.25, door.h / 2, depth / 2 + (i % 2 ? 0.05 : 0.3), right);
    }
    if (open) {
      block(INSIDE, door.w, door.h, 0.1, door.h / 2, -depth / 2 + DOORWAY.back + 0.1);
      for (const s of [-1, 1]) block(INSIDE, 0.1, door.h, depth - 1, door.h / 2, 0, s * (door.w / 2 - 0.05));
      for (let row = 0; row < 4; row++) {
        block(DARK, door.w, 0.45, 0.3, door.h - 0.25, -depth / 2 + (depth * (row + 0.6)) / 4);
        for (const s of [-0.3, 0, 0.3]) block(LAMP, 1.8, 0.12, 0.5, door.h - 0.55, -depth / 2 + (depth * (row + 0.6)) / 4, s * door.w);
      }
    } else for (const s of [-0.25, 0.25]) block(LAMP, 1.2, 0.3, 0.4, door.h + 0.9, depth / 2 + 0.3, s * width);
  } else if (kind === 'cavern') {
    // A concrete front let into the rock, a gallery behind it, and doors of steel slid open into the walls.
    const door = { w: width * DOORWAY.width, h: height * DOORWAY.height };
    const side = (width - door.w) / 2;
    const front = depth / 2;
    for (const s of [-1, 1]) {
      block(CONCRETE, side, height, depth, height / 2, 0, s * (width / 2 - side / 2));
      // Buttresses.
      block(CONCRETE, side + 0.6, height * 0.8, 2.4, height * 0.4, front + 0.2, s * (width / 2 - side / 2));
      block(DOORS, 0.5, door.h, 2.6, door.h / 2, front - 1.7, s * (door.w / 2 - 0.1));
      block(INSIDE, 0.1, door.h, depth - 4, door.h / 2, -1.5, s * (door.w / 2 - 0.05));
    }
    block(CONCRETE, width - 0.2, height, DOORWAY.back, height / 2, -front + DOORWAY.back / 2);
    block(CONCRETE, door.w, height - door.h, depth - 0.4, (height + door.h) / 2);
    block(CONCRETE, width, 1, 2.8, height - 0.5, front - 0.6);
    block(DARK, door.w, 0.5, 0.5, door.h + 0.3, front + 0.1);
    block(INSIDE, door.w, door.h, 0.1, door.h / 2, -front + DOORWAY.back + 0.1);
    block(INSIDE, door.w, 0.1, depth - 4, door.h - 0.06, -1.5);
    for (let row = 0; row < 6; row++) {
      const ahead = -front + 4 + ((depth - 8) * row) / 5;
      block(DARK, door.w, 0.4, 0.4, door.h - 0.25, ahead);
      for (const s of [-0.3, 0, 0.3]) block(LAMP, 1.8, 0.12, 0.5, door.h - 0.5, ahead, s * door.w);
    }
    for (const s of [-0.4, 0.4]) block(LAMP, 1.2, 0.3, 0.4, door.h + 1, front + 0.3, s * width);
  } else if (kind === 'tower') {
    put(WHITEWASH, new CylinderGeometry(width * 0.27, width * 0.33, height, 8), 0, height / 2, 0);
    for (const y of [0.3, 0.55, 0.8]) block(GLASS, 1.4, 2.2, width * 0.62, height * y);
    // A gallery with a rail, the glass room leaning outwards, and its flat roof.
    put(CONCRETE, new CylinderGeometry(width * 0.62, width * 0.4, 1.4, 8), 0, height - 0.7, 0);
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      block(DARK, 0.06, 1.1, 0.06, height + 0.5, Math.cos(a) * width * 0.6, Math.sin(a) * width * 0.6);
    }
    const rail = put(DARK, new CylinderGeometry(width * 0.605, width * 0.605, 0.07, 24, 1, true), 0, height + 1.05, 0);
    rail.scale.y = 1;
    put(CONCRETE, new CylinderGeometry(width * 0.45, width * 0.43, 1.1, 8), 0, height + 0.55, 0);
    put(GLASS, new CylinderGeometry(width * 0.54, width * 0.46, 3.4, 8), 0, height + 2.8, 0);
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) * Math.PI) / 4 - Math.PI / 8;
      block(WHITEWASH, 0.16, 3.5, 0.16, height + 2.8, Math.cos(a) * width * 0.5, Math.sin(a) * width * 0.5);
    }
    put(WHITEWASH, new CylinderGeometry(width * 0.65, width * 0.62, 0.8, 8), 0, height + 5.2, 0);
    block(PLASTER, width * 1.0, 6, width * 0.9, 3);
  } else if (kind === 'shelter') {
    // Half a drum lying down: earth over the back, a thick concrete arch round the door.
    const arch = (material: Material, size: number, long: number, ahead: number): void => {
      const mesh = put(material, new CylinderGeometry(1, 1, 1, 28, 1, false, -Math.PI / 2, Math.PI), 0, 0, ahead);
      mesh.rotation.x = -Math.PI / 2;
      mesh.scale.set((width / 2) * size, long, height * size);
    };
    arch(EARTH, 1, depth - 2.4, -1.2);
    arch(CONCRETE, 0.985, 2.4, depth / 2 - 1.2);
    arch(DOORS, 0.84, 0.3, depth / 2);
    block(DARK, 0.25, height * 0.82, 0.2, height * 0.41, depth / 2 + 0.15);
    // Drains and an air duct on top, a lamp over the door.
    block(CONCRETE, 1.6, 0.5, 1.6, height - 0.33, -depth * 0.2);
    block(LAMP, 0.9, 0.25, 0.3, height * 0.9, depth / 2 + 0.1);
  } else if (kind === 'block') {
    block(PLASTER, width, height - 0.5, depth, (height - 0.5) / 2);
    block(ROOF, width + 0.8, 0.5, depth + 0.8, height - 0.25);
    if (width > 12) {
      // The way in, with a small roof over it, and a stair and tanks on top.
      block(DARK, 2.2, 2.4, 0.2, 1.2, depth / 2 + 0.05);
      block(CONCRETE, 4, 0.25, 1.8, 2.8, depth / 2 + 0.9);
    }
  } else if (kind === 'shed') {
    // A warehouse: ribbed walls, a low gable and three wide doors.
    const walls = height - 2.2;
    block(SHEET, width, walls, depth, walls / 2);
    put(SHEET_ROOF, pitched(width + 1, depth + 0.8, 2.2, true), 0, walls, 0);
    for (const s of [-0.32, 0, 0.32]) {
      block(DOORS, width * 0.15, walls * 0.72, 0.2, walls * 0.36, depth / 2 + 0.05, s * width);
      block(LAMP, 0.9, 0.25, 0.3, walls * 0.8, depth / 2 + 0.12, s * width);
    }
    block(CONCRETE, width + 0.3, 0.9, depth + 0.3, 0.45);
  } else if (kind === 'container') {
    const pick = Math.abs(Math.round(x * 3 + z * 7));
    const floors = Math.round(height / 2.6);
    for (let i = 0; i < floors; i++) block(BOXES[(pick + i) % BOXES.length]!, width, height / floors - 0.05, depth, (height / floors) * (i + 0.5));
  } else if (kind === 'helicopter') {
    // A transport helicopter, nose to the front: a round body, a tail with its own rotor, and four still blades.
    const body = put(CAMO, new SphereGeometry(1, 14, 10), 0, 1.95, 2.2);
    body.scale.set(1.35, 1.35, 4.4);
    const nose = put(GLASS, new SphereGeometry(1, 12, 8), 0, 2.2, 4.6);
    nose.scale.set(1.12, 0.95, 1.75);
    block(CAMO, 1.5, 0.9, 4.2, 3.45, 0.6);
    const tail = put(CAMO, new CylinderGeometry(0.28, 0.75, 7.6, 8), 0, 2.4, -4.4);
    tail.rotation.x = Math.PI / 2;
    block(CAMO, 0.22, 2.2, 1.3, 3.4, -7.8);
    block(CAMO, 3.2, 0.12, 0.8, 2.6, -7.2);
    block(DARK, 0.1, 2.4, 0.2, 3.5, -7.9, 0.3);
    block(DARK, 0.1, 0.2, 2.2, 3.5, -7.4, 0.3);
    put(DARK, new CylinderGeometry(0.2, 0.3, 0.8, 8), 0, 4.2, 0.6);
    for (const a of [0.4, 0.4 + Math.PI / 2]) {
      const blade = block(DARK, width, 0.08, 0.5, height - 0.1, 0.6);
      blade.rotation.y = a;
    }
    for (const s of [-1, 1]) {
      block(DARK, 0.35, 0.8, 0.9, 0.4, 0.6, s * 1.45);
      block(CAMO, 1.4, 0.2, 0.5, 1.1, 0.6, s * 1);
    }
    block(DARK, 0.3, 0.8, 0.7, 0.4, 5.2);
  } else if (kind === 'armour') {
    // A battle tank: tracks, a low hull, and a turret with a long gun.
    for (const s of [-1, 1]) block(DARK, 0.65, 0.95, depth * 0.84, 0.5, -depth * 0.08, s * (width / 2 - 0.33));
    block(CAMO, width - 0.2, 0.55, depth * 0.84, 1.15, -depth * 0.08);
    const turret = put(CAMO, new CylinderGeometry(1.05, 1.5, 0.85, 8), 0, 1.85, -depth * 0.1);
    turret.scale.z = 1.25;
    const gun = put(CAMO, new CylinderGeometry(0.13, 0.17, depth * 0.55, 8), 0, 1.9, depth * 0.225);
    gun.rotation.x = Math.PI / 2;
    put(DARK, new CylinderGeometry(0.4, 0.45, height - 2.2, 8), 0.4, 2.2 + (height - 2.2) / 2, -depth * 0.12);
  } else if (kind === 'bunker') {
    // Under earth and grass, with a concrete face and one heavy door.
    const drum = (material: Material, size: number, long: number, ahead: number): void => {
      const mesh = put(material, new CylinderGeometry(1, 1, 1, 18, 1, false, -Math.PI / 2, Math.PI), 0, 0, ahead);
      mesh.rotation.x = -Math.PI / 2;
      mesh.scale.set((width / 2) * size, long, height * size);
    };
    drum(EARTH, 1, depth - 0.8, -0.4);
    block(CONCRETE, width * 0.62, height * 0.72, 0.8, height * 0.36, depth / 2 - 0.4);
    block(DOORS, width * 0.3, height * 0.55, 0.2, height * 0.275, depth / 2 + 0.05);
    block(LAMP, 0.9, 0.25, 0.3, height * 0.64, depth / 2 + 0.1);
  } else if (kind === 'bank') {
    // Turned so that its ridge runs along the longer way.
    const long = put(EARTH, pitched(Math.max(width, depth), Math.min(width, depth), height), 0, 0, 0);
    if (depth > width) long.rotation.y = Math.PI / 2;
  } else if (kind === 'pipe') {
    const [long, thick] = [Math.max(width, depth), Math.min(width, depth)];
    const turn = depth > width;
    for (const s of [-1, 1]) {
      const pipe = put(WHITEWASH, new CylinderGeometry(0.3, 0.3, long, 8), turn ? s * thick * 0.28 : 0, height - 0.3, turn ? 0 : s * thick * 0.28);
      if (turn) pipe.rotation.x = Math.PI / 2;
      else pipe.rotation.z = Math.PI / 2;
    }
    for (let a = -long / 2 + 2; a < long / 2; a += 8) block(CONCRETE, turn ? thick : 0.4, height - 0.55, turn ? 0.4 : thick, (height - 0.55) / 2, turn ? a : 0, turn ? 0 : a);
  } else if (kind === 'launcher') {
    // Four tubes on a lorry's back, raised towards the sky.
    block(DARK, width * 0.85, 0.6, depth * 0.95, 0.8);
    for (const a of [-0.36, -0.12, 0.12, 0.36]) {
      const axle = put(DARK, new CylinderGeometry(0.5, 0.5, width, 10), 0, 0.5, depth * a);
      axle.rotation.z = Math.PI / 2;
    }
    block(OLIVE, width * 0.9, 1.5, depth * 0.2, 1.85, depth * 0.38);
    const lean = 0.45;
    const long = 6;
    for (const s of [-1, 1]) for (const row of [0, 1]) {
      const tube = put(row ? CAMO : OLIVE, new CylinderGeometry(0.42, 0.42, long, 8), s * 0.55, height - 0.38 - Math.sin(lean) * (long / 2) - (row ? 0 : 0.88), -depth * 0.1 - (row ? 0.4 : 0));
      tube.rotation.x = -Math.PI / 2 + lean;
    }
  } else if (kind === 'arch') {
    for (const s of [-1, 1]) {
      block(CONCRETE, 1.2, height - ARCH_BOARD + 1, depth, (height - ARCH_BOARD + 1) / 2, 0, s * (width / 2 - 0.6));
      block(WHITEWASH, 1.5, 0.35, depth + 0.3, height - ARCH_BOARD + 1.1, 0, s * (width / 2 - 0.75));
      // The gate itself, slid open against the wall.
      block(DOORS, 0.15, 2.6, 7.5, 1.4, -4.6, s * (width / 2 - 1.1));
    }
    // The sheet the name is painted on, and the pipes that hold it.
    put(DARK, bent(width - 1.4, height, 0.18), 0, 0, 0);
  } else if (kind === 'watch') {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) block(CONCRETE, 0.4, height - 3, 0.4, (height - 3) / 2, (b * depth) / 2 * 0.75, (a * width) / 2 * 0.75);
    block(CONCRETE, width * 0.75, 0.25, depth * 0.75, (height - 3) / 2);
    block(WHITEWASH, width, 1.3, depth, height - 2.4);
    block(GLASS, width * 0.85, 1.3, depth * 0.85, height - 1.15);
    block(ROOF, width, 0.5, depth, height - 0.25);
  } else if (kind === 'mast') {
    const bands = snowy ? 7 : 1;
    const long = (height - 0.6) / bands;
    const thick = (k: number): number => 0.3 - (0.16 * k) / bands;
    for (let k = 0; k < bands; k++) put(!snowy ? DARK : k % 2 ? WHITEWASH : RED, new CylinderGeometry(thick(k + 1), thick(k), long, 6), 0, long * (k + 0.5), 0);
    block(CONCRETE, width, 0.7, depth, 0.35);
    block(DARK, 1.2, 0.15, 0.6, height - 0.8);
    for (const right of [-0.4, 0, 0.4]) block(LAMP, 0.36, 0.6, 0.3, height - 0.3, 0.25, right);
  } else if (kind === 'tank') {
    put(PAINTED, new CylinderGeometry(width / 2, width / 2, height - 1, 28), 0, (height - 1) / 2, 0);
    put(ROOF, new ConeGeometry(width / 2, 1, 28), 0, height - 0.5, 0);
    for (let i = 0; i < 12; i++) block(DARK, 0.8, 0.12, 1.2, 0.5 + (i * (height - 1.5)) / 12, Math.cos(i * 0.22) * (width / 2 - 0.4), Math.sin(i * 0.22) * (width / 2 - 0.4));
  } else if (kind === 'radar') {
    // A white ball on a frame, as over a long-range radar.
    block(CONCRETE, width, 3.2, depth, 1.6);
    put(WHITEWASH, new CylinderGeometry(2, 2.6, 3, 10), 0, 4.6, 0);
    put(WHITEWASH, new SphereGeometry(3.6, 20, 14), 0, height - 3.6, 0);
  } else if (kind === 'truck') {
    // A few fire engines by the runways; the army's are all green.
    const fire = !site && Math.round(x) % 3 === 0;
    block(fire ? RED : OLIVE, width, height * 0.62, depth * 0.64, height * 0.69, -depth * 0.17);
    block(fire ? RED : OLIVE, width * 0.95, height * 0.6, depth * 0.26, height * 0.5, depth * 0.34);
    block(GLASS, width * 0.97, height * 0.24, depth * 0.2, height * 0.64, depth * 0.36);
    block(DARK, width * 0.8, 0.35, depth * 0.95, 0.75);
    for (const a of [-0.32, -0.1, 0.33]) {
      const axle = put(DARK, new CylinderGeometry(0.5, 0.5, width, 12), 0, 0.5, depth * a);
      axle.rotation.z = Math.PI / 2;
    }
  } else if (kind === 'plough') {
    // An orange lorry with a wide blade before it, set at a slant, and a hopper of grit behind.
    block(ORANGE, width * 0.8, height * 0.5, depth * 0.5, height * 0.62, -depth * 0.2);
    block(ORANGE, width * 0.8, height * 0.72, depth * 0.22, height * 0.64, depth * 0.17);
    block(GLASS, width * 0.82, height * 0.24, depth * 0.16, height * 0.8, depth * 0.19);
    block(DARK, width * 0.7, 0.35, depth * 0.85, 0.8, -depth * 0.05);
    block(ORANGE, width * 0.94, 1.2, 0.2, 0.7, depth * 0.41).rotation.y = 0.2;
    for (const a of [-0.36, -0.2, 0.18]) {
      const axle = put(DARK, new CylinderGeometry(0.55, 0.55, width * 0.82, 12), 0, 0.55, depth * a);
      axle.rotation.z = Math.PI / 2;
    }
  } else {
    block(CONCRETE, width, height, depth, height / 2);
    // A wider foot, as on real blast walls.
    block(CONCRETE, width, 0.5, depth * 2.6, 0.25);
  }
  return root;
}

/** What the ploughs have pushed aside: low banks of loose snow along the runway and the taxiways. Wheels go through them, so they are drawn only. */
export function drifts(field: Airfield): Group {
  const root = new Group();
  const lines = [
    ...field.runways.flatMap((r) => [r.minX - SHOULDER, r.maxX + SHOULDER].map((x) => ({ points: [[x, r.minZ - 45], [x, r.maxZ + 45]] as const, off: x < 0 ? [-1] : [1], out: 5 }))),
    ...field.taxiways.map(({ points, width }) => ({ points, off: [-1, 1], out: width / 2 + 5 })),
  ];
  const at: number[] = [];
  // Heaps of about their own height, never two alike.
  const tall = (x: number, z: number): number => 0.55 + 0.2 * Math.sin(x * 0.31 + z * 0.17) + 0.15 * Math.sin(z * 0.43 - x * 0.23);
  for (const { points, off, out } of lines) points.slice(1).forEach((b, i) => {
    const a = points[i]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [u, v] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const n = Math.max(1, Math.round(length / 9));
    for (const s of off) for (let k = 0; k < n; k++) {
      const spot = (d: number, side: number): [number, number] => [a[0] + u * d - v * side, a[1] + v * d + u * side];
      const [from, to] = [(length * k) / n, (length * (k + 1)) / n];
      // Not across another strip, an apron or a road.
      if ([from, (from + to) / 2, to].some((d) => [-3, 3].some((w) => isPaved(field, ...spot(d, s * out + w))))) continue;
      const [near, far, mid] = [out - 1.4, out + 1.8, out].map((w) => [spot(from, s * w), spot(to, s * w)] as const) as [readonly [Spot2, Spot2], readonly [Spot2, Spot2], readonly [Spot2, Spot2]];
      const low = ([x, z]: Spot2): number[] => [x, 0, z];
      const high = ([x, z]: Spot2): number[] => [x, tall(x, z), z];
      for (const p of [near, far]) {
        const quad = [low(p[0]), low(p[1]), high(mid[1]), low(p[0]), high(mid[1]), high(mid[0])];
        // Wound so that the upper side is seen, whichever side of the strip it is on.
        const up = (p[1][1] - p[0][1]) * (mid[1][0] - p[0][0]) - (p[1][0] - p[0][0]) * (mid[1][1] - p[0][1]);
        at.push(...(up > 0 ? quad : quad.reverse()).flat());
      }
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(at, 3));
  geometry.computeVertexNormals();
  root.add(new Mesh(geometry, DRIFT));
  return root;
}
type Spot2 = [number, number];

/** All that share a material become one mesh: hundreds of buildings, a handful of draws. */
export function merge(groups: Group[], snowy = false): Mesh[] {
  const parts = new Map<Material, BufferGeometry[]>();
  for (const group of groups) {
    group.updateMatrixWorld(true);
    group.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const material = o.material as Material;
      const whole = o.geometry as BufferGeometry;
      const list = parts.get(material) ?? [];
      list.push((whole.index ? whole.toNonIndexed() : whole).applyMatrix4(o.matrixWorld).deleteAttribute('uv'));
      parts.set(material, list);
    });
  }
  return [...parts].map(([material, geometries]) => new Mesh(weld(mergeGeometries(geometries)), (snowy && SNOWED.get(material)) || material));
}

/** A name painted on a board. */
function board(text: string, tall: number): MeshLambertMaterial {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1024, tall];
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#16283a';
  pen.fillRect(0, 0, 1024, tall);
  pen.strokeStyle = pen.fillStyle = '#f2efe4';
  pen.lineWidth = 5;
  pen.strokeRect(9, 9, 1006, tall - 18);
  pen.font = '700 84px Bahnschrift, Arial, sans-serif';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(text, 512, tall / 2 + 4, 940);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return new MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12 });
}

/** The name over a building's doors, or on both sides of an arch. */
export function sign(text: string, { x, z, width, depth, height, facing, kind }: Building): Object3D {
  const angle = (facing * Math.PI) / 180;
  if (kind === 'arch') {
    const both = new Group();
    const material = board(text, Math.round((1024 * ARCH_TALL) / (width - 1.6)));
    for (const turn of [0, Math.PI]) {
      const face = new PlaneGeometry(width - 1.6, ARCH_TALL - 0.1, 24, 1);
      const p = face.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + height - ARCH_TALL / 2 - ARCH_RISE * (2 * p.getX(i) / (width - 1.4)) ** 2);
      const mesh = new Mesh(face, material);
      mesh.position.z = turn ? -0.11 : 0.11;
      mesh.rotation.y = turn;
      both.add(mesh);
    }
    both.position.set(x, 0, z);
    both.rotation.y = -angle;
    return both;
  }
  const long = Math.min(width * 0.45, 30);
  const face = new Mesh(new PlaneGeometry(long, long / 8), board(text, 128));
  const out = depth / 2 + 0.85;
  face.position.set(x + Math.sin(angle) * out, height * 0.68 + long / 16 + 0.6, z - Math.cos(angle) * out);
  face.rotation.y = Math.PI - angle;
  return face;
}
