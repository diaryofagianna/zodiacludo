import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { normalizeZodiacTemplate } from '../src/scene/zodiacGlbModels.ts';

const ASSET_DIR = fileURLToPath(new URL('../public/assets/zodiac', import.meta.url));

function collectMeshes(root) {
  const meshes = [];
  root.traverse((object) => {
    if (object.isMesh) meshes.push(object);
  });
  return meshes;
}

/** Đọc khối JSON của file GLB (12-byte header + chunk JSON đầu tiên). */
function readGlbJson(buffer) {
  assert.equal(buffer.toString('ascii', 0, 4), 'glTF', 'not a binary glTF file');
  const jsonLength = buffer.readUInt32LE(12);
  return JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
}

/**
 * Dựng lại cảnh THREE tương đương dữ liệu GLB mà không cần GLTFLoader (trình nạp
 * này cần DOM để giải mã ảnh nhúng). Mỗi material index là một đối tượng riêng,
 * đúng như GLTFLoader tạo ra, kể cả khi các material trùng tên.
 */
function buildSceneFromGlbJson(json) {
  const materials = (json.materials ?? []).map(
    (definition) => new THREE.MeshStandardMaterial({ name: definition.name })
  );
  const root = new THREE.Group();
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      if (primitive.material === undefined) continue;
      root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), materials[primitive.material]));
    }
  }
  return root;
}

function referencedMaterials(json) {
  const referenced = new Set();
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      if (primitive.material !== undefined) referenced.add(primitive.material);
    }
  }
  return referenced;
}

test('normalizeZodiacTemplate keeps distinct materials that share a name', () => {
  const root = new THREE.Group();
  for (const [index, color] of [[0, 0xd94b3d], [1, 0x3d7ad9]]) {
    const material = new THREE.MeshStandardMaterial({ name: 'material', color });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    mesh.position.x = index * 2;
    root.add(mesh);
  }

  const meshes = collectMeshes(normalizeZodiacTemplate(root));
  assert.equal(meshes.length, 2, 'two differently-coloured materials named "material" must stay separate');
  assert.deepEqual(
    meshes.map((m) => m.material.color.getHex()).sort((a, b) => a - b),
    [0x3d7ad9, 0xd94b3d].sort((a, b) => a - b)
  );
});

test('every zodiac GLB keeps all of its materials after normalization', async () => {
  const files = (await fs.readdir(ASSET_DIR)).filter((name) => name.endsWith('.glb')).sort();
  assert.ok(files.length >= 12, `expected 12 zodiac GLB files, found ${files.length}`);

  for (const file of files) {
    const json = readGlbJson(await fs.readFile(path.join(ASSET_DIR, file)));
    const inputMaterials = referencedMaterials(json);
    const root = buildSceneFromGlbJson(json);
    const outputMaterials = new Set(collectMeshes(normalizeZodiacTemplate(root)).map((mesh) => mesh.material));

    assert.equal(
      outputMaterials.size,
      inputMaterials.size,
      `${file}: material count changed after merge (${inputMaterials.size} -> ${outputMaterials.size})`
    );
    for (const material of root.children.map((mesh) => mesh.material)) {
      assert.ok(outputMaterials.has(material), `${file}: material "${material.name}" was dropped or merged`);
    }
  }
});
