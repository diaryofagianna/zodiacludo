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
 * Phần thân/đầu/chân/mắt/tai dựng chung ở đây; mỗi module trong `src/mascots/<id>.ts`
 * nhận `ZodiacSculptParams` và thêm nét riêng (mõm, sừng, bờm, đuôi, hoa văn...).
 */

interface ZodiacRig {
  head: THREE.Mesh;
  headBaseY: number;
  ears: EarGroupRef[];
  eyePupils: THREE.Mesh[];
  eyeWhites: THREE.Mesh[];
  eyeLayout: EyeLayout;
  halo: THREE.Mesh;
  phase: number;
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

  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(geometry: T): T => {
    trackedGeos.push(geometry);
    return geometry;
  };
  const trackMat = <T extends THREE.Material>(material: T): T => {
    trackedMats.push(material);
    return material;
  };

  const plasticMat = mats.seatPlastic[seat];
  const seatMatte = mats.seatMatte[seat];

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

  const addMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    parent: THREE.Object3D = bodyGroup
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadows;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };

  // Thân tròn mập
  const bodyGeo = trackGeo(new THREE.SphereGeometry(1, 22, 16));
  const body = addMesh(bodyGeo, plasticMat);
  body.position.set(0, 0.4, -0.03);
  body.scale.set(0.26, 0.235, 0.29);

  const belly = addMesh(bodyGeo, mats.goatBeardCream);
  belly.position.set(0, 0.37, 0.045);
  belly.scale.set(0.19, 0.185, 0.215);

  // Bốn chân ngắn
  const footGeo = trackGeo(new THREE.CapsuleGeometry(0.062, 0.1, 4, 10));
  const footPositions: [number, number][] = [
    [-0.135, 0.13],
    [0.135, 0.13],
    [-0.145, -0.16],
    [0.145, -0.16],
  ];
  for (const [x, z] of footPositions) {
    const foot = addMesh(footGeo, seatMatte);
    foot.position.set(x, 0.1, z);
  }

  // Đầu
  const headGeo = trackGeo(new THREE.SphereGeometry(0.24, 26, 20));
  const head = addMesh(headGeo, plasticMat);
  const headBaseY = 0.88;
  head.position.set(0, headBaseY, 0.04);

  // Mắt (vị trí do module mascot quyết định qua setEyeLayout)
  const eyeWhiteGeo = trackGeo(new THREE.SphereGeometry(0.05, 14, 12));
  const pupilGeo = trackGeo(new THREE.SphereGeometry(0.028, 12, 10));
  const eyeLayout: EyeLayout = { distX: 0.1, posZ: 0.215, centerY: 0.94, scale: 1 };
  const eyeWhites: THREE.Mesh[] = [];
  const eyePupils: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const white = addMesh(eyeWhiteGeo, mats.eyeWhite);
    white.position.set(side * eyeLayout.distX, eyeLayout.centerY ?? 0.94, eyeLayout.posZ);
    white.scale.set(1, 1.08, 0.85);
    eyeWhites.push(white);

    const pupil = addMesh(pupilGeo, mats.eyePupil);
    pupil.position.set(
      side * eyeLayout.distX,
      eyeLayout.centerY ?? 0.94,
      eyeLayout.posZ + 0.032
    );
    eyePupils.push(pupil);
  }

  const earGroups: EarGroupRef[] = [];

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
    setEyeLayout(layout) {
      eyeLayout.distX = layout.distX;
      eyeLayout.posZ = layout.posZ;
      if (layout.centerY !== undefined) eyeLayout.centerY = layout.centerY;
      if (layout.scale !== undefined) eyeLayout.scale = layout.scale;
      const distX = eyeLayout.distX;
      const posZ = eyeLayout.posZ;
      const centerY = eyeLayout.centerY ?? 0.94;
      const s = eyeLayout.scale ?? 1;
      eyeWhites.forEach((white, i) => {
        const side = i === 0 ? -1 : 1;
        white.position.set(side * distX, centerY, posZ);
        white.scale.set(s, s * 1.08, s * 0.85);
      });
      eyePupils.forEach((pupil, i) => {
        const side = i === 0 ? -1 : 1;
        pupil.position.set(side * distX, centerY, posZ + 0.03 * s);
        pupil.scale.setScalar(s);
      });
    },
  });

  // Vòng sáng dưới chân
  const haloGeo = trackGeo(new THREE.RingGeometry(0.3, 0.44, 36));
  const halo = new THREE.Mesh(haloGeo, mats.haloSelectable);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.025;
  halo.visible = false;
  halo.renderOrder = 2;
  group.add(halo);

  // Hitbox proxy
  const hitGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 1.2, 10, 1, true));
  hitGeo.translate(0, 0.6, 0);
  const hitMesh = new THREE.Mesh(hitGeo, mats.hitInvisible);
  hitMesh.userData = { seat, horseId, kind: 'horse' };
  group.add(hitMesh);

  const rig: ZodiacRig = {
    head,
    headBaseY,
    ears: earGroups,
    eyePupils,
    eyeWhites,
    eyeLayout,
    halo,
    phase: (seat * 4 + horseId) * 0.7,
  };

  const handle: HorseMeshHandle = {
    group,
    bodyGroup,
    hitMesh,
    setHighlighted(isSelectable, isSelected, isHovered) {
      if (isSelected) {
        rig.halo.material = mats.haloSelected;
        rig.halo.visible = true;
      } else if (isHovered) {
        rig.halo.material = mats.haloHovered;
        rig.halo.visible = true;
      } else if (isSelectable) {
        rig.halo.material = mats.haloSelectable;
        rig.halo.visible = true;
      } else {
        rig.halo.visible = false;
      }
    },
    updateExpression(elapsed, isSelectable, isSelected, isHovered) {
      const t = elapsed * 2.1 + rig.phase;
      const energy = isSelected ? 1.7 : isHovered ? 1.3 : 1;
      rig.head.position.y = rig.headBaseY + Math.sin(t) * 0.01 * energy;
      rig.head.rotation.x = Math.sin(t) * 0.045 * energy;
      rig.head.rotation.z = Math.sin(t * 0.65) * 0.03 * energy;
      for (const ear of rig.ears) {
        ear.mesh.rotation.z =
          ear.baseRotZ + Math.sin(t * 1.6 + ear.side * 1.1) * 0.1 * energy;
      }
      if (rig.halo.visible) {
        rig.halo.scale.setScalar(1 + Math.sin(elapsed * 4.2) * 0.05);
        rig.halo.rotation.z = elapsed * 0.6;
      }
      const blinkCycle = (elapsed + rig.phase) % 3.6;
      const blink = blinkCycle > 3.48 ? 0.12 : 1;
      rig.eyePupils.forEach((pupil) => {
        const base = rig.eyeLayout.scale ?? 1;
        pupil.scale.set(base, base * blink, base);
      });
      rig.eyeWhites.forEach((white) => {
        const base = rig.eyeLayout.scale ?? 1;
        white.scale.set(base, base * 1.08 * blink, base * 0.85);
      });
      void isSelectable;
    },
    dispose() {
      group.removeFromParent();
      trackedGeos.forEach((geo) => geo.dispose());
      trackedMats.forEach((mat) => mat.dispose());
      trackedGeos.length = 0;
      trackedMats.length = 0;
    },
  };

  return handle;
}
