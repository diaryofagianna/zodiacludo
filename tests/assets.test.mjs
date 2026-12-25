import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { normalizeZodiacTemplate, setZodiacAssetBase, zodiacGlbUrl } from '../src/scene/zodiacGlbModels.ts';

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

test('[req-cli-004][r-adr-0037] normalizeZodiacTemplate keeps distinct materials that share a name', () => {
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

test('[req-cli-004][r-adr-0037] every zodiac GLB keeps all of its materials after normalization', async () => {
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

test('[req-ops-008][ac-28][r-adr-0037] every zodiac GLB stays within the 150 kB per-file and 2 MB total budget', async () => {
  const files = (await fs.readdir(ASSET_DIR)).filter((name) => name.endsWith('.glb')).sort();
  assert.ok(files.length >= 12);
  let total = 0;
  for (const file of files) {
    const stat = await fs.stat(path.join(ASSET_DIR, file));
    total += stat.size;
    assert.ok(
      stat.size <= 150 * 1024,
      `${file} exceeds 150 kB budget (${(stat.size / 1024).toFixed(1)} kB)`
    );
  }
  assert.ok(
    total <= 2 * 1024 * 1024,
    `total zodiac GLB size exceeds 2 MB (${(total / (1024 * 1024)).toFixed(2)} MB)`
  );
});

test('[req-cli-004][r-adr-0037] normalizeZodiacTemplate dequantizes normalized Int16 position and Int8 normal attributes cleanly', () => {
  const g1 = new THREE.BufferGeometry();
  g1.setAttribute('position', new THREE.Int16BufferAttribute([0, 0, 0, 16384, 0, 0, 0, 16384, 0], 3, true));
  g1.setAttribute('normal', new THREE.Int8BufferAttribute([0, 0, 127, 0, 0, 127, 0, 0, 127], 3, true));
  const m = new THREE.MeshStandardMaterial({ name: 'shared' });
  const root = new THREE.Group();
  const mesh1 = new THREE.Mesh(g1, m);
  mesh1.scale.setScalar(2);
  const mesh2 = new THREE.Mesh(g1.clone(), m);
  mesh2.position.x = 2;
  mesh2.scale.setScalar(2);
  root.add(mesh1, mesh2);

  const normalized = normalizeZodiacTemplate(root);
  const meshes = collectMeshes(normalized);
  assert.equal(meshes.length, 1, 'same material meshes must merge cleanly');
  const pos = meshes[0].geometry.getAttribute('position');
  assert.ok(pos.array instanceof Float32Array, 'quantized positions must promote to Float32Array');
  const box = new THREE.Box3().setFromObject(normalized);
  const size = new THREE.Vector3();
  box.getSize(size);
  assert.ok(Math.abs(size.y - 1.0) < 1e-4, `normalized height should be 1.0, got ${size.y}`);
});

test('[req-cli-004][r-adr-0037] zodiac GLB URLs carry the build id so the PWA CacheFirst rule cannot serve stale models', () => {
  setZodiacAssetBase('/zodiacludo/');
  globalThis.__BUILD_ID__ = '0d4ff2bd20fe';
  try {
    assert.equal(
      zodiacGlbUrl('dan'),
      '/zodiacludo/assets/zodiac/dan-ho.glb?v=0d4ff2bd20fe',
      'GLB request URL must include the build id after the zodiac/ path'
    );
    assert.equal(
      zodiacGlbUrl('thin'),
      '/zodiacludo/assets/zodiac/thin-rong.glb?v=0d4ff2bd20fe'
    );
    globalThis.__BUILD_ID__ = 'next-build';
    assert.notEqual(
      zodiacGlbUrl('dan'),
      '/zodiacludo/assets/zodiac/dan-ho.glb?v=0d4ff2bd20fe',
      'a new build must produce a new cache key'
    );
  } finally {
    setZodiacAssetBase(null);
    delete globalThis.__BUILD_ID__;
  }
});
