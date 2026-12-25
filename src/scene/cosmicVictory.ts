import * as THREE from 'three';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import type { CharacterId } from '../game/characters.ts';
import type { SceneMaterialLibrary } from './materials.ts';
import type { HorseSharedGeometries } from './horseModel.ts';
import { createCharacterPiece } from './zodiacModels.ts';
import { createGoatMascot, type GoatMascotHandle } from './goatMascotModel.ts';

/**
 * Diorama vũ trụ dùng chung cho màn hình Boot (cánh sen trôi giữa tinh vân)
 * và màn hình Victory (cánh sen toả sáng, linh vật dê hồi hộp, 4 quân thắng cuộc bay quanh).
 */

export interface CosmicVictoryHandle {
  group: THREE.Group;
  setCharacters(characters: Record<SeatIndex, CharacterId>): void;
  updateBoot(elapsed: number, dt: number): void;
  update(elapsed: number, dt: number, winner: SeatIndex | null): void;
  getNervousGoatHitMesh(): THREE.Mesh | null;
  triggerNervousGoatInteraction(): void;
  setNervousGoatHovered(hovered: boolean): void;
  /** req-cli-006: medium/low quality draws fewer stars and golden sparks (points draw range). */
  setReducedParticles(reduced: boolean): void;
  dispose(): void;
}

const SEATS: SeatIndex[] = [0, 1, 2, 3];
const STAR_COUNT = 320;
const SPARK_STAR_COUNT = 46;
const REDUCED_STAR_COUNT = 120;
const REDUCED_SPARK_STAR_COUNT = 18;

export function createCosmicVictoryDiorama(
  mats: SceneMaterialLibrary,
  horseGeos: HorseSharedGeometries
): CosmicVictoryHandle {
  const group = new THREE.Group();
  group.name = 'cosmic-victory-diorama';

  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- Bầu trời sao ---
  const starCount = STAR_COUNT;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const radius = 11 + Math.random() * 16;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    starPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = radius * Math.cos(phi) * 0.75 + 1.5;
    starPositions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = track(
    new THREE.PointsMaterial({
      color: '#FAF0DC',
      size: 0.14,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
  );
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  // Vài ngôi sao vàng lớn hơn
  const sparkCount = SPARK_STAR_COUNT;
  const sparkPositions = new Float32Array(sparkCount * 3);
  for (let i = 0; i < sparkCount; i++) {
    const radius = 7 + Math.random() * 9;
    const theta = Math.random() * Math.PI * 2;
    const y = (Math.random() - 0.35) * 8;
    sparkPositions[i * 3] = Math.cos(theta) * radius;
    sparkPositions[i * 3 + 1] = y;
    sparkPositions[i * 3 + 2] = Math.sin(theta) * radius * 0.6 - 2;
  }
  const sparkGeo = track(new THREE.BufferGeometry());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparkMat = track(
    new THREE.PointsMaterial({
      color: '#FAD282',
      size: 0.22,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    })
  );
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  group.add(sparks);

  // --- Đài sen vũ trụ ---
  const lotus = new THREE.Group();
  group.add(lotus);

  const pedestalGeo = track(new THREE.CylinderGeometry(1.55, 1.85, 0.34, 40));
  const pedestalMat = track(
    new THREE.MeshStandardMaterial({
      color: '#231A4A',
      roughness: 0.5,
      metalness: 0.35,
      emissive: '#120B33',
      emissiveIntensity: 0.5,
    })
  );
  const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
  pedestal.position.y = -0.9;
  lotus.add(pedestal);

  const trimGeo = track(new THREE.TorusGeometry(1.72, 0.06, 10, 48));
  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: '#F3C75F',
      roughness: 0.28,
      metalness: 0.75,
      emissive: '#7A4E12',
      emissiveIntensity: 0.5,
    })
  );
  const trim = new THREE.Mesh(trimGeo, trimMat);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = -0.72;
  lotus.add(trim);

  // Cánh sen
  const petalGeo = track(new THREE.SphereGeometry(1, 18, 14));
  const petalMatOuter = track(
    new THREE.MeshStandardMaterial({
      color: '#F58FA8',
      roughness: 0.4,
      metalness: 0.08,
      emissive: '#B53C64',
      emissiveIntensity: 0.55,
    })
  );
  const petalMatInner = track(
    new THREE.MeshStandardMaterial({
      color: '#FFD9E4',
      roughness: 0.35,
      metalness: 0.06,
      emissive: '#D46A8C',
      emissiveIntensity: 0.5,
    })
  );
  const petalGroups: THREE.Group[] = [];
  const outerPetals = 12;
  for (let i = 0; i < outerPetals; i++) {
    const angle = (i / outerPetals) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.y = angle;
    const petal = new THREE.Mesh(petalGeo, i % 2 === 0 ? petalMatOuter : petalMatInner);
    petal.scale.set(0.46, 1.05, 0.14);
    petal.position.set(0, 0.1, 1.05);
    petal.rotation.x = -0.5;
    holder.add(petal);
    lotus.add(holder);
    petalGroups.push(holder);
  }
  const innerPetals = 8;
  for (let i = 0; i < innerPetals; i++) {
    const angle = ((i + 0.5) / innerPetals) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.y = angle;
    const petal = new THREE.Mesh(petalGeo, petalMatInner);
    petal.scale.set(0.34, 0.78, 0.12);
    petal.position.set(0, 0.22, 0.62);
    petal.rotation.x = -0.72;
    holder.add(petal);
    lotus.add(holder);
    petalGroups.push(holder);
  }

  // Nhị sen / ngọc phát sáng
  const coreGeo = track(new THREE.SphereGeometry(0.62, 28, 22));
  const coreMat = track(
    new THREE.MeshStandardMaterial({
      color: '#FFE7A8',
      roughness: 0.22,
      metalness: 0.25,
      emissive: '#F3C75F',
      emissiveIntensity: 1.1,
    })
  );
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.position.y = 0.35;
  lotus.add(core);

  const glowGeo = track(new THREE.CircleGeometry(2.5, 40));
  const glowMat = track(
    new THREE.MeshBasicMaterial({
      color: '#FAD282',
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = -0.66;
  lotus.add(glow);

  // Vòng tinh tú quanh đài sen (đổi màu theo ghế thắng)
  const orbitRingGeo = track(new THREE.TorusGeometry(2.5, 0.035, 8, 72));
  const orbitRingMat = track(
    new THREE.MeshBasicMaterial({
      color: '#FAD282',
      transparent: true,
      opacity: 0.75,
    })
  );
  const orbitRing = new THREE.Mesh(orbitRingGeo, orbitRingMat);
  orbitRing.rotation.x = Math.PI / 2.35;
  orbitRing.position.y = 0.25;
  group.add(orbitRing);

  const orbitRing2 = new THREE.Mesh(orbitRingGeo, orbitRingMat);
  orbitRing2.rotation.x = Math.PI / 1.75;
  orbitRing2.rotation.z = 0.5;
  orbitRing2.scale.setScalar(1.16);
  group.add(orbitRing2);

  // --- 4 quân thắng cuộc bay quanh đài sen ---
  const orbitMascots: (ReturnType<typeof createCharacterPiece> | null)[] = [null, null, null, null];
  const builtCharacters: (CharacterId | null)[] = [null, null, null, null];
  let characters: Record<SeatIndex, CharacterId> = { 0: 'ty', 1: 'suu', 2: 'dan', 3: 'mao' };

  const buildOrbitMascots = () => {
    SEATS.forEach((seat, index) => {
      const nextChar = characters[seat];
      if (orbitMascots[index] && builtCharacters[index] === nextChar) return;
      const old = orbitMascots[index];
      if (old) {
        group.remove(old.group);
        old.dispose();
        orbitMascots[index] = null;
      }
      const handle = createCharacterPiece(nextChar, seat, 0, mats, horseGeos, false);
      handle.group.scale.setScalar(0.62);
      handle.hitMesh.visible = false;
      const angle = (index / 4) * Math.PI * 2;
      handle.group.position.set(Math.cos(angle) * 2.5, 0.35, Math.sin(angle) * 2.5);
      handle.group.rotation.y = -angle + Math.PI / 2;
      group.add(handle.group);
      orbitMascots[index] = handle;
      builtCharacters[index] = nextChar;
    });
  };
  buildOrbitMascots();

  // --- Linh vật dê hồi hộp ---
  const goat: GoatMascotHandle = createGoatMascot('nervous', mats, horseGeos, false);
  goat.group.scale.setScalar(1.05);
  goat.group.position.set(0, 0.55, 0);
  goat.group.visible = false;
  group.add(goat.group);

  let orbitAngle = 0;
  const ringColor = new THREE.Color('#FAD282');
  const targetColorObj = new THREE.Color();

  const handle: CosmicVictoryHandle = {
    group,
    setCharacters(next) {
      characters = next;
      buildOrbitMascots();
    },
    updateBoot(elapsed, dt) {
      stars.rotation.y += dt * 0.012;
      sparks.rotation.y -= dt * 0.02;
      lotus.rotation.y += dt * 0.16;
      lotus.position.y = Math.sin(elapsed * 0.8) * 0.12;
      core.scale.setScalar(1 + Math.sin(elapsed * 1.8) * 0.06);
      glowMat.opacity = 0.12 + Math.sin(elapsed * 1.4) * 0.04;
      goat.group.visible = false;
      orbitRing.rotation.z += dt * 0.1;
      orbitRing2.rotation.z -= dt * 0.08;
      orbitAngle += dt * 0.45;
      orbitMascots.forEach((mascot, index) => {
        if (!mascot) return;
        const a = orbitAngle + (index / 4) * Math.PI * 2;
        mascot.group.position.set(Math.cos(a) * 2.5, 0.35 + Math.sin(elapsed * 1.2 + index) * 0.16, Math.sin(a) * 2.5);
        mascot.group.rotation.y = -a + Math.PI / 2;
        mascot.updateExpression(elapsed, false, false, false);
      });
    },
    update(elapsed, dt, winner) {
      stars.rotation.y += dt * 0.02;
      sparks.rotation.y -= dt * 0.035;
      lotus.rotation.y += dt * 0.35;
      lotus.position.y = Math.sin(elapsed * 1.1) * 0.08;
      core.scale.setScalar(1 + Math.sin(elapsed * 2.4) * 0.08);
      coreMat.emissiveIntensity = 1.1 + Math.sin(elapsed * 2.4) * 0.25;

      const targetColor = winner !== null ? SEAT_THEMES[winner].primary : '#FAD282';
      targetColorObj.set(targetColor);
      ringColor.lerp(targetColorObj, Math.min(1, dt * 3));
      orbitRingMat.color.copy(ringColor);
      orbitRingMat.opacity = 0.65 + Math.sin(elapsed * 3) * 0.18;

      orbitRing.rotation.z += dt * 0.28;
      orbitRing2.rotation.z -= dt * 0.22;
      petalGroups.forEach((holder, index) => {
        holder.rotation.z = Math.sin(elapsed * 1.8 + index * 0.6) * 0.035;
      });

      goat.group.visible = true;
      goat.update(elapsed, dt);
      // Dê đứng trên nhị sen, nhún nhảy nhẹ theo nhịp
      goat.group.position.y = 0.5 + Math.abs(Math.sin(elapsed * 3.2)) * 0.12;

      orbitAngle += dt * 0.8;
      orbitMascots.forEach((mascot, index) => {
        if (!mascot) return;
        const a = orbitAngle + (index / 4) * Math.PI * 2;
        const radius = winner === index ? 2.2 : 2.75;
        mascot.group.position.set(
          Math.cos(a) * radius,
          0.5 + Math.sin(elapsed * 1.6 + index * 1.1) * 0.22,
          Math.sin(a) * radius
        );
        mascot.group.rotation.y = -a + Math.PI / 2;
        mascot.updateExpression(elapsed, false, winner === index, false);
      });
    },
    getNervousGoatHitMesh() {
      return goat.hitMesh;
    },
    triggerNervousGoatInteraction() {
      goat.triggerInteraction();
    },
    setNervousGoatHovered(hovered) {
      goat.setHovered(hovered);
    },
    setReducedParticles(reduced) {
      starGeo.setDrawRange(0, reduced ? REDUCED_STAR_COUNT : STAR_COUNT);
      sparkGeo.setDrawRange(0, reduced ? REDUCED_SPARK_STAR_COUNT : SPARK_STAR_COUNT);
    },
    dispose() {
      orbitMascots.forEach((mascot) => {
        if (mascot) {
          group.remove(mascot.group);
          mascot.dispose();
        }
      });
      goat.dispose();
      group.removeFromParent();
      disposables.forEach((item) => item.dispose());
      disposables.length = 0;
    },
  };

  return handle;
}
