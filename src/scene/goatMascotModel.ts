import * as THREE from 'three';
import type { SceneMaterialLibrary } from './materials.ts';
import type { HorseSharedGeometries } from './horseModel.ts';

/**
 * Linh vật dê (Mùi) cho sân khấu Home (ngái ngủ) và Victory (hồi hộp) — docs/20, 22.
 * Một mô hình thủ tục duy nhất, khác biểu cảm qua `kind`.
 */

export type GoatKind = 'sleepy' | 'nervous';

export interface GoatMascotHandle {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  hitMesh: THREE.Mesh;
  update(elapsed: number, dt: number): void;
  setHovered(hovered: boolean): void;
  triggerInteraction(): void;
  dispose(): void;
}

export function createGoatMascot(
  kind: GoatKind,
  mats: SceneMaterialLibrary,
  _geos: HorseSharedGeometries,
  castShadows: boolean
): GoatMascotHandle {
  const group = new THREE.Group();
  group.name = `goat-mascot-${kind}`;

  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const geos: THREE.BufferGeometry[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };

  const sphere = geo(new THREE.SphereGeometry(1, 22, 16));
  const capsule = geo(new THREE.CapsuleGeometry(0.085, 0.2, 4, 10));
  const cylinder = geo(new THREE.CylinderGeometry(0.095, 0.105, 0.09, 12));
  const cone = geo(new THREE.ConeGeometry(0.075, 0.24, 10));
  const torus = geo(new THREE.TorusGeometry(0.3, 0.045, 10, 24));
  const horn = geo(new THREE.TorusGeometry(0.14, 0.04, 8, 16, Math.PI * 1.15));

  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    pos: [number, number, number],
    scale: [number, number, number] = [1, 1, 1],
    rot: [number, number, number] = [0, 0, 0]
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...pos);
    mesh.scale.set(...scale);
    mesh.rotation.set(...rot);
    mesh.castShadow = castShadows;
    bodyGroup.add(mesh);
    return mesh;
  };

  const cream = mats.goatBeardCream;
  const peach = mats.goatMuzzlePeach;
  const dark = mats.goatNoseDark;
  const hornMat = mats.goatHornBrown;
  const innerEar = mats.goatInnerEarTeal;
  const lid = mats.goatEyelidMint;
  const ribbon = mats.goatRibbonRed;
  const gold = mats.bridleGold;

  // Thân
  const body = add(sphere, cream, [0, 0.66, -0.02], [0.52, 0.58, 0.6]);
  add(sphere, cream, [0, 0.78, 0.24], [0.4, 0.42, 0.38]); // ức

  // Chân
  const legPositions: [number, number][] = [
    [-0.24, 0.2],
    [0.24, 0.2],
    [-0.26, -0.22],
    [0.26, -0.22],
  ];
  for (const [x, z] of legPositions) {
    add(capsule, cream, [x, 0.22, z]);
    add(cylinder, mats.seatMatte[2], [x, 0.045, z]);
  }

  // Đầu
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.2, 0.14);
  bodyGroup.add(headGroup);

  const head = new THREE.Mesh(sphere, cream);
  head.scale.set(0.37, 0.35, 0.35);
  head.castShadow = castShadows;
  headGroup.add(head);

  const snout = new THREE.Mesh(sphere, peach);
  snout.position.set(0, -0.1, 0.3);
  snout.scale.set(0.24, 0.18, 0.2);
  snout.castShadow = castShadows;
  headGroup.add(snout);

  for (const side of [-1, 1]) {
    const nostril = new THREE.Mesh(sphere, dark);
    nostril.position.set(side * 0.075, -0.06, 0.47);
    nostril.scale.setScalar(0.035);
    headGroup.add(nostril);

    // Tai
    const ear = new THREE.Mesh(sphere, cream);
    ear.position.set(side * 0.36, 0.06, -0.02);
    ear.scale.set(0.17, 0.075, 0.11);
    ear.rotation.z = side * 0.45;
    ear.castShadow = castShadows;
    headGroup.add(ear);

    const earInner = new THREE.Mesh(sphere, innerEar);
    earInner.position.set(side * 0.37, 0.055, 0.015);
    earInner.scale.set(0.11, 0.045, 0.07);
    earInner.rotation.z = side * 0.45;
    headGroup.add(earInner);

    // Sừng cong
    const hornMesh = new THREE.Mesh(horn, hornMat);
    hornMesh.position.set(side * 0.17, 0.3, -0.06);
    hornMesh.rotation.set(0.2, side * 0.5, side * -0.9);
    hornMesh.castShadow = castShadows;
    headGroup.add(hornMesh);

    // Mắt
    const eye = new THREE.Mesh(sphere, mats.eyeWhite);
    eye.position.set(side * 0.17, 0.03, 0.3);
    eye.scale.setScalar(0.075);
    headGroup.add(eye);

    const pupil = new THREE.Mesh(sphere, mats.eyePupil);
    pupil.position.set(side * 0.17, 0.02, 0.355);
    pupil.scale.setScalar(0.042);
    headGroup.add(pupil);

    if (kind === 'sleepy') {
      // Mí mắt khép hờ
      const eyelid = new THREE.Mesh(sphere, lid);
      eyelid.position.set(side * 0.17, 0.055, 0.335);
      eyelid.scale.set(0.082, 0.045, 0.05);
      headGroup.add(eyelid);
    } else {
      // Mắt mở to hồi hộp
      const eyelid = new THREE.Mesh(sphere, lid);
      eyelid.position.set(side * 0.17, 0.085, 0.33);
      eyelid.scale.set(0.06, 0.022, 0.03);
      headGroup.add(eyelid);
    }
  }

  // Râu dê
  const beard = new THREE.Mesh(cone, cream);
  beard.position.set(0, -0.3, 0.34);
  beard.rotation.x = Math.PI - 0.25;
  beard.scale.set(1.1, 1.05, 0.8);
  beard.castShadow = castShadows;
  headGroup.add(beard);

  // Vòng cổ + chuông
  const collar = new THREE.Mesh(torus, ribbon);
  collar.position.set(0, 0.92, 0.06);
  collar.rotation.x = Math.PI / 2 - 0.18;
  collar.scale.set(0.95, 0.95, 1.2);
  collar.castShadow = castShadows;
  bodyGroup.add(collar);

  const bell = new THREE.Mesh(sphere, gold);
  bell.position.set(0, 0.84, 0.38);
  bell.scale.setScalar(0.085);
  bodyGroup.add(bell);

  // Đuôi
  const tail = new THREE.Mesh(cone, cream);
  tail.position.set(0, 0.85, -0.58);
  tail.rotation.x = -0.9;
  tail.scale.set(0.9, 0.9, 0.9);
  bodyGroup.add(tail);

  // Hitbox
  const hitGeo = geo(new THREE.SphereGeometry(0.85, 12, 10));
  const hitMesh = new THREE.Mesh(hitGeo, mats.hitInvisible);
  hitMesh.position.set(0, 0.95, 0);
  hitMesh.userData = { kind: 'goat', goat: kind };
  group.add(hitMesh);

  let hovered = false;
  let hoverAmount = 0;
  let interactionTime = -1;

  const handle: GoatMascotHandle = {
    group,
    bodyGroup,
    hitMesh,
    update(elapsed, dt) {
      const targetHover = hovered ? 1 : 0;
      hoverAmount += (targetHover - hoverAmount) * Math.min(1, dt * 8);

      const breathe = 1 + Math.sin(elapsed * 1.6) * 0.018;
      bodyGroup.scale.set(breathe + hoverAmount * 0.05, 2 - breathe + hoverAmount * 0.05, breathe + hoverAmount * 0.05);
      bodyGroup.rotation.z = Math.sin(elapsed * 1.1) * 0.025;
      headGroup.rotation.x = Math.sin(elapsed * 1.4 + 0.5) * 0.05;
      headGroup.rotation.z = Math.sin(elapsed * 0.9) * 0.06 + (kind === 'nervous' ? Math.sin(elapsed * 5.2) * 0.02 : 0);
      tail.rotation.z = Math.sin(elapsed * 3.1) * 0.25;

      if (interactionTime >= 0) {
        interactionTime += dt;
        const t = interactionTime / 0.75;
        if (t >= 1) {
          interactionTime = -1;
          bodyGroup.position.y = 0;
          bodyGroup.rotation.y = 0;
        } else {
          bodyGroup.position.y = Math.sin(t * Math.PI) * 0.42;
          bodyGroup.rotation.y = t * Math.PI * 2;
        }
      }
    },
    setHovered(value) {
      hovered = value;
    },
    triggerInteraction() {
      interactionTime = 0;
    },
    dispose() {
      group.removeFromParent();
      geos.forEach((g) => g.dispose());
      geos.length = 0;
    },
  };

  return handle;
}
