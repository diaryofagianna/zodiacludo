import * as THREE from 'three';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import type { SceneMaterialLibrary } from './materials.ts';

/**
 * Ngựa đồ chơi thủ tục dùng chung: một bộ geometry chia sẻ cho cả 16 quân,
 * mỗi quân chỉ khác vật liệu ghế, vị trí và biểu cảm.
 *
 * Quy ước: quân cao ~1.0 đơn vị (CELL_3D_SIZE = 1), chân đặt ở y = 0, hướng nhìn +Z.
 */

export interface HorseSharedGeometries {
  body: THREE.SphereGeometry;
  chest: THREE.SphereGeometry;
  neck: THREE.SphereGeometry;
  head: THREE.SphereGeometry;
  snout: THREE.SphereGeometry;
  ear: THREE.ConeGeometry;
  leg: THREE.CapsuleGeometry;
  hoof: THREE.CylinderGeometry;
  tail: THREE.ConeGeometry;
  mane: THREE.ConeGeometry;
  saddle: THREE.SphereGeometry;
  eyeWhite: THREE.SphereGeometry;
  pupil: THREE.SphereGeometry;
  bridle: THREE.TorusGeometry;
  halo: THREE.RingGeometry;
  hit: THREE.CylinderGeometry;
  dispose(): void;
}

export interface HorseMeshHandle {
  group: THREE.Group;
  bodyGroup: THREE.Object3D;
  hitMesh: THREE.Mesh;
  updateExpression(
    elapsed: number,
    isSelectable: boolean,
    isSelected: boolean,
    isHovered: boolean
  ): void;
  setHighlighted(isSelectable: boolean, isSelected: boolean, isHovered: boolean): void;
  dispose(): void;
}

export function createHorseSharedGeometries(): HorseSharedGeometries {
  const body = new THREE.SphereGeometry(1, 22, 16);
  const chest = new THREE.SphereGeometry(1, 18, 14);
  const neck = new THREE.SphereGeometry(1, 16, 12);
  const head = new THREE.SphereGeometry(1, 20, 16);
  const snout = new THREE.SphereGeometry(1, 16, 12);
  const ear = new THREE.ConeGeometry(0.045, 0.14, 10);
  const leg = new THREE.CapsuleGeometry(0.048, 0.2, 4, 10);
  const hoof = new THREE.CylinderGeometry(0.058, 0.066, 0.07, 12);
  const tail = new THREE.ConeGeometry(0.07, 0.32, 10);
  const mane = new THREE.ConeGeometry(0.055, 0.16, 8);
  const saddle = new THREE.SphereGeometry(1, 18, 12);
  const eyeWhite = new THREE.SphereGeometry(0.034, 12, 10);
  const pupil = new THREE.SphereGeometry(0.019, 10, 8);
  const bridle = new THREE.TorusGeometry(0.1, 0.016, 8, 20);
  const halo = new THREE.RingGeometry(0.3, 0.44, 36);
  const hit = new THREE.CylinderGeometry(0.34, 0.34, 1.2, 10, 1, true);
  hit.translate(0, 0.6, 0);

  return {
    body,
    chest,
    neck,
    head,
    snout,
    ear,
    leg,
    hoof,
    tail,
    mane,
    saddle,
    eyeWhite,
    pupil,
    bridle,
    halo,
    hit,
    dispose() {
      body.dispose();
      chest.dispose();
      neck.dispose();
      head.dispose();
      snout.dispose();
      ear.dispose();
      leg.dispose();
      hoof.dispose();
      tail.dispose();
      mane.dispose();
      saddle.dispose();
      eyeWhite.dispose();
      pupil.dispose();
      bridle.dispose();
      halo.dispose();
      hit.dispose();
    },
  };
}

interface ToyHorseRig {
  headGroup: THREE.Group;
  ears: THREE.Object3D[];
  tail: THREE.Object3D;
  maneGroup: THREE.Group;
  halo: THREE.Mesh;
  eyePupils: THREE.Mesh[];
  phase: number;
}

export function createToyHorse(
  seat: SeatIndex,
  horseId: number,
  mats: SceneMaterialLibrary,
  geos: HorseSharedGeometries,
  castShadows: boolean
): HorseMeshHandle {
  const group = new THREE.Group();
  group.name = `toy-horse-${seat}-${horseId}`;

  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const theme = SEAT_THEMES[seat];
  const plastic = mats.seatPlastic[seat];
  const pad = mats.seatMatte[seat];
  const cream = mats.goatBeardCream;
  const muzzle = mats.goatMuzzlePeach;
  const dark = mats.goatNoseDark;
  const gold = mats.bridleGold;

  const addMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    parent: THREE.Object3D,
    shadow = castShadows
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };

  // Thân
  const body = addMesh(geos.body, plastic, bodyGroup);
  body.position.set(0, 0.5, 0);
  body.scale.set(0.185, 0.175, 0.265);

  const chest = addMesh(geos.chest, plastic, bodyGroup);
  chest.position.set(0, 0.53, 0.13);
  chest.scale.set(0.165, 0.16, 0.16);

  const rump = addMesh(geos.chest, plastic, bodyGroup);
  rump.position.set(0, 0.5, -0.14);
  rump.scale.set(0.175, 0.165, 0.16);

  // Yên
  const saddle = addMesh(geos.saddle, pad, bodyGroup);
  saddle.position.set(0, 0.635, -0.01);
  saddle.scale.set(0.165, 0.05, 0.2);

  const saddleTrim = addMesh(geos.saddle, gold, bodyGroup);
  saddleTrim.position.set(0, 0.66, -0.01);
  saddleTrim.scale.set(0.09, 0.032, 0.11);

  // Cổ + đầu
  const neck = addMesh(geos.neck, plastic, bodyGroup);
  neck.position.set(0, 0.68, 0.15);
  neck.scale.set(0.105, 0.17, 0.115);
  neck.rotation.x = -0.42;

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.83, 0.25);
  bodyGroup.add(headGroup);

  const head = addMesh(geos.head, plastic, headGroup);
  head.position.set(0, 0, 0);
  head.scale.set(0.125, 0.135, 0.16);

  const snout = addMesh(geos.snout, muzzle, headGroup);
  snout.position.set(0, -0.045, 0.125);
  snout.scale.set(0.085, 0.075, 0.095);

  const noseL = addMesh(geos.pupil, dark, headGroup);
  noseL.position.set(-0.032, -0.02, 0.212);
  noseL.scale.setScalar(0.55);
  const noseR = addMesh(geos.pupil, dark, headGroup);
  noseR.position.set(0.032, -0.02, 0.212);
  noseR.scale.setScalar(0.55);

  const bridle = addMesh(geos.bridle, gold, headGroup);
  bridle.position.set(0, -0.03, 0.115);
  bridle.rotation.x = Math.PI / 2;
  bridle.scale.set(0.95, 0.9, 0.7);

  // Mắt
  const eyePupils: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const white = addMesh(geos.eyeWhite, mats.eyeWhite, headGroup);
    white.position.set(side * 0.072, 0.045, 0.108);
    white.scale.set(0.9, 1.05, 0.8);
    const pupil = addMesh(geos.pupil, mats.eyePupil, headGroup);
    pupil.position.set(side * 0.078, 0.045, 0.128);
    eyePupils.push(pupil);
  }

  // Tai
  const ears: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const ear = addMesh(geos.ear, cream, headGroup);
    ear.position.set(side * 0.07, 0.145, -0.01);
    ear.rotation.z = -side * 0.22;
    ears.push(ear);
  }

  // Bờm
  const maneGroup = new THREE.Group();
  bodyGroup.add(maneGroup);
  const manePositions: [number, number, number, number][] = [
    [0.955, 0.17, 0.18, 0.12],
    [0.9, 0.09, 0.3, 0.15],
    [0.79, 0.0, 0.42, 0.17],
    [0.67, -0.05, 0.52, 0.16],
  ];
  for (const [y, z, rotX, scale] of manePositions) {
    const tuft = addMesh(geos.mane, cream, maneGroup);
    tuft.position.set(0, y, z);
    tuft.rotation.x = rotX;
    tuft.scale.setScalar(scale / 0.16);
  }

  // Đuôi
  const tail = addMesh(geos.tail, cream, bodyGroup);
  tail.position.set(0, 0.5, -0.3);
  tail.rotation.x = Math.PI + 0.55;
  tail.scale.set(1, 1.15, 1);

  // Bốn chân
  const legOffsets: [number, number][] = [
    [-0.105, 0.16],
    [0.105, 0.16],
    [-0.11, -0.16],
    [0.11, -0.16],
  ];
  for (const [x, z] of legOffsets) {
    const leg = addMesh(geos.leg, plastic, bodyGroup);
    leg.position.set(x, 0.22, z);
    const hoof = addMesh(geos.hoof, mats.goatNoseDark, bodyGroup);
    hoof.position.set(x, 0.035, z);
  }

  // Vòng sáng dưới chân khi có thể chọn / đang chọn / hover
  const halo = new THREE.Mesh(geos.halo, mats.haloSelectable);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.025;
  halo.visible = false;
  halo.renderOrder = 2;
  group.add(halo);

  // Hitbox proxy (raycast chỉ chạm mesh này, không chạm mesh chi tiết — docs/22)
  const hitMesh = new THREE.Mesh(geos.hit, mats.hitInvisible);
  hitMesh.userData = { seat, horseId, kind: 'horse' };
  group.add(hitMesh);

  const rig: ToyHorseRig = {
    headGroup,
    ears,
    tail,
    maneGroup,
    halo,
    eyePupils,
    phase: (seat * 4 + horseId) * 0.83,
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
      const t = elapsed * 2.2 + rig.phase;
      const energy = isSelected ? 1.6 : isHovered ? 1.25 : 1;
      rig.headGroup.rotation.x = Math.sin(t) * 0.05 * energy;
      rig.headGroup.rotation.z = Math.sin(t * 0.7) * 0.035 * energy;
      rig.headGroup.position.y = 0.83 + Math.abs(Math.sin(t)) * 0.008 * energy;
      rig.ears.forEach((ear, i) => {
        const side = i === 0 ? -1 : 1;
        ear.rotation.z = -side * 0.22 + Math.sin(t * 1.7 + i * 1.3) * 0.12 * energy;
      });
      rig.tail.rotation.z = Math.sin(t * 1.35) * 0.22;
      rig.maneGroup.rotation.x = Math.sin(t * 0.9) * 0.025;
      if (rig.halo.visible) {
        const pulse = 1 + Math.sin(elapsed * 4.2) * 0.05;
        rig.halo.scale.setScalar(pulse);
        rig.halo.rotation.z = elapsed * 0.6;
      }
      // Chớp mắt nhẹ mỗi ~3.4 giây
      const blinkCycle = (elapsed + rig.phase) % 3.4;
      const blink = blinkCycle > 3.28 ? 0.15 : 1;
      rig.eyePupils.forEach((pupil) => {
        pupil.scale.set(1, blink, 1);
      });
    },
    dispose() {
      group.removeFromParent();
      bodyGroup.removeFromParent();
      // geometry và material là tài nguyên chia sẻ, không giải phóng ở đây
    },
  };

  // Tránh cảnh báo biến không dùng nhưng vẫn giữ tham chiếu màu ghế cho tương lai.
  void theme;

  return handle;
}
