import * as THREE from 'three';
import type { ZodiacSculptFn } from '../shared.ts';

export const THIN_HORN_TUBULAR_SEGMENTS = 18;
export const THIN_HORN_RADIAL_SEGMENTS = 10;
export const THIN_HORN_BASE_RADIUS = 0.034;
export const THIN_HORN_TIP_RADIUS = 0.0018;

export function createThinHornCurve(side: -1 | 1): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.1, 1.05, 0.01),
    new THREE.Vector3(side * 0.19, 1.24, -0.05),
    new THREE.Vector3(side * 0.24, 1.38, -0.14),
  ]);
}

/**
 * Build a horn tube whose radius falls smoothly from its root to a fine rounded tip.
 * Frenet frames keep the cross-section aligned with the curved centreline.
 */
export function createTaperedHornGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegments = THIN_HORN_TUBULAR_SEGMENTS,
  radialSegments = THIN_HORN_RADIAL_SEGMENTS,
  baseRadius = THIN_HORN_BASE_RADIUS,
  tipRadius = THIN_HORN_TIP_RADIUS
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const ringSize = radialSegments + 1;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegments; i += 1) {
    const t = i / tubularSegments;
    const point = curve.getPointAt(t);
    const radius = tipRadius + (baseRadius - tipRadius) * Math.pow(1 - t, 1.35);

    for (let j = 0; j <= radialSegments; j += 1) {
      const angle = (j / radialSegments) * Math.PI * 2;
      const vertex = point.clone()
        .addScaledVector(frames.normals[i], Math.cos(angle) * radius)
        .addScaledVector(frames.binormals[i], Math.sin(angle) * radius);
      positions.push(vertex.x, vertex.y, vertex.z);
    }
  }

  for (let i = 0; i < tubularSegments; i += 1) {
    for (let j = 0; j < radialSegments; j += 1) {
      const a = i * ringSize + j;
      const b = (i + 1) * ringSize + j;
      const c = (i + 1) * ringSize + j + 1;
      const d = i * ringSize + j + 1;
      // Match the outward-facing winding used by the project's custom tail geometry.
      indices.push(a, d, b, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  // The first and last vertices of each ring occupy the same UV seam position.
  // Average their normals so the reflected highlight stays continuous around
  // the full horn instead of exposing a longitudinal shading crease.
  const normals = geometry.getAttribute('normal');
  for (let i = 0; i <= tubularSegments; i += 1) {
    const first = i * ringSize;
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
  earGroups,
  setEyeLayout,
}) => {
  const goldMat = mats.bridleGold;

  head.scale.set(0.98, 0.96, 1.12);
  const snout = new THREE.Mesh(geos.snoutGeo, plasticMat);
  snout.position.set(0, 0.82, 0.26);
  snout.scale.set(1.04, 0.86, 1.18);
  snout.castShadow = castShadows;
  bodyGroup.add(snout);

  ([-1, 1] as const).forEach((side) => {
    const antlerCurve = createThinHornCurve(side);
    const antler = new THREE.Mesh(
      trackGeo(createTaperedHornGeometry(antlerCurve)),
      goldMat
    );
    antler.castShadow = castShadows;
    bodyGroup.add(antler);

    // Start just inside the horn skin so the spur reads as one joined sculpt.
    const spurDirection = new THREE.Vector3(side * 0.72, 0.58, -0.28).normalize();
    const spurLength = 0.105;
    const spurRoot = antlerCurve.getPointAt(0.62)
      .addScaledVector(spurDirection, 0.012);
    const spur = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.025, spurLength, 9)),
      goldMat
    );
    spur.position.copy(spurRoot).addScaledVector(spurDirection, spurLength * 0.46);
    spur.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), spurDirection);
    spur.castShadow = castShadows;
    bodyGroup.add(spur);

    // The group origin is the ear root, so the existing ear animation pivots here.
    const earPivot = new THREE.Group();
    earPivot.position.set(side * 0.21, 0.97, 0.02);
    const ear = new THREE.Mesh(geos.earGeo, plasticMat);
    ear.position.set(side * 0.018, 0.045, 0);
    ear.scale.set(1.1, 0.55, 0.45);
    ear.castShadow = castShadows;
    earPivot.add(ear);
    bodyGroup.add(earPivot);
    earGroups.push({ mesh: earPivot, baseRotZ: side * 0.2, side });
  });

  const spikeGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.14, 10));
  const spikeDirection = new THREE.Vector3(0, 0.82, -0.57).normalize();
  [0, 1, 2, 3].forEach((idx) => {
    const spike = new THREE.Mesh(spikeGeo, goldMat);
    spike.position.set(0, 1.05 - idx * 0.15, -0.14 - idx * 0.02);
    spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), spikeDirection);
    spike.castShadow = castShadows;
    bodyGroup.add(spike);
  });

  setEyeLayout({ distX: 0.135, posZ: 0.23 });
};

