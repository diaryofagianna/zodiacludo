import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import { ZODIAC_IDS, type CharacterId, type ZodiacId } from '../game/characters.ts';
import type { SceneMaterialLibrary } from './materials.ts';
import type { HorseMeshHandle, HorseSharedGeometries } from './horseModel.ts';

/**
 * GLB linh vật: mỗi con giáp là một file trong `assets/zodiac/`, nạp lười một lần
 * rồi nhân bản cho từng quân.
 *
 * Mỗi file mang đúng một vật liệu `plastic_seat_N` đã nhuộm màu ghế lúc xuất, nên
 * khi dựng quân cho ghế khác phải đổi màu vật liệu đó theo `SEAT_THEMES[seat]`.
 * Hình học của template được chia sẻ giữa các bản sao; vật liệu nhuộm tạo một lần
 * cho mỗi cặp (con giáp, ghế).
 */

const GLB_FILES: Record<ZodiacId, string> = {
  ty: 'ty-chuot.glb',
  suu: 'suu-trau.glb',
  dan: 'dan-ho.glb',
  mao: 'mao-meo.glb',
  thin: 'thin-rong.glb',
  ty_snake: 'ty-ran.glb',
  ngo: 'ngo-ngua.glb',
  mui: 'mui-de.glb',
  than: 'than-khi.glb',
  dau: 'dau-ga.glb',
  tuat: 'tuat-cho.glb',
  hoi: 'hoi-heo.glb',
};

/** Chiều cao đích của linh vật, tính theo cạnh một ô (CELL_3D_SIZE = 1). */
const PIECE_TARGET_HEIGHT = 1.0;
const HIT_RADIUS = 0.34;
const HIT_HEIGHT = 1.2;
const SEAT_MATERIAL_PREFIX = 'plastic_seat';

const GLB_RETRY_COOLDOWN_MS = 15_000;

const templates = new Map<ZodiacId, THREE.Group>();
const inflight = new Map<ZodiacId, Promise<boolean>>();
const retryAfter = new Map<ZodiacId, number>();
const tinted = new Map<string, THREE.MeshStandardMaterial>();

let loader: GLTFLoader | null = null;
let hitGeometry: THREE.CylinderGeometry | null = null;
let hitMaterial: THREE.MeshBasicMaterial | null = null;
let haloGeometry: THREE.RingGeometry | null = null;

let assetBaseOverride: string | null = null;

/** Đổi gốc asset, ví dụ khi chuyển mô hình sang CDN. `null` là quay về `BASE_URL`. */
export function setZodiacAssetBase(base: string | null): void {
  assetBaseOverride = base;
}

function assetBase(): string {
  if (assetBaseOverride) return assetBaseOverride;
  const meta = import.meta as unknown as { env?: { BASE_URL?: string } };
  return meta.env?.BASE_URL ?? '/';
}

function getLoader(): GLTFLoader {
  if (!loader) loader = new GLTFLoader();
  return loader;
}

function getHitResources(): { geometry: THREE.CylinderGeometry; material: THREE.MeshBasicMaterial } {
  if (!hitGeometry) {
    hitGeometry = new THREE.CylinderGeometry(HIT_RADIUS, HIT_RADIUS, HIT_HEIGHT, 8, 1, true);
    hitGeometry.translate(0, HIT_HEIGHT / 2, 0);
  }
  if (!hitMaterial) {
    // material tàng hình nhưng mesh vẫn dương tính với raycast
    hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
  }
  return { geometry: hitGeometry, material: hitMaterial };
}

function getHaloGeometry(): THREE.RingGeometry {
  if (!haloGeometry) {
    haloGeometry = new THREE.RingGeometry(0.3, 0.44, 36);
  }
  return haloGeometry;
}

/**
 * Gộp primitive theo vật liệu. Một file có 11-23 primitive; sau khi gộp còn 4-10
 * mesh, đủ để 16 quân nằm trong ngân sách draw call của 22.
 */
function mergeByMaterial(source: THREE.Object3D): THREE.Group {
  const merged = new THREE.Group();
  const buckets = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();

  source.updateWorldMatrix(true, true);
  source.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const attributes = Object.keys(mesh.geometry.attributes).sort().join(',');
    // Gộp theo danh tính vật liệu (uuid), không theo tên: GLB có thể chứa nhiều
    // vật liệu khác màu nhưng cùng tên (ví dụ `material` trong suu-trau.glb).
    const key = `${mesh.material.uuid}|${mesh.geometry.index ? 'i' : 'n'}|${attributes}`;
    const bucket = buckets.get(key);
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    if (bucket) {
      bucket.geometries.push(geometry);
    } else {
      buckets.set(key, { material: mesh.material, geometries: [geometry] });
    }
  });

  buckets.forEach(({ material, geometries }) => {
    const geometry = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false);
    if (!geometry) return;
    if (geometries.length > 1) geometries.forEach((g) => g.dispose());
    merged.add(new THREE.Mesh(geometry, material));
  });

  return merged;
}

/** Chuẩn hoá template: gộp theo vật liệu, cao đúng PIECE_TARGET_HEIGHT, chân ở y = 0, tâm ở gốc. */
export function normalizeZodiacTemplate(source: THREE.Object3D): THREE.Group {
  const wrapper = new THREE.Group();
  const inner = mergeByMaterial(source);
  wrapper.add(inner);

  inner.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = new THREE.Vector3();
  box.getSize(size);
  const height = size.y > 1e-6 ? size.y : 1;
  const scale = PIECE_TARGET_HEIGHT / height;
  inner.scale.setScalar(scale);

  const center = new THREE.Vector3();
  box.getCenter(center);
  inner.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);

  return wrapper;
}

function seatTint(character: CharacterId, seat: SeatIndex, base: THREE.Material): THREE.Material {
  if (!base.name.startsWith(SEAT_MATERIAL_PREFIX)) return base;

  const key = `${character}:${seat}:${base.uuid}`;
  const cached = tinted.get(key);
  if (cached) return cached;

  const clone = (base as THREE.MeshStandardMaterial).clone();
  clone.name = `${base.name}@${seat}`;
  clone.color = new THREE.Color(SEAT_THEMES[seat].primary);
  clone.needsUpdate = true;
  tinted.set(key, clone);
  return clone;
}

export function isZodiacGlbReady(character: CharacterId): boolean {
  return templates.has(character);
}

export function hasZodiacGlbFailed(character: CharacterId): boolean {
  const until = retryAfter.get(character);
  if (until === undefined) return false;
  if (Date.now() >= until) {
    retryAfter.delete(character);
    return false;
  }
  return true;
}

export async function ensureZodiacGlbLoaded(character: CharacterId): Promise<boolean> {
  if (templates.has(character)) return true;
  if (hasZodiacGlbFailed(character)) return false;

  const running = inflight.get(character);
  if (running) return running;

  const url = `${assetBase()}assets/zodiac/${GLB_FILES[character]}`;
  const promise = getLoader()
    .loadAsync(url)
    .then((gltf) => {
      retryAfter.delete(character);
      templates.set(character, normalizeZodiacTemplate(gltf.scene));
      return true;
    })
    .catch((error: unknown) => {
      retryAfter.set(character, Date.now() + GLB_RETRY_COOLDOWN_MS);
      console.warn(`[zodiac] không nạp được ${url}`, error);
      return false;
    })
    .finally(() => {
      inflight.delete(character);
    });

  inflight.set(character, promise);
  return promise;
}

export async function ensureAllZodiacGlbsLoaded(): Promise<boolean[]> {
  return Promise.all(ZODIAC_IDS.map((id) => ensureZodiacGlbLoaded(id)));
}

/**
 * Tạo một quân từ template GLB. Trả `null` khi template chưa sẵn sàng, để nơi gọi
 * rơi về hình thủ tục hoặc ngựa đồ chơi.
 */
export function createZodiacGlbPiece(
  character: CharacterId,
  seat: SeatIndex,
  horseId: number,
  mats: SceneMaterialLibrary,
  _geos: HorseSharedGeometries,
  castShadows: boolean
): HorseMeshHandle | null {
  const template = templates.get(character);
  if (!template) return null;

  const bodyGroup = template.clone(true);
  bodyGroup.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadows;
    mesh.receiveShadow = false;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((m) => seatTint(character, seat, m))
      : seatTint(character, seat, mesh.material);
  });

  const group = new THREE.Group();
  group.name = `piece-${character}-${seat}-${horseId}`;
  group.add(bodyGroup);

  const { geometry, material } = getHitResources();
  const hitMesh = new THREE.Mesh(geometry, material);
  hitMesh.name = 'piece-hit';
  hitMesh.userData = { seat, horseId, kind: 'horse' };
  group.add(hitMesh);

  const halo = new THREE.Mesh(getHaloGeometry(), mats.haloSelectable);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.025;
  halo.visible = false;
  halo.renderOrder = 2;
  group.add(halo);

  const phase = (seat * 4 + horseId) * 0.7;

  const handle: HorseMeshHandle = {
    group,
    bodyGroup,
    hitMesh,
    setHighlighted(isSelectable, isSelected, isHovered) {
      if (isSelected) {
        halo.material = mats.haloSelected;
        halo.visible = true;
      } else if (isHovered) {
        halo.material = mats.haloHovered;
        halo.visible = true;
      } else if (isSelectable) {
        halo.material = mats.haloSelectable;
        halo.visible = true;
      } else {
        halo.visible = false;
      }
    },
    updateExpression(elapsed, isSelectable, isSelected, isHovered) {
      const amplitude = isSelected ? 0.035 : isHovered ? 0.025 : 0.015;
      bodyGroup.position.y = Math.sin(elapsed * 2 + phase) * amplitude;
      bodyGroup.rotation.z = Math.sin(elapsed * 1.3 + phase) * (isSelectable ? 0.03 : 0.015);
      const targetScale = isSelected ? 1.05 : isHovered ? 1.03 : 1;
      const s = bodyGroup.scale.x + (targetScale - bodyGroup.scale.x) * 0.2;
      bodyGroup.scale.setScalar(s);
    },
    dispose() {
      group.removeFromParent();
      group.remove(hitMesh);
      group.remove(halo);
      group.remove(bodyGroup);
      // hình học và vật liệu gốc là tài nguyên chia sẻ, không giải phóng ở đây
    },
  };

  return handle;
}

/** Giải phóng toàn bộ template và vật liệu đã nhuộm. Gọi khi gỡ cảnh. */
export function disposeZodiacGlbCache(): void {
  templates.forEach((template) => {
    template.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
  });
  templates.clear();
  retryAfter.clear();
  tinted.forEach((material) => material.dispose());
  tinted.clear();
  hitGeometry?.dispose();
  hitGeometry = null;
  hitMaterial?.dispose();
  hitMaterial = null;
  haloGeometry?.dispose();
  haloGeometry = null;
}
