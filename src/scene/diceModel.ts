import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BOARD_3D_SURFACE_Y } from '../game/boardGeometry.ts';
import type { SceneMaterialLibrary } from './materials.ts';

export interface Dice3DHandle {
  group: THREE.Group;
  diceMeshes: THREE.Mesh[];
  hitMesh: THREE.Mesh;
  triggerRoll: (values: number[]) => void;
  update: (
    dt: number,
    visibleCount: number,
    canRoll?: boolean,
    isHovered?: boolean,
    elapsed?: number,
    onLand?: () => void
  ) => boolean;
  dispose: () => void;
}

/**
 * Euler rotations (XYZ) that put each die face value (1..6) facing UP (+Y).
 * Matches face order [+x:3, -x:4, +y:1, -y:6, +z:2, -z:5].
 */
const TARGET_EULER_BY_VALUE: Record<number, [number, number, number]> = {
  1: [0, 0, 0],
  2: [-Math.PI / 2, 0, 0],
  3: [0, 0, Math.PI / 2],
  4: [0, 0, -Math.PI / 2],
  5: [Math.PI / 2, 0, 0],
  6: [Math.PI, 0, 0],
};

/** BoxGeometry face order: +x (3), -x (4), +y (1), -y (6), +z (2), -z (5). */
const DIE_FACE_VALUE_BY_GROUP = [3, 4, 1, 6, 2, 5];

/**
 * Dồn UV từng mặt vào ô tương ứng của atlas 6 mặt, để cả viên xúc xắc chỉ dùng
 * một material (một draw call thay vì sáu).
 */
function remapDieUvToAtlas(geo: THREE.BufferGeometry): void {
  const uv = geo.getAttribute('uv');
  if (!uv) return;
  // RoundedBoxGeometry đã chuyển sang non-indexed (index = null) nên group trỏ thẳng vào vertex.
  const index = geo.getIndex();
  geo.groups.forEach((group) => {
    const value = DIE_FACE_VALUE_BY_GROUP[group.materialIndex ?? 0] ?? 1;
    for (let i = group.start; i < group.start + group.count; i++) {
      const vertex = index ? index.getX(i) : i;
      uv.setX(vertex, (value - 1 + uv.getX(vertex)) / 6);
    }
  });
  uv.needsUpdate = true;
}

export function create3DDice(
  mats: SceneMaterialLibrary,
  castShadows: boolean
): Dice3DHandle {
  const group = new THREE.Group();
  // Soft rounded toy-cube geometry matching the ivory dice in the Behance video
  const diceGeo = new RoundedBoxGeometry(0.62, 0.62, 0.62, 3, 0.11);
  remapDieUvToAtlas(diceGeo);
  const shadowGeo = new THREE.PlaneGeometry(0.76, 0.76);
  const hitGeo = new THREE.CylinderGeometry(1.18, 1.18, 1.35, 16);
  const cueRingGeo = new THREE.RingGeometry(0.84, 1.04, 36);
  const cueRingMat = new THREE.MeshBasicMaterial({
    color: '#FAD282',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  const diceMeshes: THREE.Mesh[] = [];
  const shadowMeshes: THREE.Mesh[] = [];

  const restY = BOARD_3D_SURFACE_Y + 0.42;
  const restPositions: [number, number][] = [
    [-0.42, 0.14],
    [0.42, -0.14],
  ];

  // Inviting cue ring on center pad when waiting for click-to-roll
  const cueRing = new THREE.Mesh(cueRingGeo, cueRingMat);
  cueRing.rotation.x = -Math.PI / 2;
  cueRing.position.set(0, BOARD_3D_SURFACE_Y + 0.082, 0);
  cueRing.visible = false;
  group.add(cueRing);

  // Generous invisible hit cylinder centered on the dice pair for direct click/tap
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.set(0, BOARD_3D_SURFACE_Y + 0.65, 0);
  hitMesh.userData = { kind: 'dice' };
  group.add(hitMesh);

  restPositions.forEach(([x, z], idx) => {
    const shadow = new THREE.Mesh(shadowGeo, mats.contactShadow);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(x, BOARD_3D_SURFACE_Y + 0.068, z);
    group.add(shadow);
    shadowMeshes.push(shadow);

    const mesh = new THREE.Mesh(diceGeo, mats.ivoryDieMaterial);
    mesh.position.set(x, restY, z);
    mesh.castShadow = castShadows;
    mesh.receiveShadow = true;
    mesh.userData = { kind: 'dice', index: idx };
    group.add(mesh);
    diceMeshes.push(mesh);
  });

  let animTime = 0;
  const animDuration = 0.34;
  let rolling = false;
  let targetValues = [1, 6];

  const triggerRoll = (values: number[]) => {
    targetValues = values.length === 1 ? [values[0], values[0]] : [values[0], values[1]];
    animTime = 0;
    rolling = true;
  };

  const update = (
    dt: number,
    visibleCount: number,
    canRoll = false,
    isHovered = false,
    elapsed = 0,
    onLand?: () => void
  ): boolean => {
    cueRing.visible = canRoll && !rolling;
    if (cueRing.visible) {
      const pulse = 1 + Math.sin(elapsed * 4.5) * 0.08 + (isHovered ? 0.1 : 0);
      cueRing.scale.setScalar(pulse);
      cueRingMat.color.set(isHovered ? '#F15F57' : '#FAD282');
      cueRingMat.opacity = isHovered ? 0.95 : 0.72 + Math.sin(elapsed * 4.5) * 0.18;
    }

    diceMeshes.forEach((mesh, idx) => {
      const visible = idx < visibleCount;
      mesh.visible = visible;
      shadowMeshes[idx].visible = visible;
      const baseX = visibleCount === 1 ? 0 : restPositions[idx][0];
      const baseZ = visibleCount === 1 ? 0 : restPositions[idx][1];

      if (!rolling) {
        const [tx, ty, tz] = TARGET_EULER_BY_VALUE[targetValues[idx]] ?? [0, 0, 0];
        const readyLift = canRoll
          ? (isHovered ? 0.24 : 0.08 + Math.abs(Math.sin(elapsed * 3.4 + idx * 0.6)) * 0.09)
          : 0;
        const targetScale = canRoll && isHovered ? 1.12 : 1.0;

        mesh.position.x = THREE.MathUtils.damp(mesh.position.x, baseX, 14, dt);
        mesh.position.z = THREE.MathUtils.damp(mesh.position.z, baseZ, 14, dt);
        mesh.position.y = THREE.MathUtils.damp(mesh.position.y, restY + readyLift, 14, dt);
        mesh.rotation.x = THREE.MathUtils.damp(mesh.rotation.x, tx, 16, dt);
        mesh.rotation.y = THREE.MathUtils.damp(
          mesh.rotation.y,
          ty + (canRoll ? Math.sin(elapsed * 2.2 + idx) * 0.12 : 0),
          16,
          dt
        );
        mesh.rotation.z = THREE.MathUtils.damp(mesh.rotation.z, tz, 16, dt);
        const s = THREE.MathUtils.damp(mesh.scale.x, targetScale, 14, dt);
        mesh.scale.setScalar(s);
        shadowMeshes[idx].position.x = mesh.position.x;
        shadowMeshes[idx].position.z = mesh.position.z;
        shadowMeshes[idx].scale.setScalar(Math.max(0.72, 1 - readyLift * 0.4));
      }
    });

    if (!rolling) return false;

    animTime += dt;
    const t = Math.min(1, animTime / animDuration);
    const bounce = Math.abs(Math.sin(t * Math.PI * 2.0)) * (1 - t) * 1.65;

    diceMeshes.forEach((mesh, idx) => {
      const baseX = visibleCount === 1 ? 0 : restPositions[idx][0];
      const baseZ = visibleCount === 1 ? 0 : restPositions[idx][1];
      const [tx, ty, tz] = TARGET_EULER_BY_VALUE[targetValues[idx]] ?? [0, 0, 0];

      mesh.position.set(baseX, restY + bounce, baseZ);
      const spinRemaining = (1 - t) * (idx === 0 ? 1 : -1) * Math.PI * 3.0;
      mesh.rotation.set(tx + spinRemaining, ty + spinRemaining * 0.7, tz + spinRemaining * 0.5);
      mesh.scale.setScalar(1);

      shadowMeshes[idx].position.x = baseX;
      shadowMeshes[idx].position.z = baseZ;
      shadowMeshes[idx].scale.setScalar(Math.max(0.55, 1 - bounce * 0.22));
    });

    if (t >= 1) {
      rolling = false;
      diceMeshes.forEach((mesh, idx) => {
        const [tx, ty, tz] = TARGET_EULER_BY_VALUE[targetValues[idx]] ?? [0, 0, 0];
        mesh.rotation.set(tx, ty, tz);
        mesh.position.y = restY;
        shadowMeshes[idx].scale.setScalar(1);
      });
      onLand?.();
    }

    return true;
  };

  return {
    group,
    diceMeshes,
    hitMesh,
    triggerRoll,
    update,
    dispose: () => {
      diceGeo.dispose();
      shadowGeo.dispose();
      hitGeo.dispose();
      cueRingGeo.dispose();
      cueRingMat.dispose();
      hitMat.dispose();
    },
  };
}
