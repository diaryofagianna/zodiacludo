import * as THREE from 'three';
import type { SeatIndex } from '../../game/boardGeometry.ts';
import type { CharacterId } from '../../game/characters.ts';
import type {
  EarGroupRef,
  EyeLayout,
  ZodiacGeometries,
  ZodiacMaterials,
  ZodiacSculptFn,
} from '../../shared.ts';
import type { SceneMaterialLibrary } from '../materials.ts';
import type { HorseMeshHandle, HorseSharedGeometries } from '../horseModel.ts';

export type { ZodiacSculptFn } from '../../shared.ts';

/**
 * Dựng một quân con giáp thủ tục (đường dự phòng khi GLB chưa sẵn sàng — docs/22, ADR-0037).
 *
 * Phần đế tiện gỗ, cổ nối, đầu, bóng tiếp đất, mắt hoạt hình có đốm sáng và chuyển động
 * biểu cảm dùng chung ở đây; mỗi module trong `src/mascots/<id>.ts` nhận
 * `ZodiacSculptParams` và thêm nét riêng (mõm, sừng, bờm, đuôi, hoa văn...).
 */

interface PupilEntry {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
}

function addCartoonEyes(
  bodyGroup: THREE.Group,
  mats: SceneMaterialLibrary,
  eyeGeo: THREE.BufferGeometry,
  pupilGeo: THREE.BufferGeometry,
  catchlightGeo: THREE.BufferGeometry,
  distX: number,
  centerY: number,
  posZ: number,
  scale = 1.0
): { eyeGroups: THREE.Group[]; pupilMeshes: PupilEntry[] } {
  const eyeGroups: THREE.Group[] = [];
  const pupilMeshes: PupilEntry[] = [];

  [-1, 1].forEach((side) => {
    const eyeSocket = new THREE.Group();
    eyeSocket.position.set(side * distX, centerY, posZ);
    eyeSocket.scale.setScalar(scale);
    bodyGroup.add(eyeSocket);
    eyeGroups.push(eyeSocket);

    const eye = new THREE.Mesh(eyeGeo, mats.eyeWhite);
    eye.scale.set(0.88, 1.08, 0.85);
    eyeSocket.add(eye);

    const pupil = new THREE.Mesh(pupilGeo, mats.eyePupil);
    const baseX = side * 0.012;
    const baseZ = 0.036;
    pupil.position.set(baseX, 0.004, baseZ);
    eyeSocket.add(pupil);
    pupilMeshes.push({ mesh: pupil, baseX, baseZ });

    const catchlight = new THREE.Mesh(catchlightGeo, mats.eyeWhite);
    catchlight.position.set(side * 0.024, 0.022, 0.052);
    eyeSocket.add(catchlight);
  });

  return { eyeGroups, pupilMeshes };
}

export function buildZodiacPiece(
  character: CharacterId,
  seat: SeatIndex,
  horseId: number,
  mats: SceneMaterialLibrary,
  _geos: HorseSharedGeometries,
  castShadows: boolean,
  sculptFn: ZodiacSculptFn
): HorseMeshHandle {
  const group = new THREE.Group();
  group.name = `piece-${character}-${seat}-${horseId}`;

  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(geometry: T): T => {
    localGeos.push(geometry);
    return geometry;
  };
  const trackMat = <T extends THREE.Material>(material: T): T => {
    localMats.push(material);
    return material;
  };

  // Bóng tiếp đất
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(0.9, 0.9));
  const shadowMesh = new THREE.Mesh(shadowGeo, mats.contactShadow);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.012;
  group.add(shadowMesh);

  // Vòng sáng chọn quân trên mặt bàn
  const haloGeo = trackGeo(new THREE.RingGeometry(0.3, 0.44, 36));
  const haloMesh = new THREE.Mesh(haloGeo, mats.haloSelectable);
  haloMesh.rotation.x = -Math.PI / 2;
  haloMesh.position.y = 0.022;
  haloMesh.visible = false;
  haloMesh.renderOrder = 2;
  group.add(haloMesh);

  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const plasticMat = mats.seatPlastic[seat];
  const goldMat = mats.bridleGold;

  // Kit vật liệu theo tên cũ `goat*` (DEBT-003) để 12 module mascot không phải sửa.
  const zodiacMats: ZodiacMaterials = {
    eyePupil: mats.eyePupil,
    bridleGold: mats.bridleGold,
    goatBeardCream: mats.goatBeardCream,
    goatHornBrown: mats.goatHornBrown,
    goatInnerEarTeal: mats.goatInnerEarTeal,
    goatMuzzlePeach: mats.goatMuzzlePeach,
    goatNoseDark: mats.goatNoseDark,
    goatRibbonRed: mats.goatRibbonRed,
    seatMatte: [mats.seatMatte[0], mats.seatMatte[1], mats.seatMatte[2], mats.seatMatte[3]],
  };

  // Kit geometry dùng chung cho 12 module mascot.
  const zodiacGeos: ZodiacGeometries = {
    earGeo: trackGeo(new THREE.SphereGeometry(0.075, 14, 12)),
    snoutGeo: trackGeo(new THREE.SphereGeometry(0.11, 16, 12)),
    nostrilGeo: trackGeo(new THREE.SphereGeometry(0.02, 8, 8)),
    muzzleBridleGeo: trackGeo(new THREE.TorusGeometry(0.095, 0.014, 8, 18)),
    maneTuftGeo: trackGeo(new THREE.ConeGeometry(0.05, 0.15, 8)),
  };

  // Đế tiện kiểu quân cờ đồ chơi + vòng cổ vàng để cả 12 con giáp đồng bộ
  const pedestalPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.285, 0.0),
    new THREE.Vector2(0.295, 0.04),
    new THREE.Vector2(0.275, 0.1),
    new THREE.Vector2(0.25, 0.18),
    new THREE.Vector2(0.23, 0.28),
    new THREE.Vector2(0.19, 0.36),
    new THREE.Vector2(0.135, 0.44),
    new THREE.Vector2(0.155, 0.49),
    new THREE.Vector2(0.14, 0.56),
    new THREE.Vector2(0.0, 0.56),
  ];
  const pedestalGeo = trackGeo(new THREE.LatheGeometry(pedestalPoints, 26));
  const pedestal = new THREE.Mesh(pedestalGeo, plasticMat);
  pedestal.castShadow = castShadows;
  pedestal.receiveShadow = true;
  bodyGroup.add(pedestal);

  const collarAccent = new THREE.Mesh(zodiacGeos.muzzleBridleGeo, goldMat);
  collarAccent.position.set(0, 0.44, 0.02);
  collarAccent.scale.set(1.52, 1.52, 1.0);
  collarAccent.rotation.x = Math.PI / 2 + 0.1;
  bodyGroup.add(collarAccent);

  const neckBridgeGeo = trackGeo(new THREE.SphereGeometry(0.15, 16, 12));
  const neckBridge = new THREE.Mesh(neckBridgeGeo, plasticMat);
  neckBridge.position.set(0, 0.64, 0.02);
  neckBridge.scale.set(0.92, 1.08, 0.98);
  neckBridge.castShadow = castShadows;
  bodyGroup.add(neckBridge);

  const headGeo = trackGeo(new THREE.SphereGeometry(0.24, 26, 20));
  const head = new THREE.Mesh(headGeo, plasticMat);
  head.position.set(0, 0.88, 0.05);
  head.scale.set(1.06, 0.98, 1.04);
  head.castShadow = castShadows;
  bodyGroup.add(head);

  const earGroups: EarGroupRef[] = [];
  const eyeLayout: Required<EyeLayout> = {
    centerY: 0.92,
    distX: 0.135,
    posZ: 0.235,
    scale: 0.98,
  };

  // Nét riêng của từng con giáp
  sculptFn({
    bodyGroup,
    head,
    plasticMat,
    mats: zodiacMats,
    geos: zodiacGeos,
    castShadows,
    trackGeo,
    trackMat,
    earGroups,
    setEyeLayout: (layout) => {
      eyeLayout.distX = layout.distX;
      eyeLayout.posZ = layout.posZ;
      if (layout.centerY !== undefined) eyeLayout.centerY = layout.centerY;
      if (layout.scale !== undefined) eyeLayout.scale = layout.scale;
    },
  });

  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.048, 14, 12));
  const pupilGeo = trackGeo(new THREE.SphereGeometry(0.028, 12, 10));
  const catchlightGeo = trackGeo(new THREE.SphereGeometry(0.011, 8, 8));
  const { eyeGroups, pupilMeshes } = addCartoonEyes(
    bodyGroup,
    mats,
    eyeGeo,
    pupilGeo,
    catchlightGeo,
    eyeLayout.distX,
    eyeLayout.centerY,
    eyeLayout.posZ,
    eyeLayout.scale
  );

  // Hitbox proxy cho raycasting
  const hitGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 1.2, 10, 1, true));
  hitGeo.translate(0, 0.6, 0);
  const hitMesh = new THREE.Mesh(hitGeo, mats.hitInvisible);
  hitMesh.userData = { kind: 'horse', seat, horseId };
  group.add(hitMesh);

  const phaseOffset = seat * 1.45 + horseId * 0.85;

  return {
    group,
    bodyGroup,
    hitMesh,
    setHighlighted: (selectable: boolean, selected: boolean, hovered = false) => {
      const visible = selectable || selected || hovered;
      haloMesh.visible = visible;
      if (visible) {
        const targetMat = selected
          ? mats.haloSelected
          : hovered
            ? mats.haloHovered
            : mats.haloSelectable;
        if (haloMesh.material !== targetMat) {
          haloMesh.material = targetMat;
        }
      }
    },
    updateExpression: (
      elapsed: number,
      isSelectable: boolean,
      isSelected: boolean,
      isHovered = false
    ) => {
      const blinkCycle = (elapsed + phaseOffset) % 3.9;
      const blinkY =
        blinkCycle > 3.74
          ? Math.max(0.14, Math.abs(Math.cos(((blinkCycle - 3.74) / 0.16) * Math.PI)))
          : 1;
      eyeGroups.forEach((eg) => {
        eg.scale.y = blinkY * eyeLayout.scale;
      });

      const glance =
        Math.sin(elapsed * 1.35 + phaseOffset) > 0.72
          ? Math.sin(elapsed * 2.7 + phaseOffset) * 0.012
          : 0;
      pupilMeshes.forEach(({ mesh, baseX, baseZ }) => {
        mesh.position.x = baseX + glance * 0.45;
        mesh.position.z = baseZ + glance;
      });

      const activeFactor = isSelected ? 1.55 : isHovered ? 1.3 : isSelectable ? 1.05 : 0.42;
      const wiggle =
        Math.sin(elapsed * (isSelected || isHovered ? 8.0 : isSelectable ? 6.2 : 2.3) + phaseOffset) *
        (0.06 * activeFactor);
      earGroups.forEach(({ mesh, baseRotZ, side }) => {
        mesh.rotation.z = baseRotZ + side * wiggle;
      });

      if (haloMesh.visible) {
        haloMesh.scale.setScalar(1 + Math.sin(elapsed * 4.2) * 0.05);
        haloMesh.rotation.z = elapsed * 0.6;
      }

      const amp = isSelected ? 1.65 : isHovered ? 1.3 : isSelectable ? 1.12 : 0.72;
      let rotX = 0;
      let rotZ = 0;
      if (isSelected) {
        rotZ = Math.sin(elapsed * 5.2 + phaseOffset) * 0.16;
        rotX = Math.cos(elapsed * 4.4 + phaseOffset) * 0.09;
      } else if (seat === 3) {
        const curiosity = Math.sin(elapsed * 1.4 + phaseOffset);
        rotZ = Math.sign(curiosity) * Math.pow(Math.abs(curiosity), 0.7) * 0.095 * amp;
        rotX = Math.sin(elapsed * 2.1 + phaseOffset) * 0.03 * amp;
      } else if (seat === 2) {
        rotX = Math.max(0, Math.sin(elapsed * 2.6 + phaseOffset)) * 0.095 * amp;
        rotZ = Math.sin(elapsed * 1.3 + phaseOffset) * 0.025 * amp;
      } else if (seat === 0) {
        rotZ = Math.sin(elapsed * 4.4 + phaseOffset) * 0.075 * amp;
        rotX = Math.cos(elapsed * 3.8 + phaseOffset) * 0.05 * amp;
      } else {
        rotZ = Math.sin(elapsed * 1.9 + phaseOffset) * 0.08 * amp;
        rotX = Math.sin(elapsed * 0.95 + phaseOffset) * 0.035 * amp;
      }

      bodyGroup.rotation.x = rotX;
      bodyGroup.rotation.z = rotZ;
    },
    dispose: () => {
      group.removeFromParent();
      localGeos.forEach((g) => g.dispose());
      localMats.forEach((m) => m.dispose());
      localGeos.length = 0;
      localMats.length = 0;
    },
  };
}
