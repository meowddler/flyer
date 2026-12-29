import { readFileSync } from 'node:fs';
import type { Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, vi } from 'vitest';

interface Json {
  images?: { bufferView: number }[];
  bufferViews: { byteOffset?: number }[];
  textures?: unknown;
  materials: { extensions?: unknown; normalTexture?: unknown; pbrMetallicRoughness: { baseColorTexture?: unknown; metallicRoughnessTexture?: unknown } }[];
}

/** Read the model's shapes. Node cannot decode pictures, so they are left out, and their sizes are returned instead. */
export async function loadShapes(path: string): Promise<{ scene: Group; pictures: [number, number][] }> {
  const file = readFileSync(path);
  const length = file.readUInt32LE(12);
  const json = JSON.parse(file.toString('utf8', 20, 20 + length)) as Json;
  const start = 20 + length + 8;
  const pictures = (json.images ?? []).map(({ bufferView }): [number, number] => {
    const at = start + (json.bufferViews[bufferView]!.byteOffset ?? 0);
    expect(file.toString('latin1', at + 1, at + 4)).toBe('PNG');
    return [file.readUInt32BE(at + 16), file.readUInt32BE(at + 20)];
  });
  delete json.images;
  delete json.textures;
  for (const material of json.materials) {
    delete material.pbrMetallicRoughness.baseColorTexture;
    delete material.pbrMetallicRoughness.metallicRoughnessTexture;
    delete material.normalTexture;
    delete material.extensions;
  }
  const text = Buffer.from(JSON.stringify(json));
  const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const head = Buffer.alloc(20);
  file.copy(head, 0, 0, 20);
  head.writeUInt32LE(padded.length, 12);
  const glb = Buffer.concat([head, padded, file.subarray(start - 8)]);
  glb.writeUInt32LE(glb.length, 8);
  vi.stubGlobal('self', globalThis);
  const { scene } = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '');
  return { scene, pictures };
}
