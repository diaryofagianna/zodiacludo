import * as THREE from 'three';
import type { ZodiacSculptFn } from '../shared.ts';

export const SUU_HORN_TUBULAR_SEGMENTS = 32;
export const SUU_HORN_RADIAL_SEGMENTS = 12;
export const SUU_HORN_BASE_RADIUS = 0.055;
export const SUU_HORN_TIP_RADIUS = 0.0015;

/**
 * A mirrored water-buffalo crescent: the horn sweeps outward, rises, then
 * turns inward toward a fine tip. Positive z is the character's front.
 */
export function createSuuHornCurve(side: -1 | 1): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.155, 1.055, 0.15),
    new THREE.Vector3(side * 0.285, 1.085, 0.12),
    new THREE.Vector3(side * 0.405, 1.17, 0.075),
    new THREE.Vector3(side * 0.47, 1.29, 0.02),
    new THREE.Vector3(side * 0.45, 1.395, -0.025),
    new THREE.Vector3(side * 0.375, 1.455, -0.055),
    new THREE.Vector3(side * 0.305, 1.43, -0.055),
  ]);
}

/**
 * Builds a tapered, pointed horn using Frenet frames. The final ring converges
 * to a single tip vertex, avoiding the blunt open end of a constant-radius tube.
 * Ring seam normals are averaged to keep highlights continuous.
 */
export function createSuuHornGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegments = SUU_HORN_TUBULAR_SEGMENTS,
  radialSegments = SUU_HORN_RADIAL_SEGMENTS,
  baseRadius = SUU_HORN_BASE_RADIUS,
  tipRadius = SUU_HORN_TIP_RADIUS
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const ringSize = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let ring = 0; ring < tubularSegments; ring += 1) {
    const t = ring / tubularSegments;
    const point = curve.getPointAt(t);
    const radius = tipRadius + (baseRadius - tipRadius) * Math.pow(1 - t, 1.35);

    for (let segment = 0; segment <= radialSegments; segment += 1) {
      const angle = (segment / radialSegments) * Math.PI * 2;
      const vertex = point.clone()
        .addScaledVector(frames.normals[ring], Math.cos(angle) * radius)
        .addScaledVector(frames.binormals[ring], Math.sin(angle) * radius);

      positions.push(vertex.x, vertex.y, vertex.z);
      uvs.push(t, segment / radialSegments);
    }
  }

  for (let ring = 0; ring < tubularSegments - 1; ring += 1) {
    for (let segment = 0; segment < radialSegments; segment += 1) {
      const a = ring * ringSize + segment;
      const b = (ring + 1) * ringSize + segment;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, d, b, b, d, c);
    }
  }

  const tipIndex = positions.length / 3;
  const tipPoint = curve.getPointAt(1);
  positions.push(tipPoint.x, tipPoint.y, tipPoint.z);
  uvs.push(1, 0.5);

  const finalRing = (tubularSegments - 1) * ringSize;
  for (let segment = 0; segment < radialSegments; segment += 1) {
    indices.push(finalRing + segment, finalRing + segment + 1, tipIndex);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const normals = geometry.getAttribute('normal');
  for (let ring = 0; ring < tubularSegments; ring += 1) {
    const first = ring * ringSize;
    const last = first + radialSegments;
    const seamNormal = new THREE.Vector3()
      .fromBufferAttribute(normals, first)
      .add(new THREE.Vector3().fromBufferAttribute(normals, last))
      .normalize();

    normals.setXYZ(first, seamNormal.x, seamNormal.y, seamNormal.z);
    normals.setXYZ(last, seamNormal.x, seamNormal.y, seamNormal.z);
  }

  normals.needsUpdate = true;
  geometry.computeBoundingSphere();
  return geometry;
}

export const sculptZodiac: ZodiacSculptFn = ({
  bodyGroup,
  head,
  plasticMat,
  mats,
  geos,
  castShadows,
  trackGeo,
  trackMat,
  earGroups,
  setEyeLayout,
}) => {
  // Buffalo-specific materials are local to this sculpt and disposed by the
  // existing buildZodiacPiece lifecycle through trackMat.
  const muzzleMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#59615F',
    roughness: 0.46,
    metalness: 0.01,
  }));
  const nosePadMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#414A48',
    roughness: 0.39,
    metalness: 0.015,
  }));
  const nostrilMat = mats.eyePupil;
  const hornMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#51453B',
    roughness: 0.32,
    metalness: 0.015,
  }));
  const innerEarMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#B87972',
    roughness: 0.56,
    metalness: 0,
  }));

  // 1. Head and forehead: broad, sturdy buffalo silhouette.
  head.scale.set(1.29, 1.04, 1.1);

  const forehead = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.22, 24, 18)),
    plasticMat
  );
  forehead.name = 'suu-forehead';
  forehead.position.set(0, 1.025, 0.17);
  forehead.scale.set(1.25, 0.76, 0.6);
  forehead.castShadow = castShadows;
  bodyGroup.add(forehead);

  // 2. Muzzle: broad dark-gray muzzle and raised nose pad.
  const muzzle = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.165, 24, 18)),
    muzzleMat
  );
  muzzle.name = 'suu-muzzle';
  muzzle.position.set(0, 0.79, 0.255);
  muzzle.scale.set(1.4, 0.82, 0.88);
  muzzle.castShadow = castShadows;
  bodyGroup.add(muzzle);

  const nosePad = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.105, 22, 16)),
    nosePadMat
  );
  nosePad.name = 'suu-nose-pad';
  nosePad.position.set(0, 0.79, 0.36);
  nosePad.scale.set(1.48, 0.86, 0.65);
  nosePad.castShadow = castShadows;
  bodyGroup.add(nosePad);

  ([-1, 1] as const).forEach((side) => {
    const nostril = new THREE.Mesh(geos.nostrilGeo, nostrilMat);
    nostril.name = side < 0 ? 'suu-nostril-left' : 'suu-nostril-right';
    nostril.position.set(side * 0.078, 0.807, 0.428);
    nostril.scale.set(1.05, 1.45, 0.55);
    nostril.castShadow = castShadows;
    bodyGroup.add(nostril);
  });

  const noseRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.054, 0.012, 12, 24)),
    mats.bridleGold
  );
  noseRing.name = 'suu-nose-ring';
  noseRing.position.set(0, 0.704, 0.416);
  noseRing.rotation.x = 0.08;
  noseRing.castShadow = castShadows;
  bodyGroup.add(noseRing);

  // 3. Horns: mirrored outward crescents with pointed tips.
  const hornBaseGeometry = trackGeo(new THREE.SphereGeometry(0.061, 18, 14));

  ([-1, 1] as const).forEach((side) => {
    const curve = createSuuHornCurve(side);

    const hornBase = new THREE.Mesh(hornBaseGeometry, hornMat);
    hornBase.name = side < 0 ? 'suu-horn-base-left' : 'suu-horn-base-right';
    hornBase.position.copy(curve.getPointAt(0));
    hornBase.scale.set(1.0, 1.1, 0.9);
    hornBase.castShadow = castShadows;
    bodyGroup.add(hornBase);

    const horn = new THREE.Mesh(
      trackGeo(createSuuHornGeometry(curve)),
      hornMat
    );
    horn.name = side < 0 ? 'suu-horn-left' : 'suu-horn-right';
    horn.castShadow = castShadows;
    bodyGroup.add(horn);

    // 4. Ears: animated root pivots and visible inner-ear pads.
    const earPivot = new THREE.Group();
    earPivot.name = side < 0 ? 'suu-ear-pivot-left' : 'suu-ear-pivot-right';
    earPivot.position.set(side * 0.33, 0.965, 0.015);
    earPivot.rotation.z = -side * 0.28;

    const ear = new THREE.Mesh(geos.earGeo, plasticMat);
    ear.name = side < 0 ? 'suu-ear-left' : 'suu-ear-right';
    ear.position.set(side * 0.065, -0.012, 0.003);
    ear.scale.set(1.45, 0.68, 0.52);
    ear.rotation.z = -side * 0.08;
    ear.castShadow = castShadows;
    earPivot.add(ear);

    const innerEar = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.064, 16, 12)),
      innerEarMat
    );
    innerEar.name = side < 0 ? 'suu-inner-ear-left' : 'suu-inner-ear-right';
    innerEar.position.set(side * 0.065, -0.012, 0.039);
    innerEar.scale.set(1.1, 0.62, 0.12);
    innerEar.rotation.z = -side * 0.08;
    innerEar.castShadow = castShadows;
    earPivot.add(innerEar);

    bodyGroup.add(earPivot);
    earGroups.push({
      mesh: earPivot,
      baseRotZ: -side * 0.28,
      side,
    });
  });

  setEyeLayout({
    centerY: 0.95,
    distX: 0.17,
    posZ: 0.245,
    scale: 0.95,
  });
};

