import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { SeatIndex } from '../game/boardGeometry.ts';
import { CHARACTER_IDS, type CharacterId } from '../game/characters.ts';
import { createSceneMaterials, type SceneMaterialLibrary } from './materials.ts';
import { createHorseSharedGeometries, type HorseSharedGeometries } from './horseModel.ts';
import { createCharacterPiece, ensureCharacterModelLoaded } from './zodiacModels.ts';

/**
 * Render ảnh đại diện 3D của toàn bộ 12 linh vật theo màu ghế thành data URL PNG.
 * Dùng cho bảng chọn linh vật (CharacterSelector) khi không muốn dựng cảnh 3D riêng.
 * Nếu WebGL không khả dụng hoặc context bị mất, trả `null` để UI rơi về SVG 2D (`HorsePiece`).
 *
 * Ảnh phải khớp màu với quân trên bàn cờ: cùng tone mapping ACES, cùng exposure và cùng
 * rig đèn + môi trường phòng thu như `threeBoardRuntime.ts` (xem `configureStudioRenderer`,
 * `createStudioLights`, `createStudioEnvironment`).
 *
 * Lưu ý: cache URL nằm duy nhất ở `avatarSnapshotClient.ts`.
 * File này chỉ giữ GPU rig và dedupe các lần render đang chạy (`pending`).
 */

const SNAPSHOT_SIZE = 128;
const IDLE_RIG_TTL_MS = 15_000;
/** Exposure khớp bàn cờ 3D (`threeBoardRuntime.ts`). */
const STUDIO_TONE_MAPPING_EXPOSURE = 0.92;

/** Cùng tone mapping và color space với bàn cờ để màu ảnh không bị tối hơn quân. */
function configureStudioRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = STUDIO_TONE_MAPPING_EXPOSURE;
}

/** Môi trường phản xạ phòng thu giống hệt bàn cờ (PMREM từ RoomEnvironment). */
function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  pmremGenerator.dispose();
  return envTex;
}

/** Đèn 3 điểm ấm giống hệt `threeBoardRuntime.ts` (cùng hướng chiếu). */
function createStudioLights(): THREE.Light[] {
  const hemi = new THREE.HemisphereLight(0xfff1dc, 0x54291b, 0.56);
  const key = new THREE.DirectionalLight(0xffe5c2, 1.32);
  key.position.set(7.5, 16, 9.5);
  const rim = new THREE.DirectionalLight(0xd9ecff, 0.45);
  rim.position.set(-9, 9, -10);
  return [hemi, key, rim];
}

interface SnapshotRig {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  mats: SceneMaterialLibrary;
  geos: HorseSharedGeometries;
  lights: THREE.Light[];
  envTexture: THREE.Texture;
  onContextLost: (event: Event) => void;
}

let rig: SnapshotRig | null = null;
let rigFailed = false;
let rigGeneration = 0;
let idleDisposeTimer: ReturnType<typeof setTimeout> | null = null;

const pending = new Map<string, Promise<string | null>>();
const resetListeners = new Set<() => void>();

export function onAvatarRigReset(listener: () => void): () => void {
  resetListeners.add(listener);
  return () => {
    resetListeners.delete(listener);
  };
}

function notifyRigReset(): void {
  for (const listener of resetListeners) {
    try {
      listener();
    } catch {
      // bỏ qua lỗi từ listener để không chặn teardown
    }
  }
}

function clearIdleTimer(): void {
  if (idleDisposeTimer !== null) {
    clearTimeout(idleDisposeTimer);
    idleDisposeTimer = null;
  }
}

function releaseRigGpu(active: SnapshotRig): void {
  active.renderer.domElement.removeEventListener('webglcontextlost', active.onContextLost);
  for (const light of active.lights) {
    active.scene.remove(light);
    light.dispose?.();
  }
  active.scene.environment = null;
  active.envTexture.dispose();
  active.mats.dispose();
  active.geos.dispose();
  try {
    active.renderer.forceContextLoss();
  } catch {
    // context có thể đã mất trước đó
  }
  active.renderer.dispose();
}

/** Giải phóng GPU rig sau khi rảnh mà KHÔNG xoá cache URL ở avatarSnapshotClient.ts. */
function scheduleIdleRigTeardown(): void {
  clearIdleTimer();
  if (!rig || pending.size > 0) return;
  idleDisposeTimer = setTimeout(() => {
    idleDisposeTimer = null;
    if (!rig || pending.size > 0) return;
    const active = rig;
    rig = null;
    releaseRigGpu(active);
  }, IDLE_RIG_TTL_MS);
}

export function disposeCharacterAvatarRig(): void {
  clearIdleTimer();
  rigGeneration += 1;
  pending.clear();

  const active = rig;
  rig = null;
  rigFailed = false;

  if (active) {
    releaseRigGpu(active);
  }

  notifyRigReset();
}

function isRigContextLost(active: SnapshotRig): boolean {
  try {
    return active.renderer.getContext().isContextLost();
  } catch {
    return true;
  }
}

function createRig(): SnapshotRig | null {
  if (rig) {
    if (!isRigContextLost(rig)) return rig;
    disposeCharacterAvatarRig();
  }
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
    configureStudioRenderer(renderer);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
    camera.position.set(0, 1.0, 2.9);
    camera.lookAt(0, 0.5, 0);

    const lights = createStudioLights();
    for (const light of lights) {
      scene.add(light);
    }
    const envTexture = createStudioEnvironment(renderer);
    scene.environment = envTexture;

    const mats = createSceneMaterials(renderer, { skipBoardTextures: true });
    const geos = createHorseSharedGeometries();

    const onContextLost = () => {
      if (rig?.renderer === renderer) {
        disposeCharacterAvatarRig();
      }
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    rig = { renderer, scene, camera, mats, geos, lights, envTexture, onContextLost };
    return rig;
  } catch {
    rigFailed = true;
    return null;
  }
}

async function renderAvatar(seat: SeatIndex, character: CharacterId): Promise<string | null> {
  const startGen = rigGeneration;

  try {
    await ensureCharacterModelLoaded(character);
  } catch {
    // rơi về ngựa đồ chơi nếu không nạp được model
  }

  if (startGen !== rigGeneration) return null;

  const active = createRig();
  if (!active || startGen !== rigGeneration) return null;

  const handle = createCharacterPiece(character, seat, 0, active.mats, active.geos, false);
  handle.hitMesh.visible = false;
  active.scene.add(handle.group);

  let contextLost = false;
  let result: string | null = null;
  try {
    if (isRigContextLost(active)) {
      contextLost = true;
      return null;
    }
    handle.updateExpression(0, false, false, false);
    active.renderer.render(active.scene, active.camera);
    if (isRigContextLost(active)) {
      contextLost = true;
      return null;
    }
    const url = active.renderer.domElement.toDataURL('image/png');
    result = url.startsWith('data:image') ? url : null;
  } catch {
    if (isRigContextLost(active)) {
      contextLost = true;
    }
    return null;
  } finally {
    active.scene.remove(handle.group);
    handle.dispose();
  }

  if (contextLost || startGen !== rigGeneration || rig !== active) {
    if (contextLost && rig === active) {
      disposeCharacterAvatarRig();
    }
    return null;
  }

  return result;
}

export function ensureCharacterAvatar3D(
  seat: SeatIndex,
  character: CharacterId
): Promise<string | null> {
  const key = `${seat}:${character}`;
  const running = pending.get(key);
  if (running) return running;

  clearIdleTimer();
  const startGen = rigGeneration;
  const task = renderAvatar(seat, character)
    .then((url) => (startGen === rigGeneration ? url : null))
    .catch(() => null)
    .finally(() => {
      if (pending.get(key) === task) {
        pending.delete(key);
      }
      if (pending.size === 0) {
        scheduleIdleRigTeardown();
      }
    });

  pending.set(key, task);
  return task;
}

export async function ensureSeatCharacterGallery3D(
  seat: SeatIndex
): Promise<Record<CharacterId, string> | null> {
  if (!createRig()) return null;

  const startGen = rigGeneration;
  const result: Partial<Record<CharacterId, string>> = {};
  let any = false;
  for (const character of CHARACTER_IDS) {
    if (startGen !== rigGeneration) return null;
    const url = await ensureCharacterAvatar3D(seat, character);
    if (startGen !== rigGeneration) return null;
    if (url) {
      result[character] = url;
      any = true;
    }
  }
  return any ? (result as Record<CharacterId, string>) : null;
}

export interface MascotExportSession {
  render: (seat: SeatIndex, character: CharacterId, rotationY?: number) => Promise<string | null>;
  dispose: () => void;
}

/**
 * Tạo phiên kết xuất PNG nền trong suốt độ phân giải cao (mặc định 512×512)
 * cho toàn bộ 12 linh vật trên cùng một WebGL context rồi giải phóng gọn sau khi xong.
 */
export function createMascotExportSession(size = 512): MascotExportSession | null {
  if (typeof document === 'undefined') return null;

  const clampedSize = Math.max(128, Math.min(1024, Math.floor(size)));
  let disposed = false;
  let lost = false;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = clampedSize;
    canvas.height = clampedSize;
    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
    });
    renderer.setPixelRatio(1);
    renderer.setSize(clampedSize, clampedSize, false);
    renderer.setClearColor(0x000000, 0);
    configureStudioRenderer(renderer);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    camera.position.set(0, 1.08, 3.2);
    camera.lookAt(0, 0.5, 0);

    const lights = createStudioLights();
    for (const light of lights) {
      scene.add(light);
    }
    const envTexture = createStudioEnvironment(renderer);
    scene.environment = envTexture;

    const mats = createSceneMaterials(renderer, { skipBoardTextures: true });
    const geos = createHorseSharedGeometries();

    const onContextLost = () => {
      lost = true;
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const isLost = () => {
      if (lost) return true;
      try {
        return renderer.getContext().isContextLost();
      } catch {
        return true;
      }
    };

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const light of lights) {
        scene.remove(light);
        light.dispose?.();
      }
      scene.environment = null;
      envTexture.dispose();
      mats.dispose();
      geos.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // context có thể đã mất trước đó
      }
      renderer.dispose();
    };

    return {
      async render(seat, character, rotationY = 0.34) {
        if (disposed || isLost()) return null;
        try {
          await ensureCharacterModelLoaded(character);
        } catch {
          // rơi về ngựa đồ chơi nếu không nạp được model
        }
        if (disposed || isLost()) return null;

        const handle = createCharacterPiece(character, seat, 0, mats, geos, false);
        handle.hitMesh.visible = false;
        handle.group.rotation.y = rotationY;
        scene.add(handle.group);

        try {
          handle.updateExpression(0, false, false, false);
          renderer.render(scene, camera);
          if (disposed || isLost()) return null;
          const url = canvas.toDataURL('image/png');
          return url.startsWith('data:image') ? url : null;
        } catch {
          return null;
        } finally {
          scene.remove(handle.group);
          handle.dispose();
        }
      },
      dispose,
    };
  } catch {
    return null;
  }
}

if (import.meta.hot) {
  import.meta.hot.dispose(disposeCharacterAvatarRig);
}
