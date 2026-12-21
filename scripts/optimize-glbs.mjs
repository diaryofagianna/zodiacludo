import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSET_DIR = fileURLToPath(new URL('../public/assets/zodiac', import.meta.url));
const MAX_BYTES = 150 * 1024;
const MAGIC_GLTF = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

function hasMaterialTexture(material) {
  if (!material) return false;
  return JSON.stringify(material).toLowerCase().includes('texture');
}

function componentByteSize(componentType) {
  switch (componentType) {
    case 5120: // BYTE
    case 5121: // UNSIGNED_BYTE
      return 1;
    case 5122: // SHORT
    case 5123: // UNSIGNED_SHORT
      return 2;
    case 5125: // UNSIGNED_INT
    case 5126: // FLOAT
      return 4;
    default:
      throw new Error(`Unsupported componentType: ${componentType}`);
  }
}

function typeCount(type) {
  switch (type) {
    case 'SCALAR': return 1;
    case 'VEC2': return 2;
    case 'VEC3': return 3;
    case 'VEC4': return 4;
    case 'MAT4': return 16;
    default:
      throw new Error(`Unsupported accessor type: ${type}`);
  }
}

function readGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.readUInt32LE(0) !== MAGIC_GLTF) throw new Error(`Not a GLB: ${filePath}`);
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== CHUNK_JSON) throw new Error(`First chunk not JSON: ${filePath}`);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binHeader = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binHeader);
  const binType = buf.readUInt32LE(binHeader + 4);
  if (binType !== CHUNK_BIN) throw new Error(`Second chunk not BIN: ${filePath}`);
  const bin = buf.subarray(binHeader + 8, binHeader + 8 + binLen);
  return { json, bin };
}

function writeGlb(json, binChunks) {
  const paddedBinChunks = [];
  let binTotal = 0;
  for (const chunk of binChunks) {
    paddedBinChunks.push(chunk);
    binTotal += chunk.length;
    const pad = (4 - (chunk.length % 4)) % 4;
    if (pad) {
      paddedBinChunks.push(Buffer.alloc(pad));
      binTotal += pad;
    }
  }
  const bin = Buffer.concat(paddedBinChunks, binTotal);
  json.buffers = [{ byteLength: bin.length }];

  const jsonBufRaw = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonBufRaw.length % 4)) % 4;
  const jsonBuf = jsonPad
    ? Buffer.concat([jsonBufRaw, Buffer.alloc(jsonPad, 0x20)])
    : jsonBufRaw;

  const totalLen = 12 + 8 + jsonBuf.length + 8 + bin.length;
  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(MAGIC_GLTF, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(jsonBuf.length, 12);
  out.writeUInt32LE(CHUNK_JSON, 16);
  jsonBuf.copy(out, 20);
  out.writeUInt32LE(bin.length, 20 + jsonBuf.length);
  out.writeUInt32LE(CHUNK_BIN, 20 + jsonBuf.length + 4);
  bin.copy(out, 20 + jsonBuf.length + 8);
  return out;
}

function readAccessorFloats(json, bin, accIdx) {
  const acc = json.accessors[accIdx];
  const bv = json.bufferViews[acc.bufferView];
  const n = typeCount(acc.type);
  const compSize = componentByteSize(acc.componentType);
  const stride = bv.byteStride ?? n * compSize;
  const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out = new Float32Array(acc.count * n);
  for (let i = 0; i < acc.count; i++) {
    const off = start + i * stride;
    for (let c = 0; c < n; c++) {
      const p = off + c * compSize;
      if (acc.componentType === 5126) {
        out[i * n + c] = bin.readFloatLE(p);
      } else if (acc.componentType === 5120) {
        const v = bin.readInt8(p);
        out[i * n + c] = acc.normalized ? Math.max(-1, v / 127) : v;
      } else if (acc.componentType === 5122) {
        const v = bin.readInt16LE(p);
        out[i * n + c] = acc.normalized ? Math.max(-1, v / 32767) : v;
      } else {
        throw new Error(`Unsupported float decode componentType ${acc.componentType}`);
      }
    }
  }
  return { count: acc.count, n, data: out };
}

function optimizeGlb(json, bin, { quantizePositions }) {
  const texturedMats = new Set();
  (json.materials ?? []).forEach((m, i) => {
    if (hasMaterialTexture(m)) texturedMats.add(i);
  });

  // Step 1: Drop TEXCOORD_0 from primitives whose material uses no textures.
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (prim.attributes?.TEXCOORD_0 !== undefined && !texturedMats.has(prim.material)) {
        delete prim.attributes.TEXCOORD_0;
      }
    }
  }

  // Collect all referenced accessors and images.
  const usedAcc = new Map(); // accIdx -> role ('POSITION' | 'NORMAL' | 'INDEX' | 'OTHER')
  const markAcc = (idx, role) => {
    if (idx === undefined) return;
    if (!usedAcc.has(idx) || role !== 'OTHER') usedAcc.set(idx, role);
  };
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      markAcc(prim.indices, 'INDEX');
      for (const [attr, idx] of Object.entries(prim.attributes ?? {})) {
        markAcc(idx, attr === 'POSITION' ? 'POSITION' : attr === 'NORMAL' ? 'NORMAL' : 'OTHER');
      }
    }
  }

  // Compute global maxAbs for position quantization if requested.
  let posScale = 1;
  if (quantizePositions) {
    let maxAbs = 0;
    for (const [accIdx, role] of usedAcc) {
      if (role !== 'POSITION') continue;
      const { data } = readAccessorFloats(json, bin, accIdx);
      for (let i = 0; i < data.length; i++) {
        const a = Math.abs(data[i]);
        if (a > maxAbs) maxAbs = a;
      }
    }
    posScale = maxAbs > 0 ? maxAbs : 1;
    // Wrap each node that references a mesh with a uniform scale child so existing TRS & children stay exact.
    const origNodeCount = (json.nodes ?? []).length;
    for (let i = 0; i < origNodeCount; i++) {
      const node = json.nodes[i];
      if (node.mesh === undefined) continue;
      const meshIdx = node.mesh;
      delete node.mesh;
      const childIdx = json.nodes.length;
      json.nodes.push({
        mesh: meshIdx,
        scale: [posScale, posScale, posScale],
      });
      node.children = [...(node.children ?? []), childIdx];
    }
  }

  // Rebuild bufferViews & accessors cleanly (4-byte aligned, compact).
  const newBufferViews = [];
  const newAccessors = [];
  const accRemap = new Map();
  const binChunks = [];
  let cursor = 0;

  const pushView = (chunk, target, byteStride) => {
    const bv = {
      buffer: 0,
      byteOffset: cursor,
      byteLength: chunk.length,
    };
    if (target !== undefined) bv.target = target;
    if (byteStride !== undefined) bv.byteStride = byteStride;
    const idx = newBufferViews.length;
    newBufferViews.push(bv);
    binChunks.push(chunk);
    cursor += chunk.length;
    const pad = (4 - (chunk.length % 4)) % 4;
    if (pad) cursor += pad;
    return idx;
  };

  for (const [oldIdx, role] of usedAcc) {
    const oldAcc = json.accessors[oldIdx];
    const oldBv = json.bufferViews[oldAcc.bufferView];
    let newAcc;

    if (role === 'NORMAL') {
      const { count, data } = readAccessorFloats(json, bin, oldIdx);
      const q = Buffer.alloc(count * 4);
      for (let i = 0; i < count; i++) {
        const x = data[i * 3];
        const y = data[i * 3 + 1];
        const z = data[i * 3 + 2];
        const len = Math.hypot(x, y, z) || 1;
        q.writeInt8(Math.max(-127, Math.min(127, Math.round((x / len) * 127))), i * 4);
        q.writeInt8(Math.max(-127, Math.min(127, Math.round((y / len) * 127))), i * 4 + 1);
        q.writeInt8(Math.max(-127, Math.min(127, Math.round((z / len) * 127))), i * 4 + 2);
        q.writeInt8(0, i * 4 + 3);
      }
      const bvIdx = pushView(q, 34962, 4);
      newAcc = {
        bufferView: bvIdx,
        componentType: 5120,
        normalized: true,
        count,
        type: 'VEC3',
      };
    } else if (role === 'POSITION' && quantizePositions) {
      const { count, data } = readAccessorFloats(json, bin, oldIdx);
      const q = Buffer.alloc(count * 8);
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < count; i++) {
        for (let c = 0; c < 3; c++) {
          const val = Math.max(-32767, Math.min(32767, Math.round((data[i * 3 + c] / posScale) * 32767)));
          q.writeInt16LE(val, i * 8 + c * 2);
          if (val < min[c]) min[c] = val;
          if (val > max[c]) max[c] = val;
        }
        q.writeInt16LE(0, i * 8 + 6);
      }
      const bvIdx = pushView(q, 34962, 8);
      newAcc = {
        bufferView: bvIdx,
        componentType: 5122,
        normalized: true,
        count,
        type: 'VEC3',
        min,
        max,
      };
    } else {
      const start = (oldBv.byteOffset ?? 0) + (oldAcc.byteOffset ?? 0);
      const raw = Buffer.from(bin.subarray(start, start + oldBv.byteLength));
      const bvIdx = pushView(raw, oldBv.target, oldBv.byteStride);
      newAcc = {
        ...oldAcc,
        bufferView: bvIdx,
      };
      delete newAcc.byteOffset;
    }

    const newIdx = newAccessors.length;
    newAccessors.push(newAcc);
    accRemap.set(oldIdx, newIdx);
  }

  // Remap primitive indices & attributes.
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (prim.indices !== undefined) prim.indices = accRemap.get(prim.indices);
      for (const [attr, oldIdx] of Object.entries(prim.attributes ?? {})) {
        prim.attributes[attr] = accRemap.get(oldIdx);
      }
    }
  }

  // Keep embedded images (if any) intact with fresh bufferViews.
  for (const img of json.images ?? []) {
    if (img.bufferView === undefined) continue;
    const oldBv = json.bufferViews[img.bufferView];
    const raw = Buffer.from(bin.subarray(oldBv.byteOffset ?? 0, (oldBv.byteOffset ?? 0) + oldBv.byteLength));
    img.bufferView = pushView(raw, undefined, undefined);
  }

  json.bufferViews = newBufferViews;
  json.accessors = newAccessors;

  const extsUsed = new Set(json.extensionsUsed ?? []);
  extsUsed.add('KHR_mesh_quantization');
  json.extensionsUsed = [...extsUsed];

  const extsReq = new Set(json.extensionsRequired ?? []);
  extsReq.add('KHR_mesh_quantization');
  json.extensionsRequired = [...extsReq];

  return writeGlb(json, binChunks);
}

const files = fs.readdirSync(ASSET_DIR).filter((f) => f.endsWith('.glb')).sort();
for (const file of files) {
  const filePath = path.join(ASSET_DIR, file);
  const before = fs.statSync(filePath).size;
  if (before <= MAX_BYTES) {
    console.log(`skip ${file.padEnd(16)} ${(before / 1024).toFixed(1)} kB (already <= 150 kB)`);
    continue;
  }

  const { json: j1, bin: b1 } = readGlb(filePath);
  let out = optimizeGlb(j1, b1, { quantizePositions: false });
  let mode = 'normal-int8+strip-uv';

  if (out.length > MAX_BYTES) {
    const { json: j2, bin: b2 } = readGlb(filePath);
    out = optimizeGlb(j2, b2, { quantizePositions: true });
    mode = 'pos-int16+normal-int8+strip-uv';
  }

  if (out.length > MAX_BYTES) {
    throw new Error(`${file} still exceeds 150 kB after optimization (${(out.length / 1024).toFixed(1)} kB)`);
  }

  fs.writeFileSync(filePath, out);
  console.log(
    `opt  ${file.padEnd(16)} ${(before / 1024).toFixed(1)} kB -> ${(out.length / 1024).toFixed(1)} kB (${mode})`
  );
}
