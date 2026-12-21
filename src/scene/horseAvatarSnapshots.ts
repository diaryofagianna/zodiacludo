import * as THREE from 'three';
import type { SeatIndex } from '../game/boardGeometry.ts';
import { CHARACTER_IDS, type CharacterId } from '../game/characters.ts';
import { createSceneMaterials, type SceneMaterialLibrary } from './materials.ts';
import { createHorseSharedGeometries, type HorseSharedGeometries } from './horseModel.ts';
import { createCharacterPiece, ensureCharacterModelLoaded } from './zodiacModels.ts';

/**
 * Render ảnh đại diện 3D của từng linh vật theo màu ghế thành data URL PNG.
 * Dùng cho bảng chọn linh vật (CharacterSelector) khi không muốn dựng cảnh 3D riêng.
 * Nếu WebGL không khả dụng, trả `null` để UI rơi về `HorsePiece` (emoji 2D).
 */

const SNAPSHOT_SIZE = 128;

interface SnapshotRig {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  mats: SceneMaterialLibrary;
  geos: HorseSharedGeometries;
}

let rig: SnapshotRig | null = null;
let rigFailed = false;

const avatarCache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();

function createRig(): SnapshotRig | null {
  if (rig) return rig;
  if (rigFailed) return null;
  if (typeof document === 'undefined') return null;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = SNAPSHOT_SIZE;
    canvas.height = SNAPSHOT_SIZE;
    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    renderer.setPixelRatio(1);
    renderer.setSize(SNAPSHOT_SIZE, SNAPSHOT_SIZE, false);
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
    camera.position.set(0, 1.0, 2.9);
    camera.lookAt(0, 0.5, 0);

    const hemi = new THREE.HemisphereLight('#FFF6E4', '#5A3A2A', 1.15);
    scene.add(hemi);
    const key = new THREE.DirectionalLight('#FFFFFF', 1.7);
    key.position.set(2.4, 4.2, 3.2);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#BBD9FF', 0.7);
    rim.position.set(-3, 2.2, -2.4);
    scene.add(rim);

    const mats = createSceneMaterials(renderer, { skipBoardTextures: true });
    const geos = createHorseSharedGeometries();

    rig = { renderer, scene, camera, mats, geos };
    return rig;
  } catch {
    rigFailed = true;
    return null;
  }
}

async function renderAvatar(seat: SeatIndex, character: CharacterId): Promise<string | null> {
  const active = createRig();
  if (!active) return null;

  try {
    await ensureCharacterModelLoaded(character);
  } catch {
    // rơi về ngựa đồ chơi nếu không nạp được model
  }

  const handle = createCharacterPiece(character, seat, 0, active.mats, active.geos, false);
  handle.hitMesh.visible = false;
  active.scene.add(handle.group);

  try {
    handle.updateExpression(0, false, false, false);
    active.renderer.render(active.scene, active.camera);
    const url = active.renderer.domElement.toDataURL('image/png');
    return url.startsWith('data:image') ? url : null;
  } catch {
    return null;
  } finally {
    active.scene.remove(handle.group);
    handle.dispose();
  }
}

export function ensureCharacterAvatar3D(
  seat: SeatIndex,
  character: CharacterId
): Promise<string | null> {
  const key = `${seat}:${character}`;
  const cached = avatarCache.get(key);
  if (cached) return Promise.resolve(cached);

  const running = pending.get(key);
  if (running) return running;

  const task = renderAvatar(seat, character)
    .then((url) => {
      if (url) avatarCache.set(key, url);
      return url;
    })
    .catch(() => null)
    .finally(() => {
      pending.delete(key);
    });

  pending.set(key, task);
  return task;
}

export async function ensureSeatCharacterGallery3D(
  seat: SeatIndex
): Promise<Record<CharacterId, string> | null> {
  if (!createRig()) return null;

  const result: Partial<Record<CharacterId, string>> = {};
  let any = false;
  for (const character of CHARACTER_IDS) {
    const url = await ensureCharacterAvatar3D(seat, character);
    if (url) {
      result[character] = url;
      any = true;
    }
  }
  return any ? (result as Record<CharacterId, string>) : null;
}
